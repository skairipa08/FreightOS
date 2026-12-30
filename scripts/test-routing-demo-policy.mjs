import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './turkey-coverage') {
      return nextResolve('./turkey-coverage.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const require = createRequire(import.meta.url);
const { QuotaTracker } = require('../packages/routing/dist/index.js');

const policy = await import('../apps/web/src/app/api/_lib/routing-demo-policy.ts');
const trCov = await import('../apps/web/src/app/api/_lib/turkey-coverage.ts');

const {
  DEMO_SESSION_COOKIE_NAME,
  GLOBAL_DAILY_BUDGET,
  GLOBAL_QUOTA_KEY,
  SESSION_DAILY_BUDGET,
  DatasetScopedRouteCache,
  admitAtomicQuota,
  buildDemoSessionCookie,
  getServerQuotaState,
  hasVerifiedCalculateProvenance,
  hasVerifiedReturnCompareProvenance,
  normalizeValhallaAlternative,
  resolveDemoSessionId,
  validateCalculateResponseCoverage,
  validateReturnCompareCoverage,
} = policy;
const { isInsideTurkeyPolygon, TURKEY_OUTER_BBOX } = trCov;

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

test('Türkiye national polygon excludes neighboring countries inside rectangular bbox', () => {
  // Inside Türkiye
  assert.equal(isInsideTurkeyPolygon(41.006381, 28.975872), true); // İstanbul
  assert.equal(isInsideTurkeyPolygon(39.92077, 32.85411), true); // Ankara
  assert.equal(isInsideTurkeyPolygon(41.677129, 26.555715), true); // Edirne
  assert.equal(isInsideTurkeyPolygon(37.575278, 43.738056), true); // Hakkâri
  assert.equal(isInsideTurkeyPolygon(36.202104, 36.160452), true); // Hatay / Antakya
  // Inside rectangular bbox [25.5, 35.8, 44.9, 42.2] but OUTSIDE Türkiye!
  assert.equal(isInsideTurkeyPolygon(42.141854, 24.74993), false); // Plovdiv (BG)
  assert.equal(isInsideTurkeyPolygon(41.7667, 26.2), false); // Svilengrad (BG)
  assert.equal(isInsideTurkeyPolygon(41.6168, 41.6367), false); // Batumi (GE)
  assert.equal(isInsideTurkeyPolygon(36.2021, 37.1343), false); // Aleppo (SY)
  assert.equal(isInsideTurkeyPolygon(36.3489, 43.1577), false); // Mosul (IQ)
  assert.equal(isInsideTurkeyPolygon(40.1792, 44.4991), false); // Yerevan (AM)
  assert.equal(isInsideTurkeyPolygon(NaN, 32.8), false);
});

test('domestic reconciliation eliminates fabricated 0.01 km and double-counting, and maps CHEAPEST -> AVOID_TOLLS', () => {
  const incomplete = normalizeValhallaAlternative(baseAlt({ warnings: ['TOLL_COVERAGE_PARTIAL'] }));
  assert.equal(incomplete.objectiveHint, 'AVOID_TOLLS');
  assert.ok(!incomplete.label.includes('(CHEAPEST,'));
  assert.ok(incomplete.label.includes('(AVOID_TOLLS,'));
  assert.equal(incomplete.countryStats.length, 1);
  assert.equal(incomplete.countryStats[0].countryCode, 'TR');
  assert.equal(incomplete.countryStats[0].tollRoadKm, 0);
  assert.equal(incomplete.countryStats[0].freeRoadKm, 0);
  assert.equal(incomplete.countryStats[0].unknownTollKm, 510.6);
  const sumIncomplete = incomplete.countryStats[0].tollRoadKm
    + incomplete.countryStats[0].freeRoadKm
    + incomplete.countryStats[0].unknownTollKm;
  assert.equal(Number(sumIncomplete.toFixed(2)), 510.6);

  const verified = normalizeValhallaAlternative(
    baseAlt({
      distanceKm: 200,
      warnings: ['TOLL_ARCHIVE_VERIFIED'],
      countryStats: [{ countryCode: 'TR', distanceKm: 200, tollRoadKm: 120, freeRoadKm: 80, unknownTollKm: 0 }],
    }),
  );
  assert.equal(verified.countryStats[0].tollRoadKm, 120);
  assert.equal(verified.countryStats[0].freeRoadKm, 80);
  assert.equal(verified.countryStats[0].unknownTollKm, 0);
});

test('atomic global and session quota admission blocks concurrent overspending and rolls back on session rejection', () => {
  const tracker = new QuotaTracker(SESSION_DAILY_BUDGET);
  const day = '2026-12-30';
  const s1 = resolveDemoSessionId(null);
  const s2 = resolveDemoSessionId(null);

  // Fill session 1 up to session budget - 1
  tracker.seedUsage(s1.tenantKey, day, SESSION_DAILY_BUDGET - 1);
  const first = admitAtomicQuota(tracker, s1.tenantKey, day, 1, GLOBAL_DAILY_BUDGET, SESSION_DAILY_BUDGET);
  assert.deepEqual(first, { ok: true, reservedUnits: 1 });
  // Now simulate engine consuming that unit for session 1
  tracker.consume(s1.tenantKey, day, 1, SESSION_DAILY_BUDGET, 'ROUTE_LEG');

  // Second concurrent attempt for session 1 must reject AND roll back global reservation
  const globalBeforeReject = tracker.getUsed(GLOBAL_QUOTA_KEY, day);
  const second = admitAtomicQuota(tracker, s1.tenantKey, day, 1, GLOBAL_DAILY_BUDGET, SESSION_DAILY_BUDGET);
  assert.deepEqual(second, { ok: false, error: 'SESSION_QUOTA_EXCEEDED' });
  assert.equal(tracker.getUsed(GLOBAL_QUOTA_KEY, day), globalBeforeReject, 'Global reservation must roll back on session reject');

  // Global host cap blocks even a brand-new cookie session
  tracker.seedUsage(GLOBAL_QUOTA_KEY, day, GLOBAL_DAILY_BUDGET);
  const blockedGlobal = admitAtomicQuota(tracker, s2.tenantKey, day, 1, GLOBAL_DAILY_BUDGET, SESSION_DAILY_BUDGET);
  assert.deepEqual(blockedGlobal, { ok: false, error: 'GLOBAL_DAILY_QUOTA_EXCEEDED' });

  const cookie = buildDemoSessionCookie(s1.sessionId, true);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
  const state = getServerQuotaState(tracker, s1.tenantKey, day);
  assert.equal(state.globalRemainingToday, 0);
  assert.equal(s1.sessionId !== s2.sessionId, true);
});

test('dataset-scoped route cache invalidates immediately on dataset or checksum change', async () => {
  const mgr = new DatasetScopedRouteCache();
  const c1 = mgr.getCacheForDataset('http://127.0.0.1:18077|turkey-probe-a1a01197|sha-1|25.5,35.8,44.9,42.2');
  await c1.cache.set('k1', { dummy: true }, 300, Date.now());
  assert.ok(await c1.cache.get('k1', Date.now()));
  const changed = mgr.getCacheForDataset('http://127.0.0.1:18077|turkey-probe-a1a01197|sha-2|25.5,35.8,44.9,42.2');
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
