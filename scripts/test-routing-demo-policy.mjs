import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './turkey-coverage') {
      return nextResolve('./turkey-coverage.ts', context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) {
      const source = `export default ${readFileSync(fileURLToPath(url), 'utf8')};`;
      return { format: 'module', shortCircuit: true, source };
    }
    return nextLoad(url, context);
  },
});

const require = createRequire(import.meta.url);
const { QuotaTracker } = require('../packages/routing/dist/index.js');

const policy = await import('../apps/web/src/app/api/_lib/routing-demo-policy.ts');
const trCov = await import('../apps/web/src/app/api/_lib/turkey-coverage.ts');

const {
  GLOBAL_DAILY_BUDGET,
  GLOBAL_QUOTA_KEY,
  SESSION_DAILY_BUDGET,
  AtomicDemoQuotaCoordinator,
  DatasetScopedRouteCache,
  buildDemoSessionCookie,
  getServerQuotaState,
  hasVerifiedCalculateProvenance,
  hasVerifiedReturnCompareProvenance,
  normalizeValhallaAlternative,
  resolveDemoSessionId,
  validateCalculateResponseCoverage,
  validateReturnCompareCoverage,
} = policy;
const { isInsideTurkeyPolygon, TURKEY_OUTER_BBOX, TURKEY_BOUNDARY_METADATA } = trCov;

const baseAlt = (overrides = {}) => ({
  providerRouteId: 'alt-1',
  label: 'Turkey Valhalla · 1 (CHEAPEST, 32.5t)',
  distanceKm: 510.6,
  drivingMinutes: 290,
  geometry: [[28.975872, 41.006381], [32.85411, 39.92077]],
  segments: [
    {
      segmentId: 'seg-1',
      sequence: 0,
      countryCode: 'TR',
      roadName: 'O-4',
      roadClass: 'MOTORWAY',
      isTollRoad: true,
      distanceKm: 510.6,
      drivingMinutes: 290,
      trafficDelayIncludedInEta: false,
      trafficDelayMinutesIncluded: 0,
      elevationGainM: null,
      averageGradePct: null,
      borderWaitMinutes: null,
    },
  ],
  countryStats: [
    { countryCode: 'TR', distanceKm: 510.6, tollRoadKm: 400, freeRoadKm: 110.6, unknownTollKm: 0 },
  ],
  tollEvents: [],
  restrictionSignals: [],
  checkedDimensions: ['HEIGHT_MM'],
  objectiveHint: 'CHEAPEST',
  warnings: ['TOLL_COVERAGE_PARTIAL'],
  ...overrides,
});

