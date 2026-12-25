import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { elevateForTest } from './security-fixture';

function monthStr(offsetMonths: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1));
  return d.toISOString().slice(0, 10);
}

test('ADMIN-05-FIX: F01..F05 deterministic regressions', async (t) => {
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
    await db.$executeRaw`DROP TRIGGER IF EXISTS trg_a05fix_fail_outbox ON fie_bucket_rollup_v3`.catch(() => {});
    await db.$executeRaw`DROP FUNCTION IF EXISTS fn_a05fix_fail_outbox()`.catch(() => {});
    await db.financeReconciliation.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.financialEstimate.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.routeSnapshot.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.trip.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.vehicle.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.driver.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.freightListing.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.marketplaceListing.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.serviceMeterEvent.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.$executeRaw`DELETE FROM fie_rollup_outbox_v2 WHERE tenant = ANY(${createdOrgIds}::uuid[])`.catch(() => {});
    await db.$executeRaw`
      INSERT INTO fie_pipeline_status_v2 (worker_name, last_run_at, last_success_at, last_processed_count, last_error)
      VALUES ('fie_outbox_v3', now(), now(), 0, NULL)
      ON CONFLICT (worker_name) DO UPDATE SET last_run_at = now(), last_success_at = now(), last_error = NULL
    `.catch(() => {});
    await db.$executeRaw`DELETE FROM fie_bucket_rollup_v3 WHERE tenant = ANY(${createdOrgIds}::uuid[])`.catch(() => {});
    await db.$executeRaw`DELETE FROM fie_lifecycle_events_v2 WHERE tenant = ANY(${createdOrgIds}::uuid[])`.catch(() => {});
    await db.$executeRaw`DELETE FROM admin_domain_events_v1 WHERE organization_id = ANY(${createdOrgIds}::uuid[])`.catch(() => {});
    await db.organizationMembership.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: { in: createdOrgIds } } }).catch(() => {});
    await app.close();
    await db.$disconnect();
    for (const k of [
      'BILLING_ADMIN_USER_IDS',
      'ADMIN_FINANCE_READ_USER_IDS',
      'ADMIN_FINANCE_WRITE_USER_IDS',
      'ADMIN_MANAGEMENT_USER_IDS',
      'ADMIN_JOBS_USER_IDS',
      'PLATFORM_ANALYTICS_ADMIN_USER_IDS',
      'SECURITY_MFA_KEY',
    ]) delete process.env[k];
  });

  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  const adminUser = await db.user.create({
    data: { email: `${randomUUID()}@admin05fix.test`, passwordHash, emailVerifiedAt: new Date() },
  });
  const org = await db.organization.create({
    data: { name: `A05Fix Primary ${runTag}`, memberships: { create: [{ role: 'OWNER', userId: adminUser.id }] } },
  });
  createdOrgIds.push(org.id);

  const extraOrgs: string[] = [];
  for (let i = 0; i < 4; i++) {
    const o = await db.organization.create({
      data: { name: `A05Fix Peer ${i} ${runTag}` },
    });
    extraOrgs.push(o.id);
    createdOrgIds.push(o.id);
  }

  process.env.BILLING_ADMIN_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_READ_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_WRITE_USER_IDS = adminUser.id;
  process.env.ADMIN_MANAGEMENT_USER_IDS = adminUser.id;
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

  // ── F01: Real non-straight RouteSnapshot geometry only (exclude 2-pt straight, DEMO, old revisions)
  const sharedListingId = randomUUID();
  await db.marketplaceListing.create({
    data: {
      id: sharedListingId,
      organizationId: org.id,
      publishedAt: new Date('2026-01-15T10:00:00Z'),
      originCountry: 'TR',
      originCity: 'İstanbul',
      destinationCountry: 'TR',
      destinationCity: 'Ankara',
      title: `A05Fix Route ${runTag}`,
      category: 'Otomotiv',
      weightKg: 14000,
      mode: 'FTL',
      currency: 'TRY',
      price: '19000.00',
      pickupStart: new Date('2026-01-15T10:00:00Z'),
      deadline: new Date('2026-01-16T10:00:00Z'),
      terms: {},
      status: 'PUBLISHED',
    },
  });

  // Rev 1 (superseded by rev 2)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      listingId: sharedListingId,
      providerId: 'fixture-road',
      dataSourceKind: 'LIVE_COMMERCIAL',
      routeStatus: 'VERIFIED',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '440.000',
      revisionNumber: 1,
      responseSnapshot: {
        geometry: {
          type: 'LineString',
          coordinates: [
            [29.0, 41.0],
            [29.5, 40.9],
            [30.2, 40.7],
          ],
        },
      },
    },
  });
  // Rev 2 (winning revision: 4-point non-straight geometry)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      listingId: sharedListingId,
      providerId: 'fixture-road',
      dataSourceKind: 'LIVE_COMMERCIAL',
      routeStatus: 'VERIFIED',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '452.500',
      revisionNumber: 2,
      responseSnapshot: {
        geometry: {
          type: 'LineString',
          coordinates: [
            [29.0, 41.0],
            [29.9, 40.76],
            [31.1, 40.68],
            [32.85, 39.92],
          ],
        },
      },
    },
  });
  // Straight 2-point fallback (must be excludedNonRoadCount = 1)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'straight-bad',
      dataSourceKind: 'LIVE_COMMERCIAL',
      routeStatus: 'VERIFIED',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '350.000',
      revisionNumber: 1,
      responseSnapshot: {
        geometry: {
          type: 'LineString',
          coordinates: [
            [29.0, 41.0],
            [32.85, 39.92],
          ],
        },
      },
    },
  });
  // DEMO 4-point route (must be excluded by SQL filter)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'demo-bad',
      dataSourceKind: 'DEMO',
      routeStatus: 'VERIFIED',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: {
        geometry: {
          type: 'LineString',
          coordinates: [
            [27.1, 38.4],
            [28.0, 39.0],
            [28.5, 39.5],
            [29.0, 40.0],
          ],
        },
      },
    },
  });

  const segRes = await http.get(`${api}/admin/geospatial/segments`).set(headers).expect(200);
  assert.equal(segRes.body.validGeometrySegments, 1, 'Only latest valid non-straight non-demo segment');
  assert.equal(segRes.body.excludedNonRoadCount, 1, '2-point straight geometry must be counted as excluded');
  assert.equal(segRes.body.geojsonFeatures[0].properties.totalDistanceKm, '452.500');
  assert.equal(segRes.body.geojsonFeatures[0].geometry.coordinates.length, 4);
  assert.equal(segRes.body.roadTrafficDensityStatus, 'UNAVAILABLE_NO_LICENSED_LIVE_FEED');

  // ── F02: Shared Decimal reconciliation + excluded reason counts + deferred recognition (2400 -> 4000)
  const vehicle = await db.vehicle.create({
    data: {
      organizationId: org.id,
      plate: `34A${runTag.slice(0, 4).toUpperCase()}`,
      plateCountry: 'TR',
      plateKey: `34A${runTag.slice(0, 4).toUpperCase()}`,
      make: 'Mercedes',
      model: 'Actros',
      type: 'TRACTOR',
    },
  });
  const driver = await db.driver.create({
    data: {
      organizationId: org.id,
      firstName: 'Deniz',
      lastName: 'Kaya',
      licenseClass: 'CE',
    },
  });

  const recSpecs: Array<{
    estCost: string;
    estBasis?: string;
    actCost: string;
    actBasis?: string;
    actCurrency?: string;
  }> = [
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    // 4 invalid rows covering every exclusion reason:
    { estCost: '1000.00', estBasis: 'NET', actCost: 'not-a-num', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: undefined, actCost: '1000.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1000.00', actBasis: 'GROSS', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1000.00', actBasis: 'NET', actCurrency: 'EUR' },
  ];

  for (let i = 0; i < recSpecs.length; i++) {
    const s = recSpecs[i];
    const freightId = randomUUID();
    const tripId = randomUUID();
    const estId = randomUUID();
    await db.freightListing.create({
      data: {
        id: freightId,
        organizationId: org.id,
        originCity: 'İstanbul',
        originCountry: 'TR',
        destinationCity: 'Bursa',
        destinationCountry: 'TR',
        cargo: `Cargo ${i}`,
        pickupDate: new Date('2026-01-10'),
        weightKg: 12000,
        rateAmount: '1500.00',
        currency: 'TRY',
      },
    });
    await db.trip.create({
      data: {
        id: tripId,
        organizationId: org.id,
        reference: `T-${runTag}-${i}`,
        freightId,
        vehicleId: vehicle.id,
        driverId: driver.id,
        snapshot: { isTest: true },
        vehiclePlate: vehicle.plate,
        driverName: 'Deniz Kaya',
        plannedPickup: new Date('2026-01-10T08:00:00Z'),
        plannedDelivery: new Date('2026-01-10T16:00:00Z'),
        status: 'COMPLETED',
      },
    });
    await db.financialEstimate.create({
      data: {
        id: estId,
        organizationId: org.id,
        freightId,
        tripId,
        actorId: adminUser.id,
        engineVersion: 'cpie-v2',
        currency: 'TRY',
        revenue: '1500.0000',
        knownCost: s.estCost,
        totalCost: s.estCost,
        profit: '500.0000',
        input: {},
        snapshot: s.estBasis ? { taxBasis: s.estBasis } : {},
        result: {},
      },
    });
    await db.financeReconciliation.create({
      data: {
        organizationId: org.id,
        tripId,
        estimateId: estId,
        actorId: adminUser.id,
        fingerprint: createHash('sha256').update(`${runTag}:${i}`).digest('hex'),
        details: {
          cost: s.actCost,
          ...(s.actBasis ? { basis: s.actBasis } : {}),
          input: { currency: s.actCurrency },
        },
      },
    });
  }

  const calRes = await http.get(`${api}/admin/geospatial/cpie-calibration`).set(headers).expect(200);
  const ovRes = await http.get(`${api}/admin/overview?period=month`).set(headers).expect(200);
  assert.equal(calRes.body.status, 'COMPUTED');
  assert.deepEqual(calRes.body.excludedReasons, {
    missingCost: 0,
    malformedNumber: 1,
    missingTaxBasis: 1,
    mismatchedTaxBasis: 1,
    mismatchedCurrency: 1,
  });
  assert.equal(calRes.body.excludedMalformedCount, 4);
  assert.equal(calRes.body.rows[0].estimated, '5000.00');
  assert.equal(calRes.body.rows[0].actual, '5250.00');
  assert.equal(calRes.body.rows[0].mae, '50.00');
  assert.equal(calRes.body.rows[0].bias, '-50.00');
  assert.deepEqual(ovRes.body.reconciled, calRes.body.rows, 'overview and cpie-calibration must share identical calculation');

  // Deferred revenue recognition idempotency (2400 -> 4000) using unique future unlocked month
  const defKey = `a05fix-prepay-${runTag}`;
  const recMonth = '2028-04-01';
  const prepayRes = await http
    .post(`${api}/admin/corporate-finance/journal`)
    .set(headers)
    .send({
      idempotencyKey: defKey,
      entryDate: '2028-04-01',
      description: 'Annual SaaS prepayment test',
      currency: 'TRY',
      taxBasis: 'NET',
      isAnnualPrepayment: true,
      deferredMonths: 2,
      lines: [
        { accountCode: '1000', debit: '1200.00', credit: '0' },
        { accountCode: '2400', debit: '0', credit: '1200.00' },
      ],
    })
    .expect(201);
  assert.ok(prepayRes.body.entryId);

  const rec1 = await http
    .post(`${api}/admin/corporate-finance/recognize-deferred`)
    .set(headers)
    .send({ recognitionMonth: recMonth, currency: 'TRY' })
    .expect(201);
  assert.ok(rec1.body.postedCount >= 1, 'Expected at least 1 deferred schedule posted');

  const [defLine] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt FROM corp_journal_entries_v1 WHERE idempotency_key = ${`DEFREC:${prepayRes.body.entryId}:${recMonth}`}
  `) as Array<{ cnt: number }>;
  assert.equal(defLine.cnt, 1, 'DEFREC journal entry must be created');

  const rec2 = await http
    .post(`${api}/admin/corporate-finance/recognize-deferred`)
    .set(headers)
    .send({ recognitionMonth: recMonth, currency: 'TRY' })
    .expect(201);
  assert.equal(rec2.body.postedCount, 0, 'Second recognize-deferred call must be idempotent');

  // ── F03: Runtime freightos.app_env='test' provenance + fie_purge_expired_retention_v1()
  const meterKey = `a05fix-meter-${runTag}`;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('freightos.app_env', 'test', true)`;
    await tx.serviceMeterEvent.create({
      data: {
        organizationId: org.id,
        idempotencyKey: meterKey,
        category: 'routing',
        units: '1',
        unitLabel: 'call',
        rateMinor: 100,
        costMinor: 100n,
        currency: 'TRY',
        basis: 'measured',
        source: 'plain-runtime-source',
        sourceDate: new Date('2026-01-15T12:00:00Z'),
        period: '2026-01',
        metadata: {},
      },
    });
  });
  const [meterEvt] = (await db.$queryRaw`
    SELECT is_test FROM admin_domain_events_v1 WHERE idempotency_key = ${`METER:${meterKey}`} LIMIT 1
  `) as Array<{ is_test: boolean }>;
  assert.equal(meterEvt?.is_test, true, 'freightos.app_env=test must mark domain event is_test=true');

  const expListingId = randomUUID();
  await db.marketplaceListing.create({
    data: {
      id: expListingId,
      organizationId: org.id,
      publishedAt: new Date('2024-01-10T10:00:00Z'),
      originCountry: 'TR',
      originCity: 'İstanbul',
      destinationCountry: 'TR',
      destinationCity: 'Ankara',
      title: `A05Fix Exp ${runTag}`,
      category: 'Gıda',
      weightKg: 10000,
      mode: 'FTL',
      currency: 'TRY',
      price: '12000.00',
      pickupStart: new Date('2024-01-10T10:00:00Z'),
      deadline: new Date('2024-01-11T10:00:00Z'),
      terms: {},
      status: 'PUBLISHED',
    },
  });
  const expEvtKey = `a05fix-exp-${runTag}`;
  await db.$executeRaw`
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, event_type, event_at, oc, dc, origin_geo_id, destination_geo_id,
      origin, destination, category_norm, title_norm, mode, currency, is_current, retention_expires_at
    ) VALUES (
      ${expEvtKey}, ${org.id}::uuid, ${expListingId}::uuid, 'ADVERTISED', '2024-01-10T10:00:00Z'::timestamptz,
      'TR', 'TR', 'TR-34', 'TR-06', 'İstanbul', 'Ankara', 'gida', 'zeytinyagi', 'FTL', 'TRY', true, now() - interval '1 day'
    )
  `;
  // Mark initial trigger-created outbox row DONE so retention purge must enqueue a fresh RETENTION_PURGE job
  await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET status = 'DONE' WHERE tenant = ${org.id}::uuid AND event_day = '2024-01-10'::date`;
  const [purged] = (await db.$queryRaw`SELECT fie_purge_expired_retention_v1() AS cnt`) as Array<{ cnt: number }>;
  assert.ok(purged.cnt >= 1, 'Retention purge must delete expired row');
  const [purgeOutbox] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt FROM fie_rollup_outbox_v2 WHERE tenant = ${org.id}::uuid AND reason = 'RETENTION_PURGE' AND status = 'PENDING'
  `) as Array<{ cnt: number }>;
  assert.ok(purgeOutbox.cnt >= 1, 'Retention purge must enqueue affected bucket');

  // ── F04: Signals require consecutive closed run ending at LATEST closed month + FRESH pipeline + SAVEPOINT retry
  for (let offset = -13; offset <= -2; offset++) {
    const day = monthStr(offset);
    await db.$executeRaw`
      INSERT INTO fie_bucket_rollup_v3 (
        tenant, event_day, oc, dc, origin_geo_id, destination_geo_id, origin, destination,
        origin_district, destination_district, origin_osb, destination_osb,
        category_code, product_code, product_label, vehicle, mode, currency, event_type, distinct_listings
      ) VALUES (
        ${org.id}::uuid, ${day}::date, 'TR', 'TR', 'TR-34', 'TR-06', 'İstanbul', 'Ankara',
        '', '', '', '', 'GIDA', 'GIDA.KONSERVE', 'Gıda · Konserve', 'TRACTOR', 'FTL', 'TRY', 'ADVERTISED', 6
      )
    `;
  }
  await db.$executeRaw`
    INSERT INTO fie_pipeline_status_v2 (worker_name, last_run_at, last_success_at, last_processed_count, last_error)
    VALUES ('fie_outbox_v3', now(), now(), 1, NULL)
    ON CONFLICT (worker_name) DO UPDATE SET last_run_at = now(), last_success_at = now(), last_error = NULL
  `;
  await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET status = 'DONE' WHERE status IN ('PENDING','FAILED')`;

  const sigGap = await http.get(`${api}/admin/geospatial/signals`).set(headers).expect(200);
  assert.equal(sigGap.body.status, 'INSUFFICIENT_DATA', '12-month run ending 2 months ago must NOT forecast');
  assert.equal(sigGap.body.forecast, null);

  await db.$executeRaw`UPDATE fie_pipeline_status_v2 SET last_success_at = now() - interval '2 hours' WHERE worker_name = 'fie_outbox_v3'`;
  const sigStale = await http.get(`${api}/admin/geospatial/signals`).set(headers).expect(200);
  assert.equal(sigStale.body.status, 'STALE_PIPELINE', 'Old heartbeat must block signals');
  const dqStale = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqStale.body.pipeline.freshnessState, 'STALE', 'data-quality must reuse getPipelineStatus STALE detection');

  // Injected SQL outbox failure verifies SAVEPOINT isolation & sibling commit
  await db.$executeRaw`
    CREATE OR REPLACE FUNCTION fn_a05fix_fail_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.origin = 'SENTINEL_FAIL' THEN
        RAISE EXCEPTION 'INJECTED_SAVEPOINT_TEST_ERROR';
      END IF;
      RETURN NEW;
    END $$
  `;
  await db.$executeRaw`DROP TRIGGER IF EXISTS trg_a05fix_fail_outbox ON fie_bucket_rollup_v3`;
  await db.$executeRaw`
    CREATE TRIGGER trg_a05fix_fail_outbox BEFORE INSERT ON fie_bucket_rollup_v3
    FOR EACH ROW EXECUTE FUNCTION fn_a05fix_fail_outbox()
  `;

  const failDay = '2025-05-05';
  const okDay = '2025-05-06';
  const failListingId = randomUUID();
  const okListingId = randomUUID();
  await db.marketplaceListing.createMany({
    data: [
      {
        id: failListingId,
        organizationId: org.id,
        publishedAt: new Date('2025-05-05T10:00:00Z'),
        originCountry: 'TR',
        originCity: 'SENTINEL_FAIL',
        destinationCountry: 'TR',
        destinationCity: 'Ankara',
        title: `A05Fix Fail ${runTag}`,
        category: 'Gıda',
        weightKg: 10000,
        mode: 'FTL',
        currency: 'TRY',
        price: '10000.00',
        pickupStart: new Date('2025-05-05T10:00:00Z'),
        deadline: new Date('2025-05-06T10:00:00Z'),
        terms: {},
        status: 'PUBLISHED',
      },
      {
        id: okListingId,
        organizationId: org.id,
        publishedAt: new Date('2025-05-06T10:00:00Z'),
        originCountry: 'TR',
        originCity: 'Bursa',
        destinationCountry: 'TR',
        destinationCity: 'Ankara',
        title: `A05Fix Ok ${runTag}`,
        category: 'Gıda',
        weightKg: 10000,
        mode: 'FTL',
        currency: 'TRY',
        price: '10000.00',
        pickupStart: new Date('2025-05-06T10:00:00Z'),
        deadline: new Date('2025-05-07T10:00:00Z'),
        terms: {},
        status: 'PUBLISHED',
      },
    ],
  });
  await db.$executeRaw`
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, event_type, event_at, oc, dc, origin_geo_id, destination_geo_id,
      origin, destination, category_norm, title_norm, product_code, product_label, category_code,
      mode, currency, is_current, classification_pending
    ) VALUES
      (${`fail-${runTag}`}, ${org.id}::uuid, ${failListingId}::uuid, 'ADVERTISED', '2025-05-05T10:00:00Z'::timestamptz,
       'TR', 'TR', 'TR-XX', 'TR-06', 'SENTINEL_FAIL', 'Ankara', 'gida', 'konserve', 'GIDA.KONSERVE', 'Gıda · Konserve', 'GIDA',
       'FTL', 'TRY', true, false),
      (${`ok-${runTag}`}, ${org.id}::uuid, ${okListingId}::uuid, 'ADVERTISED', '2025-05-06T10:00:00Z'::timestamptz,
       'TR', 'TR', 'TR-16', 'TR-06', 'Bursa', 'Ankara', 'gida', 'konserve', 'GIDA.KONSERVE', 'Gıda · Konserve', 'GIDA',
       'FTL', 'TRY', true, false)
  `;
  await db.$executeRaw`DELETE FROM fie_rollup_outbox_v2 WHERE tenant = ${org.id}::uuid AND event_day IN (${failDay}::date, ${okDay}::date)`;
  await db.$executeRaw`
    INSERT INTO fie_rollup_outbox_v2 (tenant, event_day, reason, status, attempts)
    VALUES
      (${org.id}::uuid, ${failDay}::date, 'TEST_FAIL', 'PENDING', 0),
      (${org.id}::uuid, ${okDay}::date, 'TEST_OK', 'PENDING', 0)
  `;
  const jobRes = await http.post(`${api}/admin/jobs/process-outbox`).set(headers).send({}).expect(201);
  assert.ok(jobRes.body.failed >= 1, 'Injected SQL error must increment failed counter');
  assert.ok(jobRes.body.bucketsRefreshed >= 1, 'Sibling valid bucket must still succeed');
  const [failRow] = (await db.$queryRaw`
    SELECT status, attempts, last_error FROM fie_rollup_outbox_v2 WHERE tenant = ${org.id}::uuid AND event_day = ${failDay}::date
  `) as Array<{ status: string; attempts: number; last_error: string | null }>;
  const [okRow] = (await db.$queryRaw`
    SELECT status FROM fie_rollup_outbox_v2 WHERE tenant = ${org.id}::uuid AND event_day = ${okDay}::date
  `) as Array<{ status: string }>;
  assert.equal(failRow.status, 'FAILED');
  assert.ok(failRow.attempts >= 1 && failRow.last_error?.includes('INJECTED_SAVEPOINT_TEST_ERROR'));
  assert.equal(okRow.status, 'DONE', 'Sibling bucket must commit despite SAVEPOINT rollback on failing row');

  // ── F05: 5+ org platform privacy, page>1 blocked, filter_hash canonicalization, per-metric suppression
  const allFive = [org.id, ...extraOrgs];
  const platDay = monthStr(-1);
  for (let i = 0; i < allFive.length; i++) {
    // Shared cell across all 5 orgs (price_count only on 3 orgs -> rate MUST be null!)
    await db.$executeRaw`
      INSERT INTO fie_bucket_rollup_v3 (
        tenant, event_day, oc, dc, origin_geo_id, destination_geo_id, origin, destination,
        origin_district, destination_district, origin_osb, destination_osb,
        category_code, product_code, product_label, vehicle, mode, currency, event_type,
        distinct_listings, price_count, price_sum
      ) VALUES (
        ${allFive[i]}::uuid, ${platDay}::date, 'TR', 'TR', 'TR-16', 'TR-06', 'Bursa', 'Ankara',
        '', '', '', '', 'OTOMOTIV', ${`OTOMOTIV.${runTag}`}, ${`Test Oto ${runTag}`}, 'TRACTOR', 'FTL', 'TRY', 'ADVERTISED',
        2, ${i < 3 ? 2 : 0}, ${i < 3 ? 30000 : 0}
      )
    `;
    // Small suppressed cell (only 2 orgs)
    if (i < 2) {
      await db.$executeRaw`
        INSERT INTO fie_bucket_rollup_v3 (
          tenant, event_day, oc, dc, origin_geo_id, destination_geo_id, origin, destination,
          origin_district, destination_district, origin_osb, destination_osb,
          category_code, product_code, product_label, vehicle, mode, currency, event_type, distinct_listings
        ) VALUES (
          ${allFive[i]}::uuid, ${platDay}::date, 'TR', 'TR', 'TR-42', 'TR-65', 'Konya', 'Van',
          '', '', '', '', 'OTOMOTIV', ${`OTOMOTIV.SUP.${runTag}`}, ${`Suppressed ${runTag}`}, 'TRACTOR', 'FTL', 'TRY', 'ADVERTISED', 2
        )
      `;
    }
  }

  // page=1 succeeds (200), page=2 is rejected (400; global filter normalizes to INVALID_REQUEST)
  await http.get(`${api}/admin/platform-overview?period=month&page=1`).set(headers).expect(200);
  const page2 = await http.get(`${api}/admin/platform-overview?period=month&page=2`).set(headers).expect(400);
  assert.equal(page2.body.statusCode, 400);
  assert.equal(page2.body.code, 'INVALID_REQUEST');

  // Filter hash must distinguish direction=outbound vs direction=inbound
  await http.get(`${api}/admin/platform-overview?period=month&city=Bursa&direction=outbound&dateFrom=${platDay}&dateTo=${platDay}`).set(headers).expect(200);
  await http.get(`${api}/admin/platform-overview?period=month&city=Bursa&direction=inbound&dateFrom=${platDay}&dateTo=${platDay}`).set(headers).expect(200);
  const hashes = (await db.$queryRaw`
    SELECT DISTINCT filter_hash FROM platform_privacy_audit_v2
    WHERE actor_id = ${adminUser.id}::uuid
    ORDER BY filter_hash
  `) as Array<{ filter_hash: string }>;
  assert.ok(hashes.length >= 2, 'Distinct direction filters must produce distinct filter_hash entries');

  // Shared 5-org cell visible, per-metric price suppressed (3 < 5 orgs), small cell triggers hasSuppressedData=true
  const plat = await http
    .get(`${api}/admin/platform-overview?period=month&product=OTOMOTIV.${runTag}&dateFrom=${platDay}&dateTo=${platDay}`)
    .set(headers)
    .expect(200);
  assert.equal(plat.body.coverage.truncated, false);
  assert.equal(plat.body.coverage.hasSuppressedData, false, 'Unfiltered eligible product must NOT report false suppression');
  assert.equal(plat.body.rows.length, 1);
  assert.equal(plat.body.rows[0].n, 10);
  assert.equal(plat.body.rows[0].rate, null, 'Per-metric suppression must hide price when only 3/5 orgs contributed prices');

  const platSup = await http
    .get(`${api}/admin/platform-overview?period=month&dateFrom=${platDay}&dateTo=${platDay}`)
    .set(headers)
    .expect(200);
  assert.equal(platSup.body.coverage.hasSuppressedData, true);
  assert.equal(platSup.body.totalListings, null, 'Complementary total must be withheld when suppression occurred');
});
