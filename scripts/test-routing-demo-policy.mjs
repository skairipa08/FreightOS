import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Use jiti or direct Node 24 TS loading; fallback to built @freightos/routing QuotaTracker
const require = createRequire(import.meta.url);
const { QuotaTracker } = require('../packages/routing/dist/index.js');

const policy = await import('../apps/web/src/app/api/_lib/routing-demo-policy.ts');
const {
  DEMO_SESSION_COOKIE_NAME,
  GLOBAL_DAILY_BUDGET,
  GLOBAL_QUOTA_KEY,
  SESSION_DAILY_BUDGET,
  DatasetScopedRouteCache,
  buildDemoSessionCookie,
  getServerQuotaState,
  hasVerifiedCustomProvenance,
  hasVerifiedReturnCompareProvenance,
  normalizeValhallaAlternative,
  resolveDemoSessionId,
  validateCalculateResponseCoverage,
  validateReturnCompareCoverage,
} = policy;

const TR_BG_BBOX = [22.3, 35.8, 44.9, 44.3];

const baseAlt = (overrides = {}) => ({
  providerRouteId: 'alt-1',
  label: 'Turkey_Bulgaria Valhalla · 1 (CHEAPEST, 32.5t)',
  distanceKm: 724.09,
  drivingMinutes: 463,
  geometry: [[28.97, 41.0], [23.32, 42.69]],
  segments: [
    {
      segmentId: 'seg-1',
      sequence: 0,
      countryCode: 'TR',
      roadName: 'D100',
      roadClass: 'TRUNK',
      isTollRoad: false,
      distanceKm: 724.09,
      drivingMinutes: 463,
      trafficDelayIncludedInEta: false,
      trafficDelayMinutesIncluded: 0,
      elevationGainM: null,
      averageGradePct: null,
      borderWaitMinutes: null,
    },
  ],
  countryStats: [
    { countryCode: 'TR', distanceKm: 724.09, tollRoadKm: 0, freeRoadKm: 724.09, unknownTollKm: 0 },
  ],
  tollEvents: [],
  restrictionSignals: [],
  checkedDimensions: ['HEIGHT_MM'],
  objectiveHint: 'CHEAPEST',
  warnings: ['TOLL_COVERAGE_INCOMPLETE'],
  ...overrides,
});

test('cross-border route without admins removes 55/45 split, preserves unknownTollKm, and avoids CHEAPEST label', () => {
  const out = normalizeValhallaAlternative(baseAlt(), 'TR', 'BG');
  assert.equal(out.objectiveHint, 'AVOID_TOLLS');
  assert.ok(!out.label.includes('(CHEAPEST,'), `Label must not say CHEAPEST: ${out.label}`);
  assert.ok(out.label.includes('(AVOID_TOLLS,'));
  assert.equal(out.countryStats.length, 1, 'Must not fabricate a 2-country 55/45 split without admin edges');
  assert.equal(out.countryStats[0].countryCode, 'TR');
  assert.equal(out.countryStats[0].distanceKm, 724.09);
  assert.equal(out.countryStats[0].freeRoadKm, 0);
  assert.equal(out.countryStats[0].tollRoadKm, 0);
  assert.equal(out.countryStats[0].unknownTollKm, 724.09);
  assert.ok(out.warnings.includes('CROSS_BORDER_COUNTRY_SPLIT_UNAVAILABLE_MISSING_ADMINS'));
  assert.ok(out.warnings.includes('CROSS_BORDER_TOLL_COVERAGE_UNAVAILABLE:BG'));
});

test('gateway multi-country stats are preserved verbatim and reconciliation mismatch is flagged', () => {
  const multi = baseAlt({
    distanceKm: 600,
    countryStats: [
      { countryCode: 'TR', distanceKm: 280, tollRoadKm: 100, freeRoadKm: 100, unknownTollKm: 80 },
      { countryCode: 'BG', distanceKm: 320, tollRoadKm: 0, freeRoadKm: 0, unknownTollKm: 320 },
    ],
  });
  const ok = normalizeValhallaAlternative(multi, 'TR', 'BG');
  assert.equal(ok.countryStats.length, 2);
  assert.equal(ok.countryStats[0].distanceKm, 280);
  assert.equal(ok.countryStats[1].distanceKm, 320);
  assert.ok(!ok.warnings.includes('COUNTRY_DISTANCE_RECONCILIATION_MISMATCH'));

  const bad = normalizeValhallaAlternative({ ...multi, distanceKm: 650 }, 'TR', 'BG');
  assert.ok(bad.warnings.includes('COUNTRY_DISTANCE_RECONCILIATION_MISMATCH'));
});

test('domestic BG->BG marks all km unknown (never verified-free) and TR->TR prevents zero unknownTollKm when incomplete', () => {
  const bg = normalizeValhallaAlternative(baseAlt({ distanceKm: 197.46 }), 'BG', 'BG');
  assert.equal(bg.countryStats[0].countryCode, 'BG');
  assert.equal(bg.countryStats[0].freeRoadKm, 0);
  assert.equal(bg.countryStats[0].unknownTollKm, 197.46);
  assert.ok(bg.warnings.includes('TOLL_COVERAGE_UNAVAILABLE_BG'));
  assert.equal(bg.segments[0].countryCode, 'BG');
  assert.equal(bg.segments[0].isTollRoad, null);

  const tr = normalizeValhallaAlternative(
    baseAlt({
      distanceKm: 120,
      countryStats: [{ countryCode: 'TR', distanceKm: 120, tollRoadKm: 0, freeRoadKm: 120, unknownTollKm: 0 }],
      warnings: ['TOLL_COVERAGE_INCOMPLETE'],
    }),
    'TR',
    'TR',
  );
  assert.ok(tr.countryStats[0].unknownTollKm > 0, 'Incomplete TR route must not report 0 unknownTollKm');
});

