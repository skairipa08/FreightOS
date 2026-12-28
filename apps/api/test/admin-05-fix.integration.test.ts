import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import supertest from 'supertest';
import { Prisma, PrismaClient } from '@prisma/client';
import { routeCalculateResponseSchema, routeProvenanceEvidenceSchema } from '@freightos/contracts';
import { CustomRoutingAdapter, RoutingProviderError, TruckRoutingEngine, verifyCustomGatewayProvenance } from '@freightos/routing';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { readConfig } from '../src/config';
import { Database, withAppEnvOption } from '../src/database';
import { FieOutboxWorker } from '../src/fie-outbox-worker';
import { RoutingService } from '../src/routing';
import { OperationsStore } from '../src/operations-store';
import { AuditLogs } from '../src/audit-logs';
import { elevateForTest } from './security-fixture';

const CONTRACT_FIXTURE = JSON.parse(
  readFileSync(resolve(__dirname, '../../test/fixtures/sanitized-route-contract.fixture.json'), 'utf8'),
) as Record<string, unknown>;

function monthStr(offsetMonths: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1));
  return d.toISOString().slice(0, 10);
}

function makeRealRouteResponse(opts: {
  provider: 'HERE' | 'PTV_LOGISTICS' | 'CUSTOM' | 'FIXTURE' | 'UNKNOWN_PROVIDER';
  dataSourceKind: string;
  status: string;
  altConfidence?: string;
  geometry: unknown[];
}) {
  return {
    status: opts.status,
    snapshotId: null,
    requestId: null,
    evaluatedAt: '2026-01-15T10:00:00.000Z',
    cpieEngineVersion: 'v2',
    providerUsed: opts.provider,
    fallbackUsed: false,
    dataSourceKind: opts.dataSourceKind,
    cacheHit: false,
    selectedAlternativeId: 'alt-1',
    alternatives: [
      {
        alternativeId: 'alt-1',
        label: 'Primary',
        isRecommended: true,
        providerId: opts.provider,
        dataSourceKind: opts.dataSourceKind,
        routeConfidence: opts.altConfidence ?? 'VERIFIED_TRUCK_ROUTE',
        legs: [
          {
            legId: 'leg-1',
            providerId: opts.provider,
            dataSourceKind: opts.dataSourceKind,
            geometry: opts.geometry,
          },
        ],
      },
    ],
  } as unknown as Prisma.InputJsonObject;
}

