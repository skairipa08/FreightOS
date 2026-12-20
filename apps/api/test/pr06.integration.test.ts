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

    // Cannot cancel invoice with active payments
    await assert.rejects(() => service.cancelReceivable(ownerA, inv.id, { reason: 'Hatalı fatura' }));

    // Deduplicated compliance alerts generation
    const gen1 = await service.generateComplianceAlerts(ownerA);
    assert.ok(gen1.generated >= 2); // expiring driver license + overdue invoice
    const gen2 = await service.generateComplianceAlerts(ownerA);
    assert.equal(gen2.generated, 0); // strictly deduplicated!
  });
});
