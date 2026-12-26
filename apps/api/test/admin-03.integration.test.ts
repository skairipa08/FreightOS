import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { elevateForTest } from './security-fixture';

test('ADMIN-03: A03-02..07 closures, scoped RBAC, period locks, deferred schedule, auto-capture and management CRUD', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');

  const app = await createApp();
  await app.init();
  const db = new PrismaClient();
  const runTag = randomUUID().slice(0, 8);
  const createdOrgIds: string[] = [];

  t.after(async () => {
    await db.$executeRaw`DELETE FROM corp_deferred_schedules_v1 WHERE entry_id IN (SELECT id FROM corp_journal_entries_v1 WHERE idempotency_key LIKE ${'a03-' + runTag + '%'})`.catch(() => {});
    await db.$executeRaw`DELETE FROM corp_journal_lines_v1 WHERE entry_id IN (SELECT id FROM corp_journal_entries_v1 WHERE idempotency_key LIKE ${'a03-' + runTag + '%'})`.catch(() => {});
    await db.$executeRaw`DELETE FROM corp_journal_entries_v1 WHERE idempotency_key LIKE ${'a03-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM corp_invoices_v1 WHERE idempotency_key LIKE ${'a03-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_scenarios_v1 WHERE name LIKE ${'A03-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_decisions_v1 WHERE title LIKE ${'A03-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_goals_v1 WHERE title LIKE ${'A03-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_feature_requests_v1 WHERE title LIKE ${'A03-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_scheduled_reports_v1 WHERE name LIKE ${'A03-' + runTag + '%'}`.catch(() => {});
    await db.organizationMembership.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: { in: createdOrgIds } } }).catch(() => {});
    await app.close();
    await db.$disconnect();
    for (const k of [
      'BILLING_ADMIN_USER_IDS',
      'ADMIN_FINANCE_READ_USER_IDS',
      'ADMIN_FINANCE_WRITE_USER_IDS',
      'ADMIN_FINANCE_APPROVE_USER_IDS',
      'ADMIN_DOMAIN_EVENTS_USER_IDS',
      'ADMIN_JOBS_USER_IDS',
      'PLATFORM_ANALYTICS_ADMIN_USER_IDS',
      'SECURITY_MFA_KEY',
    ]) delete process.env[k];
  });

  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  const adminUser = await db.user.create({
    data: { email: `${randomUUID()}@admin03.test`, passwordHash, emailVerifiedAt: new Date() },
  });
  const org = await db.organization.create({
    data: {
      name: `ADMIN-03 Org ${runTag}`,
      memberships: { create: [{ role: 'OWNER', userId: adminUser.id }] },
    },
  });
  createdOrgIds.push(org.id);

  // A03-04: Verify ordinary User/Org inserts auto-captured into admin_domain_events_v1!
  const [autoOrgEvt] = (await db.$queryRaw`
    SELECT provenance, event_type AS et FROM admin_domain_events_v1
    WHERE domain = 'ORGANIZATION' AND entity_id = ${org.id}
  `) as Array<{ provenance: string; et: string }>;
  assert.equal(autoOrgEvt?.provenance, 'LIVE_TRANSACTIONAL');
  assert.equal(autoOrgEvt?.et, 'ORG_CREATED');

  const http = supertest(app.getHttpServer());
  const api = '/api/v1';
  const loginRes = await http
    .post(`${api}/auth/login`)
    .set('Origin', origin)
    .send({ email: adminUser.email, password })
    .expect(200);
  const headers = {
    Origin: origin,
    Cookie: (loginRes.headers['set-cookie'] as unknown as string[])[0].split(';')[0],
    'X-Organization-Id': org.id,
  };
  await elevateForTest(db, adminUser.id);

  // A03-03: Generic BILLING_ADMIN_USER_IDS MUST NOT unlock finance/jobs/domain-events!
  process.env.BILLING_ADMIN_USER_IDS = adminUser.id;
  await http.get(`${api}/admin/corporate-finance/summary?currency=TRY`).set(headers).expect(403);
  await http.post(`${api}/admin/jobs/process-outbox`).set(headers).send({}).expect(403);
  await http
    .post(`${api}/admin/domain-events`)
    .set(headers)
    .send({ idempotencyKey: `a03-${runTag}-deny`, domain: 'EXPENSE', eventType: 'TEST', occurredAt: new Date().toISOString() })
    .expect(403);

  // Grant explicit least-privilege scopes (A04-05: MANAGEMENT is also explicit now!)
  process.env.ADMIN_MANAGEMENT_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_READ_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_WRITE_USER_IDS = adminUser.id;
  process.env.ADMIN_JOBS_USER_IDS = adminUser.id;
  process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS = adminUser.id;

  // A03-07: Free-text probing blocked on platform scope
  await http.get(`${api}/admin/platform-overview?period=month&q=Bursa`).set(headers).expect(400);

  const beforeFeb = await http
    .get(`${api}/admin/corporate-finance/summary?currency=TRY&dateFrom=2026-02-01&dateTo=2026-02-28`)
    .set(headers)
    .expect(200);
  const baseOpenCash = Number(beforeFeb.body.openingBalances.cashBalance);
  const baseFebMove = Number(beforeFeb.body.periodMovements.netCashFlow);

  // A03-02: Opening vs period vs closing balances + payload conflict 409 + 12-mo deferred schedule
  const jeKey = `a03-${runTag}-prepay`;
  await http
    .post(`${api}/admin/corporate-finance/journal`)
    .set(headers)
    .send({
      idempotencyKey: jeKey,
      entryDate: '2026-01-15',
      cashDate: '2026-01-15',
      description: 'Yıllık peşin',
      currency: 'TRY',
      taxBasis: 'NET',
      isAnnualPrepayment: true,
      deferredMonths: 12,
      lines: [
        { accountCode: '1000', debit: '12000.00' },
        { accountCode: '2400', credit: '12000.00' },
      ],
    })
    .expect(201);

  // Same key + DIFFERENT payload -> 409 IDEMPOTENCY_CONFLICT
  await http
    .post(`${api}/admin/corporate-finance/journal`)
    .set(headers)
    .send({
      idempotencyKey: jeKey,
      entryDate: '2026-01-15',
      description: 'Tampered payload',
      currency: 'TRY',
      taxBasis: 'NET',
      lines: [
        { accountCode: '1000', debit: '9999.00' },
        { accountCode: '2400', credit: '9999.00' },
      ],
    })
    .expect(409);

  // Deferred revenue schedule has 12 monthly rows summing to 12000
  const [sched] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt, sum(amount)::text AS total
    FROM corp_deferred_schedules_v1
    WHERE entry_id = (SELECT id FROM corp_journal_entries_v1 WHERE idempotency_key = ${jeKey})
  `) as Array<{ cnt: number; total: string }>;
  assert.equal(sched.cnt, 12);
  assert.equal(sched.total, '12000.0000');

  // Query Feb period -> Jan cash MUST appear in openingBalances (NOT periodMovements!)
  const feb = await http
    .get(`${api}/admin/corporate-finance/summary?currency=TRY&dateFrom=2026-02-01&dateTo=2026-02-28`)
    .set(headers)
    .expect(200);
  assert.equal(Number(feb.body.openingBalances.cashBalance), baseOpenCash + 12000);
  assert.equal(Number(feb.body.periodMovements.netCashFlow), baseFebMove);
  assert.equal(Number(feb.body.closingBalances.cashBalance), baseOpenCash + 12000 + baseFebMove);

  // Corporate invoice creation
  await http
    .post(`${api}/admin/corporate-finance/invoices`)
    .set(headers)
    .send({
      idempotencyKey: `a03-${runTag}-inv1`,
      direction: 'RECEIVABLE',
      invoiceNo: `F-${runTag}`,
      counterpartyName: 'Test Kurum',
      issueDate: '2026-02-10',
      dueDate: '2026-02-25',
      currency: 'TRY',
      netAmount: '1000.00',
      vatAmount: '200.00',
    })
    .expect(201);

  // Management workspaces CRUD
  const p360 = await http.get(`${api}/admin/management/profiles-360`).set(headers).expect(200);
  assert.equal(p360.body.uniqueUsers, 1);

  await http
    .post(`${api}/admin/management/goals`)
    .set(headers)
    .send({ title: `A03-${runTag}-Goal`, metricKey: 'ACTIVE_ORGS', periodMonth: '2026-02-01', targetValue: '50', unit: 'orgs' })
    .expect(201);

  await http
    .post(`${api}/admin/management/decisions`)
    .set(headers)
    .send({ title: `A03-${runTag}-Decision`, context: 'Pilot değerlendirme', rationale: 'Veri tazeliği önceliği' })
    .expect(201);

  await http.get(`${api}/admin/management/recommendations`).set(headers).expect(200);

  const sim = await http
    .post(`${api}/admin/management/scenarios`)
    .set(headers)
    .send({ name: `A03-${runTag}-Sim`, currency: 'TRY', activeOrgs: 20, monthlyArpa: 3000, monthlyFixedCost: 30000, variableCostPerOrg: 500, monthlyChurnPct: 4 })
    .expect(201);
  assert.equal(sim.body.results.mutatesActualFinances, false);
  assert.equal(sim.body.results.projectedMrr, '60000.00');

  const rep = await http
    .post(`${api}/admin/management/reports`)
    .set(headers)
    .send({ name: `A03-${runTag}-Rpt`, reportType: 'CEO_DAILY', cadence: 'DAILY', format: 'PDF' })
    .expect(201);
  assert.equal(rep.body.internalOnly, true);
  assert.equal(rep.body.externalSendingBlocked, true);
});
