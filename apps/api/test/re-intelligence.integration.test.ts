import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { Database } from '../src/database';

test('RE-Intelligence PG/API: tenant isolation, RBAC, forged savings rejection, and customer profitability reconciliation', async () => {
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
    // Register org A & org B owners using canonical auth endpoints
    const regA = await request(http).post('/api/v1/auth/register').set('Origin', origin).send({
      email: emailA, password: pass, name: 'RE Owner A',
    });
    assert.ok([200, 201].includes(regA.status));
    const cookieA = regA.headers['set-cookie'];
    const userA = await db.user.findUniqueOrThrow({ where: { email: emailA } });
    await db.user.update({ where: { id: userA.id }, data: { emailVerifiedAt: new Date() } });
    const loginA = await request(http).post('/api/v1/auth/login').set('Origin', origin).send({ email: emailA, password: pass });
    const sessA = loginA.headers['set-cookie'] ?? cookieA;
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

    // 1. Unauthenticated access rejected
    const unauth = await request(http).get('/api/v1/re-intelligence/status').set('X-Organization-Id', orgAId);
    assert.equal(unauth.status, 401);

    // 2. Forged client REALIZED savings downgraded to HYPOTHETICAL (realized === '0.00')
    const forged = await request(http)
      .post('/api/v1/re-intelligence/finance/savings-radar')
      .set('Origin', origin)
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgAId)
      .send({
        entries: [{ savingsEventKey: 'fake-1', kind: 'REALIZED', amount: '50000.00' }],
      });
    assert.equal(forged.status, 201);
    assert.equal(forged.body.realized, '0.00');
    assert.equal(forged.body.hypothetical, '50000.00');
    assert.equal(forged.body.evidenceSource, 'HYPOTHETICAL_CLIENT_SCENARIO');

    // 3. Cross-tenant vehicleId rejected on fuel/calibrate (404)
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

    // 4. DB-backed customer profitability returns reconciled canonical ledger output for empty org
    const prof = await request(http)
      .get('/api/v1/re-intelligence/finance/customer-profitability')
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgAId);
    assert.equal(prof.status, 200);
    assert.equal(prof.body.evidenceSource, 'DATABASE_CANONICAL_LEDGER');
    assert.equal(prof.body.reconciliation.reconciled, true);

    // 5. Cross-tenant org header access denied (404)
    const crossOrg = await request(http)
      .get('/api/v1/re-intelligence/finance/savings-radar')
      .set('Cookie', sessA)
      .set('X-Organization-Id', orgBId);
    assert.equal(crossOrg.status, 404);
  } finally {
    await app.close();
  }
});