test('authoritative OSM Türkiye relation/174737 boundary covers islands, coasts, borders, ferries and excludes neighbors', () => {
  assert.equal(TURKEY_BOUNDARY_METADATA.osmRelationId, 174737);
  assert.equal(TURKEY_BOUNDARY_METADATA.license, 'ODbL-1.0');
  assert.ok(TURKEY_BOUNDARY_METADATA.vertexCount >= 3000);

  // Mainland & provincial centers
  assert.equal(isInsideTurkeyPolygon(41.006381, 28.975872), true); // İstanbul
  assert.equal(isInsideTurkeyPolygon(39.92077, 32.85411), true); // Ankara
  assert.equal(isInsideTurkeyPolygon(41.677129, 26.555715), true); // Edirne
  assert.equal(isInsideTurkeyPolygon(37.575278, 43.738056), true); // Hakkâri
  assert.equal(isInsideTurkeyPolygon(36.202104, 36.160452), true); // Hatay / Antakya

  // Border districts, coastal tips, islands, and ferry terminals
  assert.equal(isInsideTurkeyPolygon(41.7166, 26.3541), true); // Kapıkule gate (within simplification tolerance)
  assert.equal(isInsideTurkeyPolygon(41.7168, 26.3585), true); // Kapıkule TR side
  assert.equal(isInsideTurkeyPolygon(40.9168, 26.3822), true); // İpsala
  assert.equal(isInsideTurkeyPolygon(41.3905, 41.4222), true); // Hopa
  assert.equal(isInsideTurkeyPolygon(41.5162, 41.5515), true); // Sarp (TR side)
  assert.equal(isInsideTurkeyPolygon(35.9016, 36.0609), true); // Yayladağı
  assert.equal(isInsideTurkeyPolygon(37.3052, 44.574), true); // Şemdinli
  assert.equal(isInsideTurkeyPolygon(36.2018, 29.6377), true); // Kaş
  assert.equal(isInsideTurkeyPolygon(38.3228, 26.3064), true); // Çeşme
  assert.equal(isInsideTurkeyPolygon(40.1945, 25.9056), true); // Gökçeada
  assert.equal(isInsideTurkeyPolygon(39.8328, 26.0689), true); // Bozcaada
  assert.equal(isInsideTurkeyPolygon(40.6167, 27.6167), true); // Marmara Adası
  assert.equal(isInsideTurkeyPolygon(40.7667, 29.4278), true); // Eskihisar ferry
  assert.equal(isInsideTurkeyPolygon(40.6922, 29.4289), true); // Topçular ferry
  assert.equal(isInsideTurkeyPolygon(40.1489, 26.4014), true); // Çanakkale ferry
  assert.equal(isInsideTurkeyPolygon(40.1836, 26.3586), true); // Eceabat ferry

  // Neighboring countries / foreign islands inside rectangular bbox MUST be rejected
  assert.equal(isInsideTurkeyPolygon(42.141854, 24.74993), false); // Plovdiv (BG)
  assert.equal(isInsideTurkeyPolygon(41.7667, 26.2), false); // Svilengrad (BG)
  assert.equal(isInsideTurkeyPolygon(40.8457, 25.8739), false); // Alexandroupoli (GR)
  assert.equal(isInsideTurkeyPolygon(41.6168, 41.6367), false); // Batumi (GE)
  assert.equal(isInsideTurkeyPolygon(36.2021, 37.1343), false); // Aleppo (SY)
  assert.equal(isInsideTurkeyPolygon(36.3489, 43.1577), false); // Mosul (IQ)
  assert.equal(isInsideTurkeyPolygon(40.1792, 44.4991), false); // Yerevan (AM)
  assert.equal(isInsideTurkeyPolygon(36.4341, 28.2176), false); // Rhodes (GR)
  assert.equal(isInsideTurkeyPolygon(39.1072, 26.5546), false); // Lesvos (GR)
  assert.equal(isInsideTurkeyPolygon(36.1503, 29.5919), false); // Kastellorizo (GR)
  assert.equal(isInsideTurkeyPolygon(NaN, 32.8), false);
});

test('toll-road classification stays preserved separately from incomplete tariff amounts and reconciles cleanly', () => {
  // Partial tariff coverage MUST NOT erase known OSM edge tollRoadKm/freeRoadKm!
  const partial = normalizeValhallaAlternative(baseAlt({ warnings: ['TOLL_COVERAGE_PARTIAL'] }));
  assert.equal(partial.objectiveHint, 'AVOID_TOLLS');
  assert.ok(!partial.label.includes('(CHEAPEST,'));
  assert.ok(partial.label.includes('(AVOID_TOLLS,'));
  assert.equal(partial.countryStats.length, 1);
  assert.equal(partial.countryStats[0].countryCode, 'TR');
  assert.equal(partial.countryStats[0].tollRoadKm, 400);
  assert.equal(partial.countryStats[0].freeRoadKm, 110.6);
  assert.equal(partial.countryStats[0].unknownTollKm, 0);
  const sumPartial = partial.countryStats[0].tollRoadKm
    + partial.countryStats[0].freeRoadKm
    + partial.countryStats[0].unknownTollKm;
  assert.equal(Number(sumPartial.toFixed(2)), 510.6);

  // Proportional scaling reconciles floating-point drift without double-counting or fake 0.01 km
  const drifted = normalizeValhallaAlternative(
    baseAlt({
      distanceKm: 200,
      countryStats: [{ countryCode: 'TR', distanceKm: 200, tollRoadKm: 120.5, freeRoadKm: 80.5, unknownTollKm: 0 }],
    }),
  );
  const dcs = drifted.countryStats[0];
  assert.equal(Number((dcs.tollRoadKm + dcs.freeRoadKm + dcs.unknownTollKm).toFixed(2)), 200);
  assert.ok(dcs.tollRoadKm > 119 && dcs.tollRoadKm < 120);
  assert.ok(dcs.freeRoadKm > 79 && dcs.freeRoadKm < 81);
  assert.equal(dcs.unknownTollKm, 0);

  // Missing edge breakdown genuinely falls back to full unknownTollKm
  const noSegments = normalizeValhallaAlternative(
    baseAlt({
      distanceKm: 150.25,
      segments: [],
      countryStats: [{ countryCode: 'TR', distanceKm: 150.25, tollRoadKm: 0, freeRoadKm: 0, unknownTollKm: 150.25 }],
    }),
  );
  assert.equal(noSegments.countryStats[0].tollRoadKm, 0);
  assert.equal(noSegments.countryStats[0].freeRoadKm, 0);
  assert.equal(noSegments.countryStats[0].unknownTollKm, 150.25);

  const labelNoToll = normalizeValhallaAlternative(
    baseAlt({
      label: 'Turkey Valhalla · 2 (NO_TOLL, 40.0t)',
      objectiveHint: 'NO_TOLL',
    }),
  );
  assert.equal(labelNoToll.objectiveHint, 'AVOID_TOLLS');
  assert.ok(labelNoToll.label.includes('(AVOID_TOLLS,'));
});

