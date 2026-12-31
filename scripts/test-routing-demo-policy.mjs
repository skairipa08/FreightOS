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
const {
  ProviderExecutor,
  QuotaTracker,
  RoutingProviderError,
  TruckRoutingEngine,
} = require('../packages/routing/dist/index.js');
const { geocodeResponseSchema } = require('../packages/contracts/dist/index.js');

const policy = await import('../apps/web/src/app/api/_lib/routing-demo-policy.ts');
const trCov = await import('../apps/web/src/app/api/_lib/turkey-coverage.ts');

const {
  GLOBAL_DAILY_BUDGET,
  GLOBAL_QUOTA_KEY,
  SESSION_DAILY_BUDGET,
  AtomicDemoQuotaCoordinator,
  DatasetScopedRouteCache,
  buildDemoSessionCookie,
  findHealthyLoopbackGateway,
  getServerQuotaState,
  hasVerifiedCalculateProvenance,
  hasVerifiedReturnCompareProvenance,
  normalizeValhallaAlternative,
  resolveDemoSessionId,
  resolveLoopbackGatewayCandidates,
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

test('CODEX-1: geocodeResponseSchema requires providerId (not providerUsed)', () => {
  const baseLoc = {
    id: null,
    kind: 'CITY_COUNTRY',
    source: 'OSM_FTS5_TR',
    precision: 'CITY_APPROXIMATE',
    geocodingProvider: 'CUSTOM',
    verificationStatus: 'APPROXIMATE',
    updatedAt: '2026-12-30T12:00:00Z',
    countryCode: 'TR',
    city: 'İstanbul',
    postalCode: null,
    timeZone: 'Europe/Istanbul',
    confidence: 0.85,
    originalAddress: 'İstanbul, TR',
    normalizedAddress: 'İstanbul, TR',
    lat: 41.006381,
    lng: 28.975872,
    gateLat: null,
    gateLng: null,
    gateOperationalOffsetM: null,
    doorToDoorVerified: false,
    approximateWarning: true,
    alternatives: [],
  };
  const parsedOk = geocodeResponseSchema.safeParse({
    status: 'RESOLVED',
    providerId: 'CUSTOM',
    dataSourceKind: 'LIVE_PROVIDER',
    location: baseLoc,
    referenceId: null,
    warnings: [],
  });
  assert.equal(parsedOk.success, true);

  const parsedBad = geocodeResponseSchema.safeParse({
    status: 'RESOLVED',
    providerUsed: 'CUSTOM',
    dataSourceKind: 'LIVE_PROVIDER',
    location: baseLoc,
    referenceId: null,
    warnings: [],
  });
  assert.equal(parsedBad.success, false);
});

test('CODEX-2: gateway probing defaults to port 8077 and selects first healthy loopback candidate', async () => {
  assert.deepEqual(resolveLoopbackGatewayCandidates({}), ['http://127.0.0.1:8077', 'http://127.0.0.1:18077']);
  assert.deepEqual(resolveLoopbackGatewayCandidates({ VALHALLA_GATEWAY_URL: 'https://evil.example.com:8077' }), []);
  assert.deepEqual(resolveLoopbackGatewayCandidates({ VALHALLA_GATEWAY_URL: 'http://127.0.0.1:19000' }), ['http://127.0.0.1:19000']);

  const probed = [];
  const gw8077 = await findHealthyLoopbackGateway({
    env: {},
    fetchImpl: async url => {
      probed.push(String(url));
      if (String(url).startsWith('http://127.0.0.1:8077/')) {
        return new Response(JSON.stringify({ localTilesReady: true, engine: 'valhalla', engineVersion: '3.9.3' }), { status: 200 });
      }
      throw new Error('offline');
    },
  });
  assert.equal(gw8077?.baseUrl, 'http://127.0.0.1:8077');
  assert.deepEqual(probed, ['http://127.0.0.1:8077/health']);

  // Fallback to 18077 when default 8077 is offline
  const gw18077 = await findHealthyLoopbackGateway({
    env: {},
    fetchImpl: async url => {
      if (String(url).startsWith('http://127.0.0.1:18077/')) {
        return new Response(JSON.stringify({ localTilesReady: true, engine: 'valhalla' }), { status: 200 });
      }
      throw new Error('ECONNREFUSED');
    },
  });
  assert.equal(gw18077?.baseUrl, 'http://127.0.0.1:18077');

  // Explicit env never silently falls back to another port
  const explicitDown = await findHealthyLoopbackGateway({
    env: { VALHALLA_GATEWAY_URL: 'http://127.0.0.1:19001' },
    fetchImpl: async url => {
      if (String(url).startsWith('http://127.0.0.1:8077/')) {
        return new Response(JSON.stringify({ localTilesReady: true }), { status: 200 });
      }
      throw new Error('ECONNREFUSED');
    },
  });
  assert.equal(explicitDown, null);
});

test('CODEX-3: ProviderExecutor + TruckRoutingEngine enforce atomic quota BEFORE every attempt including retries', async () => {
  const day = '2026-12-30';
  const session = resolveDemoSessionId(null);
  const coord = new AtomicDemoQuotaCoordinator(1, 10);
  const executor = new ProviderExecutor({ timeoutMs: 1000, maxRetries: 2, baseBackoffMs: 1 });
  let providerCalls = 0;

  // Direct ProviderExecutor test: budget=1, maxRetries=2 -> EXACTLY 1 provider call, NOT 3!
  const run = await coord.runWithAdmission(session.tenantKey, day, 1, async () => {
    await assert.rejects(
      () =>
        executor.executeWithResilience(
          'CUSTOM',
          async () => {
            providerCalls += 1;
            throw new RoutingProviderError('TIMEOUT', 'CUSTOM', 'simulated transient timeout', true, 504);
          },
          {
            operation: 'ROUTE_LEG',
            units: 1,
            beforeAttempt: rec =>
              coord.consume(session.tenantKey, day, rec.units, 1, rec.operation, {
                isRetry: rec.isRetry,
                isFallback: rec.isFallback,
              }),
          },
        ),
      err => err instanceof RoutingProviderError && err.code === 'QUOTA_EXCEEDED',
    );
  });
  assert.equal(run.ok, true);
  assert.equal(providerCalls, 1, 'Retry MUST be blocked BEFORE invoking the provider when quota is exhausted');
  assert.equal(coord.getUsed(session.tenantKey, day), 1);

  // End-to-end TruckRoutingEngine.geocode() with budget=1 and retryable failure -> EXACTLY 1 adapter call!
  const engCoord = new AtomicDemoQuotaCoordinator(1, 10);
  let geoCalls = 0;
  const mockAdapter = {
    providerId: 'CUSTOM',
    providerVersion: 'mock-1',
    getCapability: () => ({
      providerId: 'CUSTOM',
      configured: true,
      supportsGeocoding: true,
      isSyntheticTestOnly: false,
      supportsTruckDimensions: true,
      supportsAdr: false,
      supportsTolls: false,
      supportsTraffic: false,
      supportsWeather: false,
      supportsAlternatives: false,
      cacheTtlSeconds: 60,
      supportedCountries: ['TR'],
    }),
    async geocode() {
      geoCalls += 1;
      throw new RoutingProviderError('TIMEOUT', 'CUSTOM', 'upstream timeout', true, 504);
    },
    async calculateTruckLeg() {
      throw new Error('not called');
    },
  };
  const eng = new TruckRoutingEngine({
    adapters: [mockAdapter],
    primaryProvider: 'CUSTOM',
    fallbackProvider: null,
    quota: engCoord,
    executor: new ProviderExecutor({ timeoutMs: 1000, maxRetries: 2, baseBackoffMs: 1 }),
  });
  const engRes = await engCoord.runWithAdmission(session.tenantKey, day, 1, () =>
    eng.geocodeLocation(
      { location: { kind: 'CITY_COUNTRY', city: 'Ankara', country: 'TR' }, persistReference: false },
      { tenantId: session.tenantKey, dailyBudget: 1, nowIso: `${day}T12:00:00Z` },
    ),
  );
  assert.equal(engRes.ok, true);
  assert.equal(engRes.value.status, 'UNAVAILABLE');
  assert.ok(engRes.value.warnings.includes('QUOTA_EXCEEDED'));
  assert.equal(geoCalls, 1, 'TruckRoutingEngine.geocode MUST block retry before calling provider');
  assert.equal(engCoord.getUsed(session.tenantKey, day), 1);
});

test('CODEX-4: both demo routing endpoints delegate to shared demo-routing-core with zero direct /truck-routes fetches', () => {
  const mapRouteSrc = readFileSync(new URL('../apps/web/src/app/api/map-routing/demo/route.ts', import.meta.url), 'utf8');
  const opRouteSrc = readFileSync(new URL('../apps/web/src/app/api/routing/demo/route.ts', import.meta.url), 'utf8');
  assert.match(mapRouteSrc, /from '\.\.\/\.\.\/_lib\/demo-routing-core'/);
  assert.match(opRouteSrc, /from '\.\.\/\.\.\/_lib\/demo-routing-core'/);
  assert.match(mapRouteSrc, /getVerifiedDemoRoutingEngine/);
  assert.match(mapRouteSrc, /demoQuota\.runWithAdmission/);
  assert.match(mapRouteSrc, /hasVerifiedCalculateProvenance/);
  assert.equal(mapRouteSrc.includes('/truck-routes'), false, 'map-routing/demo must NOT call /truck-routes directly');
  assert.equal(mapRouteSrc.includes('callValhallaLeg'), false, 'callValhallaLeg must be completely removed');
  assert.match(opRouteSrc, /geocodeResponseSchema\.parse/);
  assert.match(opRouteSrc, /providerId:\s*'CUSTOM'/);
});
