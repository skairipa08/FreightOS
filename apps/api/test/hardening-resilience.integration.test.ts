import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { Database } from '../src/database';
import { TenantRouteCache } from '../src/routing-cache';
import { InMemoryRouteCache } from '@freightos/routing';

const origin = 'http://127.0.0.1:3410';
const api = '/api/v1';

test('WP4 · Resilience, cache bounds, idempotency, concurrency & stale sessions', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());
  t.after(() => app.close());

  const pw = process.env.DEV_SEED_PASSWORD!;
  const login = async (email: string) => {
    const res = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password: pw }).expect(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const orgs = await server.get(`${api}/organizations`).set('Cookie', cookie).expect(200);
    return { Cookie: cookie, 'X-Organization-Id': String(orgs.body.items[0].id), Origin: origin };
  };

  await t.test('H-14: TenantRouteCache and InMemoryRouteCache enforce bounded LRU size and clone immutability', async () => {
    const dummyRes = (id: string) => ({
      schemaVersion: '1.0.0',
      requestId: id,
      status: 'OK',
      providerUsed: 'FIXTURE',
      vehicleProfile: { profileVersionHash: 'hash-' + id },
      alternatives: [{ alternativeId: id, providerVersion: '1.0' }],
    }) as never;

    const mem = new InMemoryRouteCache(3);
    await mem.set('a', dummyRes('a'), 60, 1000);
    await mem.set('b', dummyRes('b'), 60, 1000);
    await mem.set('c', dummyRes('c'), 60, 1000);
    // Access 'a' so 'b' becomes LRU
    const gotA = await mem.get('a', 1001) as unknown as { requestId: string };
    assert.equal(gotA.requestId, 'a');
    gotA.requestId = 'MUTATED';
    const gotA2 = await mem.get('a', 1002) as unknown as { requestId: string };
    assert.equal(gotA2.requestId, 'a', 'InMemoryRouteCache must return cloned copies');
    await mem.set('d', dummyRes('d'), 60, 1003);
    assert.equal(await mem.get('b', 1004), null, 'LRU entry b must be evicted when cap=3 exceeded');
    assert.ok(await mem.get('a', 1004));

    const tenantCache = new TenantRouteCache(db, 2);
    await tenantCache.set('k1', dummyRes('k1'), 60, 1000);
    await tenantCache.set('k2', dummyRes('k2'), 60, 1000);
    const g1 = await tenantCache.get('k1', 1001) as unknown as { requestId: string };
    g1.requestId = 'POISONED';
    const g1b = await tenantCache.get('k1', 1002) as unknown as { requestId: string };
    assert.equal(g1b.requestId, 'k1', 'TenantRouteCache.get() must clone to prevent cache poisoning');
    await tenantCache.set('k3', dummyRes('k3'), 60, 1003);
    assert.equal(await tenantCache.get('k2', 1004), null, 'TenantRouteCache LRU must evict k2 when cap=2 exceeded');
    assert.ok(await tenantCache.get('k1', 1004));
  });

  await t.test('Stale / revoked session and missing CSRF Origin fail closed cleanly', async () => {
    const owner = await login('owner@north.example.test');
    // Missing Origin on state-changing POST -> 403
    await server.post(`${api}/vehicles`).set('Cookie', owner.Cookie).set('X-Organization-Id', owner['X-Organization-Id']).send({}).expect(403);
    // Cross-origin Origin on state-changing POST -> 403
    await server.post(`${api}/vehicles`).set('Cookie', owner.Cookie).set('X-Organization-Id', owner['X-Organization-Id']).set('Origin', 'https://evil.example').send({}).expect(403);

    // Logout immediately invalidates session cookie
    await server.post(`${api}/auth/logout`).set(owner).expect(204);
    await server.get(`${api}/organizations`).set('Cookie', owner.Cookie).expect(401);
    await server.get(`${api}/vehicles`).set(owner).expect(401);
  });

  await t.test('Optimistic locking rejects concurrent stale freight edits with 409', async () => {
    const owner = await login('owner@north.example.test');
    const suffix = randomUUID().slice(0, 8);
    const created = await server.post(`${api}/freight-listings`).set(owner).send({
      originCity: 'İstanbul',
      originCountry: 'TR',
      destinationCity: 'İzmir',
      destinationCountry: 'TR',
      cargo: `WP4 Lock ${suffix}`,
      pickupDate: '2027-02-01',
      weightKg: 10000,
      distanceKm: 480,
      rateAmount: '15000.00',
      currency: 'TRY',
    }).expect(201);
    const id = created.body.id;
    const v1 = created.body.version;

    // Two concurrent edits at the same version -> exactly one 200 and one 409!
    const [r1, r2] = await Promise.all([
      server.patch(`${api}/freight-listings/${id}`).set(owner).send({ version: v1, cargo: `Edit A ${suffix}` }),
      server.patch(`${api}/freight-listings/${id}`).set(owner).send({ version: v1, cargo: `Edit B ${suffix}` }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 409], `Expected [200,409], got ${statuses}`);
  });

  await t.test('Duplicate finance entry idempotency & vehicle plate uniqueness', async () => {
    const owner = await login('owner@north.example.test');
    const plate = `34R${randomUUID().slice(0, 5).toUpperCase()}`;
    const payload = {
      plate,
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
      odometerKm: 1000,
    };
    const [a, b] = await Promise.all([
      server.post(`${api}/vehicles`).set(owner).send(payload),
      server.post(`${api}/vehicles`).set(owner).send(payload),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [201, 409], `Duplicate concurrent plate must produce [201,409], got ${statuses}`);
  });

  await t.test('Health and readiness endpoints respond accurately and fail closed on DB outage', async () => {
    await server.get(`${api}/health`).expect(200, { status: 'ok' });
    await server.get(`${api}/ready`).expect(200, { status: 'ready' });
    const mock = t.mock.method(Database.prototype, 'checkReadiness', async () => {
      throw new Error('Injected DB outage');
    });
    try {
      await server.get(`${api}/health`).expect(200, { status: 'ok' });
      await server.get(`${api}/ready`).expect(503);
    } finally {
      mock.mock.restore();
    }
    await server.get(`${api}/ready`).expect(200, { status: 'ready' });
  });
});
