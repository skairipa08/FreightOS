import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { AuditLogs } from '../src/audit-logs';
import { DocumentReconciliationService } from '../src/document-reconciliation';
import type { DocumentExtractionProvider } from '../src/extraction-provider';
import { FinanceFleetService } from '../src/finance-fleet';
import { FinanceShipperService } from '../src/finance-shipper';
import { FinanceValueLedgerService } from '../src/finance-value-ledger';
import { Memberships } from '../src/memberships';
import { OperationsStore } from '../src/operations-store';
import { ReceivablesService } from '../src/receivables';
import type { LocalPrivateStorageProvider } from '../src/storage-provider';
import type { Database } from '../src/database';
import type { ApiRequest } from '../src/http';

const testDbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe('Finance Intelligence Center · PostgreSQL Integration Suite', () => {
  let prisma: PrismaClient;
  let fleet: FinanceFleetService;
  let shipper: FinanceShipperService;
  let valueLedger: FinanceValueLedgerService;
  let receivables: ReceivablesService;
  let docReconcile: DocumentReconciliationService;

  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let accountantAId: string;
  let ownerBId: string;
  let vehicleAId: string;
  let driverAId: string;
  let customerAId: string;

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
    fleet = new FinanceFleetService(store, audit);
    shipper = new FinanceShipperService(store, audit);
    valueLedger = new FinanceValueLedgerService(store, audit);
    receivables = new ReceivablesService(db, store, audit);
    docReconcile = new DocumentReconciliationService(
      store,
      audit,
      {} as LocalPrivateStorageProvider,
      {} as DocumentExtractionProvider,
    );

    orgAId = randomUUID();
    orgBId = randomUUID();
    ownerAId = randomUUID();
    accountantAId = randomUUID();
    ownerBId = randomUUID();
    vehicleAId = randomUUID();
    driverAId = randomUUID();
    customerAId = randomUUID();

    await prisma.user.createMany({
      data: [
        { id: ownerAId, email: `fic-oa-${ownerAId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Owner', lastName: 'A', emailVerifiedAt: new Date() },
        { id: accountantAId, email: `fic-aa-${accountantAId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Acc', lastName: 'A', emailVerifiedAt: new Date() },
        { id: ownerBId, email: `fic-ob-${ownerBId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Owner', lastName: 'B', emailVerifiedAt: new Date() },
      ],
    });
    await prisma.organization.createMany({
      data: [
        { id: orgAId, name: 'FIC Carrier+Shipper A', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER', 'SHIPPER'] },
        { id: orgBId, name: 'FIC Org B', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'de', activities: ['SHIPPER'] },
      ],
    });
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId: orgAId, userId: ownerAId, role: 'OWNER' },
        { organizationId: orgAId, userId: accountantAId, role: 'ACCOUNTANT' },
        { organizationId: orgBId, userId: ownerBId, role: 'OWNER' },
      ],
    });
    await prisma.vehicle.create({
      data: {
        id: vehicleAId,
        organizationId: orgAId,
        plate: `34 FC ${randomUUID().slice(0, 2).toUpperCase()}`,
        plateCountry: 'TR',
        plateKey: `34FC${randomUUID().slice(0, 4).toUpperCase()}`,
        make: 'Ford',
        model: 'F-MAX',
        type: 'TRACTOR',
        status: 'AVAILABLE',
      },
    });
    await prisma.driver.create({
      data: {
        id: driverAId,
        organizationId: orgAId,
        firstName: 'Murat',
        lastName: 'Demir',
        licenseClass: 'CE',
        status: 'AVAILABLE',
      },
    });
    await prisma.customerRecord.create({
      data: {
        id: customerAId,
        organizationId: orgAId,
        name: 'Anadolu Tekstil A.Ş.',
        country: 'TR',
      },
    });
  });

  after(async () => {
    await prisma.$disconnect();
  });

  it('normalizes MAINT/MAINTENANCE & TYRE/TIRE in maintenance summary and computes realized FX diff when bookedFxRate exists', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const freightId = randomUUID();
    const tripId = randomUUID();

    await prisma.freightListing.create({
      data: {
        id: freightId,
        organizationId: orgAId,
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Izmir',
        destinationCountry: 'TR',
        cargo: 'Kumaş',
        pickupDate: new Date('2026-12-10'),
        weightKg: 12000,
        rateAmount: '25000.00',
        currency: 'TRY',
        status: 'ACTIVE',
      },
    });
    await prisma.trip.create({
      data: {
        id: tripId,
        organizationId: orgAId,
        reference: `FIC-${randomUUID().slice(0, 6).toUpperCase()}`,
        freightId,
        vehicleId: vehicleAId,
        driverId: driverAId,
        customerId: customerAId,
        snapshot: { originCity: 'Istanbul', destinationCity: 'Izmir', cargo: 'Kumaş' },
        vehiclePlate: '34 FC 01',
        driverName: 'Murat Demir',
        plannedPickup: new Date('2026-12-10T08:00:00Z'),
        plannedDelivery: new Date('2026-12-10T18:00:00Z'),
        startKm: 1000,
        endKm: 1500,
        status: 'COMPLETED',
      },
    });
    await prisma.financeEntry.createMany({
      data: [
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'MAINT', currency: 'TRY', amount: '3000.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'MAINTENANCE', currency: 'TRY', amount: '1000.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'TYRE', currency: 'TRY', amount: '2000.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'TIRE', currency: 'TRY', amount: '500.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
      ],
    });

    const summary = await receivables.getFleetMaintenanceSummary(ownerA);
    const tryRow = summary.find(r => r.currency === 'TRY');
    assert.ok(tryRow);
    assert.equal(tryRow.maintenanceTotal, '4000.00'); // MAINT + MAINTENANCE
    assert.equal(tryRow.tireTotal, '2500.00'); // TYRE + TIRE

    // Booked FX rate enables exact realized FX difference
    const rec = await receivables.createReceivable(ownerA, {
      invoiceRef: `FX-${randomUUID().slice(0, 6)}`,
      customerId: customerAId,
      customerName: 'Anadolu Tekstil A.Ş.',
      tripId,
      amount: '10000.00',
      currency: 'TRY',
      bookedCurrency: 'EUR',
      bookedFxRate: '35.00',
      bookedFxRateDate: '2026-12-01',
      bookedFxSource: 'TCMB_TEST',
      issuedOn: '2026-12-01',
      dueOn: '2026-12-30',
    });
    const paid = await receivables.recordPayment(ownerA, rec.id, {
      idempotencyKey: randomUUID(),
      amount: '100.00',
      currency: 'EUR',
      paidOn: '2026-12-15',
      method: 'BANK_TRANSFER',
      fxRate: '36.50',
      fxRateDate: '2026-12-15',
      fxSource: 'TCMB_TEST',
    });
    assert.equal(paid.realizedFxDifference, '150.00');

    // Mixed-currency guard in getTripEstimatedVsActual
    const mixedTripId = randomUUID();
    const mixedFreightId = randomUUID();
    await prisma.freightListing.create({
      data: {
        id: mixedFreightId,
        organizationId: orgAId,
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Berlin',
        destinationCountry: 'DE',
        cargo: 'Otomotiv',
        pickupDate: new Date('2026-12-12'),
        weightKg: 10000,
        rateAmount: '2000.00',
        currency: 'EUR',
        status: 'ACTIVE',
      },
    });
    await prisma.trip.create({
      data: {
        id: mixedTripId,
        organizationId: orgAId,
        reference: `MX-${randomUUID().slice(0, 6).toUpperCase()}`,
        freightId: mixedFreightId,
        vehicleId: vehicleAId,
        driverId: driverAId,
        snapshot: {},
        vehiclePlate: '34 FC 01',
        driverName: 'Murat Demir',
        plannedPickup: new Date('2026-12-12T08:00:00Z'),
        plannedDelivery: new Date('2026-12-14T18:00:00Z'),
        status: 'COMPLETED',
      },
    });
    await prisma.financialEstimate.create({
      data: {
        id: randomUUID(),
        organizationId: orgAId,
        freightId: mixedFreightId,
        tripId: mixedTripId,
        actorId: ownerAId,
        engineVersion: '0.1.0',
        currency: 'EUR',
        revenue: '2000.00',
        knownCost: '1500.00',
        totalCost: '1500.00',
        profit: '500.00',
        input: {},
        snapshot: {},
        result: {},
      },
    });
    await prisma.financeEntry.create({
      data: {
        id: randomUUID(),
        organizationId: orgAId,
        tripId: mixedTripId,
        kind: 'COST',
        category: 'FUEL',
        currency: 'GBP', // no FX rate seeded for GBP -> MUST flag currencyMismatch!
        amount: '300.00',
        transactionOn: new Date('2026-12-12'),
        actorId: ownerAId,
        details: {},
      },
    });
    const cmp = await docReconcile.getTripEstimatedVsActual(ownerA, mixedTripId);
    assert.equal(cmp.currencyMismatch, true);
    assert.equal(cmp.varianceAmount, null);
    assert.equal(cmp.coverageStatus, 'FX_MISSING');
  });

  it('supports PeriodFixedCost CRUD, revision, reversal, RBAC and tenant isolation', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const accountantA = makeReq(orgAId, accountantAId, 'ACCOUNTANT');
    const ownerB = makeReq(orgBId, ownerBId, 'OWNER');

    const created = await fleet.createFixedCost(ownerA, {
      requestKey: randomUUID(),
      vehicleId: vehicleAId,
      category: 'INSURANCE',
      period: '2026-12',
      currency: 'TRY',
      taxBasis: 'NET',
      amount: '10000.00',
      allocationBasis: 'VEHICLE_DIRECT',
      externalRef: `POL-${randomUUID().slice(0, 6)}`,
      sourceLabel: 'Kasko 2026',
    });
    assert.equal(created.amount, '10000.00');
    assert.equal(created.version, 1);

    // Accountant CANNOT create or reverse
    await assert.rejects(() => fleet.createFixedCost(accountantA, {
      category: 'OFFICE', period: '2026-12', currency: 'TRY', taxBasis: 'NET', amount: '5000.00',
      allocationBasis: 'FLEET_KM', sourceLabel: 'Kira',
    }));
    await assert.rejects(() => fleet.reverseFixedCost(accountantA, created.id, 'Yetkisiz'));

    // Cross-tenant CANNOT see or reverse
    const bList = await fleet.listFixedCosts(ownerB, {});
    assert.equal(bList.length, 0);
    await assert.rejects(() => fleet.reverseFixedCost(ownerB, created.id, 'Saldırı'));

    // Revise creates version 2 linked to version 1
    const revised = await fleet.reviseFixedCost(ownerA, created.id, {
      amount: '11500.00',
      sourceLabel: 'Kasko 2026 Ek Zeyil',
      reason: 'Prim güncellemesi',
    });
    assert.equal(revised.version, 2);
    assert.equal(revised.supersedesId, created.id);
    assert.equal(revised.amount, '11500.00');

    const reversed = await fleet.reverseFixedCost(ownerA, revised.id, 'Poliçe iptal');
    assert.ok(reversed.reversedAt);
  });

  it('supports Shipper budgets, shipment costs (goodsValue != revenue) and Value Ledger ROI & dedupe', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const ownerB = makeReq(orgBId, ownerBId, 'OWNER');
    const accountantA = makeReq(orgAId, accountantAId, 'ACCOUNTANT');

    // Budget create + duplicate rejection + archive
    const b1 = await shipper.createBudget(ownerA, {
      scopeKind: 'SHIPPER_FREIGHT',
      period: '2026-12',
      corridorKey: '',
      carrierOrgKey: '',
      currency: 'TRY',
      taxBasis: 'NET',
      budgetAmount: '100000.00',
      alertThresholdPct: 85,
    });
    await assert.rejects(() => shipper.createBudget(ownerA, {
      scopeKind: 'SHIPPER_FREIGHT',
      period: '2026-12',
      corridorKey: '',
      carrierOrgKey: '',
      currency: 'TRY',
      taxBasis: 'NET',
      budgetAmount: '120000.00',
      alertThresholdPct: 85,
    }));
    await assert.rejects(() => shipper.updateBudget(ownerB, b1.id, { budgetAmount: '1.00' }));

    // Shipment cost with goodsValue only -> margin MUST be UNAVAILABLE_NO_REVENUE
    const freightId = randomUUID();
    await prisma.freightListing.create({
      data: {
        id: freightId,
        organizationId: orgAId,
        originCity: 'Bursa',
        originCountry: 'TR',
        destinationCity: 'Munich',
        destinationCountry: 'DE',
        cargo: 'Parça',
        pickupDate: new Date('2026-12-18'),
        weightKg: 8000,
        rateAmount: '4000.00',
        currency: 'TRY',
        status: 'ACTIVE',
      },
    });
    await shipper.upsertShipmentCost(ownerA, {
      freightId,
      carrierName: 'Test Taşıyıcı',
      palletCount: 16,
      agreedAmount: '4000.00',
      invoicedAmount: '4250.00',
      goodsValue: '500000.00', // MUST NOT be treated as revenue!
      currency: 'TRY',
      taxBasis: 'NET',
    });
    const list = await shipper.listShipments(ownerA, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET', limit: 50 });
    const row = list.items.find(i => i.freightId === freightId);
    assert.ok(row);
    assert.equal(row.discrepancyAmount, '250.00');
    assert.equal(row.shipmentMargin, null);
    assert.equal(row.shipmentMarginStatus, 'UNAVAILABLE_NO_REVENUE');
    assert.equal(row.costPerPallet, '265.63'); // 4250 / 16

    // Value Ledger event + dedupe + cross-tenant source rejection + zero-fee ROI null guard
    const sourceId = randomUUID();
    const ev = await valueLedger.recordEvent(ownerA, {
      eventKind: 'ESTIMATED_IMPACT',
      category: 'ROUTE_TOLL',
      sourceKind: 'MANUAL_EVIDENCE',
      sourceId,
      currency: 'TRY',
      baselineAmount: '1000.00',
      actualOrSelectedAmount: '700.00',
      confidence: 'ESTIMATED',
      methodologyVersion: 'vl-1.0',
      baselineSource: { doc: 'TEST-DOC-01' },
      period: '2026-12',
      occurredOn: '2026-12-18',
    });
    assert.equal(ev.impactAmount, '300.00');

    // Duplicate dedupeKey rejected
    await assert.rejects(() => valueLedger.recordEvent(ownerA, {
      eventKind: 'ESTIMATED_IMPACT',
      category: 'ROUTE_TOLL',
      sourceKind: 'MANUAL_EVIDENCE',
      sourceId,
      currency: 'TRY',
      baselineAmount: '1000.00',
      actualOrSelectedAmount: '700.00',
      confidence: 'ESTIMATED',
      methodologyVersion: 'vl-1.0',
      baselineSource: { doc: 'TEST-DOC-01' },
      period: '2026-12',
      occurredOn: '2026-12-18',
    }));

    // Accountant CANNOT verify
    await assert.rejects(() => valueLedger.verifyEvent(accountantA, ev.id, {}));

    // Owner verifies -> upgrades to VERIFIED_SAVING
    const verified = await valueLedger.verifyEvent(ownerA, ev.id, { note: 'Onaylandı' });
    assert.equal(verified.eventKind, 'VERIFIED_SAVING');
    assert.equal(verified.confidence, 'VERIFIED');

    // No platform fee -> ROI must be null (NO_PLATFORM_FEE)
    const roiNoFee = await valueLedger.monthlyRoi(ownerA, { period: '2026-12', currency: 'TRY' });
    assert.equal(roiNoFee.roiStatus, 'NO_PLATFORM_FEE');
    assert.equal(roiNoFee.verifiedRoiRatio, null);
    assert.equal(roiNoFee.verifiedSavings, '300.00');

    // Record platform fee -> ROI calculates accurately
    await valueLedger.recordEvent(ownerA, {
      eventKind: 'PLATFORM_FEE_COST',
      category: 'PLATFORM_FEE',
      sourceKind: 'MANUAL_EVIDENCE',
      sourceId: randomUUID(),
      currency: 'TRY',
      impactAmount: '100.00',
      confidence: 'VERIFIED',
      methodologyVersion: 'vl-1.0',
      baselineSource: { invoice: 'FEE-2026-12' },
      period: '2026-12',
      occurredOn: '2026-12-20',
    });
    const roiWithFee = await valueLedger.monthlyRoi(ownerA, { period: '2026-12', currency: 'TRY' });
    assert.equal(roiWithFee.roiStatus, 'CALCULATED');
    assert.equal(roiWithFee.verifiedNetBenefit, '200.00');
    assert.equal(roiWithFee.verifiedRoiPct, '200.00');
  });

  it('paginates 250+ shipper shipments accurately with zero silent take-limit truncation', async () => {
    const ownerB = makeReq(orgBId, ownerBId, 'OWNER');
    const freights = Array.from({ length: 260 }, (_, idx) => ({
      id: randomUUID(),
      organizationId: orgBId,
      originCity: 'Hamburg',
      originCountry: 'DE',
      destinationCity: 'Munich',
      destinationCountry: 'DE',
      cargo: `Bulk-${idx}`,
      pickupDate: new Date('2026-12-15'),
      weightKg: 1000,
      rateAmount: '100.00',
      currency: 'EUR',
      status: 'ACTIVE' as const,
    }));
    await prisma.freightListing.createMany({ data: freights });

    const overview = await shipper.overview(ownerB, { from: '2026-12-01', to: '2026-12-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(overview.shipmentCount, 260);
    assert.equal(overview.totalSpending, '26000.00');

    let seen = 0;
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await shipper.listShipments(ownerB, {
        from: '2026-12-01', to: '2026-12-31', currency: 'EUR', taxBasis: 'NET', cursor, limit: 100,
      });
      seen += page.items.length;
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor && pages < 10);
    assert.equal(seen, 260);
    assert.equal(pages, 3);
  });
});