test('AtomicDemoQuotaCoordinator prevents concurrent overspending near session and global limits with zero stale overwrites', async () => {
  const day = '2026-12-30';
  const s1 = resolveDemoSessionId(null);
  const s2 = resolveDemoSessionId(null);

  // 1) Near session limit (budget = 5): fire 10 concurrent requests; EXACTLY 5 must succeed
  const coord = new AtomicDemoQuotaCoordinator(5, 100);
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, idx) =>
      coord.runWithAdmission(s1.tenantKey, day, 1, async () => {
        await new Promise(r => setTimeout(r, (idx % 3) * 5));
        const ok = coord.consume(s1.tenantKey, day, 1, undefined, 'ROUTE_LEG');
        assert.equal(ok, true);
        return idx;
      }),
    ),
  );
  assert.equal(results.filter(r => r.ok).length, 5);
  assert.equal(results.filter(r => !r.ok && r.error === 'SESSION_QUOTA_EXCEEDED').length, 5);
  assert.equal(coord.getUsed(s1.tenantKey, day), 5);
  assert.equal(coord.getUsed(GLOBAL_QUOTA_KEY, day), 5);
  assert.equal(getServerQuotaState(coord, s1.tenantKey, day).remainingToday, 0);

  // 2) Near global limit across distinct sessions (session=10, global=8):
  const globalCoord = new AtomicDemoQuotaCoordinator(10, 8);
  const multi = await Promise.all(
    Array.from({ length: 12 }, (_, idx) => {
      const sid = resolveDemoSessionId(null);
      return globalCoord.runWithAdmission(sid.tenantKey, day, 1, async () => {
        await new Promise(r => setTimeout(r, (12 - idx) * 2));
        globalCoord.consume(sid.tenantKey, day, 1, undefined, 'ROUTE_LEG');
        return sid.tenantKey;
      });
    }),
  );
  assert.equal(multi.filter(r => r.ok).length, 8);
  assert.equal(multi.filter(r => !r.ok && r.error === 'GLOBAL_DAILY_QUOTA_EXCEEDED').length, 4);
  assert.equal(globalCoord.getUsed(GLOBAL_QUOTA_KEY, day), 8);

  // 3) Multi-leg reservation (reserve 6, consume 4, release 2) + failed retry keeps consumed units
  const legCoord = new AtomicDemoQuotaCoordinator(10, 10);
  const retOk = await legCoord.runWithAdmission(s1.tenantKey, day, 6, async () => {
    // While inside reservation of 6, remaining available for another concurrent call is 4
    assert.equal(getServerQuotaState(legCoord, s2.tenantKey, day).globalRemainingToday, 4);
    assert.equal(legCoord.consume(s1.tenantKey, day, 2, undefined, 'ROUTE_LEG'), true);
    assert.equal(legCoord.consume(s1.tenantKey, day, 2, undefined, 'GEOCODE'), true);
    return 'done';
  });
  assert.equal(retOk.ok, true);
  // Unused 2 units released cleanly; actual 4 units preserved!
  assert.equal(legCoord.getUsed(s1.tenantKey, day), 4);
  assert.equal(getServerQuotaState(legCoord, s1.tenantKey, day).globalRemainingToday, 6);

  // Failed request after retry keeps consumed units (2) without erasing them
  await assert.rejects(() =>
    legCoord.runWithAdmission(s1.tenantKey, day, 1, async () => {
      legCoord.consume(s1.tenantKey, day, 1, undefined, 'ROUTE_LEG');
      legCoord.consume(s1.tenantKey, day, 1, undefined, 'ROUTE_LEG', { isRetry: true });
      throw new Error('UPSTREAM_TIMEOUT');
    }),
  );
  assert.equal(legCoord.getUsed(s1.tenantKey, day), 6);
  assert.equal(legCoord.getUsed(GLOBAL_QUOTA_KEY, day), 6);

  // Remaining 4 units cannot admit a return-compare requiring 6 units!
  const retBlocked = await legCoord.runWithAdmission(s1.tenantKey, day, 6, async () => 'nope');
  assert.deepEqual(retBlocked, { ok: false, error: 'GLOBAL_DAILY_QUOTA_EXCEEDED' });

  const cookie = buildDemoSessionCookie(s1.sessionId, true);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.equal(s1.sessionId !== s2.sessionId, true);
  assert.ok(new QuotaTracker(SESSION_DAILY_BUDGET) instanceof QuotaTracker);
  assert.equal(GLOBAL_DAILY_BUDGET, 5000);
});

