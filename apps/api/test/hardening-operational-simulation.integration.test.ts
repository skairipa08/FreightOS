import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { Database } from '../src/database';
import { hashPassword } from '../src/auth';

const origin = 'http://127.0.0.1:3410';
const api = '/api/v1';

test('WP1 · 7-persona cross-module operational simulation (isolated freightos_test)', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  const pw = process.env.DEV_SEED_PASSWORD!;

  // Track synthetic solo org/user so integration.test.ts exact seeded user check remains clean
  const soloUserId = randomUUID();
  const soloOrgId = randomUUID();
  const soloEmail = `solo-${suffix.toLowerCase()}@hardening.example.test`;

  t.after(async () => {
    try {
      await db.auditLog.deleteMany({ where: { organizationId: soloOrgId } });
      await db.billingEntry.deleteMany({ where: { organizationId: soloOrgId } });
      await db.billingClaim.deleteMany({ where: { organizationId: soloOrgId } });
      await db.billingUsage.deleteMany({ where: { organizationId: soloOrgId } });
      await db.serviceMeterEvent.deleteMany({ where: { organizationId: soloOrgId } });
      await db.vehicleOdometerRecord.deleteMany({ where: { vehicle: { organizationId: soloOrgId } } });
      await db.vehicle.deleteMany({ where: { organizationId: soloOrgId } });
      await db.driver.deleteMany({ where: { organizationId: soloOrgId } });
      await db.session.deleteMany({ where: { userId: soloUserId } });
      await db.organizationMembership.deleteMany({ where: { organizationId: soloOrgId } });
      await db.organization.deleteMany({ where: { id: soloOrgId } });
      await db.user.deleteMany({ where: { id: soloUserId } });
    } finally {
      await app.close();
    }
  });

  const login = async (email: string, password = pw, preferredOrgId?: string) => {
    const res = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password }).expect(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const orgs = await server.get(`${api}/organizations`).set('Cookie', cookie).expect(200);
    const items = orgs.body.items as Array<{ id: string; name?: string }>;
    const orgId = String(
      (preferredOrgId ? items.find(o => o.id === preferredOrgId)?.id : undefined)
      ?? items.find(o => o.name === 'Kuzey Kurgusal Lojistik')?.id
      ?? items[0].id,
    );
    return { Cookie: cookie, 'X-Organization-Id': orgId, Origin: origin, orgId };
  };

  // 1) Solo carrier (single-truck owner-operator)
  await t.test('1. Solo carrier onboarding, single vehicle, driver & overview', async () => {
    const passwordHash = await hashPassword(pw);
    await db.user.create({
      data: { id: soloUserId, email: soloEmail, passwordHash, firstName: 'Solo', lastName: 'Tasima', emailVerifiedAt: new Date() },
    });
    await db.organization.create({
      data: { id: soloOrgId, name: `Solo Test ${suffix}`, currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
    });
    await db.organizationMembership.create({
      data: { userId: soloUserId, organizationId: soloOrgId, role: 'OWNER' },
    });

    const solo = await login(soloEmail);
    const truck = await server.post(`${api}/vehicles`).set(solo).send({
      plate: `34SL${suffix.slice(0, 4)}`,
      plateCountry: 'TR',
      make: 'Ford',
      model: 'F-MAX',
      modelYear: 2025,
      type: 'TRACTOR',
      equipment: 'Tenteli',
      payloadKg: 24000,
      volumeM3: 90,
      pallets: 33,
      status: 'AVAILABLE',
      odometerKm: 12000,
    }).expect(201);
    assert.ok(truck.body.id);

    const drv = await server.post(`${api}/drivers`).set(solo).send({
      firstName: 'Ali',
      lastName: 'Solo',
      workEmail: null,
      workPhone: null,
      licenseClass: 'CE',
      licenseExpires: '2030-01-01',
      status: 'AVAILABLE',
    }).expect(201);
    assert.ok(drv.body.id);

    const overview = await server.get(`${api}/trips/overview`).set(solo).expect(200);
    assert.equal(typeof overview.body, 'object');
  });

  const owner = await login('owner@north.example.test');
  const dispatcher = await login('dispatch@north.example.test', pw, owner.orgId);
  const accountant = await login('accountant@north.example.test', pw, owner.orgId);
  const viewer = await login('viewer@north.example.test', pw, owner.orgId);
  const driver = await login('driver@north.example.test', pw, owner.orgId);
  const shipper = await login('owner@south.example.test');

  let tractorId = '';
  let trailerId = '';
  let driverId = '';
  let freightId = '';
  let tripId = '';

  // 2) Fleet Owner + Dispatcher: vehicles, drivers, freight, trip lifecycle, routing
  await t.test('2-3. Fleet Owner & Dispatcher: vehicle/driver/freight/trip/routing/matching', async () => {
    const trk = await server.post(`${api}/vehicles`).set(owner).send({
      plate: `34OP${suffix.slice(0, 4)}`,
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
      odometerKm: 5000,
    }).expect(201);
    tractorId = trk.body.id;

    const trl = await server.post(`${api}/vehicles`).set(owner).send({
      plate: `34TR${suffix.slice(0, 4)}`,
      plateCountry: 'TR',
      make: 'Schmitz',
      model: 'S.CS',
      modelYear: 2024,
      type: 'TRAILER',
      equipment: 'Tenteli',
      payloadKg: 24000,
      volumeM3: 92,
      pallets: 33,
      status: 'AVAILABLE',
      odometerKm: null,
    });
    assert.equal(trl.status, 201, `trailer create failed: ${trl.status} ${JSON.stringify(trl.body)}`);
    trailerId = trl.body.id;

    const drv = await server.post(`${api}/drivers`).set(owner).send({
      firstName: 'Kemal',
      lastName: suffix,
      workEmail: null,
      workPhone: null,
      licenseClass: 'CE',
      licenseExpires: '2029-12-31',
      status: 'AVAILABLE',
    }).expect(201);
    driverId = drv.body.id;

    // Dispatcher creates freight, creates trip, advances to COMPLETED
    const fr = await server.post(`${api}/freight-listings`).set(dispatcher).send({
      originCity: 'İstanbul',
      originCountry: 'TR',
      destinationCity: 'Ankara',
      destinationCountry: 'TR',
      cargo: `WP1 Sanayi Paleti ${suffix}`,
      pickupDate: '2027-01-05',
      weightKg: 15000,
      distanceKm: 450,
      rateAmount: '25000.00',
      currency: 'TRY',
    }).expect(201);
    freightId = fr.body.id;

    const trip = await server.post(`${api}/trips`).set(dispatcher).send({
      freightId,
      vehicleId: tractorId,
      trailerId,
      driverId,
      plannedPickup: '2027-01-05T08:00:00.000Z',
      plannedDelivery: '2027-01-05T18:00:00.000Z',
      requiredEquipment: null,
      note: null,
      status: 'PLANNED',
    });
    assert.equal(trip.status, 201, `trip create failed: ${trip.status} ${JSON.stringify(trip.body)}`);
    tripId = trip.body.id;

    // Dispatcher checks matching context and billing read
    await server.get(`${api}/trips/context`).set(dispatcher).expect(200);
    await server.get(`${api}/vehicles`).set(dispatcher).expect(200);

    // Advance trip status through lifecycle to COMPLETED
    const cur = await server.get(`${api}/trips/${tripId}`).set(dispatcher).expect(200);
    const s1 = await server.patch(`${api}/trips/${tripId}/status`).set(dispatcher).send({
      version: cur.body.version,
      status: 'LOADING',
      km: 5000,
      reason: 'WP1 load',
    });
    assert.equal(s1.status, 200, `trip LOADING failed: ${s1.status} ${JSON.stringify(s1.body)}`);
    const s2 = await server.patch(`${api}/trips/${tripId}/status`).set(dispatcher).send({
      version: s1.body.version,
      status: 'IN_TRANSIT',
      reason: 'WP1 depart',
    });
    assert.equal(s2.status, 200, `trip IN_TRANSIT failed: ${s2.status} ${JSON.stringify(s2.body)}`);
    const s3 = await server.patch(`${api}/trips/${tripId}/status`).set(dispatcher).send({
      version: s2.body.version,
      status: 'DELIVERED',
      km: 5450,
      reason: 'WP1 deliver',
    });
    assert.equal(s3.status, 200, `trip DELIVERED failed: ${s3.status} ${JSON.stringify(s3.body)}`);
    const s4 = await server.patch(`${api}/trips/${tripId}/status`).set(dispatcher).send({
      version: s3.body.version,
      status: 'COMPLETED',
      reason: 'WP1 complete',
    });
    assert.equal(s4.status, 200, `trip COMPLETED failed: ${s4.status} ${JSON.stringify(s4.body)}`);
  });

  // 4) Shipper workspace boundary
  await t.test('4. Shipper cannot read carrier North freight/trips/vehicles', async () => {
    await server.get(`${api}/trips/${tripId}`).set(shipper).expect(404);
    await server.get(`${api}/freight-listings/${freightId}`).set(shipper).expect(404);
    await server.get(`${api}/vehicles/${tractorId}`).set(shipper).expect(404);
    await server.get(`${api}/finance/overview`).set(shipper).expect(200); // own shipper org only
  });

  // 5) Driver persona strict scoping
  await t.test('5. Driver persona scoped to assigned tasks and blocked from fleet/finance management', async () => {
    await server.get(`${api}/vehicles`).set(driver).expect(403);
    await server.get(`${api}/finance/overview`).set(driver).expect(403);
    await server.get(`${api}/trips/${tripId}`).set(driver).expect(403);
    await server.get(`${api}/driver-portal/trips/${tripId}/links`).set(driver).expect(403);
    await server.get(`${api}/driver-portal/trips/${tripId}/links`).set(owner).expect(200);
  });

  // 6) Finance (OWNER/ACCOUNTANT) vs VIEWER boundary
  await t.test('6. Finance lifecycle: estimate, ledger cost/revenue, receivables, ACCOUNTANT read-only, VIEWER blocked', async () => {
    // VIEWER cannot access private finance
    await server.get(`${api}/finance/overview`).set(viewer).expect(403);
    await server.get(`${api}/receivables`).set(viewer).expect(403);

    // ACCOUNTANT can read finance & receivables, cannot mutate fleet or write costs
    await server.get(`${api}/finance/overview`).set(accountant).expect(200);
    await server.get(`${api}/receivables`).set(accountant).expect(200);
    await server.get(`${api}/receivables/aging`).set(accountant).expect(200);
    await server.post(`${api}/vehicles`).set(accountant).send({ plate: '34ACC1' }).expect(403);

    // OWNER posts actual cost & revenue on COMPLETED trip
    const costId = randomUUID();
    await server.post(`${api}/finance/trips/${tripId}/costs`).set(owner).send({
      id: costId,
      category: 'FUEL',
      currency: 'TRY',
      quantity: '150',
      unitPrice: '45.00',
      unit: 'L',
      description: `WP1 Motorin ${suffix}`,
      transactionOn: '2027-01-05',
      tax: '1350.00',
      origin: 'FUEL_RECEIPT',
      taxBasis: 'NET',
      basis: 'MEASURED',
      externalRef: `FR-${suffix}`,
      source: { label: 'OPET Fisi', evidence: 'A' },
      classification: 'ECONOMIC',
    }).expect(201);

    const revId = randomUUID();
    await server.post(`${api}/finance/trips/${tripId}/revenue`).set(owner).send({
      id: revId,
      category: 'FREIGHT',
      currency: 'TRY',
      quantity: '1',
      unitPrice: '25000.00',
      unit: 'trip',
      description: `WP1 Navlun ${suffix}`,
      transactionOn: '2027-01-05',
      tax: '5000.00',
      origin: 'INVOICE',
      taxBasis: 'NET',
      basis: 'MEASURED',
      externalRef: `INV-${suffix}`,
      collection: 'UNPAID',
      source: { label: 'Navlun Faturasi', evidence: 'A' },
      classification: 'ECONOMIC',
    }).expect(201);

    const costs = await server.get(`${api}/finance/trips/${tripId}/costs`).set(accountant).expect(200);
    assert.equal(costs.body.length, 1);
    const rev = await server.get(`${api}/finance/trips/${tripId}/revenue`).set(accountant).expect(200);
    assert.equal(rev.body.length, 1);

    // Create receivable and record partial payment
    const rec = await server.post(`${api}/receivables`).set(owner).send({
      tripId,
      customerName: `WP1 Musteri ${suffix}`,
      invoiceRef: `REC-${suffix}`,
      amount: '30000.00',
      currency: 'TRY',
      issuedOn: '2027-01-05',
      dueOn: '2027-02-05',
    }).expect(201);
    assert.ok(rec.body.id);
    const aging = await server.get(`${api}/receivables/aging`).set(accountant).expect(200);
    assert.ok(Array.isArray(aging.body));

    // Documents & billing access
    await server.get(`${api}/documents`).set(owner).expect(200);
    await server.get(`${api}/billing`).set(owner).expect(200);
    await server.get(`${api}/billing`).set(viewer).expect(403);
  });

  // 7) Administrator console fail-closed protection
  await t.test('7. Non-admin users are denied /admin endpoints fail-closed', async () => {
    for (const actor of [owner, dispatcher, accountant, viewer, driver, shipper]) {
      const r1 = await server.get(`${api}/admin/founder-analytics`).set(actor);
      assert.ok([401, 403, 404].includes(r1.status), `founder-analytics status ${r1.status}`);
      const r2 = await server.get(`${api}/billing/admin`).set(actor);
      assert.ok([401, 403, 404].includes(r2.status), `billing/admin status ${r2.status}`);
    }
  });
});
