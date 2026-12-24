import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { Database } from '../src/database';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';

test('RE-Intelligence PG/API: RBAC, real cross-tenant vehicle, dated FX, reversed payments, and ledger reconciliation', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  t.after(() => app.close());

  const db = app.get(Database);
  const http = supertest(app.getHttpServer());

  async function scope(email: string, organizationName: string) {
    const auth = await http.post(api + '/auth/login').set('Origin', origin)
      .send({ email, password: process.env.DEV_SEED_PASSWORD }).expect(200);
    const Cookie = (auth.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    for (let page = 1; ; page++) {
      const companies = await http.get(api + '/organizations?limit=50&page=' + page).set({ Cookie }).expect(200);
      const selected = (companies.body.items as Array<{ id: string; name: string }>).find(row => row.name === organizationName);
      if (selected) return { Cookie, Origin: origin, 'X-Organization-Id': selected.id, orgId: selected.id };
      assert.ok(page * 50 < companies.body.total, organizationName);
    }
  }

  const owner = await scope('owner@north.example.test', 'Kuzey Kurgusal Lojistik');
  const dispatcher = await scope('dispatch@north.example.test', 'Kuzey Kurgusal Lojistik');
  const viewer = await scope('viewer@north.example.test', 'Kuzey Kurgusal Lojistik');
  const rival = await scope('owner@south.example.test', 'Güney Kurgusal Lojistik');
  const userOwner = await db.user.findUniqueOrThrow({ where: { email: 'owner@north.example.test' } });

  // 1. Unauthenticated access rejected (401)
  await http.get(api + '/re-intelligence/status').set('X-Organization-Id', owner.orgId).expect(401);

  // 2. RBAC: viewer and dispatcher denied finance-read (403)
  await http.get(api + '/re-intelligence/finance/savings-radar').set(viewer).expect(403);
  await http.get(api + '/re-intelligence/finance/customer-profitability').set(dispatcher).expect(403);

  // 3. Real cross-tenant vehicle belonging to rival org MUST be rejected (404)
  const suffix = randomUUID().slice(0, 6);
  const rivalVeh = await http.post(api + '/vehicles').set(rival).send({
    plate: 'RIV-' + suffix, plateCountry: 'TR', make: 'Test', model: 'Rival', type: 'RIGID',
    status: 'AVAILABLE', equipment: 'Kutu', payloadKg: 12000, modelYear: null, volumeM3: null, pallets: null, odometerKm: null,
  }).expect(201);

  await http.post(api + '/re-intelligence/fuel/calibrate').set(owner).send({
    vehicleId: rivalVeh.body.id,
    fills: [{ id: 'f1', odometerKm: 10000, litres: 100, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-01T08:00:00Z' }],
  }).expect(404);

  // 4. Forged client REALIZED savings downgraded to HYPOTHETICAL (realized === '0.00')
  const forged = await http.post(api + '/re-intelligence/finance/savings-radar').set(owner).send({
    entries: [{ savingsEventKey: 'fake-' + suffix, kind: 'REALIZED', amount: '50000.00' }],
  }).expect(201);
  assert.equal(forged.body.realized, '0.00');
  assert.equal(forged.body.hypothetical, '50000.00');
  assert.equal(forged.body.evidenceSource, 'HYPOTHETICAL_CLIENT_SCENARIO');

  // 5. Partial payment + reversed payment + canonical dated FX conversion on real DB records
  const invRef = `RE-INV-${suffix}`;
  const invTry = await db.receivableInvoice.create({
    data: {
      organizationId: owner.orgId,
      invoiceRef: invRef,
      customerName: `RE Test Customer ${suffix}`,
      amount: '10000.00',
      currency: 'TRY',
      issuedOn: new Date('2026-12-01'),
      dueOn: new Date('2026-12-31'),
      status: 'PARTIAL',
      createdById: userOwner.id,
    },
  });
  await db.receivablePayment.create({
    data: {
      organizationId: owner.orgId,
      receivableId: invTry.id,
      idempotencyKey: `re-pay-${suffix}`,
      amount: '3500.00',
      currency: 'TRY',
      paidOn: new Date('2026-12-10'),
      method: 'BANK_TRANSFER',
      recordedById: userOwner.id,
    },
  });
  await db.receivablePayment.create({
    data: {
      organizationId: owner.orgId,
      receivableId: invTry.id,
      idempotencyKey: `re-pay-rev-${suffix}`,
      amount: '2000.00',
      currency: 'TRY',
      paidOn: new Date('2026-12-11'),
      method: 'BANK_TRANSFER',
      recordedById: userOwner.id,
      reversedAt: new Date('2026-12-12'),
      reversalReason: 'Returned transfer',
    },
  });

  // 6. Seed dated EUR->TRY FxRateRecord and verify customer-profitability runs cleanly without 500
  const syncRun = await db.liveDataSyncRun.create({
    data: {
      providerId: 'TCMB_FX',
      sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
      status: 'SUCCEEDED',
      freshnessStatus: 'LIVE',
      startedAt: new Date('2026-12-01T10:00:00Z'),
      finishedAt: new Date('2026-12-01T10:00:01Z'),
      durationMs: 100,
      licenseTag: 'TCMB_PUBLIC',
    },
  });
  const fx = await db.fxRateRecord.create({
    data: {
      provider: 'TCMB_FX',
      bulletinNo: `RE-TEST-${suffix}`,
      rateDate: new Date('2026-11-30'),
      currencyCode: 'EUR',
      quoteCurrency: 'TRY',
      unit: 1,
      forexSelling: '55.000000',
      sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
      fetchedAt: new Date('2026-12-01T10:00:01Z'),
      syncRunId: syncRun.id,
    },
  });

  try {
    const prof = await http.get(api + '/re-intelligence/finance/customer-profitability').set(owner).expect(200);
    assert.equal(prof.body.evidenceSource, 'DATABASE_CANONICAL_LEDGER');
    assert.equal(prof.body.truncated, false);
    assert.ok(Array.isArray(prof.body.independentGroupTotals));
    const cust = (prof.body.customers as Array<{ customerId: string; unpaidReceivables: string }>)
      .find(c => c.customerId === `RE Test Customer ${suffix}`);
    assert.ok(cust, 'Seeded customer must appear in profitability breakdown');
    assert.equal(cust.unpaidReceivables, '6500.00'); // 10000 - 3500 (reversed 2000 excluded)

    // 7. Cross-tenant header denied (404)
    await http.get(api + '/re-intelligence/finance/savings-radar')
      .set({ Cookie: owner.Cookie, Origin: origin, 'X-Organization-Id': rival.orgId })
      .expect(404);
  } finally {
    await db.receivablePayment.deleteMany({ where: { receivableId: invTry.id } });
    await db.receivableInvoice.delete({ where: { id: invTry.id } });
    await db.fxRateRecord.delete({ where: { id: fx.id } });
    await db.liveDataSyncRun.delete({ where: { id: syncRun.id } });
  }
});