test('isolated session cookie parsing, Secure/HttpOnly flags, and per-session vs global quota tracking', () => {
  const s1 = resolveDemoSessionId(null);
  const s2 = resolveDemoSessionId(`${DEMO_SESSION_COOKIE_NAME}=not-a-uuid`);
  const s1Again = resolveDemoSessionId(`${DEMO_SESSION_COOKIE_NAME}=${s1.sessionId}`);
  assert.equal(s1.isNew, true);
  assert.equal(s2.isNew, true);
  assert.notEqual(s1.tenantKey, s2.tenantKey);
  assert.equal(s1Again.isNew, false);
  assert.equal(s1Again.tenantKey, s1.tenantKey);

  const cookie = buildDemoSessionCookie(s1.sessionId, true);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);

  const tracker = new QuotaTracker(SESSION_DAILY_BUDGET);
  const day = '2026-12-30';
  tracker.consume(s1.tenantKey, day, 10, SESSION_DAILY_BUDGET, 'ROUTE_LEG');
  tracker.consume(GLOBAL_QUOTA_KEY, day, 10, GLOBAL_DAILY_BUDGET, 'ROUTE_LEG');
  const q1 = getServerQuotaState(tracker, s1.tenantKey, day);
  const q2 = getServerQuotaState(tracker, s2.tenantKey, day);
  assert.equal(q1.usedToday, 10);
  assert.equal(q2.usedToday, 0, 'Session 2 must be isolated from Session 1 usage');
  assert.equal(q2.globalUsedToday, 10, 'Global host usage must accumulate across sessions');
});

test('dataset-scoped route cache invalidates immediately when datasetId or checksum changes', async () => {
  const mgr = new DatasetScopedRouteCache();
  const c1 = mgr.getCacheForDataset('http://127.0.0.1:18077|ds-a|sha-1|22.3,35.8,44.9,44.3');
  assert.equal(c1.invalidated, false);
  await c1.cache.set('k1', { dummy: true }, 300, Date.now());
  assert.ok(await c1.cache.get('k1', Date.now()));

  const same = mgr.getCacheForDataset('http://127.0.0.1:18077|ds-a|sha-1|22.3,35.8,44.9,44.3');
  assert.equal(same.invalidated, false);
  assert.ok(await same.cache.get('k1', Date.now()));

  const changed = mgr.getCacheForDataset('http://127.0.0.1:18077|ds-a|sha-2|22.3,35.8,44.9,44.3');
  assert.equal(changed.invalidated, true);
  assert.equal(mgr.getInvalidationCount(), 1);
  assert.equal(await changed.cache.get('k1', Date.now()), null, 'Stale cache entry must not survive checksum change');
});

test('strict provenance and full-geometry coverage gates for calculate and return-compare', () => {
  const validEv = { verified: true, trustAnchorVerified: true };
  assert.equal(hasVerifiedCustomProvenance('LIVE_PROVIDER', 'CUSTOM', validEv), true);
  assert.equal(hasVerifiedCustomProvenance('FIXTURE_SYNTHETIC', 'CUSTOM', validEv), false);
  assert.equal(hasVerifiedCustomProvenance('UNAVAILABLE', 'CUSTOM', validEv), false);
  assert.equal(hasVerifiedCustomProvenance('LIVE_PROVIDER', 'CUSTOM', { verified: true, trustAnchorVerified: false }), false);
  assert.equal(hasVerifiedCustomProvenance('LIVE_PROVIDER', 'CUSTOM', undefined), false);

  assert.equal(
    validateCalculateResponseCoverage(
      { alternatives: [{ legs: [{ geometry: [[28.97, 41.0], [23.32, 42.69]] }] }] },
      TR_BG_BBOX,
    ),
    true,
  );
  assert.equal(
    validateCalculateResponseCoverage(
      { alternatives: [{ legs: [{ geometry: [[28.97, 41.0], [11.58, 48.14]] }] }] },
      TR_BG_BBOX,
    ),
    false,
  );

  const validLeg = {
    dataSourceKind: 'LIVE_PROVIDER',
    providerId: 'CUSTOM',
    provenanceEvidence: validEv,
    geometry: [[28.97, 41.0], [29.06, 40.18]],
  };
  assert.equal(
    validateReturnCompareCoverage({ scenarioA: { legs: [validLeg] }, scenarioB: { legs: [validLeg] } }, TR_BG_BBOX),
    true,
  );
  assert.equal(
    validateReturnCompareCoverage(
      { scenarioA: { legs: [validLeg] }, scenarioB: { legs: [{ ...validLeg, geometry: [[28.97, 41.0], [4.83, 45.76]] }] } },
      TR_BG_BBOX,
    ),
    false,
  );
  assert.equal(
    hasVerifiedReturnCompareProvenance({
      dataSourceKind: 'LIVE_PROVIDER',
      scenarioA: { legs: [validLeg] },
      scenarioB: { legs: [validLeg] },
    }),
    true,
  );
  assert.equal(
    hasVerifiedReturnCompareProvenance({
      dataSourceKind: 'LIVE_PROVIDER',
      scenarioA: { legs: [validLeg] },
      scenarioB: { legs: [{ ...validLeg, provenanceEvidence: { verified: false, trustAnchorVerified: false } }] },
    }),
    false,
  );
});
