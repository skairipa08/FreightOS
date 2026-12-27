import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { AuditLogs } from '../src/audit-logs';
import { Memberships } from '../src/memberships';
import { OperationsStore } from '../src/operations-store';
import { ReceivablesService } from '../src/receivables';
import type { Database } from '../src/database';
import type { ApiRequest } from '../src/http';

const testDbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe('PR-06 Integration (Receivables, Partial/FX Payments, Accountant RBAC, Deduplicated Alerts)', () => {
  let prisma: PrismaClient;
  let service: ReceivablesService;
  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let accountantAId: string;
  let ownerBId: string;

  function makeReq(orgId: string, userId: string, role: string): ApiRequest {
    return {
      requestId: randomUUID(),
      headers: {},
      scope: { organizationId: orgId, userId, role },
      session: { userId, id: randomUUID() },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      query: {},
    } as unknown as ApiRequest;
  }

  before(async () => {
    assert.ok(testDbUrl, 'TEST_DATABASE_URL required');
    prisma = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
    const db = prisma as unknown as Database;
    const audit = new AuditLogs(db);
    const memberships = new Memberships(db);
    const store = new OperationsStore(db, memberships, audit);
    service = new ReceivablesService(db, store, audit);

    orgAId = randomUUID();
    orgBId = randomUUID();
    ownerAId = randomUUID();
    accountantAId = randomUUID();
    ownerBId = randomUUID();

    await prisma.user.createMany({
      data: [
        { id: ownerAId, email: `pr06-own-${ownerAId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Owner', lastName: 'A', emailVerifiedAt: new Date() },
        { id: accountantAId, email: `pr06-acc-${accountantAId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Acc', lastName: 'A', emailVerifiedAt: new Date() },
        { id: ownerBId, email: `pr06-ownb-${ownerBId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Owner', lastName: 'B', emailVerifiedAt: new Date() },
      ],
    });
    await prisma.organization.createMany({
      data: [
        { id: orgAId, name: 'PR06 Carrier A', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr' },
        { id: orgBId, name: 'PR06 Carrier B', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr' },
      ],
    });
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId: orgAId, userId: ownerAId, role: 'OWNER' },
        { organizationId: orgAId, userId: accountantAId, role: 'ACCOUNTANT' },
        { organizationId: orgBId, userId: ownerBId, role: 'OWNER' },
      ],
    });
    // Expiring driver license for compliance alert test
    await prisma.driver.create({
      data: {
        id: randomUUID(),
        organizationId: orgAId,
        firstName: 'Kemal',
        lastName: 'Ozturk',
        licenseClass: 'CE',
        licenseExpires: new Date(Date.now() + 5 * 86_400_000),
        status: 'AVAILABLE',
      },
    });
  });

  it('SEC-05 serializes duplicate invoices, payment retries and competing settlements', async () => {
    const req = makeReq(orgAId, ownerAId, 'OWNER');
    const invoice = { invoiceRef: randomUUID(), customerName: 'Synthetic', amount: '10.00',
      currency: 'TRY', issuedOn: '2026-12-01', dueOn: '2026-12-20' };
    const foreign = await prisma.customerRecord.create({ data: { organizationId: orgBId, name: 'Synthetic' } });
    await assert.rejects(() => service.createReceivable(req, { ...invoice, customerId: foreign.id }), { status: 404 });
    const invoices = await Promise.allSettled([1, 2].map(() => service.createReceivable(req, invoice)));
    const success = invoices.filter(v => v.status === 'fulfilled');
    assert.equal(success.length, 1);
    assert.equal(invoices.find(v => v.status === 'rejected')?.reason.status, 409);
    const id = success[0].value.id;
    await assert.rejects(() => prisma.receivableInvoice.update({ where: { id }, data: { amount: '0' } }),
      /invoice_positive_dated/);
    const input = { idempotencyKey: randomUUID(), amount: '4', currency: 'TRY',
      paidOn: '2026-12-19', method: 'BANK_TRANSFER' as const };
    const pay = (key: string) => service.recordPayment(req, id, { ...input, idempotencyKey: key });
    await assert.rejects(() => service.recordPayment(req, id, { ...input, currency: 'EUR',
      fxRate: '1', fxSource: 'Synthetic', fxRateDate: '2026-12-20' }), { status: 409 });
    await assert.rejects(() => service.recordPayment(req, id, { ...input, fxRate: '1' }), { status: 400 });
    const db = prisma as unknown as Database;
    const audit = new AuditLogs(db);
    audit.record = async () => { throw new Error('synthetic audit failure'); };
    const broken = new ReceivablesService(db, new OperationsStore(db, new Memberships(db), audit), audit);
    await assert.rejects(() => broken.recordPayment(req, id, input), /synthetic audit failure/);
    const count = () => prisma.receivablePayment.count({ where: { receivableId: id } });
    assert.equal(await count(), 0);
    const replay = await Promise.all([pay(input.idempotencyKey), pay(input.idempotencyKey)]);
    assert.deepEqual(replay.map(v => v.paidTotal), ['4.00', '4.00']);
    assert.equal(await count(), 1);
    await assert.rejects(() => prisma.receivablePayment.updateMany({ where: { receivableId: id },
      data: { fxRate: '0' } }), /payment_positive_sourced/);
    await assert.rejects(() => service.recordPayment(req, id, { ...input, amount: '3' }), { status: 409 });
    const results = await Promise.allSettled([pay(randomUUID()), pay(randomUUID())]);
    assert.equal(results.filter(v => v.status === 'fulfilled').length, 1);
    assert.equal(results.find(v => v.status === 'rejected')?.reason.status, 409);
    assert.equal(await count(), 2);
  });

  after(async () => {
    await prisma.$disconnect();
  });

  it('handles partial/idempotent payments, rejects overpayment & unrated FX, blocks accountant writes & wrong-tenant access', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const accountantA = makeReq(orgAId, accountantAId, 'ACCOUNTANT');
    const ownerB = makeReq(orgBId, ownerBId, 'OWNER');

    const inv = await service.createReceivable(ownerA, {
      invoiceRef: `FTR-${randomUUID().slice(0, 6).toUpperCase()}`,
      customerName: 'Marmara Cari',
      amount: '10000.00',
      currency: 'TRY',
      issuedOn: '2026-12-01',
      dueOn: '2026-12-10',
    });
    assert.equal(inv.status, 'OVERDUE');

    // Accountant CANNOT record payment (ForbiddenException)
    await assert.rejects(() => service.recordPayment(accountantA, inv.id, {
      idempotencyKey: randomUUID(),
      amount: '1000.00',
      currency: 'TRY',
      paidOn: '2026-12-20',
      method: 'BANK_TRANSFER',
    }));

    // Wrong-tenant CANNOT access or pay
    await assert.rejects(() => service.recordPayment(ownerB, inv.id, {
      idempotencyKey: randomUUID(),
      amount: '1000.00',
      currency: 'TRY',
      paidOn: '2026-12-20',
      method: 'BANK_TRANSFER',
    }));

    // Cross-currency payment WITHOUT explicit FX rate MUST be rejected
    await assert.rejects(() => service.recordPayment(ownerA, inv.id, {
      idempotencyKey: randomUUID(),
      amount: '100.00',
      currency: 'EUR',
      paidOn: '2026-12-20',
      method: 'BANK_TRANSFER',
    }));

    // Partial idempotent payment
    const payKey = randomUUID();
    const afterPay1 = await service.recordPayment(ownerA, inv.id, {
      idempotencyKey: payKey,
      amount: '4000.00',
      currency: 'TRY',
      paidOn: '2026-12-20',
      method: 'BANK_TRANSFER',
    });
    assert.equal(afterPay1.paidTotal, '4000.00');
    assert.equal(afterPay1.outstanding, '6000.00');

    // Replay same idempotencyKey -> MUST NOT double-record
    const replay = await service.recordPayment(ownerA, inv.id, {
      idempotencyKey: payKey,
      amount: '4000.00',
      currency: 'TRY',
      paidOn: '2026-12-20',
      method: 'BANK_TRANSFER',
    });
    assert.equal(replay.paidTotal, '4000.00');

    // Overpayment MUST be rejected (no negative balance)
    await assert.rejects(() => service.recordPayment(ownerA, inv.id, {
      idempotencyKey: randomUUID(),
      amount: '7000.00',
      currency: 'TRY',
      paidOn: '2026-12-20',
      method: 'BANK_TRANSFER',
    }));

    await assert.rejects(() => service.recordPayment(ownerA, inv.id, {
      idempotencyKey: payKey, amount: '10.00', currency: 'TRY', paidOn: '2026-12-20', method: 'BANK_TRANSFER',
    }));
    await assert.rejects(() => service.recordPayment(ownerA, inv.id, {
      idempotencyKey: randomUUID(), amount: '6000.0001', currency: 'TRY',
      paidOn: '2026-12-20', method: 'BANK_TRANSFER',
    }));
    const converted = await service.recordPayment(ownerA, inv.id, {
      idempotencyKey: randomUUID(), amount: '100.00', currency: 'EUR', paidOn: '2026-12-20',
      method: 'BANK_TRANSFER', fxRate: '30', fxRateDate: '2026-12-20', fxSource: 'Kurgusal test kuru',
    });
    assert.equal(converted.outstanding, '3000.00');
    assert.equal(converted.realizedFxDifference, null);

    // Cannot cancel invoice with active payments
    await assert.rejects(() => service.cancelReceivable(ownerA, inv.id, { reason: 'Hatalı fatura' }));

    // Deduplicated compliance alerts generation
    const gen1 = await service.generateComplianceAlerts(ownerA);
    assert.ok(gen1.generated >= 2); // expiring driver license + overdue invoice
    const gen2 = await service.generateComplianceAlerts(ownerA);
    assert.equal(gen2.generated, 0); // strictly deduplicated!
  });

  it('integrates PR-04 actuals and PR-05 waiting minutes into customer profitability without double counting', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const freightId = randomUUID();
    const vehicleId = randomUUID();
    const driverId = randomUUID();
    const tripId = randomUUID();
    const linkId = randomUUID();

    await prisma.freightListing.create({
      data: {
        id: freightId,
        organizationId: orgAId,
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Ankara',
        destinationCountry: 'TR',
        cargo: 'Tekstil',
        pickupDate: new Date('2026-12-18'),
        weightKg: 10000,
        rateAmount: '20000.00',
        currency: 'TRY',
        status: 'ACTIVE',
      },
    });
    await prisma.vehicle.create({
      data: {
        id: vehicleId,
        organizationId: orgAId,
        plate: `34 P6 ${randomUUID().slice(0, 2).toUpperCase()}`,
        plateCountry: 'TR',
        plateKey: `34P6${randomUUID().slice(0, 4).toUpperCase()}`,
        make: 'Scania',
        model: 'R500',
        type: 'TRACTOR',
        status: 'AVAILABLE',
      },
    });
    await prisma.driver.create({
      data: {
        id: driverId,
        organizationId: orgAId,
        firstName: 'Can',
        lastName: 'Yildiz',
        licenseClass: 'CE',
        status: 'AVAILABLE',
      },
    });
    await prisma.trip.create({
      data: {
        id: tripId,
        organizationId: orgAId,
        reference: `SFR-${randomUUID().slice(0, 6).toUpperCase()}`,
        freightId,
        vehicleId,
        driverId,
        snapshot: { customerName: 'Entegre Müşteri A.Ş.', cargo: 'Tekstil' },
        vehiclePlate: '34 P6 01',
        driverName: 'Can Yildiz',
        plannedPickup: new Date('2026-12-18T08:00:00Z'),
        plannedDelivery: new Date('2026-12-18T16:00:00Z'),
        status: 'COMPLETED',
      },
    });
    // PR-04 actual finance entries (REVENUE + FUEL + WAIT + MAINTENANCE + TIRE)
    await prisma.financeEntry.createMany({
      data: [
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'REVENUE', category: 'FREIGHT_REVENUE', currency: 'TRY', amount: '20000.00', transactionOn: new Date('2026-12-18'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'FUEL', currency: 'TRY', amount: '10000.00', transactionOn: new Date('2026-12-18'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'WAIT', currency: 'TRY', amount: '1200.00', transactionOn: new Date('2026-12-18'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'MAINT', currency: 'TRY', amount: '2500.00', transactionOn: new Date('2026-12-18'), actorId: ownerAId, details: { note: 'Yağ bakımı' } },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'TIRE', currency: 'TRY', amount: '1500.00', transactionOn: new Date('2026-12-18'), actorId: ownerAId, details: { note: 'Lastik rotasyon' } },
      ],
    });
    // PR-05 driver link + waiting event (45 minutes)
    await prisma.driverAccessLink.create({
      data: {
        id: linkId,
        organizationId: orgAId,
        tripId,
        driverId,
        createdById: ownerAId,
        tokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    await prisma.driverTripEvent.create({
      data: { id: randomUUID(), organizationId: orgAId, tripId, accessLinkId: linkId,
        idempotencyKey: randomUUID(), eventType: 'ARRIVED_PICKUP', occurredAtUtc: new Date('2026-12-18T08:30:00Z') },
    });
    await prisma.driverTripEvent.create({
      data: {
        id: randomUUID(),
        organizationId: orgAId,
        tripId,
        accessLinkId: linkId,
        idempotencyKey: randomUUID(),
        eventType: 'LOADING_COMPLETE',
        occurredAtUtc: new Date('2026-12-18T09:15:00Z'),
        waitingMinutes: 45,
      },
    });

    const rows = await service.getCustomerProfitability(ownerA);
    const integrated = rows.find(r => r.customerName === 'Entegre Müşteri A.Ş.' && r.currency === 'TRY');
    assert.ok(integrated);
    assert.equal(integrated.revenue, '20000.00');
    assert.equal(integrated.actualCost, '15200.00'); // 10000 + 1200 + 2500 + 1500 — no double counting!
    assert.equal(integrated.operatingProfit, null); // Recorded entries do not establish reconciliation.
    assert.equal(integrated.waitingMinutes, 45);
    assert.equal(integrated.coveredTripCount, 0);
    assert.equal(integrated.missingCostTripCount, 1);

    const maint = await service.getFleetMaintenanceSummary(ownerA);
    const tryMaint = maint.find(m => m.currency === 'TRY');
    assert.ok(tryMaint);
    assert.equal(tryMaint.maintenanceTotal, '2500.00');
    assert.equal(tryMaint.tireTotal, '1500.00');
  });
});
