import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { elevateForTest } from './security-fixture';

test('ADMIN-02: A02-01..05 closures, outbox worker, corporate ledger, privacy per metric, domain events and data quality', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');

  const app = await createApp();
  await app.init();
  const db = new PrismaClient();
  const runTag = randomUUID().slice(0, 8);
  const city = `A02City-${runTag}`;
  const createdOrgIds: string[] = [];

  t.after(async () => {
    await db.$executeRaw`DELETE FROM corp_journal_lines_v1 WHERE entry_id IN (SELECT id FROM corp_journal_entries_v1 WHERE idempotency_key LIKE ${'a02-' + runTag + '%'})`.catch(() => {});
    await db.$executeRaw`DELETE FROM corp_journal_entries_v1 WHERE idempotency_key LIKE ${'a02-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_domain_events_v1 WHERE idempotency_key LIKE ${'a02-' + runTag + '%'}`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_cost_allocations_v1 WHERE idempotency_key LIKE ${'a02-' + runTag + '%'}`.catch(() => {});
    await db.transportBooking.deleteMany({ where: { carrierId: { in: createdOrgIds } } }).catch(() => {});
    await db.tripStatusEvent.deleteMany({ where: { trip: { organizationId: { in: createdOrgIds } } } }).catch(() => {});
    await db.trip.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.freightBid.deleteMany({ where: { carrierId: { in: createdOrgIds } } }).catch(() => {});
    await db.marketplaceListing.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.freightListing.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.vehicle.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.driver.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.organizationMembership.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: { in: createdOrgIds } } }).catch(() => {});
    await app.close();
    await db.$disconnect();
    delete process.env.BILLING_ADMIN_USER_IDS;
    delete process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS;
    delete process.env.SECURITY_MFA_KEY;
  });

  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  const adminUser = await db.user.create({
    data: { email: `${randomUUID()}@admin02.test`, passwordHash, emailVerifiedAt: new Date() },
  });
  const org = await db.organization.create({
    data: {
      name: `ADMIN-02 Org ${runTag}`,
      memberships: { create: [{ role: 'OWNER', userId: adminUser.id }] },
    },
  });
  createdOrgIds.push(org.id);
  process.env.BILLING_ADMIN_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_READ_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_WRITE_USER_IDS = adminUser.id;
  process.env.ADMIN_DOMAIN_EVENTS_USER_IDS = adminUser.id;
  process.env.ADMIN_JOBS_USER_IDS = adminUser.id;
  process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS = adminUser.id;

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

  // --- A02-01: Immutable ADVERTISED history + REVISED event on mutation ---
  const l1 = randomUUID();
  const pubDate = new Date('2026-01-10T09:00:00Z');
  await db.marketplaceListing.create({
    data: {
      id: l1,
      organizationId: org.id,
      publishedAt: pubDate,
      originCountry: 'TR',
      originCity: city,
      destinationCountry: 'TR',
      destinationCity: 'İstanbul',
      title: 'Natürel Sızma Zeytinyağı',
      category: 'Gıda',
      weightKg: 10000,
      mode: 'FTL',
      currency: 'TRY',
      price: '12000.00',
      pickupStart: pubDate,
      deadline: pubDate,
      terms: {},
      status: 'PUBLISHED',
    },
  });

  // Mutate weight & price after publish -> ADVERTISED MUST remain immutable at 10000 / 12000
  await db.marketplaceListing.update({
    where: { id: l1 },
    data: { weightKg: 18000, price: '22000.00', version: 2 },
  });

  const histEvts = (await db.$queryRaw`
    SELECT event_type, declared_weight_kg::int AS kg, quote_price::text AS price
    FROM fie_lifecycle_events_v2
    WHERE listing_id = ${l1}::uuid
    ORDER BY event_type ASC
  `) as Array<{ event_type: string; kg: number; price: string }>;
  const adv = histEvts.find((e) => e.event_type === 'ADVERTISED');
  const rev = histEvts.find((e) => e.event_type === 'REVISED');
  assert.equal(adv?.kg, 10000, 'ADVERTISED weight must stay immutable');
  assert.equal(adv?.price, '12000.00', 'ADVERTISED price must stay immutable');
  assert.equal(rev?.kg, 18000, 'REVISED must record new weight');

  // --- A02-02: Repost chain A -> B -> C resolves canonical A ---
  const l2 = randomUUID();
  const l3 = randomUUID();
  for (const [id, parent] of [[l2, l1], [l3, l2]] as const) {
    await db.marketplaceListing.create({
      data: {
        id,
        organizationId: org.id,
        publishedAt: pubDate,
        originCountry: 'TR',
        originCity: city,
        destinationCountry: 'TR',
        destinationCity: 'İstanbul',
        title: 'Natürel Sızma Zeytinyağı',
        category: 'Gıda',
        weightKg: 10000,
        mode: 'FTL',
        currency: 'TRY',
        price: '12000.00',
        pickupStart: pubDate,
        deadline: pubDate,
        terms: { repostOfListingId: parent },
        status: 'PUBLISHED',
      },
    });
  }
  const [chainRow] = (await db.$queryRaw`
    SELECT canonical_listing_id::text AS canon, is_repost_duplicate AS dup
    FROM fie_lifecycle_events_v2 WHERE event_key = ${'ADVERTISED:' + l3}
  `) as Array<{ canon: string; dup: boolean }>;
  assert.equal(chainRow.canon, l1);
  assert.equal(chainRow.dup, true);

  // --- A02-04: GET overview MUST NOT classify pending events; outbox worker does ---
  await http.get(`${api}/admin/overview?period=day`).set(headers).expect(200);
  const [stillPending] = (await db.$queryRaw`
    SELECT classification_pending AS p FROM fie_lifecycle_events_v2 WHERE event_key = ${'ADVERTISED:' + l1}
  `) as Array<{ p: boolean }>;
  assert.equal(stillPending.p, true, 'GET must never run classification');

  const jobRes = await http.post(`${api}/admin/jobs/process-outbox`).set(headers).send({}).expect(201);
  assert.ok(jobRes.body.classified >= 1);
  assert.ok(jobRes.body.bucketsRefreshed >= 1);

  // Raw title_norm MUST be cleared after classification (A02-03 PII minimization)
  const [afterCls] = (await db.$queryRaw`
    SELECT classification_pending AS p, title_norm AS tn, product_code AS pc
    FROM fie_lifecycle_events_v2 WHERE event_key = ${'ADVERTISED:' + l1}
  `) as Array<{ p: boolean; tn: string; pc: string }>;
  assert.equal(afterCls.p, false);
  assert.equal(afterCls.tn, '', 'Raw title_norm must be erased after classification');
  assert.equal(afterCls.pc, 'ZEYTINYAGI.SIZMA');

  // --- A02-05: Inverted date range rejected with 400 ---
  await http
    .get(`${api}/admin/overview?dateFrom=2026-06-01&dateTo=2026-01-01`)
    .set(headers)
    .expect(400);

  // --- A02-03: Platform coarse grain & per-metric privacy ---
  await http
    .get(`${api}/admin/platform-overview?period=day`)
    .set(headers)
    .expect(400);
  await http
    .get(`${api}/admin/platform-overview?period=month&district=Ayvalik`)
    .set(headers)
    .expect(400);

  // 5 orgs advertise on same corridor, but only 2 orgs supply prices -> rate MUST be null!
  const pCity = `Priv-${runTag}`;
  for (let i = 0; i < 5; i++) {
    const pOrg = await db.organization.create({ data: { name: `PrivOrg ${i} ${runTag}` } });
    createdOrgIds.push(pOrg.id);
    await db.marketplaceListing.create({
      data: {
        id: randomUUID(),
        organizationId: pOrg.id,
        publishedAt: pubDate,
        originCountry: 'TR',
        originCity: pCity,
        destinationCountry: 'TR',
        destinationCity: 'Ankara',
        title: 'Fren Balatası',
        category: 'Otomotiv',
        weightKg: 8000,
        mode: 'FTL',
        currency: 'TRY',
        price: i < 2 ? '15000.00' : null,
        pickupStart: pubDate,
        deadline: pubDate,
        terms: {},
        status: 'PUBLISHED',
      },
    });
  }
  await http.post(`${api}/admin/jobs/process-outbox`).set(headers).send({}).expect(201);
  const privRes = await http
    .get(`${api}/admin/platform-overview?period=month&city=${encodeURIComponent(pCity)}`)
    .set(headers)
    .expect(200);
  assert.equal(privRes.body.rows.length, 1);
  assert.equal(privRes.body.rows[0].n, 5);
  assert.equal(privRes.body.rows[0].rate, null, 'rate must be suppressed when pr_orgs < 5 even if adv_orgs >= 5');
  assert.equal(privRes.body.coverage.suppressedCells, null);
  assert.equal(privRes.body.coverage.suppressedListings, null);

  // --- ADMIN-02: Corporate finance double-entry ledger, accrual vs cash, reconciliation ---
  await http
    .post(`${api}/admin/corporate-finance/journal`)
    .set(headers)
    .send({
      idempotencyKey: `a02-${runTag}-unbal`,
      entryDate: '2026-01-15',
      description: 'Unbalanced test',
      currency: 'TRY',
      taxBasis: 'NET',
      lines: [
        { accountCode: '5000', debit: '100.00' },
        { accountCode: '1000', credit: '90.00' },
      ],
    })
    .expect(400);

  const beforeSum = await http
    .get(`${api}/admin/corporate-finance/summary?currency=TRY`)
    .set(headers)
    .expect(200);
  const startDeferred = Number(beforeSum.body.accrual.deferredAnnualPrepayments);
  const startCash = Number(beforeSum.body.cashBasis.cashBalance);

  // Annual prepayment invoice (accrual deferred liability vs cash received)
  const jeRes = await http
    .post(`${api}/admin/corporate-finance/journal`)
    .set(headers)
    .send({
      idempotencyKey: `a02-${runTag}-prepay`,
      entryDate: '2026-01-15',
      cashDate: '2026-01-16',
      description: 'Yıllık peşin SaaS tahsilatı',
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
  assert.equal(jeRes.body.deduplicated, false);

  const dupRes = await http
    .post(`${api}/admin/corporate-finance/journal`)
    .set(headers)
    .send({
      idempotencyKey: `a02-${runTag}-prepay`,
      entryDate: '2026-01-15',
      description: 'Yıllık peşin SaaS tahsilatı',
      currency: 'TRY',
      taxBasis: 'NET',
      lines: [
        { accountCode: '1000', debit: '12000.00' },
        { accountCode: '2400', credit: '12000.00' },
      ],
    })
    .expect(201);
  assert.equal(dupRes.body.deduplicated, true);

  const finSum = await http
    .get(`${api}/admin/corporate-finance/summary?currency=TRY`)
    .set(headers)
    .expect(200);
  assert.equal(finSum.body.separatedFromTenantGmv, true);
  assert.equal(Number(finSum.body.accrual.deferredAnnualPrepayments), startDeferred + 12000);
  assert.equal(Number(finSum.body.cashBasis.cashBalance), startCash + 12000);

  // --- ADMIN-02: Caller CANNOT self-label isDemo on domain-events (A03-03 strict schema) ---
  await http
    .post(`${api}/admin/domain-events`)
    .set(headers)
    .send({
      idempotencyKey: `a02-${runTag}-pilot-demo`,
      domain: 'PILOT_OUTCOME',
      eventType: 'PILOT_SAVINGS_MEASURED',
      occurredAt: '2026-01-20T12:00:00Z',
      isDemo: true,
      currency: 'TRY',
      amountNumeric: '5000.00',
    })
    .expect(400);

  await http
    .post(`${api}/admin/domain-events`)
    .set(headers)
    .send({
      idempotencyKey: `a02-${runTag}-pilot-ok`,
      domain: 'PILOT_OUTCOME',
      eventType: 'PILOT_SAVINGS_MEASURED',
      occurredAt: '2026-01-20T12:00:00Z',
      provenance: 'MANUAL_WITH_EVIDENCE',
      currency: 'TRY',
      amountNumeric: '5000.00',
    })
    .expect(201);

  // Cost allocation enforces allocationRuleVersion for ALLOCATED
  await http
    .post(`${api}/admin/cost-allocations`)
    .set(headers)
    .send({
      idempotencyKey: `a02-${runTag}-alloc-bad`,
      periodMonth: '2026-01-01',
      targetLevel: 'ORGANIZATION',
      targetId: org.id,
      category: 'CLOUD',
      costBasis: 'ALLOCATED',
      currency: 'EUR',
      amountNumeric: '12.50',
    })
    .expect(400);

  // Data quality checks pass cleanly
  const dq = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dq.body.checks.unbalancedCorporateJournals, 0);
  assert.equal(dq.body.status, 'OK');
});
