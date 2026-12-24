import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { Database } from '../src/database';

test('RE-Intelligence PG/API: tenant isolation, nonempty ledger, reversed entry, partial payment, mixed currency', async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const http = app.getHttpServer();

  const origin = 'http://localhost:3000';
  const emailA = `re-int-a-${randomUUID()}@example.invalid`;
  const emailB = `re-int-b-${randomUUID()}@example.invalid`;
  const pass = 'Str0ng!TestPass123';

  try {
    const regA = await request(http).post('/api/v1/auth/register').set('Origin', origin).send({
      email: emailA, password: pass, name: 'RE Owner A',
    });
    assert.ok([200, 201].includes(regA.status));
    const userA = await db.user.findUniqueOrThrow({ where: { email: emailA } });
    await db.user.update({ where: { id: userA.id }, data: { emailVerifiedAt: new Date() } });
    const loginA = await request(http).post('/api/v1/auth/login').set('Origin', origin).send({ email: emailA, password: pass });
    const sessA = loginA.headers['set-cookie'];
    const orgA = await request(http).post('/api/v1/organizations').set('Origin', origin).set('Cookie', sessA).send({
      name: `RE Org A ${randomUUID().slice(0, 6)}`, country: 'TR', currency: 'TRY',
    });
    assert.ok([200, 201].includes(orgA.status));
    const orgAId = orgA.body.id as string;

    const regB = await request(http).post('/api/v1/auth/register').set('Origin', origin).send({
      email: emailB, password: pass, name: 'RE Owner B',
    });
    assert.ok([200, 201].includes(regB.status));
    const userB = await db.user.findUniqueOrThrow({ where: { email: emailB } });
    await db.user.update({ where: { id: userB.id }, data: { emailVerifiedAt: new Date() } });
    const loginB = await request(http).post('/api/v1/auth/login').set('Origin', origin).send({ email: emailB, password: pass });
    const sessB = loginB.headers['set-cookie'];
    const orgB = await request(http).post('/api/v1/organizations').set('Origin', origin).set('Cookie', sessB).send({
      name: `RE Org B ${randomUUID().slice(0, 6)}`, country: 'TR', currency: 'TRY',
    });
    const orgBId = orgB.body.id as string;

    // 1. Unauthenticated rejected
    const unauth = await request(http).get('/api/v1/re-intelligence/status').set('X-Organization-Id', orgAId);
    assert.equal(unauth.status, 401);

    // 2. Savings Radar returns UNAVAILABLE (never misleading 0.00) when no saved baseline-vs-alt evidence exists
    const radar = await request(http)
      .get('/api/v1/re-intelligence/finance/savings-radar')
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgAId);
    assert.equal(radar.status, 200);
    assert.equal(radar.body.coverageStatus, 'UNAVAILABLE');
    assert.equal(radar.body.realized, null);

    // 3. Forged client REALIZED savings downgraded to HYPOTHETICAL
    const forged = await request(http)
      .post('/api/v1/re-intelligence/finance/savings-radar')
      .set('Origin', origin)
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgAId)
      .send({ entries: [{ savingsEventKey: 'fake-1', kind: 'REALIZED', amount: '50000.00' }] });
    assert.equal(forged.status, 201);
    assert.equal(forged.body.realized, '0.00');
    assert.equal(forged.body.hypothetical, '50000.00');

    // 4. Cross-tenant vehicleId rejected on fuel/calibrate (404)
    const crossVeh = await request(http)
      .post('/api/v1/re-intelligence/fuel/calibrate')
      .set('Origin', origin)
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgAId)
      .send({
        vehicleId: randomUUID(),
        fills: [{
          id: 'f1', odometerKm: 10000, litres: 100, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-01T08:00:00Z',
        }],
      });
    assert.equal(crossVeh.status, 404);

    // 5. Partial-payment ReceivableInvoice + mixed-currency invoice handled honestly (RE-AUD-41/47)
    const invTry = await db.receivableInvoice.create({
      data: {
        organizationId: orgAId,
        invoiceRef: `INV-TRY-${randomUUID().slice(0, 6)}`,
        customerName: 'Marmara Sanayi',
        amount: '10000.00',
        currency: 'TRY',
        issuedOn: new Date('2026-12-01'),
        dueOn: new Date('2026-12-31'),
        status: 'PARTIAL',
        createdById: userA.id,
      },
    });
    await db.receivablePayment.create({
      data: {
        organizationId: orgAId,
        receivableId: invTry.id,
        idempotencyKey: `pay-${randomUUID()}`,
        amount: '3500.00',
        currency: 'TRY',
        paidOn: new Date('2026-12-10'),
        method: 'BANK_TRANSFER',
        recordedById: userA.id,
      },
    });
    // Reversed payment MUST be excluded from paid total!
    await db.receivablePayment.create({
      data: {
        organizationId: orgAId,
        receivableId: invTry.id,
        idempotencyKey: `pay-rev-${randomUUID()}`,
        amount: '2000.00',
        currency: 'TRY',
        paidOn: new Date('2026-12-11'),
        method: 'BANK_TRANSFER',
        recordedById: userA.id,
        reversedAt: new Date('2026-12-12'),
        reversalReason: 'Returned transfer',
      },
    });
    await db.receivableInvoice.create({
      data: {
        organizationId: orgAId,
        invoiceRef: `INV-EUR-${randomUUID().slice(0, 6)}`,
        customerName: 'Euro Partner',
        amount: '500.00',
        currency: 'EUR',
        issuedOn: new Date('2026-12-01'),
        dueOn: new Date('2026-12-31'),
        status: 'OPEN',
        createdById: userA.id,
      },
    });

    const prof = await request(http)
      .get('/api/v1/re-intelligence/finance/customer-profitability')
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgAId);
    assert.equal(prof.status, 200);
    assert.equal(prof.body.coverageStatus, 'PARTIAL');
    assert.equal(prof.body.unconvertedInvoicesCount, 1);
    assert.deepEqual(prof.body.unconvertedCurrencies, ['EUR']);
    assert.equal(prof.body.totals.unpaidReceivables, '6500.00');
    assert.equal(prof.body.reconciliation.reconciled, false);

    // 6. Cross-tenant org header denied (404)
    const crossOrg = await request(http)
      .get('/api/v1/re-intelligence/finance/savings-radar')
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgBId);
    assert.equal(crossOrg.status, 404);
  } finally {
    await app.close();
  }
});