test('ADMIN-05-FIX..FIX8: F01..F33 deterministic regressions', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');

  const app = await createApp();
  await app.init();
  const appDb = app.get(Database);
  const worker = app.get(FieOutboxWorker);
  const db = new PrismaClient();
  const runTag = randomUUID().slice(0, 8);
  const createdOrgIds: string[] = [];

  t.after(async () => {
    await db.$executeRaw`DROP TRIGGER IF EXISTS trg_a05fix_fail_outbox ON fie_bucket_rollup_v3`.catch(() => {});
    await db.$executeRaw`DROP FUNCTION IF EXISTS fn_a05fix_fail_outbox()`.catch(() => {});
    await db.financeReconciliation.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.financialEstimate.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.routeSnapshot.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.transportBooking.deleteMany({ where: { carrierId: { in: createdOrgIds } } }).catch(() => {});
    await db.marketBidRevision.deleteMany({ where: { bid: { carrierId: { in: createdOrgIds } } } }).catch(() => {});
    await db.freightBid.deleteMany({ where: { carrierId: { in: createdOrgIds } } }).catch(() => {});
    await db.marketListingRevision.deleteMany({ where: { listing: { organizationId: { in: createdOrgIds } } } }).catch(() => {});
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
      'ADMIN_DOMAIN_EVENTS_USER_IDS',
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
  process.env.ADMIN_DOMAIN_EVENTS_USER_IDS = adminUser.id;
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

  // ── F01 / F07: Strictly trusted LIVE_PROVIDER (HERE/PTV_LOGISTICS/CUSTOM), OK/PARTIAL, VERIFIED_TRUCK_ROUTE, non-collinear leg geometry
  const sharedListingId = randomUUID();
  await appDb.marketplaceListing.create({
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

  // ── F19: Validate synthetic contract fixture with REAL routeCalculateResponseSchema
  const parsedContractFixture = routeCalculateResponseSchema.parse(CONTRACT_FIXTURE);
  assert.equal(parsedContractFixture.providerUsed, 'FIXTURE', 'Synthetic fixture must NEVER claim live HERE/PTV');
  assert.equal(parsedContractFixture.dataSourceKind, 'FIXTURE_SYNTHETIC');

  // ── F16/F17/F23..F27: ACTUAL CustomRoutingAdapter + TruckRoutingEngine + RoutingService execution path
  const VALID_SHA = 'a'.repeat(64);
  const SOURCE_OSM_SHA = 'e'.repeat(64);
  const WRONG_SHA = 'b'.repeat(64);
  const MD5_HEX = 'd'.repeat(32);
  const VALID_VERSION = '2026-12-26.1';
  const customLegPayload = {
    providerId: 'CUSTOM',
    providerVersion: 'valhalla-test-v1',
    dataSourceKind: 'LIVE_PROVIDER',
    datasetId: 'tr-marmara-v1',
    datasetVersion: VALID_VERSION,
    artifactSha256: VALID_SHA,
    osmSha256: SOURCE_OSM_SHA,
    alternatives: [
      {
        providerRouteId: 'custom-alt-1',
        label: 'Test Route',
        distanceKm: 452.5,
        drivingMinutes: 340,
        geometry: [
          [29.0, 41.0],
          [29.9, 40.76],
          [31.1, 40.68],
          [32.85, 39.92],
        ],
        segments: [],
        countryStats: [{ countryCode: 'TR', distanceKm: 452.5, tollRoadKm: 300, freeRoadKm: 152.5, unknownTollKm: 0 }],
        tollEvents: [],
        restrictionSignals: [],
        checkedDimensions: ['HEIGHT', 'WEIGHT'],
        warnings: [],
      },
    ],
  };
  const validHealth = {
    status: 'ok',
    localTilesReady: true,
    engine: 'valhalla',
    engineVersion: '3.9.3',
    datasetId: 'tr-marmara-v1',
    datasetVersion: VALID_VERSION,
    artifactSha256: VALID_SHA,
    osmMd5: MD5_HEX,
    osmSha256: SOURCE_OSM_SHA,
    osmMd5Verified: true,
    license: 'ODbL-1.0',
    odblAttribution: '© OpenStreetMap contributors',
  };
  const validArtifactFiles = {
    'places.json': '1'.repeat(64),
    'tiles/0.gph': '2'.repeat(64),
    'valhalla.json': '3'.repeat(64),
  };
  const validProv = {
    activePointer: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, artifactSha256: VALID_SHA, osmMd5: MD5_HEX, osmSha256: SOURCE_OSM_SHA },
    previousPointer: null,
    rollbackAvailable: false,
    manifest: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, artifactSha256: VALID_SHA, artifactFiles: validArtifactFiles, osmMd5: MD5_HEX, osmSha256: SOURCE_OSM_SHA, license: 'ODbL-1.0' },
    tollArchiveAttached: true,
    restrictionCsvAttached: true,
  };
  const makeCustomFetcher = (healthBody: unknown, provBody: unknown, legOverride?: Record<string, unknown>): typeof fetch => async (input, init) => {
    const u = String(input);
    if (u.endsWith('/health')) return new Response(JSON.stringify(healthBody), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.endsWith('/provenance')) return new Response(JSON.stringify(provBody), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.endsWith('/geocode')) {
      const loc = JSON.parse(String(init?.body ?? '{}')) as { city?: string; country?: string; lat?: number; lng?: number };
      return new Response(JSON.stringify({
        status: 'RESOLVED',
        location: {
          id: null, kind: 'PICKUP_POINT', source: 'LOCAL_OSM', precision: 'GATE_EXACT',
          geocodingProvider: 'CUSTOM', verificationStatus: 'VERIFIED', updatedAt: '2026-01-15T10:00:00.000Z',
          countryCode: loc.country ?? 'TR', city: loc.city ?? 'İstanbul', postalCode: null, timeZone: 'Europe/Istanbul',
          confidence: 1, originalAddress: null, normalizedAddress: null,
          lat: loc.lat ?? 41.0, lng: loc.lng ?? 29.0, gateLat: loc.lat ?? 41.0, gateLng: loc.lng ?? 29.0,
          gateOperationalOffsetM: 0, doorToDoorVerified: true, approximateWarning: false, alternatives: [],
        },
        alternatives: [],
        warnings: [],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify(legOverride ?? customLegPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const routeReq = {
    pickupLocation: { kind: 'PICKUP_POINT' as const, city: 'İstanbul', country: 'TR', lat: 41.0, lng: 29.0 },
    deliveryLocation: { kind: 'DELIVERY_POINT' as const, city: 'Ankara', country: 'TR', lat: 39.92, lng: 32.85 },
    waypoints: [],
    payloadKg: 14000,
    objectives: ['FASTEST' as const],
    avoidTolls: false,
    avoidFerry: false,
    avoidCountries: [],
    currency: 'TRY' as const,
    existingVignettes: [],
    allowFallbackProvider: false,
    exchange: [],
    variableOnly: false,
    persistSnapshot: false,
  };
  const routeCtx = {
    tenantId: org.id,
    vehicleAsset: {
      totalHeightMm: 4000, totalWidthMm: 2550, totalLengthMm: 16500,
      tractorCurbKg: 8000, trailerCurbKg: 7000, tractorMaxGrossKg: 40000,
      technicalMaxCombinationKg: 40000, axleCount: 5, payloadKg: 14000,
    },
  };

  // Negative executions through REAL adapter + engine (F16/F17/F20/F23/F24/F25/F26)
  const goodGateway = 'valhalla:3.9.3';
  for (const [label, h, p, expGw, expDs, expSum, legOverride, allowedLic] of [
    ['missing datasetId', { ...validHealth, datasetId: '' }, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F24 missing expectedDatasetId anchor', validHealth, validProv, goodGateway, undefined, VALID_SHA, undefined, undefined],
    ['self-reported osmMd5Verified without checksum', { ...validHealth, artifactSha256: undefined, osmMd5Verified: true }, { ...validProv, activePointer: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, osmMd5: MD5_HEX }, manifest: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, artifactFiles: validArtifactFiles, osmMd5: MD5_HEX, license: 'ODbL-1.0' } }, goodGateway, 'tr-marmara-v1', undefined, undefined, undefined],
    ['F20 missing trust anchor checksum (self-reported matching only)', validHealth, validProv, goodGateway, 'tr-marmara-v1', undefined, undefined, undefined],
    ['F20 missing trust anchor gateway identity', validHealth, validProv, undefined, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F20 mismatched gateway identity', validHealth, validProv, 'other-gw:1.0', 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F20 mismatched expected datasetId', validHealth, validProv, goodGateway, 'other-dataset', VALID_SHA, undefined, undefined],
    ['malformed manifest array', validHealth, { ...validProv, manifest: [] }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['checksum mismatch', validHealth, validProv, goodGateway, 'tr-marmara-v1', WRONG_SHA, undefined, undefined],
    ['unsupported license', { ...validHealth, license: 'UNLICENSED_SCRAPE' }, { ...validProv, manifest: { ...validProv.manifest, license: 'UNLICENSED_SCRAPE' } }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F20/F23 generic COMMERCIAL_LICENSED rejected even if caller configures it', { ...validHealth, license: 'COMMERCIAL_LICENSED' }, { ...validProv, manifest: { ...validProv.manifest, license: 'COMMERCIAL_LICENSED' } }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, ['COMMERCIAL_LICENSED']],
    ['F25 missing route-level datasetVersion binding', validHealth, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, { ...customLegPayload, datasetVersion: undefined }, undefined],
    ['F25 TOCTOU dataset switch between /truck-routes and /health+/provenance', { ...validHealth, datasetId: 'tr-marmara-v2', datasetVersion: '2026-12-26.2', artifactSha256: WRONG_SHA }, { ...validProv, activePointer: { datasetId: 'tr-marmara-v2', datasetVersion: '2026-12-26.2', artifactSha256: WRONG_SHA }, manifest: { datasetId: 'tr-marmara-v2', datasetVersion: '2026-12-26.2', artifactSha256: WRONG_SHA, artifactFiles: validArtifactFiles, license: 'ODbL-1.0' } }, goodGateway, 'tr-marmara-v1', VALID_SHA, customLegPayload, undefined],
    ['F26 weak MD5 checksum cannot establish trustAnchorVerified', { ...validHealth, artifactSha256: MD5_HEX }, { ...validProv, activePointer: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, osmMd5: MD5_HEX, artifactSha256: MD5_HEX }, manifest: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, osmMd5: MD5_HEX, artifactSha256: MD5_HEX, artifactFiles: validArtifactFiles, license: 'ODbL-1.0' } }, goodGateway, 'tr-marmara-v1', MD5_HEX, { ...customLegPayload, artifactSha256: MD5_HEX }, undefined],
    ['F29/F32 source osmSha256 alone cannot satisfy artifactSha256', { ...validHealth, artifactSha256: undefined, osmSha256: VALID_SHA }, { ...validProv, activePointer: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, osmSha256: VALID_SHA }, manifest: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, osmSha256: VALID_SHA, artifactFiles: validArtifactFiles, license: 'ODbL-1.0' } }, goodGateway, 'tr-marmara-v1', VALID_SHA, { ...customLegPayload, artifactSha256: undefined, osmSha256: VALID_SHA }, undefined],
    ['F32 missing artifactFiles map in manifest', validHealth, { ...validProv, manifest: { ...validProv.manifest, artifactFiles: undefined } }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F29 missing artifactSha256 in activePointer', validHealth, { ...validProv, activePointer: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, osmMd5: MD5_HEX } }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F30 missing datasetVersion in manifest', validHealth, { ...validProv, manifest: { ...validProv.manifest, datasetVersion: undefined } }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F30 missing datasetVersion in activePointer', validHealth, { ...validProv, activePointer: { ...validProv.activePointer, datasetVersion: undefined } }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F30 pointer/manifest datasetVersion mismatch', validHealth, { ...validProv, activePointer: { ...validProv.activePointer, datasetVersion: '2026-12-26.99' } }, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F33 missing health datasetVersion', { ...validHealth, datasetVersion: undefined }, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F33 null health datasetVersion', { ...validHealth, datasetVersion: null }, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F33 blank health datasetVersion', { ...validHealth, datasetVersion: '   ' }, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F33 padded health datasetVersion', { ...validHealth, datasetVersion: ` ${VALID_VERSION} ` }, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F33 numeric malformed health datasetVersion', { ...validHealth, datasetVersion: 123 }, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F30 health/manifest datasetVersion mismatch', { ...validHealth, datasetVersion: '2026-12-26.99' }, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, undefined, undefined],
    ['F30 route-supplied datasetVersion mismatch', validHealth, validProv, goodGateway, 'tr-marmara-v1', VALID_SHA, { ...customLegPayload, datasetVersion: '2026-12-26.88' }, undefined],
  ] as ReadonlyArray<[string, unknown, unknown, string | undefined, string | undefined, string | undefined, Record<string, unknown> | undefined, readonly string[] | undefined]>) {
    const badEngine = new TruckRoutingEngine({
      adapters: [new CustomRoutingAdapter({
        baseUrl: 'http://127.0.0.1:8077',
        allowInsecureLoopback: true,
        expectedGatewayIdentity: expGw,
        expectedDatasetId: expDs,
        expectedDatasetChecksum: expSum,
        allowedLicenses: allowedLic,
        fetcher: makeCustomFetcher(h, p, legOverride),
      })],
      primaryProvider: 'CUSTOM',
    });
    const badRes = await badEngine.calculateRoutes(routeReq, routeCtx);
    assert.equal(badRes.dataSourceKind, 'UNAVAILABLE', `F16..F26 (${label}): must NOT become LIVE_PROVIDER`);
    assert.equal(badRes.provenanceEvidence?.verified, false, `F16..F26 (${label}): must persist verified=false`);
    assert.equal(badRes.provenanceEvidence?.trustAnchorVerified, false, `F16..F26 (${label}): must NOT set trustAnchorVerified=true`);
    assert.equal(badRes.alternatives[0]?.routeConfidence, 'UNAVAILABLE', `F16..F26 (${label}): must NOT receive VERIFIED_TRUCK_ROUTE`);
    assert.equal(badRes.status, 'PARTIAL', `F16..F26 (${label}): unverified route must NOT be status OK`);
    assert.ok(badRes.warnings.includes('CUSTOM_PROVENANCE_UNVERIFIED'), `F16..F26 (${label}): must carry explicit unverified warning`);
  }

  // F23/F26/F27: Config-level security regressions via readConfig()
  const baseEnv = { NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL!, WEB_ORIGINS: origin };
  assert.throws(() => readConfig({ ...baseEnv, CUSTOM_ROUTING_BASE_URL: 'http://127.0.0.1:8077', CUSTOM_ROUTING_ALLOWED_LICENSES: 'ODbL-1.0,COMMERCIAL_LICENSED' }), /izinli açık lisans/);
  assert.throws(() => readConfig({ ...baseEnv, CUSTOM_ROUTING_BASE_URL: 'http://127.0.0.1:8077', CUSTOM_ROUTING_ALLOWED_LICENSES: 'ENTERPRISE_LICENSED' }), /izinli açık lisans/);
  assert.throws(() => readConfig({ ...baseEnv, CUSTOM_ROUTING_BASE_URL: 'http://127.0.0.1:8077', CUSTOM_ROUTING_EXPECTED_DATASET_CHECKSUM: MD5_HEX }), /Geçersiz ortam/);
  assert.throws(() => readConfig({ ...baseEnv, CUSTOM_ROUTING_BASE_URL: 'http://remote.example.com:8077' }), /HTTPS/);
  assert.throws(() => readConfig({ ...baseEnv, NODE_ENV: 'production', WEB_ORIGINS: 'https://app.example.com', CUSTOM_ROUTING_BASE_URL: 'http://127.0.0.1:8077' }), /HTTPS/);

  // F26: Contract schema refinement rejects MD5 with trustAnchorVerified=true
  assert.equal(routeProvenanceEvidenceSchema.safeParse({
    verified: true, trustAnchorVerified: true, gatewayIdentity: goodGateway, datasetId: 'tr-marmara-v1',
    datasetChecksum: MD5_HEX, checksumAlgorithm: 'MD5', checksumVerifiedByComparison: true,
    license: 'ODbL-1.0', checkedAt: '2026-12-26T00:00:00.000Z', reasons: [],
  }).success, false);

  // F27: Adapter refuses to transmit bearer credentials over remote HTTP or production HTTP loopback (0 fetch calls!)
  let remoteFetchCalls = 0;
  const remoteHttpAdapter = new CustomRoutingAdapter({
    baseUrl: 'http://remote.example.com:8077',
    apiKey: 'secret-never-send',
    fetcher: async () => { remoteFetchCalls += 1; return new Response('{}', { status: 200 }); },
  });
  await assert.rejects(
    () => remoteHttpAdapter.calculateTruckLeg({
      origin: { id: null, kind: 'PICKUP_POINT', source: 'T', precision: 'GATE_EXACT', geocodingProvider: 'CUSTOM', verificationStatus: 'VERIFIED', updatedAt: null, countryCode: 'TR', city: 'İstanbul', postalCode: null, timeZone: 'Europe/Istanbul', confidence: 1, originalAddress: null, normalizedAddress: null, lat: 41, lng: 29, gateLat: 41, gateLng: 29, gateOperationalOffsetM: 0, doorToDoorVerified: true, approximateWarning: false, alternatives: [] },
      destination: { id: null, kind: 'DELIVERY_POINT', source: 'T', precision: 'GATE_EXACT', geocodingProvider: 'CUSTOM', verificationStatus: 'VERIFIED', updatedAt: null, countryCode: 'TR', city: 'Ankara', postalCode: null, timeZone: 'Europe/Istanbul', confidence: 1, originalAddress: null, normalizedAddress: null, lat: 39.92, lng: 32.85, gateLat: 39.92, gateLng: 32.85, gateOperationalOffsetM: 0, doorToDoorVerified: true, approximateWarning: false, alternatives: [] },
      profile: {} as never, departureAtIso: '2026-12-26T08:00:00Z', objectives: ['FASTEST'], avoidTolls: false, avoidFerry: false, avoidCountries: [], currency: 'TRY',
    }, new AbortController().signal),
    (err: unknown) => err instanceof RoutingProviderError && err.code === 'AUTH_ERROR',
  );
  assert.equal(remoteFetchCalls, 0, 'F27: Must NEVER send bearer credentials over remote HTTP');

  // F24: Real RoutingService configuration & execution with missing CUSTOM_ROUTING_EXPECTED_DATASET_ID fails closed!
  const mockGw = createServer((req, res) => {
    const u = req.url ?? '';
    res.setHeader('Content-Type', 'application/json');
    if (u.endsWith('/health')) { res.end(JSON.stringify(validHealth)); return; }
    if (u.endsWith('/provenance')) { res.end(JSON.stringify(validProv)); return; }
    if (u.endsWith('/geocode')) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const loc = JSON.parse(body || '{}') as { city?: string; country?: string; lat?: number; lng?: number };
        res.end(JSON.stringify({
          status: 'RESOLVED',
          location: {
            id: null, kind: 'PICKUP_POINT', source: 'LOCAL_OSM', precision: 'GATE_EXACT',
            geocodingProvider: 'CUSTOM', verificationStatus: 'VERIFIED', updatedAt: '2026-01-15T10:00:00.000Z',
            countryCode: loc.country ?? 'TR', city: loc.city ?? 'İstanbul', postalCode: null, timeZone: 'Europe/Istanbul',
            confidence: 1, originalAddress: null, normalizedAddress: null,
            lat: loc.lat ?? 41.0, lng: loc.lng ?? 29.0, gateLat: loc.lat ?? 41.0, gateLng: loc.lng ?? 29.0,
            gateOperationalOffsetM: 0, doorToDoorVerified: true, approximateWarning: false, alternatives: [],
          },
          alternatives: [],
          warnings: [],
        }));
      });
      return;
    }
    res.end(JSON.stringify(customLegPayload));
  });
  await new Promise<void>((resolveStart) => mockGw.listen(0, '127.0.0.1', () => resolveStart()));
  try {
    const port = (mockGw.address() as { port: number }).port;
    const missingDsCfg = readConfig({
      ...baseEnv,
      ROUTING_PRIMARY_PROVIDER: 'CUSTOM',
      VALHALLA_PORT: String(port),
      CUSTOM_ROUTING_BASE_URL: `http://127.0.0.1:${port}`,
      CUSTOM_ROUTING_EXPECTED_GATEWAY_IDENTITY: goodGateway,
      CUSTOM_ROUTING_EXPECTED_DATASET_CHECKSUM: VALID_SHA,
    });
    const svcMissingDs = new RoutingService(missingDsCfg, appDb, app.get(OperationsStore), app.get(AuditLogs));
    const svcHealth = await svcMissingDs.getProviders({ scope: { organizationId: org.id, userId: adminUser.id, role: 'OWNER' } } as never);
    assert.equal(svcHealth.primaryProvider, 'CUSTOM');
    const svcRes = await (svcMissingDs as unknown as { engine: TruckRoutingEngine }).engine.calculateRoutes(routeReq, routeCtx);
    assert.equal(svcRes.dataSourceKind, 'UNAVAILABLE', 'F24: RoutingService with missing expectedDatasetId must fail closed');
    assert.equal(svcRes.provenanceEvidence?.verified, false);
    assert.ok(svcRes.provenanceEvidence?.reasons.includes('MISSING_TRUST_ANCHOR_DATASET_ID'));
    assert.equal(svcRes.alternatives[0]?.routeConfidence, 'UNAVAILABLE');
  } finally {
    await new Promise<void>((resolveClose) => mockGw.close(() => resolveClose()));
  }

  // F20: Test ACTUAL API readConfig() -> CustomRoutingAdapter wiring path!
  const parsedCfg = readConfig({
    ...baseEnv,
    CUSTOM_ROUTING_BASE_URL: 'http://127.0.0.1:8077',
    CUSTOM_ROUTING_EXPECTED_GATEWAY_IDENTITY: goodGateway,
    CUSTOM_ROUTING_EXPECTED_DATASET_ID: 'tr-marmara-v1',
    CUSTOM_ROUTING_EXPECTED_DATASET_CHECKSUM: VALID_SHA,
    CUSTOM_ROUTING_ALLOWED_LICENSES: 'ODbL-1.0',
  });
  assert.equal(parsedCfg.routing.customExpectedGatewayIdentity, goodGateway);
  assert.equal(parsedCfg.routing.customExpectedDatasetId, 'tr-marmara-v1');
  assert.equal(parsedCfg.routing.customExpectedDatasetChecksum, VALID_SHA);

  const goodEngine = new TruckRoutingEngine({
    adapters: [new CustomRoutingAdapter({
      baseUrl: parsedCfg.routing.customBaseUrl,
      allowInsecureLoopback: parsedCfg.nodeEnv !== 'production',
      expectedGatewayIdentity: parsedCfg.routing.customExpectedGatewayIdentity,
      expectedDatasetId: parsedCfg.routing.customExpectedDatasetId,
      expectedDatasetChecksum: parsedCfg.routing.customExpectedDatasetChecksum,
      allowedLicenses: parsedCfg.routing.customAllowedLicenses,
      fetcher: makeCustomFetcher(validHealth, validProv),
    })],
    primaryProvider: 'CUSTOM',
  });
  const goodCustomRes = await goodEngine.calculateRoutes(routeReq, routeCtx);
  assert.equal(goodCustomRes.dataSourceKind, 'LIVE_PROVIDER');
  assert.equal(goodCustomRes.provenanceEvidence?.verified, true);
  assert.equal(goodCustomRes.provenanceEvidence?.trustAnchorVerified, true);
  assert.equal(goodCustomRes.provenanceEvidence?.checksumAlgorithm, 'SHA256');
  assert.equal(goodCustomRes.provenanceEvidence?.datasetVersion, VALID_VERSION);
  assert.equal(goodCustomRes.provenanceEvidence?.checksumVerifiedByComparison, true);
  assert.equal(goodCustomRes.alternatives[0]?.routeConfidence, 'VERIFIED_TRUCK_ROUTE');
  assert.equal(goodCustomRes.alternatives[0]?.legs[0]?.provenanceEvidence?.datasetChecksum, VALID_SHA);
  // Incomplete toll and restriction evidence must not turn map geometry into a recommendation.
  assert.equal(goodCustomRes.status, 'PARTIAL');
  assert.equal(goodCustomRes.alternatives.length, 1);
  assert.equal(goodCustomRes.alternatives[0]?.tollSummary.coverageStatus, 'UNAVAILABLE');
  assert.equal(goodCustomRes.alternatives[0]?.isRecommended, false);
  assert.equal(goodCustomRes.selectedAlternativeId, null);
  const validatedCustomRes = routeCalculateResponseSchema.parse(goodCustomRes);

  // F21: Multi-leg dataset switch between sequential leg requests MUST fail closed & keep per-leg evidence!
  let legCallCount = 0;
  const switchedEngine = new TruckRoutingEngine({
    adapters: [new CustomRoutingAdapter({
      baseUrl: 'http://127.0.0.1:8077',
      allowInsecureLoopback: true,
      expectedGatewayIdentity: goodGateway,
      expectedDatasetId: 'tr-marmara-v1',
      expectedDatasetChecksum: VALID_SHA,
      fetcher: async (input, init) => {
        const u = String(input);
        if (u.endsWith('/geocode')) {
          return makeCustomFetcher(validHealth, validProv)(input, init);
        }
        if (u.endsWith('/truck-routes')) {
          legCallCount += 1;
          const legPay = legCallCount >= 2 ? { ...customLegPayload, datasetId: 'tr-marmara-v2' } : customLegPayload;
          return new Response(JSON.stringify(legPay), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const isSecond = legCallCount >= 2;
        const h = isSecond ? { ...validHealth, datasetId: 'tr-marmara-v2' } : validHealth;
        const p = isSecond
          ? { ...validProv, activePointer: { ...validProv.activePointer, datasetId: 'tr-marmara-v2' }, manifest: { ...validProv.manifest, datasetId: 'tr-marmara-v2' } }
          : validProv;
        return makeCustomFetcher(h, p)(input, init);
      },
    })],
    primaryProvider: 'CUSTOM',
  });
  const switchedRes = await switchedEngine.calculateRoutes({
    ...routeReq,
    vehicleStartLocation: { kind: 'VEHICLE_LAST_KNOWN', city: 'Tekirdağ', country: 'TR', lat: 40.98, lng: 27.51 },
  }, routeCtx);
  assert.equal(switchedRes.alternatives[0]?.legs.length, 2, 'Expected 2-leg route');
  assert.notEqual(
    switchedRes.alternatives[0]?.legs[0]?.provenanceEvidence?.datasetId,
    switchedRes.alternatives[0]?.legs[1]?.provenanceEvidence?.datasetId,
    'Per-leg provenance evidence must be preserved independently',
  );
  assert.equal(switchedRes.dataSourceKind, 'UNAVAILABLE', 'F21: mixed-dataset route must NOT be LIVE_PROVIDER');
  assert.equal(switchedRes.provenanceEvidence?.verified, false);
  assert.ok(switchedRes.provenanceEvidence?.reasons.includes('MULTI_LEG_PROVENANCE_MISMATCH'));
  assert.equal(switchedRes.alternatives[0]?.routeConfidence, 'UNAVAILABLE');

  // Rev 1 (superseded by rev 2)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      listingId: sharedListingId,
      providerId: 'CUSTOM',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: validatedCustomRes.status,
      selectedAlternativeId: validatedCustomRes.selectedAlternativeId,
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '440.000',
      revisionNumber: 1,
      responseSnapshot: validatedCustomRes as unknown as Prisma.InputJsonObject,
    },
  });
  // Rev 2 (winning verified CUSTOM response produced by REAL adapter+engine execution!)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      listingId: sharedListingId,
      providerId: 'CUSTOM',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: validatedCustomRes.status,
      selectedAlternativeId: validatedCustomRes.selectedAlternativeId,
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '452.500',
      revisionNumber: 2,
      responseSnapshot: validatedCustomRes as unknown as Prisma.InputJsonObject,
    },
  });
  // F19 Negative: Synthetic contract fixture (FIXTURE_SYNTHETIC) persisted in DB must NEVER enter trusted geometry
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'FIXTURE',
      dataSourceKind: 'FIXTURE_SYNTHETIC',
      routeStatus: parsedContractFixture.status,
      selectedAlternativeId: parsedContractFixture.selectedAlternativeId,
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'EUR',
      totalDistanceKm: '600.000',
      revisionNumber: 1,
      responseSnapshot: parsedContractFixture as unknown as Prisma.InputJsonObject,
    },
  });

  // Negative 1: fake-positive label 'fixture-road' + 'LIVE_COMMERCIAL' + 'VERIFIED' (MUST be excluded as UNTRUSTED!)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'fixture-road',
      dataSourceKind: 'LIVE_COMMERCIAL',
      routeStatus: 'VERIFIED',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: { geometry: { type: 'LineString', coordinates: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]] } },
    },
  });
  // Negative 2: FIXTURE provider (synthetic test-only)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'FIXTURE',
      dataSourceKind: 'FIXTURE_SYNTHETIC',
      routeStatus: 'OK',
      selectedAlternativeId: 'alt-1',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: makeRealRouteResponse({
        provider: 'FIXTURE',
        dataSourceKind: 'FIXTURE_SYNTHETIC',
        status: 'OK',
        geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
      }),
    },
  });
  // Negative 3: Unknown provider claiming LIVE_PROVIDER
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'UNKNOWN_PROVIDER',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'OK',
      selectedAlternativeId: 'alt-1',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: makeRealRouteResponse({
        provider: 'UNKNOWN_PROVIDER',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'OK',
        geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
      }),
    },
  });
  // Negative 4: Unverified status (UNAVAILABLE)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'HERE',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'UNAVAILABLE',
      selectedAlternativeId: 'alt-1',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: makeRealRouteResponse({
        provider: 'HERE',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'UNAVAILABLE',
        geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
      }),
    },
  });
  // Negative 5: 3+ strictly collinear points (real schema-valid verified CUSTOM clone -> MUST hit excludedNonRoadCount!)
  const collinearSnap = structuredClone(validatedCustomRes) as unknown as Record<string, unknown>;
  (((collinearSnap.alternatives as Array<Record<string, unknown>>)[0].legs) as Array<Record<string, unknown>>)[0].geometry = [
    [29.0, 40.0],
    [30.0, 40.0],
    [31.0, 40.0],
    [32.0, 40.0],
  ];
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'CUSTOM',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: validatedCustomRes.status,
      selectedAlternativeId: validatedCustomRes.selectedAlternativeId,
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '400.000',
      revisionNumber: 1,
      responseSnapshot: collinearSnap as Prisma.InputJsonObject,
    },
  });
  // Negative 6: Malformed out-of-range coordinate (real schema-valid verified CUSTOM clone -> MUST hit excludedNonRoadCount!)
  const malformedCoordSnap = structuredClone(validatedCustomRes) as unknown as Record<string, unknown>;
  (((malformedCoordSnap.alternatives as Array<Record<string, unknown>>)[0].legs) as Array<Record<string, unknown>>)[0].geometry = [
    [29.0, 41.0],
    [999, 40.5],
    [32.85, 39.92],
  ];
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'CUSTOM',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: validatedCustomRes.status,
      selectedAlternativeId: validatedCustomRes.selectedAlternativeId,
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '400.000',
      revisionNumber: 1,
      responseSnapshot: malformedCoordSnap as Prisma.InputJsonObject,
    },
  });

  // F12 Negative 7: CUSTOM excluded until independent gateway/dataset/license provenance is verified & persisted
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'CUSTOM',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'OK',
      selectedAlternativeId: 'alt-1',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: makeRealRouteResponse({
        provider: 'CUSTOM',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'OK',
        geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
      }),
    },
  });
  // F13 Negative 8: DB providerId ('HERE') disagrees with responseSnapshot.providerUsed ('PTV_LOGISTICS')
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'HERE',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'OK',
      selectedAlternativeId: 'alt-1',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: makeRealRouteResponse({
        provider: 'PTV_LOGISTICS',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'OK',
        geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
      }),
    },
  });
  // F13 Negative 9: selectedAlternativeId missing from alternatives (MUST reject; NO silent fallback!)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'HERE',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'OK',
      selectedAlternativeId: 'missing-alt-999',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: makeRealRouteResponse({
        provider: 'HERE',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'OK',
        geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
      }),
    },
  });

  // F18 Negative 10: DB selectedAlternativeId = null vs response = 'alt-1' (MUST reject!)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'HERE',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'OK',
      selectedAlternativeId: null,
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: makeRealRouteResponse({
        provider: 'HERE',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'OK',
        geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
      }),
    },
  });
  // F18 Negative 11: DB selectedAlternativeId = 'alt-1' vs response = null (MUST reject!)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'HERE',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'OK',
      selectedAlternativeId: 'alt-1',
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: {
        ...(makeRealRouteResponse({
          provider: 'HERE',
          dataSourceKind: 'LIVE_PROVIDER',
          status: 'OK',
          geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]],
        }) as Record<string, unknown>),
        selectedAlternativeId: null,
      } as Prisma.InputJsonObject,
    },
  });
  // F18 Negative 12: Both selectedAlternativeId = null AND 2 isRecommended=true alternatives (ambiguous -> MUST reject!)
  await db.routeSnapshot.create({
    data: {
      organizationId: org.id,
      providerId: 'HERE',
      dataSourceKind: 'LIVE_PROVIDER',
      routeStatus: 'OK',
      selectedAlternativeId: null,
      vehicleProfileHash: 'h'.repeat(64),
      vehicleProfile: {},
      cpieEngineVersion: 'v2',
      currency: 'TRY',
      totalDistanceKm: '450.000',
      revisionNumber: 1,
      responseSnapshot: {
        status: 'OK',
        providerUsed: 'HERE',
        dataSourceKind: 'LIVE_PROVIDER',
        selectedAlternativeId: null,
        alternatives: [
          {
            alternativeId: 'a1', isRecommended: true, providerId: 'HERE', dataSourceKind: 'LIVE_PROVIDER', routeConfidence: 'VERIFIED_TRUCK_ROUTE',
            legs: [{ providerId: 'HERE', dataSourceKind: 'LIVE_PROVIDER', geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]] }],
          },
          {
            alternativeId: 'a2', isRecommended: true, providerId: 'HERE', dataSourceKind: 'LIVE_PROVIDER', routeConfidence: 'VERIFIED_TRUCK_ROUTE',
            legs: [{ providerId: 'HERE', dataSourceKind: 'LIVE_PROVIDER', geometry: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]] }],
          },
        ],
      } as Prisma.InputJsonObject,
    },
  });

  // F22 Negative 13..15: missing, blank, wrong-type selectedAlternativeId & schema-invalid snapshot
  const missingSelSnap = structuredClone(validatedCustomRes) as unknown as Record<string, unknown>;
  delete missingSelSnap.selectedAlternativeId;
  const blankSelSnap = { ...(structuredClone(validatedCustomRes) as unknown as Record<string, unknown>), selectedAlternativeId: '   ' };
  const wrongTypeSelSnap = { ...(structuredClone(validatedCustomRes) as unknown as Record<string, unknown>), selectedAlternativeId: 123 };
  for (const badSnap of [missingSelSnap, blankSelSnap, wrongTypeSelSnap]) {
    await db.routeSnapshot.create({
      data: {
        organizationId: org.id,
        providerId: 'CUSTOM',
        dataSourceKind: 'LIVE_PROVIDER',
        routeStatus: validatedCustomRes.status,
        selectedAlternativeId: validatedCustomRes.selectedAlternativeId,
        vehicleProfileHash: 'h'.repeat(64),
        vehicleProfile: {},
        cpieEngineVersion: 'v2',
        currency: 'TRY',
        totalDistanceKm: '452.500',
        revisionNumber: 1,
        responseSnapshot: badSnap as Prisma.InputJsonObject,
      },
    });
  }

  // F28..F33: REAL Python HTTP gateway contract test (stub Valhalla Actor) -> CustomRoutingAdapter -> TruckRoutingEngine!
  // Note: tests actual build_dataset.py + gateway.py HTTP serialization & artifact verification (not a live Valhalla runtime).
  const pyBin = ['python3', 'python'].find((bin) => spawnSync(bin, ['--version'], { stdio: 'ignore' }).status === 0);
  assert.ok(pyBin, 'Python runtime is required for real gateway-to-adapter contract verification');
  const realGwTmp = mkdtempSync(join(tmpdir(), 'fos-real-gw-'));
  const REAL_SRC_SHA = 'c'.repeat(64);
  const REAL_GW_VER = '20261226T010000Z-realgw';
  const gwDir = resolve(process.cwd(), '..', '..', 'infrastructure', 'valhalla');
  const pyScript = [
    'import json, sys, threading, types',
    'from http.server import ThreadingHTTPServer',
    'from pathlib import Path',
    `sys.path.insert(0, ${JSON.stringify(gwDir)})`,
    'class StubActor:',
    '  def __init__(self, cfg=None): pass',
    '  def route(self, r): return {"trip":{"legs":[{"summary":{"length":452.5,"time":20400,"has_toll":False,"has_ferry":False},"shape":"enc-real"}]}}',
    '  def trace_attributes(self, r): return {"edges":[]}',
    'stub = types.ModuleType("valhalla"); stub.Actor = StubActor; stub.ValhallaError = RuntimeError',
    'mid = types.ModuleType("valhalla.midgard"); ut = types.ModuleType("valhalla.midgard.utils"); ut.decode_polyline = lambda s, is3d=False: []',
    'sys.modules["valhalla"] = stub; sys.modules["valhalla.midgard"] = mid; sys.modules["valhalla.midgard.utils"] = ut',
    'import build_dataset, gateway',
    'gateway.decode_valhalla_shape = lambda s: [[29.0, 41.0], [29.9, 40.76], [31.1, 40.68], [32.85, 39.92]]',
    `root = Path(${JSON.stringify(realGwTmp)})`,
    'ds = root / "datasets" / "tr-real-v1"; (ds / "tiles").mkdir(parents=True); (ds / "tiles" / "0.gph").write_bytes(b"real-artifact-bytes")',
    '(ds / "valhalla.json").write_text(\'{"mjolnir":{"tile_dir":"tiles"}}\', encoding="utf-8")',
    '(ds / "places.json").write_text(json.dumps({"İstanbul":[{"name":"İstanbul","lat":41.0,"lng":29.0,"place":"city","osmId":1}],"Ankara":[{"name":"Ankara","lat":39.92,"lng":32.85,"place":"city","osmId":2}]}), encoding="utf-8")',
    'art_files, art_sha = build_dataset.compute_artifact_manifest(ds)',
    `manifest = {"datasetId":"tr-real-v1","datasetVersion":"${REAL_GW_VER}","artifactFiles":art_files,"artifactSha256":art_sha,"region":"turkey","regionLabel":"Turkey","coverageBbox":[25.5,35.8,44.9,42.2],"engineVersion":"3.9.3","tileCount":1,"osmMd5":"${MD5_HEX}","osmMd5Verified":True,"osmSha256":"${REAL_SRC_SHA}","license":"ODbL-1.0","attribution":"© OpenStreetMap contributors"}`,
    '(ds / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")',
    'build_dataset.activate_dataset(root, "tr-real-v1")',
    'st = gateway.GatewayState(root, max_alternates=1)',
    'srv = ThreadingHTTPServer(("127.0.0.1", 0), gateway.make_handler(st, None, {"127.0.0.1"}))',
    'print(f"PORT={srv.server_address[1]} ART={art_sha}", flush=True)',
    'srv.serve_forever()',
  ].join('\n');
  const gwProc = spawn(pyBin, ['-c', pyScript], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const { realPort, realArtSha } = await new Promise<{ realPort: number; realArtSha: string }>((resPort, rejPort) => {
      let out = '';
      let err = '';
      const timer = setTimeout(() => rejPort(new Error(`Python gateway timeout: ${err}`)), 8000);
      gwProc.stdout.on('data', (chunk) => {
        out += chunk.toString();
        const m = out.match(/PORT=(\d+) ART=([0-9a-f]{64})/);
        if (m) {
          clearTimeout(timer);
          resPort({ realPort: Number(m[1]), realArtSha: m[2] });
        }
      });
      gwProc.stderr.on('data', (chunk) => { err += chunk.toString(); });
      gwProc.once('exit', (code) => { clearTimeout(timer); rejPort(new Error(`Python gateway exited ${code}: ${err}`)); });
    });
    assert.notEqual(realArtSha, REAL_SRC_SHA, 'F32: artifactSha256 must hash routing artifacts, not source PBF');
    // Passing source PBF osmSha256 as the trust anchor MUST fail!
    const wrongAnchorEngine = new TruckRoutingEngine({
      adapters: [new CustomRoutingAdapter({
        baseUrl: `http://127.0.0.1:${realPort}`,
        allowInsecureLoopback: true,
        expectedGatewayIdentity: 'valhalla:3.9.3',
        expectedDatasetId: 'tr-real-v1',
        expectedDatasetChecksum: REAL_SRC_SHA,
      })],
      primaryProvider: 'CUSTOM',
    });
    const wrongAnchorRes = await wrongAnchorEngine.calculateRoutes(routeReq, routeCtx);
    assert.equal(wrongAnchorRes.dataSourceKind, 'UNAVAILABLE', 'F32: source PBF osmSha256 must NOT satisfy artifactSha256 trust anchor');

    const realGwEngine = new TruckRoutingEngine({
      adapters: [new CustomRoutingAdapter({
        baseUrl: `http://127.0.0.1:${realPort}`,
        allowInsecureLoopback: true,
        expectedGatewayIdentity: 'valhalla:3.9.3',
        expectedDatasetId: 'tr-real-v1',
        expectedDatasetChecksum: realArtSha,
      })],
      primaryProvider: 'CUSTOM',
    });
    const realGwRes = await realGwEngine.calculateRoutes(routeReq, routeCtx);
    assert.equal(realGwRes.dataSourceKind, 'LIVE_PROVIDER', 'F28/F29/F30/F32/F33: Python gateway HTTP contract must verify end-to-end');
    assert.equal(realGwRes.provenanceEvidence?.verified, true);
    assert.equal(realGwRes.provenanceEvidence?.trustAnchorVerified, true);
    assert.equal(realGwRes.provenanceEvidence?.checksumAlgorithm, 'SHA256');
    assert.equal(realGwRes.provenanceEvidence?.datasetId, 'tr-real-v1');
    assert.equal(realGwRes.provenanceEvidence?.datasetVersion, REAL_GW_VER);
    assert.equal(realGwRes.provenanceEvidence?.datasetChecksum, realArtSha);
    // Real gateway.py /geocode honestly returns UNVERIFIED/APPROXIMATE precision (never fakes GATE_EXACT),
    // so TruckRoutingEngine rightly labels routeConfidence APPROXIMATE_CITY_LEVEL_ROUTE even with verified provenance.
    assert.equal(realGwRes.alternatives[0]?.routeConfidence, 'APPROXIMATE_CITY_LEVEL_ROUTE');
  } finally {
    gwProc.kill();
    rmSync(realGwTmp, { recursive: true, force: true });
  }

  // F12/F16/F17/F20/F23/F24/F26/F29/F30/F32/F33: Direct verifyCustomGatewayProvenance() checks
  assert.equal(verifyCustomGatewayProvenance(validHealth, validProv, { expectedGatewayIdentity: goodGateway, expectedDatasetId: 'tr-marmara-v1', expectedDatasetChecksum: VALID_SHA }).verified, true);
  assert.equal(verifyCustomGatewayProvenance(validHealth, validProv).verified, false, 'Missing trust anchors must fail closed');
  assert.equal(verifyCustomGatewayProvenance(validHealth, validProv, { expectedGatewayIdentity: goodGateway, expectedDatasetChecksum: VALID_SHA }).verified, false, 'Missing expectedDatasetId must fail closed');
  assert.equal(verifyCustomGatewayProvenance({ ...validHealth, artifactSha256: undefined, osmSha256: VALID_SHA, osmMd5: MD5_HEX, osmMd5Verified: true }, { ...validProv, manifest: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, artifactFiles: validArtifactFiles, osmMd5: MD5_HEX, osmSha256: VALID_SHA, license: 'ODbL-1.0' }, activePointer: { datasetId: 'tr-marmara-v1', datasetVersion: VALID_VERSION, osmMd5: MD5_HEX, osmSha256: VALID_SHA } }, { expectedGatewayIdentity: goodGateway, expectedDatasetId: 'tr-marmara-v1', expectedDatasetChecksum: VALID_SHA }).verified, false);
  assert.equal(verifyCustomGatewayProvenance({ ...validHealth, license: 'COMMERCIAL_LICENSED' }, { ...validProv, manifest: { ...validProv.manifest, license: 'COMMERCIAL_LICENSED' } }, { expectedGatewayIdentity: goodGateway, expectedDatasetId: 'tr-marmara-v1', expectedDatasetChecksum: VALID_SHA, allowedLicenses: ['COMMERCIAL_LICENSED'] }).verified, false);
  assert.equal(verifyCustomGatewayProvenance(validHealth, { ...validProv, activePointer: { datasetId: 'other', datasetVersion: VALID_VERSION, artifactSha256: VALID_SHA } }, { expectedGatewayIdentity: goodGateway, expectedDatasetId: 'tr-marmara-v1', expectedDatasetChecksum: VALID_SHA }).verified, false);
  assert.equal(verifyCustomGatewayProvenance(validHealth, { ...validProv, activePointer: { datasetId: 'tr-marmara-v1', datasetVersion: 'other-ver', artifactSha256: VALID_SHA } }, { expectedGatewayIdentity: goodGateway, expectedDatasetId: 'tr-marmara-v1', expectedDatasetChecksum: VALID_SHA }).verified, false);
  assert.equal(verifyCustomGatewayProvenance({ ...validHealth, datasetVersion: '' }, validProv, { expectedGatewayIdentity: goodGateway, expectedDatasetId: 'tr-marmara-v1', expectedDatasetChecksum: VALID_SHA }).verified, false);

  const segRes = await http.get(`${api}/admin/geospatial/segments`).set(headers).expect(200);
  assert.equal(segRes.body.status, 'VERIFIED');
  assert.equal(segRes.body.validGeometrySegments, 1, 'Only latest trust-anchor-verified CUSTOM route from real adapter+engine must pass');
  assert.equal(segRes.body.excludedUntrustedCount, 14, 'All untrusted/unverified/mismatched/missing/blank/wrong-type snapshots must be excluded');
  assert.equal(segRes.body.excludedNonRoadCount, 2, '3+ collinear points and malformed coords must be excluded');
  assert.equal(segRes.body.geojsonFeatures[0].properties.providerId, 'CUSTOM');
  assert.equal(segRes.body.geojsonFeatures[0].properties.totalDistanceKm, '452.500');
  assert.equal(segRes.body.roadTrafficDensityStatus, 'UNAVAILABLE_NO_LICENSED_LIVE_FEED');

  // ── F02 / F06: Shared Decimal reconciliation + strict actual currency validation + deferred recognition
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
    estCurrency?: string;
    estBasis?: string;
    actCost: string;
    actBasis?: string;
    actCurrency?: string;
  }> = [
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: ' try ' }, // F06: lowercase + whitespace normalized!
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1050.00', actBasis: 'NET', actCurrency: 'TRY' },
    // Invalid rows covering every exclusion reason:
    { estCost: '1000.00', estBasis: 'NET', actCost: 'not-a-num', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: undefined, actCost: '1000.00', actBasis: 'NET', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1000.00', actBasis: 'GROSS', actCurrency: 'TRY' },
    { estCost: '1000.00', estBasis: 'NET', actCost: '1000.00', actBasis: 'NET', actCurrency: undefined }, // missing
    { estCost: '1000.00', estBasis: 'NET', actCost: '1000.00', actBasis: 'NET', actCurrency: '   ' },     // blank
    { estCost: '1000.00', estBasis: 'NET', actCost: '1000.00', actBasis: 'NET', actCurrency: 'TR1' },     // malformed
    { estCost: '1000.00', estBasis: 'NET', actCost: '1000.00', actBasis: 'NET', actCurrency: 'EUR' },     // mismatched
    { estCost: '1000.00', estCurrency: 'ZZZ', estBasis: 'NET', actCost: '1000.00', actBasis: 'NET', actCurrency: 'ZZZ' }, // F11 unsupported est
    { estCost: '1000.00', estCurrency: 'TRY', estBasis: 'NET', actCost: '1000.00', actBasis: 'NET', actCurrency: 'ABC' }, // F11 unsupported act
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
        currency: s.estCurrency ?? 'TRY',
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
          input: s.actCurrency !== undefined ? { currency: s.actCurrency } : {},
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
    missingCurrency: 3,
    unsupportedCurrency: 2,
    mismatchedCurrency: 1,
  });
  assert.equal(calRes.body.excludedMalformedCount, 9);
  assert.equal(calRes.body.rows[0].estimated, '5000.00');
  assert.equal(calRes.body.rows[0].actual, '5250.00');
  assert.equal(calRes.body.rows[0].mae, '50.00');
  assert.equal(calRes.body.rows[0].bias, '-50.00');
  assert.deepEqual(ovRes.body.reconciled, calRes.body.rows, 'overview and cpie-calibration must share identical calculation');

  // Deferred revenue recognition idempotency (2400 -> 4000)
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
  assert.ok(rec1.body.postedCount >= 1);
  const rec2 = await http
    .post(`${api}/admin/corporate-finance/recognize-deferred`)
    .set(headers)
    .send({ recognitionMonth: recMonth, currency: 'TRY' })
    .expect(201);
  assert.equal(rec2.body.postedCount, 0);

  // ── F03 / F08 / F15: Authoritative pool-safe freightos.app_env replacement (strips conflicting options!)
  const rewrittenUrl = withAppEnvOption(
    'postgresql://u:p@127.0.0.1:55781/freightos_test?schema=public&options=-c%20statement_timeout%3D5000%20-c%20freightos.app_env%3Dproduction%20--freightos.app_env%3Dstaging',
    'test',
  );
  assert.ok(rewrittenUrl.includes('statement_timeout%3D5000'), 'Unrelated PG options must be preserved');
  assert.ok(!rewrittenUrl.includes('production') && !rewrittenUrl.includes('staging'), 'Conflicting freightos.app_env values must be stripped');
  assert.ok(rewrittenUrl.includes('freightos.app_env%3Dtest') && !rewrittenUrl.includes('+'), 'Must emit %20-encoded authoritative env');

  const plusRewritten = withAppEnvOption('postgresql://u:p@127.0.0.1:55781/freightos_test?options=-c+freightos.app_env%3Dproduction', 'test');
  assert.ok(!plusRewritten.includes('production') && plusRewritten.includes('freightos.app_env%3Dtest'));

  const conflictDb = new PrismaClient({
    datasourceUrl: withAppEnvOption(
      `${process.env.DATABASE_URL!}${process.env.DATABASE_URL!.includes('?') ? '&' : '?'}options=-c%20freightos.app_env%3Dproduction`,
      'test',
    ),
  });
  try {
    const conflictChecks = (await Promise.all(
      Array.from({ length: 4 }, () => conflictDb.$queryRaw`SELECT current_setting('freightos.app_env', true) AS env`),
    )) as Array<Array<{ env: string }>>;
    for (const r of conflictChecks) {
      assert.equal(r[0].env, 'test', 'Conflicting URL option must be overridden on every pooled connection');
    }
  } finally {
    await conflictDb.$disconnect();
  }

  const poolChecks = await Promise.all(
    Array.from({ length: 4 }, () => appDb.$queryRaw`SELECT current_setting('freightos.app_env', true) AS env`),
  ) as Array<Array<{ env: string }>>;
  for (const r of poolChecks) {
    assert.equal(r[0].env, 'test', 'Every pooled Database connection must automatically carry freightos.app_env=test');
  }

  // Normal appDb writes (NO manual set_config, NO isTest metadata!)
  const meterKey = `a05fix-meter-${runTag}`;
  await appDb.serviceMeterEvent.create({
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
  const bidId = randomUUID();
  const bookingId = randomUUID();
  await appDb.marketListingRevision.create({
    data: {
      listingId: sharedListingId,
      version: 1,
      actorId: adminUser.id,
      terms: {},
    },
  });
  await appDb.freightBid.create({
    data: {
      id: bidId,
      listingId: sharedListingId,
      carrierId: org.id,
      listingVersion: 1,
      version: 1,
      authorParty: 'CARRIER',
      terms: {},
      validUntil: new Date('2030-01-01'),
    },
  });
  await appDb.marketBidRevision.create({
    data: {
      bidId,
      version: 1,
      listingVersion: 1,
      actorId: adminUser.id,
      authorParty: 'CARRIER',
      requestKey: randomUUID(),
      terms: {},
    },
  });
  await appDb.transportBooking.create({
    data: {
      id: bookingId,
      listingId: sharedListingId,
      bidId,
      carrierId: org.id,
      bidVersion: 1,
      listingVersion: 1,
      status: 'PENDING',
      expiresAt: new Date('2030-01-01'),
      selectedBy: adminUser.id,
      snapshot: {},
    },
  });
  const autoFreightId = randomUUID();
  const autoTripId = randomUUID();
  await appDb.freightListing.create({
    data: {
      id: autoFreightId,
      organizationId: org.id,
      originCity: 'Bursa',
      originCountry: 'TR',
      destinationCity: 'İzmir',
      destinationCountry: 'TR',
      cargo: 'AutoEnv',
      pickupDate: new Date('2026-01-12'),
      weightKg: 10000,
      rateAmount: '1000.00',
      currency: 'TRY',
    },
  });
  await appDb.trip.create({
    data: {
      id: autoTripId,
      organizationId: org.id,
      reference: `AE-${runTag}`,
      freightId: autoFreightId,
      vehicleId: vehicle.id,
      driverId: driver.id,
      snapshot: {}, // NO isTest metadata!
      vehiclePlate: vehicle.plate,
      driverName: 'Deniz Kaya',
      plannedPickup: new Date('2026-01-12T08:00:00Z'),
      plannedDelivery: new Date('2026-01-12T16:00:00Z'),
      status: 'PLANNED',
    },
  });

  const envEvts = (await db.$queryRaw`
    SELECT idempotency_key AS k, is_test, is_demo
    FROM admin_domain_events_v1
    WHERE idempotency_key IN (${`METER:${meterKey}`}, ${`BID:${bidId}:v1:SUBMITTED`}, ${`BOOKING:${bookingId}:PENDING`}, ${`TRIP:${autoTripId}:v1:PLANNED`})
  `) as Array<{ k: string; is_test: boolean; is_demo: boolean }>;
  assert.equal(envEvts.length, 4, 'All 4 capture triggers must emit domain events');
  for (const e of envEvts) {
    assert.equal(e.is_test, true, `Event ${e.k} must automatically be tagged is_test=true in NODE_ENV=test`);
  }

  // Normal HTTP API write to /admin/domain-events must NOT leak into production pilot-outcomes
  const poKey = `a05fix-po-${runTag}`;
  await http
    .post(`${api}/admin/domain-events`)
    .set(headers)
    .send({
      idempotencyKey: poKey,
      domain: 'PILOT_OUTCOME',
      eventType: 'TEST_LEAK_CHECK',
      occurredAt: '2026-01-15T12:00:00Z',
      provenance: 'MANUAL_WITH_EVIDENCE',
      currency: 'TRY',
      amountNumeric: '999.00',
    })
    .expect(201);
  const [poRow] = (await db.$queryRaw`
    SELECT is_test FROM admin_domain_events_v1 WHERE idempotency_key = ${poKey}
  `) as Array<{ is_test: boolean }>;
  assert.equal(poRow?.is_test, true, 'API domain-events write in NODE_ENV=test must be tagged is_test=true');
  const poList = await http.get(`${api}/admin/pilot-outcomes`).set(headers).expect(200);
  assert.ok(
    !(poList.body.rows as Array<{ entityId?: string; eventType?: string }>).some((r) => r.eventType === 'TEST_LEAK_CHECK'),
    'Test-environment PILOT_OUTCOME must NEVER leak into production pilot-outcomes read',
  );

  // ── F09: Automatic bounded retention purge via FieOutboxWorker.tick()
  const expListingId = randomUUID();
  await appDb.marketplaceListing.create({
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
  // Insert 3 expired events + 1 non-expired event
  await db.$executeRaw`
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, event_type, event_at, oc, dc, origin_geo_id, destination_geo_id,
      origin, destination, category_norm, title_norm, mode, currency, is_current, retention_expires_at
    ) VALUES
      (${`exp1-${runTag}`}, ${org.id}::uuid, ${expListingId}::uuid, 'ADVERTISED', '2024-01-10T10:00:00Z'::timestamptz, 'TR', 'TR', 'TR-34', 'TR-06', 'İstanbul', 'Ankara', 'gida', 'a', 'FTL', 'TRY', false, now() - interval '3 days'),
      (${`exp2-${runTag}`}, ${org.id}::uuid, ${expListingId}::uuid, 'ADVERTISED', '2024-01-10T11:00:00Z'::timestamptz, 'TR', 'TR', 'TR-34', 'TR-06', 'İstanbul', 'Ankara', 'gida', 'b', 'FTL', 'TRY', false, now() - interval '2 days'),
      (${`exp3-${runTag}`}, ${org.id}::uuid, ${expListingId}::uuid, 'ADVERTISED', '2024-01-10T12:00:00Z'::timestamptz, 'TR', 'TR', 'TR-34', 'TR-06', 'İstanbul', 'Ankara', 'gida', 'c', 'FTL', 'TRY', false, now() - interval '1 day'),
      (${`keep-${runTag}`}, ${org.id}::uuid, ${expListingId}::uuid, 'ADVERTISED', '2024-01-10T13:00:00Z'::timestamptz, 'TR', 'TR', 'TR-34', 'TR-06', 'İstanbul', 'Ankara', 'gida', 'd', 'FTL', 'TRY', false, now() + interval '30 days')
  `;
  // Mark trigger outbox DONE, test bounded batch=2 directly
  await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET status = 'DONE' WHERE tenant = ${org.id}::uuid AND event_day = '2024-01-10'::date`;
  const [boundedPurge] = (await db.$queryRaw`SELECT fie_purge_expired_retention_v2(2) AS cnt`) as Array<{ cnt: number }>;
  assert.equal(boundedPurge.cnt, 2, 'Bounded batch=2 must delete exactly 2 expired rows');
  const [pendingPurge] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt FROM fie_rollup_outbox_v2 WHERE tenant = ${org.id}::uuid AND reason = 'RETENTION_PURGE' AND status = 'PENDING'
  `) as Array<{ cnt: number }>;
  assert.ok(pendingPurge.cnt >= 1, 'Purge must enqueue affected bucket BEFORE delete');

  // Automatic worker.tick() purges the remaining 1 expired row, refreshes the bucket, and leaves non-expired row
  const tick1 = await worker.tick();
  assert.equal(tick1.purged, 1, 'Automatic worker.tick() must purge remaining expired row');
  assert.ok((tick1.bucketsRefreshed ?? 0) >= 1, 'Worker must refresh affected bucket in the same tick');
  const [keepRow] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt FROM fie_lifecycle_events_v2 WHERE event_key = ${`keep-${runTag}`}
  `) as Array<{ cnt: number }>;
  assert.equal(keepRow.cnt, 1, 'Non-expired row must remain untouched');
  const tick2 = await worker.tick();
  assert.equal(tick2.purged, 0, 'Repeat worker.tick() must be idempotent');

  // ── F04 / F10: Signals freshness + SAVEPOINT isolation + clear stale last_error ONLY on clean recovery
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
  await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET status = 'DONE' WHERE status IN ('PENDING','FAILED')`;
  await db.$executeRaw`
    INSERT INTO fie_pipeline_status_v2 (worker_name, last_run_at, last_success_at, last_processed_count, last_error)
    VALUES ('fie_outbox_v3', now(), now(), 1, NULL)
    ON CONFLICT (worker_name) DO UPDATE SET last_run_at = now(), last_success_at = now(), last_error = NULL
  `;
  const sigGap = await http.get(`${api}/admin/geospatial/signals`).set(headers).expect(200);
  assert.equal(sigGap.body.status, 'INSUFFICIENT_DATA');
  assert.equal(sigGap.body.forecast, null);

  await db.$executeRaw`UPDATE fie_pipeline_status_v2 SET last_success_at = now() - interval '2 hours' WHERE worker_name = 'fie_outbox_v3'`;
  const dqStale = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqStale.body.pipeline.freshnessState, 'STALE');

  // F10: Inject worker-level error -> DEGRADED -> clean worker.tick() clears last_error -> FRESH!
  await db.$executeRaw`
    UPDATE fie_pipeline_status_v2 SET last_success_at = now(), last_error = 'INJECTED_WORKER_TIMEOUT'
    WHERE worker_name = 'fie_outbox_v3'
  `;
  const dqErr = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqErr.body.pipeline.freshnessState, 'DEGRADED');
  assert.equal(dqErr.body.pipeline.lastError, 'INJECTED_WORKER_TIMEOUT');

  const recTick = await worker.tick();
  assert.equal(recTick.failed, 0);
  const dqRec = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqRec.body.pipeline.lastError, null, 'Clean recovery tick must clear stale last_error');
  assert.equal(dqRec.body.pipeline.freshnessState, 'FRESH', 'Recovered pipeline must return to FRESH');

  // Injected SQL outbox failure preserves active error & isolates sibling valid bucket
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
  await appDb.marketplaceListing.createMany({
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
  assert.ok(jobRes.body.failed >= 1);
  assert.ok(jobRes.body.bucketsRefreshed >= 1);
  const dqAfterFail = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqAfterFail.body.pipeline.freshnessState, 'DEGRADED');
  assert.ok(String(dqAfterFail.body.pipeline.lastError ?? '').includes('INJECTED_SAVEPOINT_TEST_ERROR'));

  // Remove fault & trigger, retry failed job -> recovers cleanly to FRESH with lastError=null!
  await db.$executeRaw`DROP TRIGGER IF EXISTS trg_a05fix_fail_outbox ON fie_bucket_rollup_v3`;
  await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET next_attempt_at = now() - interval '1 second' WHERE tenant = ${org.id}::uuid AND event_day = ${failDay}::date`;
  const healTick = await worker.tick();
  assert.equal(healTick.failed, 0);
  const dqHealed = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqHealed.body.pipeline.lastError, null);
  assert.equal(dqHealed.body.pipeline.freshnessState, 'FRESH');

  // F14: Exhausted retry (attempts >= 5) AND delayed retry (next_attempt_at > now()) MUST keep last_error & DEGRADED!
  await db.$executeRaw`
    INSERT INTO fie_rollup_outbox_v2 (tenant, event_day, reason, status, attempts, next_attempt_at, last_error)
    VALUES (${org.id}::uuid, '2025-05-07'::date, 'TEST_EXHAUSTED', 'FAILED', 5, now() - interval '1 minute', 'EXHAUSTED_ROW_ERR')
  `;
  await worker.tick();
  const dqExhausted = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqExhausted.body.pipeline.freshnessState, 'DEGRADED', 'Exhausted FAILED row must keep pipeline DEGRADED');
  assert.equal(dqExhausted.body.pipeline.lastError, 'EXHAUSTED_ROW_ERR', 'Must preserve exhausted failure error');

  await db.$executeRaw`DELETE FROM fie_rollup_outbox_v2 WHERE tenant = ${org.id}::uuid AND event_day = '2025-05-07'::date`;
  await db.$executeRaw`
    INSERT INTO fie_rollup_outbox_v2 (tenant, event_day, reason, status, attempts, next_attempt_at, last_error)
    VALUES (${org.id}::uuid, '2025-05-08'::date, 'TEST_DELAYED', 'FAILED', 1, now() + interval '1 hour', 'DELAYED_ROW_ERR')
  `;
  await worker.tick();
  const dqDelayed = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqDelayed.body.pipeline.freshnessState, 'DEGRADED', 'Delayed FAILED row must keep pipeline DEGRADED');
  assert.equal(dqDelayed.body.pipeline.lastError, 'DELAYED_ROW_ERR', 'Must preserve delayed failure error');

  // Once delayed row executes cleanly, pipeline recovers to FRESH with lastError=null!
  await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET next_attempt_at = now() - interval '1 second' WHERE tenant = ${org.id}::uuid AND event_day = '2025-05-08'::date`;
  await worker.tick();
  const dqFinalHeal = await http.get(`${api}/admin/data-quality`).set(headers).expect(200);
  assert.equal(dqFinalHeal.body.pipeline.lastError, null);
  assert.equal(dqFinalHeal.body.pipeline.freshnessState, 'FRESH');

  // ── F05: 5+ org platform privacy, page>1 blocked, filter_hash canonicalization, per-metric suppression
  const allFive = [org.id, ...extraOrgs];
  const platDay = monthStr(-1);
  for (let i = 0; i < allFive.length; i++) {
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

  await http.get(`${api}/admin/platform-overview?period=month&page=1`).set(headers).expect(200);
  const page2 = await http.get(`${api}/admin/platform-overview?period=month&page=2`).set(headers).expect(400);
  assert.equal(page2.body.statusCode, 400);
  assert.equal(page2.body.code, 'INVALID_REQUEST');

  await http.get(`${api}/admin/platform-overview?period=month&city=Bursa&direction=outbound&dateFrom=${platDay}&dateTo=${platDay}`).set(headers).expect(200);
  await http.get(`${api}/admin/platform-overview?period=month&city=Bursa&direction=inbound&dateFrom=${platDay}&dateTo=${platDay}`).set(headers).expect(200);
  const hashes = (await db.$queryRaw`
    SELECT DISTINCT filter_hash FROM platform_privacy_audit_v2
    WHERE actor_id = ${adminUser.id}::uuid
    ORDER BY filter_hash
  `) as Array<{ filter_hash: string }>;
  assert.ok(hashes.length >= 2);

  const plat = await http
    .get(`${api}/admin/platform-overview?period=month&product=OTOMOTIV.${runTag}&dateFrom=${platDay}&dateTo=${platDay}`)
    .set(headers)
    .expect(200);
  assert.equal(plat.body.coverage.truncated, false);
  assert.equal(plat.body.coverage.hasSuppressedData, false);
  assert.equal(plat.body.rows.length, 1);
  assert.equal(plat.body.rows[0].n, 10);
  assert.equal(plat.body.rows[0].rate, null);

  const platSup = await http
    .get(`${api}/admin/platform-overview?period=month&dateFrom=${platDay}&dateTo=${platDay}`)
    .set(headers)
    .expect(200);
  assert.equal(platSup.body.coverage.hasSuppressedData, true);
  assert.equal(platSup.body.totalListings, null);
});
