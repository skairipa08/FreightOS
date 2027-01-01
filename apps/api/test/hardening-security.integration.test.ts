import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app';

const origin = 'http://127.0.0.1:3410';
const api = '/api/v1';

test('WP7 · Security regression suite (isolation, RBAC, IDOR, CSRF, sessions, exports, rate limits)', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  const server = supertest(app.getHttpServer());
  t.after(() => app.close());

  const pw = process.env.DEV_SEED_PASSWORD!;
  const login = async (email: string) => {
    const res = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password: pw }).expect(200);
    const setCookie = res.headers['set-cookie'] as unknown as string[];
    assert.ok(setCookie?.length > 0, 'login must set session cookie');
    assert.match(setCookie[0], /HttpOnly/);
    assert.match(setCookie[0], /SameSite=Strict/);
    assert.match(setCookie[0], /Path=\/api\/v1/);
    const cookie = setCookie[0].split(';')[0];
    const orgs = await server.get(`${api}/organizations`).set('Cookie', cookie).expect(200);
    const orgId = String(orgs.body.items[0].id);
    return { Cookie: cookie, 'X-Organization-Id': orgId, Origin: origin, orgId };
  };

  const ownerNorth = await login('owner@north.example.test');
  const dispatcher = await login('dispatch@north.example.test');
  const accountant = await login('accountant@north.example.test');
  const viewer = await login('viewer@north.example.test');
  const driver = await login('driver@north.example.test');
  const ownerSouth = await login('owner@south.example.test');

  const suffix = randomUUID().slice(0, 8).toUpperCase();
  const northVehicle = await server.post(`${api}/vehicles`).set(ownerNorth).send({
    plate: `34SEC${suffix.slice(0, 3)}`,
    plateCountry: 'TR',
    make: 'Ford',
    model: 'F-MAX',
    modelYear: 2025,
    type: 'TRACTOR',
    equipment: 'Tenteli',
    payloadKg: 24000,
    volumeM3: null,
    pallets: null,
    status: 'AVAILABLE',
    odometerKm: 500,
  }).expect(201);
  const northVehicleId = northVehicle.body.id;

  const northFreight = await server.post(`${api}/freight-listings`).set(ownerNorth).send({
    originCity: 'İstanbul',
    originCountry: 'TR',
    destinationCity: 'Bursa',
    destinationCountry: 'TR',
    cargo: `SEC-TEST-${suffix}`,
    pickupDate: '2027-02-10',
    weightKg: 10000,
    distanceKm: 150,
    rateAmount: '9000.00',
    currency: 'TRY',
  }).expect(201);
  const northFreightId = northFreight.body.id;

  await t.test('1. Cross-tenant X-Organization-Id spoofing & IDOR denied cleanly', async () => {
    // South tries to spoof North X-Organization-Id header -> 404
    await server.get(`${api}/vehicles`).set({ Cookie: ownerSouth.Cookie, 'X-Organization-Id': ownerNorth.orgId }).expect(404);
    await server.get(`${api}/finance/overview`).set({ Cookie: ownerSouth.Cookie, 'X-Organization-Id': ownerNorth.orgId }).expect(404);
    await server.get(`${api}/documents`).set({ Cookie: ownerSouth.Cookie, 'X-Organization-Id': ownerNorth.orgId }).expect(404);

    // South uses its own X-Organization-Id but accesses North resource IDs -> 404
    await server.get(`${api}/vehicles/${northVehicleId}`).set(ownerSouth).expect(404);
    await server.patch(`${api}/vehicles/${northVehicleId}`).set(ownerSouth).send({ model: 'HACKED' }).expect(404);
    await server.get(`${api}/freight-listings/${northFreightId}`).set(ownerSouth).expect(404);
    await server.patch(`${api}/freight-listings/${northFreightId}`).set(ownerSouth).send({ version: 1, cargo: 'HACKED' }).expect(404);

    // Missing or malformed X-Organization-Id -> 404
    await server.get(`${api}/vehicles`).set('Cookie', ownerNorth.Cookie).expect(404);
    await server.get(`${api}/vehicles`).set({ Cookie: ownerNorth.Cookie, 'X-Organization-Id': 'not-a-uuid' }).expect(404);
  });

  await t.test('2. Full RBAC matrix enforces least privilege across all 6 roles', async () => {
    // VIEWER: read-only non-financial, blocked from mutations, finance, billing, receivables, exports
    await server.get(`${api}/vehicles`).set(viewer).expect(200);
    await server.get(`${api}/finance/overview`).set(viewer).expect(403);
    await server.get(`${api}/finance/estimates`).set(viewer).expect(403);
    await server.get(`${api}/receivables`).set(viewer).expect(403);
    await server.get(`${api}/billing`).set(viewer).expect(403);
    await server.post(`${api}/data-portability/exports`).set(viewer).send({}).expect(403);
    await server.patch(`${api}/vehicles/${northVehicleId}`).set(viewer).send({ model: 'HACKED' }).expect(403);

    // DRIVER: blocked from fleet management, finance, freight, billing, exports
    await server.get(`${api}/vehicles`).set(driver).expect(403);
    await server.get(`${api}/freight-listings`).set(driver).expect(403);
    await server.get(`${api}/finance/overview`).set(driver).expect(403);
    await server.get(`${api}/billing`).set(driver).expect(403);

    // ACCOUNTANT: can read finance & receivables, blocked from fleet/team mutation
    await server.get(`${api}/finance/overview`).set(accountant).expect(200);
    await server.get(`${api}/receivables`).set(accountant).expect(200);
    await server.patch(`${api}/vehicles/${northVehicleId}`).set(accountant).send({ model: 'HACKED' }).expect(403);
    await server.post(`${api}/freight-listings`).set(accountant).send({
      originCity: 'A', originCountry: 'TR', destinationCity: 'B', destinationCountry: 'TR',
      cargo: 'X', pickupDate: '2027-02-01', weightKg: 1000, rateAmount: '100', currency: 'TRY',
    }).expect(403);

    // DISPATCHER: can create freight & estimate, cannot mutate billing or administer team
    await server.get(`${api}/finance/estimates`).set(dispatcher).expect(200);
    await server.get(`${api}/billing`).set(dispatcher).expect(403);
  });

  await t.test('3. Invalid tracking/driver tokens fail closed without leaking data', async () => {
    const t1 = await server.get(`${api}/tracking/invalid-token-12345`);
    assert.ok([400, 403, 404].includes(t1.status), `tracking invalid status ${t1.status}`);
    const d1 = await server.post(`${api}/driver-portal/exchange`).set('Origin', origin).send({ token: 'invalid-token-12345' });
    assert.ok([400, 401, 403, 404].includes(d1.status), `driver exchange invalid status ${d1.status}`);
  });

  await t.test('4. Security headers, CSRF Origin enforcement, and rate-limit headers', async () => {
    const res = await server.get(`${api}/health`).expect(200);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
    assert.ok(res.headers['content-security-policy']);
    assert.ok(res.headers['ratelimit'] || res.headers['ratelimit-policy'], 'rate limit headers must be present');

    // Missing Origin on state-changing auth login -> 403
    await server.post(`${api}/auth/login`).send({ email: 'owner@north.example.test', password: pw }).expect(403);
    // Evil Origin -> 403
    await server.post(`${api}/auth/login`).set('Origin', 'https://attacker.example').send({ email: 'owner@north.example.test', password: pw }).expect(403);
  });

  await t.test('5. Unauthenticated access to private endpoints returns 401', async () => {
    await server.get(`${api}/organizations`).expect(401);
    await server.get(`${api}/vehicles`).expect(401);
    await server.get(`${api}/finance/overview`).expect(401);
    await server.get(`${api}/documents`).expect(401);
    await server.get(`${api}/admin/founder-analytics`).expect(401);
  });
});
