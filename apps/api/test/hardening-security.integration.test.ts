import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NotFoundException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { PERMISSION } from '../src/authorization';
import { Database } from '../src/database';
import type { ApiRequest } from '../src/http';
import { istanbulPeriod } from '../src/istanbul-time';

const origin = 'http://127.0.0.1:3410';
const api = '/api/v1';

test('WP7 · Security regression suite (isolation, RBAC, IDOR, CSRF, sessions, exports, rate limits)', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());
  const cleanupOrgIds: string[] = [];
  const cleanupUserIds: string[] = [];
  t.after(async () => {
    try {
      if (cleanupOrgIds.length > 0) {
        await db.auditLog.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.billingUsage.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.serviceMeterEvent.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.document.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.trip.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.freightListing.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.driver.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.vehicle.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.organizationMembership.deleteMany({ where: { organizationId: { in: cleanupOrgIds } } });
        await db.organization.deleteMany({ where: { id: { in: cleanupOrgIds } } });
      }
      if (cleanupUserIds.length > 0) {
        await db.session.deleteMany({ where: { userId: { in: cleanupUserIds } } });
        await db.user.deleteMany({ where: { id: { in: cleanupUserIds } } });
      }
    } finally {
      await app.close();
    }
  });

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

  await t.test('6. F2: Concurrent membership revocation fails closed (404) with zero raw-SQL metrics on trips/overview & vehicles', async () => {
    const f2Suffix = randomUUID().slice(0, 8).toUpperCase();
    const userId = randomUUID();
    const orgId = randomUUID();
    const email = `f2-revoked-${f2Suffix.toLowerCase()}@hardening.example.test`;
    cleanupOrgIds.push(orgId);
    cleanupUserIds.push(userId);

    const passwordHash = await hashPassword(pw);
    await db.user.create({
      data: { id: userId, email, passwordHash, firstName: 'Revoke', lastName: 'Tester', emailVerifiedAt: new Date() },
    });
    await db.organization.create({
      data: { id: orgId, name: `F2 Revoke Org ${f2Suffix}`, currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
    });
    await db.organizationMembership.create({
      data: { userId, organizationId: orgId, role: 'OWNER' },
    });

    const vehicle = await db.vehicle.create({
      data: {
        organizationId: orgId,
        plate: `34F2${f2Suffix.slice(0, 4)}`,
        plateCountry: 'TR',
        plateKey: `34F2${f2Suffix.slice(0, 4)}`,
        make: 'Ford',
        model: 'F-MAX',
        type: 'TRACTOR',
        status: 'AVAILABLE',
        payloadKg: 24000,
      },
    });
    const driver = await db.driver.create({
      data: {
        organizationId: orgId,
        firstName: 'F2',
        lastName: 'Driver',
        licenseClass: 'CE',
        status: 'AVAILABLE',
      },
    });
    const freight = await db.freightListing.create({
      data: {
        organizationId: orgId,
        originCity: 'İstanbul',
        originCountry: 'TR',
        destinationCity: 'Ankara',
        destinationCountry: 'TR',
        cargo: `F2-CARGO-${f2Suffix}`,
        pickupDate: new Date('2027-03-01T00:00:00.000Z'),
        weightKg: 12000,
        distanceKm: 450,
        rateAmount: '18000.00',
        currency: 'TRY',
        status: 'ACTIVE',
      },
    });
    await db.trip.create({
      data: {
        organizationId: orgId,
        reference: `FR-F2-${f2Suffix}`,
        freightId: freight.id,
        vehicleId: vehicle.id,
        driverId: driver.id,
        vehiclePlate: vehicle.plate,
        driverName: 'F2 Driver',
        snapshot: {
          cargo: freight.cargo,
          originCity: freight.originCity,
          originCountry: freight.originCountry,
          destinationCity: freight.destinationCity,
          destinationCountry: freight.destinationCountry,
          weightKg: freight.weightKg,
          pickupDate: '2027-03-01',
          agreedFreight: { amount: '18000.00', currency: 'TRY', distanceKm: 450 },
        },
        warnings: [],
        plannedPickup: new Date(Date.now() + 86_400_000),
        plannedDelivery: new Date(Date.now() + 2 * 86_400_000),
        status: 'PLANNED',
      },
    });
    await db.document.create({
      data: {
        organizationId: orgId,
        category: 'DRIVER_LICENSE',
        title: `F2 License ${f2Suffix}`,
        status: 'ACTIVE',
        verificationStatus: 'UNVERIFIED',
        validUntil: new Date(Date.now() + 5 * 86_400_000),
        createdById: userId,
      },
    });

    const auth = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password: pw }).expect(200);
    const cookie = (auth.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const headers = { Cookie: cookie, 'X-Organization-Id': orgId, Origin: origin };

    // Baseline while membership is active: raw-SQL metrics must reflect seeded records
    const baseTrips = await server.get(`${api}/trips/overview`).set(headers).expect(200);
    assert.equal(baseTrips.body.totalVehicles, 1);
    assert.equal(baseTrips.body.plannedTrips, 1);
    assert.equal(baseTrips.body.actionSummary.expiringSoonDocuments, 1);

    const baseVehicles = await server.get(`${api}/vehicles`).set(headers).expect(200);
    assert.equal(baseVehicles.body.metrics.total, 1);
    assert.equal(baseVehicles.body.items.length, 1);

    // Simulate concurrent reads racing with PostgreSQL membership revocation
    const [rOverview1, rVehicles1, , rOverview2, rVehicles2] = await Promise.all([
      server.get(`${api}/trips/overview`).set(headers),
      server.get(`${api}/vehicles`).set(headers),
      db.organizationMembership.deleteMany({ where: { userId, organizationId: orgId } }),
      server.get(`${api}/trips/overview`).set(headers),
      server.get(`${api}/vehicles`).set(headers),
    ]);
    for (const res of [rOverview1, rOverview2]) {
      assert.ok([200, 404].includes(res.status), `Expected 200 or 404 from concurrent overview, got ${res.status}`);
      if (res.status === 404) {
        assert.equal(res.body.totalVehicles, undefined);
        assert.equal(res.body.plannedTrips, undefined);
        assert.equal(res.body.actionSummary, undefined);
      }
    }
    for (const res of [rVehicles1, rVehicles2]) {
      assert.ok([200, 404].includes(res.status), `Expected 200 or 404 from concurrent vehicles, got ${res.status}`);
      if (res.status === 404) {
        assert.equal(res.body.metrics, undefined);
        assert.equal(res.body.items, undefined);
      }
    }

    // Post-revocation: HTTP endpoints strictly fail closed with 404 and zero raw-SQL metrics
    const afterOverview = await server.get(`${api}/trips/overview`).set(headers).expect(404);
    assert.equal(afterOverview.body.code, 'NOT_FOUND');
    assert.equal(afterOverview.body.totalVehicles, undefined);
    assert.equal(afterOverview.body.actionSummary, undefined);

    const afterVehicles = await server.get(`${api}/vehicles`).set(headers).expect(404);
    assert.equal(afterVehicles.body.code, 'NOT_FOUND');
    assert.equal(afterVehicles.body.metrics, undefined);
    assert.equal(afterVehicles.body.items, undefined);

    // Post-guard race window: even if OrganizationGuard had already resolved scope before deletion,
    // TripController.overview & VehicleController.list raw-SQL + RepeatableRead checks fail closed with NotFoundException
    let tripController: { overview: (req: ApiRequest) => Promise<unknown> } | undefined;
    let vehicleController: { list: (req: ApiRequest, query: Record<string, unknown>) => Promise<unknown> } | undefined;
    for (const mod of app.get(ModulesContainer).values()) {
      for (const ctrl of mod.controllers.values()) {
        if (ctrl.name === 'TripController' && ctrl.instance) {
          tripController = ctrl.instance as unknown as typeof tripController;
        } else if (ctrl.name === 'VehicleController' && ctrl.instance) {
          vehicleController = ctrl.instance as unknown as typeof vehicleController;
        }
      }
    }
    assert.ok(tripController, 'TripController must be registered');
    assert.ok(vehicleController, 'VehicleController must be registered');

    const postGuardReq = {
      requestId: randomUUID(),
      method: 'GET',
      originalUrl: '/api/v1/trips/overview',
      path: '/trips/overview',
      headers: { 'x-organization-id': orgId },
      get: (name: string) => (name.toLowerCase() === 'x-organization-id' ? orgId : undefined),
      session: { id: randomUUID(), userId, email, expiresAt: new Date(Date.now() + 3_600_000) },
      scope: Object.freeze({ userId, organizationId: orgId, role: 'OWNER' as const }),
    } as unknown as ApiRequest;

    await assert.rejects(
      () => tripController!.overview(postGuardReq),
      err => err instanceof NotFoundException,
    );
    await assert.rejects(
      () => vehicleController!.list(postGuardReq, { page: 1, limit: 20, archived: 'false', sort: 'plate' }),
      err => err instanceof NotFoundException,
    );
  });

  await t.test('7. F9: OrganizationGuard metering idempotency (x-request-id), istanbulPeriod & zero writes on revoked membership', async () => {
    const f9Suffix = randomUUID().slice(0, 8).toUpperCase();
    const userId = randomUUID();
    const orgId = randomUUID();
    const email = `f9-meter-${f9Suffix.toLowerCase()}@hardening.example.test`;
    cleanupOrgIds.push(orgId);
    cleanupUserIds.push(userId);

    const passwordHash = await hashPassword(pw);
    await db.user.create({
      data: { id: userId, email, passwordHash, firstName: 'Meter', lastName: 'Tester', emailVerifiedAt: new Date() },
    });
    await db.organization.create({
      data: { id: orgId, name: `F9 Meter Org ${f9Suffix}`, currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
    });
    await db.organizationMembership.create({
      data: { userId, organizationId: orgId, role: 'OWNER' },
    });

    const auth = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password: pw }).expect(200);
    const cookie = (auth.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const headers = { Cookie: cookie, 'X-Organization-Id': orgId, Origin: origin };

    // 1) Real HTTP request records ServiceMeterEvent + BillingUsage using Europe/Istanbul period
    const httpRes = await server.get(`${api}/vehicles`).set(headers).expect(200);
    const httpReqId = String(httpRes.headers['x-request-id']);
    assert.ok(httpReqId.length > 0);
    const httpMeter = await db.serviceMeterEvent.findUnique({
      where: { idempotencyKey: `compute:${orgId}:${httpReqId}` },
    });
    assert.ok(httpMeter, 'HTTP request must record ServiceMeterEvent');
    assert.equal(httpMeter.period, istanbulPeriod(httpMeter.sourceDate));
    assert.equal(httpMeter.category, 'compute');
    assert.equal(httpMeter.unitLabel, 'api_request');
    assert.equal(httpMeter.basis, 'measured');
    assert.equal(httpMeter.source, 'api-guard');
    assert.equal(httpMeter.rateMinor, null);
    assert.equal(httpMeter.costMinor, null);
    assert.equal(httpMeter.currency, null);

    const usageAfterHttp = await db.billingUsage.findUnique({
      where: { organizationId_period: { organizationId: orgId, period: httpMeter.period } },
    });
    assert.equal(usageAfterHttp?.api, 1);

    // 2) Locate OrganizationGuard and verify repeated/concurrent invocations with same x-request-id
    //    do NOT duplicate ServiceMeterEvent rows (skipDuplicates: true)
    let orgGuard: CanActivate | undefined;
    for (const mod of app.get(ModulesContainer).values()) {
      for (const provider of mod.providers.values()) {
        if (provider.name === 'OrganizationGuard' && provider.instance) {
          orgGuard = provider.instance as CanActivate;
          break;
        }
      }
      if (orgGuard) break;
    }
    assert.ok(orgGuard, 'OrganizationGuard provider must be registered');

    const handler = function guardTestHandler() {};
    Reflect.defineMetadata(PERMISSION, 'read', handler);
    const makeCtx = (reqId: string): ExecutionContext => {
      const reqHeaders: Record<string, string> = {
        'x-organization-id': orgId,
        'x-request-id': reqId,
      };
      const req = {
        requestId: reqId,
        method: 'GET',
        originalUrl: '/api/v1/vehicles',
        path: '/vehicles',
        headers: reqHeaders,
        get: (name: string) => reqHeaders[name.toLowerCase()],
        session: { id: randomUUID(), userId, email, expiresAt: new Date(Date.now() + 3_600_000) },
      } as unknown as ApiRequest;
      return {
        switchToHttp: () => ({ getRequest: () => req }),
        getHandler: () => handler,
      } as unknown as ExecutionContext;
    };

    const sharedRequestId = randomUUID();
    const [ok1, ok2] = await Promise.all([
      orgGuard.canActivate(makeCtx(sharedRequestId)),
      orgGuard.canActivate(makeCtx(sharedRequestId)),
    ]);
    const ok3 = await orgGuard.canActivate(makeCtx(sharedRequestId));
    assert.equal(ok1, true);
    assert.equal(ok2, true);
    assert.equal(ok3, true);

    const dedupRows = await db.serviceMeterEvent.findMany({
      where: { organizationId: orgId, idempotencyKey: `compute:${orgId}:${sharedRequestId}` },
    });
    assert.equal(dedupRows.length, 1, 'Repeated calls with same x-request-id must produce exactly 1 ServiceMeterEvent');
    assert.equal(dedupRows[0]!.period, istanbulPeriod(dedupRows[0]!.sourceDate));

    // 3) Revoke membership -> OrganizationGuard & HTTP must fail closed with ZERO metering writes
    await db.organizationMembership.deleteMany({ where: { userId, organizationId: orgId } });
    const expectedPeriod = istanbulPeriod(new Date());
    const meterCountBefore = await db.serviceMeterEvent.count({ where: { organizationId: orgId } });
    const usageBefore = (await db.billingUsage.findUnique({
      where: { organizationId_period: { organizationId: orgId, period: expectedPeriod } },
    }))?.api ?? 0;

    const revokedReqId = randomUUID();
    await assert.rejects(
      () => Promise.resolve(orgGuard!.canActivate(makeCtx(revokedReqId))),
      err => err instanceof NotFoundException,
    );
    await server.get(`${api}/vehicles`).set(headers).expect(404);

    const meterCountAfter = await db.serviceMeterEvent.count({ where: { organizationId: orgId } });
    const usageAfter = (await db.billingUsage.findUnique({
      where: { organizationId_period: { organizationId: orgId, period: expectedPeriod } },
    }))?.api ?? 0;
    assert.equal(meterCountAfter, meterCountBefore, 'Revoked membership must write zero ServiceMeterEvent rows');
    assert.equal(usageAfter, usageBefore, 'Revoked membership must not increment BillingUsage');
  });
});
