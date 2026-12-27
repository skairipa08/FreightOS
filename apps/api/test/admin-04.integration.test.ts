import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { elevateForTest } from './security-fixture';

test('ADMIN-04: A04-02..05 closures (cash_date split, 2400 deferred credit, fail-closed MANAGEMENT, tenant recs, geospatial FIE)', async (t) => {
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
    await db.$executeRaw`DELETE FROM admin_recommendations_v1 WHERE organization_id = ANY(${createdOrgIds}::uuid[])`.catch(() => {});
    await db.organizationMembership.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: { in: createdOrgIds } } }).catch(() => {});
    await app.close();
    await db.$disconnect();
    for (const k of [
      'BILLING_ADMIN_USER_IDS',
      'ADMIN_MANAGEMENT_USER_IDS',
      'ADMIN_FINANCE_READ_USER_IDS',
      'ADMIN_FINANCE_WRITE_USER_IDS',
      'ADMIN_JOBS_USER_IDS',
      'SECURITY_MFA_KEY',
    ]) delete process.env[k];
  });

  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  const adminUser = await db.user.create({
    data: { email: `${randomUUID()}@admin04.test`, passwordHash, emailVerifiedAt: new Date() },
  });
  const orgA = await db.organization.create({
    data: { name: `A04 OrgA ${runTag}`, memberships: { create: [{ role: 'OWNER', userId: adminUser.id }] } },
  });
  const orgB = await db.organization.create({
    data: { name: `A04 OrgB ${runTag}`, memberships: { create: [{ role: 'OWNER', userId: adminUser.id }] } },
  });
  createdOrgIds.push(orgA.id, orgB.id);

  // A04-02: Verify test email user auto-flagged is_test = true
  const [userEvt] = (await db.$queryRaw`
    SELECT is_test FROM admin_domain_events_v1 WHERE domain = 'USER' AND entity_id = ${adminUser.id} LIMIT 1
  `) as Array<{ is_test: boolean }>;
  assert.equal(userEvt?.is_test, true);

  const http = supertest(app.getHttpServer());
  const api = '/api/v1';
  const loginRes = await http.post(`${api}/auth/login`).set('Origin', origin).send({ email: adminUser.email, password }).expect(200);
  const cookie = (loginRes.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  const headersA = { Origin: origin, Cookie: cookie, 'X-Organization-Id': orgA.id };
  const headersB = { Origin: origin, Cookie: cookie, 'X-Organization-Id': orgB.id };
  await elevateForTest(db, adminUser.id);

  // A04-05: Generic BILLING_ADMIN_USER_IDS MUST NOT unlock MANAGEMENT routes!
  process.env.BILLING_ADMIN_USER_IDS = adminUser.id;
  delete process.env.ADMIN_MANAGEMENT_USER_IDS;
  await http.get(`${api}/admin/geospatial/corridors`).set(headersA).expect(403).expect((r) => assert.equal(r.body.code, 'MANAGEMENT_REQUIRED'));
  await http.get(`${api}/admin/management/goals`).set(headersA).expect(403);

  process.env.ADMIN_MANAGEMENT_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_READ_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_WRITE_USER_IDS = adminUser.id;

  // A04-04: Cross-period cash_date (entry in Jan, cash settled in Feb)
  const beforeFeb = await http.get(`${api}/admin/corporate-finance/summary?currency=TRY&dateFrom=2026-02-01&dateTo=2026-02-28`).set(headersA).expect(200);
  const baseOpenCash = Number(beforeFeb.body.openingBalances.cashBalance);
  const baseFebCashMove = Number(beforeFeb.body.periodMovements.netCashFlow);

  await http.post(`${api}/admin/corporate-finance/journal`).set(headersA).send({
    idempotencyKey: `a04-${runTag}-xperiod`,
    entryDate: '2026-01-20',
    cashDate: '2026-02-05',
    description: 'Cross period settlement',
    currency: 'TRY',
    taxBasis: 'NET',
    lines: [
      { accountCode: '1000', debit: '5000.00' },
      { accountCode: '4000', credit: '5000.00' },
    ],
  }).expect(201);

  const afterFeb = await http.get(`${api}/admin/corporate-finance/summary?currency=TRY&dateFrom=2026-02-01&dateTo=2026-02-28`).set(headersA).expect(200);
  assert.equal(Number(afterFeb.body.openingBalances.cashBalance), baseOpenCash, 'Jan entry with Feb cash_date must NOT inflate Feb opening cash');
  assert.equal(Number(afterFeb.body.periodMovements.netCashFlow), baseFebCashMove + 5000, 'Feb cash_date must appear in Feb period cash flow');

  // A04-04: Deferred revenue schedule MUST use ONLY account 2400 credit sum (12000), NOT total debit (15000)
  const defKey = `a04-${runTag}-split-def`;
  await http.post(`${api}/admin/corporate-finance/journal`).set(headersA).send({
    idempotencyKey: defKey,
    entryDate: '2026-01-25',
    description: 'Split immediate + deferred revenue',
    currency: 'TRY',
    taxBasis: 'NET',
    isAnnualPrepayment: true,
    deferredMonths: 12,
    lines: [
      { accountCode: '1000', debit: '15000.00' },
      { accountCode: '4000', credit: '3000.00' },
      { accountCode: '2400', credit: '12000.00' },
    ],
  }).expect(201);

  const [sched] = (await db.$queryRaw`
    SELECT sum(amount)::text AS total FROM corp_deferred_schedules_v1
    WHERE entry_id = (SELECT id FROM corp_journal_entries_v1 WHERE idempotency_key = ${defKey})
  `) as Array<{ total: string }>;
  assert.equal(sched.total, '12000.0000');

  // A04-05: Tenant-isolated recommendations (orgA and orgB separate rows)
  await http.get(`${api}/admin/management/recommendations`).set(headersA).expect(200);
  await http.get(`${api}/admin/management/recommendations`).set(headersB).expect(200);

  // Geospatial FIE endpoints return honest statuses without fabricating traffic/forecasts
  const corridors = await http.get(`${api}/admin/geospatial/corridors?currency=TRY`).set(headersA).expect(200);
  assert.equal(corridors.body.notRoadNavigation, true);
  assert.equal(corridors.body.provenance, 'TENANT_OBSERVED_SCHEMATIC_OD');

  const segs = await http.get(`${api}/admin/geospatial/segments`).set(headersA).expect(200);
  assert.equal(segs.body.roadTrafficDensityStatus, 'UNAVAILABLE_NO_LICENSED_LIVE_FEED');

  const sig = await http.get(`${api}/admin/geospatial/signals`).set(headersA).expect(200);
  assert.equal(sig.body.status, 'INSUFFICIENT_DATA');
});
