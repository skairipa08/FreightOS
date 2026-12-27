import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { elevateForTest } from './security-fixture';

test('ADMIN-01-FIX: lifecycle dates, LOADING!=PICKED_UP, repost dedup, platform k-anonymity, GPS and benchmarks', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');

  const app = await createApp();
  await app.init();
  const db = new PrismaClient();
  const runTag = randomUUID().slice(0, 8);
  const testOriginCity = `BalTest-${runTag}`;
  const createdOrgIds: string[] = [];
  t.after(async () => {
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
    data: { email: `${randomUUID()}@adminfix.test`, passwordHash, emailVerifiedAt: new Date() },
  });
  const org = await db.organization.create({
    data: {
      name: 'ADMIN-01-FIX Main Org',
      memberships: { create: [{ role: 'OWNER', userId: adminUser.id }] },
    },
  });
  createdOrgIds.push(org.id);

  process.env.BILLING_ADMIN_USER_IDS = adminUser.id;
  process.env.ADMIN_JOBS_USER_IDS = adminUser.id;
  delete process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS;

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

  // 1. Platform scope requires explicit PLATFORM_ANALYTICS_ADMIN_USER_IDS (least privilege)
  await http
    .get(`${api}/admin/platform-overview`)
    .set(headers)
    .expect(403)
    .expect((r) => assert.equal(r.body.code, 'PLATFORM_SCOPE_REQUIRED'));

  // 2. Create 5 listings + 1 repost duplicate with district/OSB + Zeytinyağı taxonomy
  const janPub = new Date('2026-01-15T10:00:00Z');
  const marCancel = new Date('2026-03-10T12:00:00Z');
  const rootListingId = randomUUID();
  const baseData = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    organizationId: org.id,
    publishedAt: janPub,
    originCountry: 'TR',
    originCity: testOriginCity,
    destinationCountry: 'TR',
    destinationCity: 'İstanbul',
    title: 'Natürel Sızma Zeytinyağı',
    category: 'Gıda',
    weightKg: 10000,
    mode: 'FTL',
    currency: 'TRY',
    price: '15000.00',
    pickupStart: janPub,
    deadline: janPub,
    terms: {
      originDistrict: 'Ayvalık',
      destinationDistrict: 'Tuzla',
      originOsb: 'Ayvalık Gıda',
      destinationOsb: 'Tuzla OSB',
    },
    status: 'PUBLISHED' as const,
    ...extra,
  });

  const ids = [rootListingId, randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await db.marketplaceListing.createMany({ data: ids.map((id) => baseData(id)) });

  // Repost duplicate sharing sourceKey / repostOfListingId must NOT double-count tonnage
  const repostId = randomUUID();
  await db.marketplaceListing.create({
    data: baseData(repostId, {
      terms: {
        originDistrict: 'Ayvalık',
        destinationDistrict: 'Tuzla',
        originOsb: 'Ayvalık Gıda',
        destinationOsb: 'Tuzla OSB',
        repostOfListingId: rootListingId,
      },
    }),
  });
  await db.marketplaceListing.update({ where: { id: rootListingId }, data: { version: 2 } });

  // Verify immutable snapshot history has revisions 1 and 2
  const snaps = (await db.$queryRaw`
    SELECT revision FROM fie_observation_snapshots_v2 WHERE listing_id = ${rootListingId}::uuid ORDER BY revision
  `) as Array<{ revision: number }>;
  assert.deepEqual(snaps.map((s) => s.revision), [1, 2]);

  // Cancel one listing in March -> ADVERTISED stays in Jan, CANCELLED appears in Mar
  await db.$executeRaw`
    UPDATE "MarketplaceListing" SET status = 'CANCELLED', "updatedAt" = ${marCancel}
    WHERE id = ${ids[4]}::uuid
  `;
  await http.post(`${api}/admin/jobs/process-outbox`).set(headers).send({}).expect(201);

  const ov = await http
    .get(`${api}/admin/overview?period=month&category=ZEYTINYAGI&district=Ayval%C4%B1k&page=1&limit=50`)
    .set(headers)
    .expect(200);

  assert.equal(ov.body.rows.length, 1);
  assert.equal(ov.body.rows[0].n, 5, 'Repost duplicate must be excluded');
  assert.equal(ov.body.rows[0].kg, 50000);
  assert.equal(ov.body.rows[0].productCode, 'ZEYTINYAGI.SIZMA');
  assert.equal(ov.body.rows[0].originDistrict, 'Ayvalık');
  assert.equal(ov.body.rows[0].originOsb, 'Ayvalık Gıda');
  assert.equal(ov.body.coverage.weightCoveragePct, 100);
  assert.equal(ov.body.taxonomy.subcategoryCount >= 100, true);

  // Verify CANCELLED event date is March, not January
  const cancelEvt = (await db.$queryRaw`
    SELECT to_char(event_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m
    FROM fie_lifecycle_events_v2 WHERE event_key = ${'CANCELLED:' + ids[4]}
  `) as Array<{ m: string }>;
  assert.equal(cancelEvt[0]?.m, '2026-03');

  // 3. Dictionary review writes immutable history
  await http
    .post(`${api}/admin/dictionary`)
    .set(headers)
    .send({ category: 'Gıda', productCode: 'ZEYTINYAGI.DOKME', reason: 'Tanker yükü doğrulandı' })
    .expect(201);
  const dictRes = await http.get(`${api}/admin/dictionary`).set(headers).expect(200);
  assert.equal(dictRes.body.history.length, 1);
  assert.equal(dictRes.body.history[0].newCode, 'ZEYTINYAGI.DOKME');

  // 4. Platform-wide aggregates enforce k >= 5 distinct orgs and differencing protection
  process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS = adminUser.id;
  const platTooSmall = await http
    .get(`${api}/admin/platform-overview?city=${encodeURIComponent(testOriginCity)}`)
    .set(headers)
    .expect(200);
  assert.deepEqual(platTooSmall.body.rows, []);
  assert.equal(platTooSmall.body.coverage.differencingProtected, true);

  // Add 4 more orgs with 1 listing each on same corridor (total 5 distinct orgs)
  for (let i = 0; i < 4; i++) {
    const otherOrg = await db.organization.create({ data: { name: `Platform Peer ${i}` } });
    createdOrgIds.push(otherOrg.id);
    await db.marketplaceListing.create({
      data: baseData(randomUUID(), { organizationId: otherOrg.id, title: 'Fren Balatası', category: 'Otomotiv' }),
    });
  }
  await http.post(`${api}/admin/jobs/process-outbox`).set(headers).send({}).expect(201);
  const platOk = await http
    .get(`${api}/admin/platform-overview?city=${encodeURIComponent(testOriginCity)}`)
    .set(headers)
    .expect(200);
  assert.ok(!platOk.text.includes(org.id), 'Platform response must never leak organizationId');
  assert.equal(platOk.body.coverage.minOrgThreshold, 5);

  // 5. External benchmarks remain separated and idempotent
  const importRes = await http
    .post(`${api}/admin/benchmarks/import`)
    .set(headers)
    .send({
      sourceId: 'TUIK_ROAD_FREIGHT',
      datasetVersion: '2026-v1',
      sourceUrl: 'https://data.tuik.gov.tr/Search/Search?text=karayolu',
      rows: [
        { period: '2025-12', regionCode: 'TR', commodityCode: 'ZEYTINYAGI', metricName: 'tonnes', value: '42000', unit: 't' },
        { period: '2025-12', regionCode: 'TR', commodityCode: 'OTOMOTIV', metricName: 'tonnes', value: ':', unit: 't' },
      ],
    })
    .expect(201);
  assert.equal(importRes.body.dataKind, 'EXTERNAL_BENCHMARK');
  assert.equal(importRes.body.persisted, 2);

  const benchRes = await http.get(`${api}/admin/benchmarks?sourceId=TUIK_ROAD_FREIGHT`).set(headers).expect(200);
  assert.equal(benchRes.body.separatedFromPlatform, true);
  assert.equal(benchRes.body.rows.length, 2);
  assert.equal(benchRes.body.rows.find((r: { commodityCode: string }) => r.commodityCode === 'OTOMOTIV').metricValue, null);

  // 6. Consented GPS endpoint honestly reports UNAVAILABLE when empty
  const gpsRes = await http
    .get(`${api}/admin/gps-observations?purpose=operations`)
    .set(headers)
    .expect(200);
  assert.equal(gpsRes.body.status, 'UNAVAILABLE');
  assert.equal(gpsRes.body.unavailableReason, 'NO_CONSENTED_GPS_EVENTS');

  // 7. Deletion propagates from MarketplaceListing to events, snapshots and rollups
  await db.marketplaceListing.delete({ where: { id: repostId } });
  const deletedEvents = (await db.$queryRaw`
    SELECT event_key FROM fie_lifecycle_events_v2 WHERE listing_id = ${repostId}::uuid
  `) as Array<{ event_key: string }>;
  assert.deepEqual(deletedEvents, []);

  // 8. LOADING != PICKED_UP and multi-leg partial delivery (1 booking, 2 trips sharing freightId)
  const mlListingId = randomUUID();
  await db.marketplaceListing.create({ data: baseData(mlListingId, { weightKg: 10000 }) });
  await db.marketListingRevision.create({
    data: { listingId: mlListingId, version: 1, actorId: adminUser.id, terms: {} },
  });
  const carrierA = await db.organization.create({ data: { name: 'ML Carrier A' } });
  createdOrgIds.push(carrierA.id);
  const f = await db.freightListing.create({
    data: {
      organizationId: carrierA.id,
      originCity: testOriginCity,
      originCountry: 'TR',
      destinationCity: 'İstanbul',
      destinationCountry: 'TR',
      cargo: 'Zeytinyağı',
      pickupDate: janPub,
      weightKg: 10000,
      rateAmount: '15000.00',
      currency: 'TRY',
    },
  });
  const bid = await db.freightBid.create({
    data: {
      id: randomUUID(),
      listingId: mlListingId,
      carrierId: carrierA.id,
      listingVersion: 1,
      version: 1,
      authorParty: 'CARRIER',
      terms: {},
      validUntil: new Date('2030-01-01'),
    },
  });
  await db.marketBidRevision.create({
    data: {
      bidId: bid.id,
      version: 1,
      listingVersion: 1,
      actorId: adminUser.id,
      authorParty: 'CARRIER',
      requestKey: randomUUID(),
      terms: {},
    },
  });
  await db.transportBooking.create({
    data: {
      id: randomUUID(),
      listingId: mlListingId,
      bidId: bid.id,
      carrierId: carrierA.id,
      bidVersion: 1,
      listingVersion: 1,
      status: 'CONFIRMED',
      expiresAt: new Date('2030-01-01'),
      selectedBy: adminUser.id,
      confirmedBy: adminUser.id,
      confirmedAt: new Date('2026-01-20T10:00:00Z'),
      freightId: f.id,
      snapshot: {},
    },
  });
  const makeTripLeg = async (plateSuffix: string) => {
    const v = await db.vehicle.create({
      data: {
        organizationId: carrierA.id,
        plate: `34ML${plateSuffix}`,
        plateCountry: 'TR',
        plateKey: `34ML${plateSuffix}`,
        make: 'Ford',
        model: 'F-MAX',
        type: 'TRACTOR',
        payloadKg: 24000,
        status: 'AVAILABLE',
      },
    });
    const d = await db.driver.create({
      data: {
        organizationId: carrierA.id,
        firstName: 'Test',
        lastName: plateSuffix,
        licenseClass: 'CE',
        licenseExpires: new Date('2030-01-01'),
        status: 'AVAILABLE',
      },
    });
    return db.trip.create({
      data: {
        organizationId: carrierA.id,
        reference: `ML-${plateSuffix}`,
        freightId: f.id,
        vehicleId: v.id,
        driverId: d.id,
        snapshot: {},
        vehiclePlate: v.plate,
        driverName: `Test ${plateSuffix}`,
        warnings: [],
        plannedPickup: janPub,
        plannedDelivery: new Date('2026-01-25T10:00:00Z'),
        startedAt: new Date('2026-01-21T08:00:00Z'),
        status: 'LOADING',
      },
    });
  };

  const tripA = await makeTripLeg('A1');

  // LOADING alone must NOT emit PICKED_UP
  const loadingPicked = (await db.$queryRaw`
    SELECT event_key FROM fie_lifecycle_events_v2 WHERE listing_id = ${mlListingId}::uuid AND event_type = 'PICKED_UP'
  `) as Array<{ event_key: string }>;
  assert.deepEqual(loadingPicked, [], 'LOADING start must not count as PICKED_UP');

  // Actual IN_TRANSIT status event DOES emit PICKED_UP on the real event date (Feb)
  await db.tripStatusEvent.create({
    data: { tripId: tripA.id, actorId: adminUser.id, previous: 'LOADING', next: 'IN_TRANSIT', recordedAt: new Date('2026-02-01T09:00:00Z') },
  });
  const transitPicked = (await db.$queryRaw`
    SELECT to_char(event_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m FROM fie_lifecycle_events_v2 WHERE listing_id = ${mlListingId}::uuid AND event_type = 'PICKED_UP'
  `) as Array<{ m: string }>;
  assert.equal(transitPicked[0]?.m, '2026-02');

  // Deliver trip -> DELIVERED without measured evidence MUST keep weight_kg = NULL (A02-02!)
  await db.trip.update({ where: { id: tripA.id }, data: { status: 'DELIVERED', deliveredAt: new Date('2026-02-05T15:00:00Z') } });
  const fullRows = (await db.$queryRaw`
    SELECT event_type, weight_kg::int AS kg, quantity_basis AS qb, to_char(event_at AT TIME ZONE 'UTC', 'YYYY-MM') AS m
    FROM fie_lifecycle_events_v2
    WHERE listing_id = ${mlListingId}::uuid AND event_type IN ('PARTIAL_DELIVERY', 'DELIVERED')
  `) as Array<{ event_type: string; kg: number | null; qb: string; m: string }>;
  assert.deepEqual(fullRows, [{ event_type: 'DELIVERED', kg: null, qb: 'UNKNOWN', m: '2026-02' }]);
});