test('dataset-scoped route cache invalidates immediately on dataset or checksum change', async () => {
  const mgr = new DatasetScopedRouteCache();
  const c1 = mgr.getCacheForDataset('http://127.0.0.1:8077|turkey-probe-a1a01197|sha-1|25.5,35.8,44.9,42.3');
  await c1.cache.set('k1', { dummy: true }, 300, Date.now());
  assert.ok(await c1.cache.get('k1', Date.now()));
  const changed = mgr.getCacheForDataset('http://127.0.0.1:8077|turkey-probe-a1a01197|sha-2|25.5,35.8,44.9,42.3');
  assert.equal(changed.invalidated, true);
  assert.equal(await changed.cache.get('k1', Date.now()), null);
});

test('strict provenance & geometry gates check EVERY alternative and EVERY leg and reject positive-distance legs without geometry', () => {
  const validEv = { verified: true, trustAnchorVerified: true };
  const goodLeg = {
    dataSourceKind: 'LIVE_PROVIDER',
    providerId: 'CUSTOM',
    provenanceEvidence: validEv,
    distanceKm: 120,
    geometry: [[28.975872, 41.006381], [29.060964, 40.188528]],
  };

  // Second alternative with unverified provenance must fail closed!
  assert.equal(
    hasVerifiedCalculateProvenance({
      dataSourceKind: 'LIVE_PROVIDER',
      alternatives: [
        { dataSourceKind: 'LIVE_PROVIDER', legs: [goodLeg] },
        { dataSourceKind: 'LIVE_PROVIDER', legs: [{ ...goodLeg, provenanceEvidence: { verified: false, trustAnchorVerified: false } }] },
      ],
    }),
    false,
  );
  assert.equal(
    hasVerifiedCalculateProvenance({
      dataSourceKind: 'LIVE_PROVIDER',
      alternatives: [{ dataSourceKind: 'LIVE_PROVIDER', legs: [goodLeg] }],
    }),
    true,
  );

  // Positive-distance leg WITHOUT geometry must be rejected!
  assert.equal(
    validateCalculateResponseCoverage(
      { alternatives: [{ legs: [{ ...goodLeg, distanceKm: 50, geometry: [] }] }] },
      TURKEY_OUTER_BBOX,
    ),
    false,
  );
  assert.equal(
    validateReturnCompareCoverage(
      {
        scenarioA: { legs: [goodLeg] },
        scenarioB: { legs: [{ ...goodLeg, distanceKm: 12, geometry: [] }] },
      },
      TURKEY_OUTER_BBOX,
    ),
    false,
  );
  // Neighboring city inside bbox but outside Türkiye polygon must be rejected!
  assert.equal(
    validateCalculateResponseCoverage(
      { alternatives: [{ legs: [{ ...goodLeg, geometry: [[28.975872, 41.006381], [26.2, 41.7667]] }] }] },
      TURKEY_OUTER_BBOX,
    ),
    false,
  );
  assert.equal(
    hasVerifiedReturnCompareProvenance({
      dataSourceKind: 'LIVE_PROVIDER',
      scenarioA: { legs: [goodLeg] },
      scenarioB: { legs: [goodLeg] },
    }),
    true,
  );
});
