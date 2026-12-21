import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PROVIDER_CAPABILITIES,
  ProviderExecutor,
  QuotaTracker,
  TruckRoutingEngine,
  evaluateRoadClosuresAndRestrictions,
  evaluateTurkishTrafficDelay,
  type RoutingProviderAdapter,
} from '@freightos/routing';

test('LD-07B: active KGM closure matches corridor road/province while stale closure is ignored', () => {
  const res = evaluateRoadClosuresAndRestrictions({
    routeProvincePlates: [34, 41, 6],
    roadNames: ['O-4 Anadolu Otoyolu', 'D-100'],
    closures: [
      {
        roadCode: 'O-4',
        corridorLabel: 'Bolu Dağı',
        provincePlateCode: 14,
        severity: 'HIGH',
        reason: 'Kar ve Tipi',
        observedAtIso: '2026-12-21T10:00:00Z',
        sourceProvider: 'KGM_ROAD_CLOSURES',
      },
      {
        roadCode: 'D-100',
        corridorLabel: 'Old Work',
        provincePlateCode: 41,
        severity: 'MEDIUM',
        reason: 'Bakım',
        observedAtIso: '2026-12-18T10:00:00Z',
        sourceProvider: 'KGM_ROAD_CLOSURES',
      },
    ],
    nowIso: '2026-12-21T12:00:00Z',
    maxClosureAgeHours: 24,
    checkedDimensions: ['height', 'width', 'length', 'weight'],
    hasIstanbulLiveProxy: true,
  });

  assert.equal(res.activeClosures.length, 1);
  assert.equal(res.activeClosures[0]?.roadCode, 'O-4');
  assert.equal(res.routeEligible, false);
  assert.equal(res.staleClosuresIgnored, 1);
  assert.equal(res.restrictionGuaranteeStatus, 'PARTIAL_UNVERIFIED');
  assert.ok(res.warnings.includes('KGM_CLOSURE_ON_CORRIDOR:O-4:HIGH'));
  assert.ok(res.warnings.includes('STALE_ROAD_CLOSURES_IGNORED:1'));
  assert.ok(res.warnings.includes('NATIONAL_TRAFFIC_FLOW_UNAVAILABLE:6,41'));
});

test('LD-07B: non-Istanbul corridor explicitly marks traffic unavailable with zero İBB delay', () => {
  const closureRes = evaluateRoadClosuresAndRestrictions({
    routeProvincePlates: [6, 42],
    roadNames: ['D-715'],
    closures: [],
    nowIso: '2026-12-21T12:00:00Z',
    checkedDimensions: ['height', 'width', 'length', 'weight'],
    hasIstanbulLiveProxy: false,
  });
  assert.ok(closureRes.warnings.includes('NATIONAL_TRAFFIC_FLOW_UNAVAILABLE:6,42'));
  assert.deepEqual(closureRes.uncoveredProvinces.sort((a, b) => a - b), [6, 42]);

  const nonIstLive = evaluateTurkishTrafficDelay({
    baseDrivingMinutes: 240,
    scopedDrivingMinutes: 0,
    alreadyEmbeddedInEta: false,
    liveTrafficIndex: 85,
    liveIndexAgeMinutes: 5,
    localHour: 10,
    isWeekend: false,
    departureHoursAhead: 0,
  });
  assert.equal(nonIstLive.additionalDelayMinutes, 0);
  assert.equal(nonIstLive.mode, 'UNAVAILABLE');
  assert.equal(nonIstLive.note, 'ROUTE_OUTSIDE_ISTANBUL_IBB_PROXY_NOT_APPLIED');

  const histFallback = evaluateTurkishTrafficDelay({
    baseDrivingMinutes: 240,
    scopedDrivingMinutes: 0,
    alreadyEmbeddedInEta: false,
    liveTrafficIndex: null,
    liveIndexAgeMinutes: null,
    localHour: 10,
    isWeekend: false,
    departureHoursAhead: 0,
  });
  assert.equal(histFallback.mode, 'HISTORICAL_ESTIMATE');
  assert.equal(histFallback.speedBasis, 'HISTORICAL_BASELINE');
});

test('LD-07B: incomplete checkedDimensions never claims verified truck compliance', () => {
  const partial = evaluateRoadClosuresAndRestrictions({
    routeProvincePlates: [34],
    roadNames: ['O-4'],
    closures: [],
    nowIso: '2026-12-21T12:00:00Z',
    checkedDimensions: ['height', 'weight'],
    hasIstanbulLiveProxy: true,
  });
  assert.equal(partial.restrictionGuaranteeStatus, 'PARTIAL_UNVERIFIED');
  assert.ok(partial.warnings.includes('TRUCK_RESTRICTIONS_UNVERIFIED_DIMENSIONS'));

  const none = evaluateRoadClosuresAndRestrictions({
    routeProvincePlates: [34],
    roadNames: ['O-4'],
    closures: [],
    nowIso: '2026-12-21T12:00:00Z',
    checkedDimensions: [],
  });
  assert.equal(none.restrictionGuaranteeStatus, 'UNAVAILABLE');
  assert.ok(none.warnings.includes('TRUCK_RESTRICTIONS_UNVERIFIED_DIMENSIONS'));
});

test('LD-07B: engine surfaces KGM closure & prevents embedded traffic double-counting', async () => {
  const cap = {
    ...DEFAULT_PROVIDER_CAPABILITIES.CUSTOM,
    configured: true,
    isSyntheticTestOnly: false,
    supportsTruckRestrictions: true,
    supportsTolls: true,
    supportsTraffic: true,
    supportsLiveTraffic: true,
    supportedCountries: ['TR'],
    partialCountries: [],
    unverifiedCountries: [],
  };
  const adapter: RoutingProviderAdapter = {
    providerId: 'CUSTOM',
    providerVersion: 'ld07b-1.0',
    getCapability: () => cap,
    async geocode(input) {
      const isAnkara = input.city === 'Ankara';
      const lat = isAnkara ? 39.9208 : 41.01;
      const lng = isAnkara ? 32.8541 : 28.98;
      return {
        status: 'RESOLVED',
        location: {
          id: null, kind: 'CITY_COUNTRY', source: 'CUSTOM', precision: 'CITY_APPROXIMATE',
          geocodingProvider: 'CUSTOM', verificationStatus: 'VERIFIED', updatedAt: '2026-12-21T09:00:00Z',
          countryCode: 'TR', city: input.city ?? 'Istanbul', postalCode: null, timeZone: 'Europe/Istanbul',
          confidence: 1, originalAddress: input.city ?? 'Istanbul', normalizedAddress: `${input.city ?? 'Istanbul'}, TR`,
          lat, lng, gateLat: lat, gateLng: lng, gateOperationalOffsetM: 0,
          doorToDoorVerified: true, approximateWarning: false, alternatives: [],
        },
        alternatives: [],
        warnings: [],
      };
    },
    async calculateTruckLeg() {
      return {
        providerId: 'CUSTOM',
        providerVersion: 'ld07b-1.0',
        dataSourceKind: 'LIVE_PROVIDER',
        alternatives: [{
          providerRouteId: 'ld07b-1',
          label: 'IST-ANK',
          objectiveHint: 'FASTEST',
          distanceKm: 450,
          drivingMinutes: 300,
          geometry: [[41.01, 28.98], [40.76, 30.39], [39.92, 32.85]],
          countryStats: [{ countryCode: 'TR', distanceKm: 450, tollRoadKm: 0, freeRoadKm: 450, unknownTollKm: 0, explicitlyVerifiedFree: true }],
          segments: [{
            segmentId: 'seg-o4', sequence: 0, countryCode: 'TR', roadName: 'O-4', roadClass: 'MOTORWAY',
            isTollRoad: false, distanceKm: 450, drivingMinutes: 300,
            trafficDelayIncludedInEta: true, trafficDelayMinutesIncluded: 25,
            elevationGainM: null, averageGradePct: null, borderWaitMinutes: null,
          }],
          tollEvents: [], restrictionSignals: [], checkedDimensions: ['height', 'weight'], warnings: [],
        }],
      };
    },
  };
  const eng = new TruckRoutingEngine({
    adapters: [adapter],
    primaryProvider: 'CUSTOM',
    executor: new ProviderExecutor({ timeoutMs: 5000, maxRetries: 0 }),
    quota: new QuotaTracker(100),
  });
  const res = await eng.calculateRoutes({
    pickupLocation: { kind: 'CITY_COUNTRY', city: 'Istanbul', country: 'TR' },
    deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Ankara', country: 'TR' },
    waypoints: [],
    departureAt: '2026-12-21T09:00:00Z',
    payloadKg: 10000,
    currency: 'TRY',
    objectives: ['FASTEST'],
    avoidTolls: false,
    avoidFerry: false,
    avoidCountries: [],
    existingVignettes: [],
    allowFallbackProvider: false,
    includeTraffic: true,
    includeWeather: false,
    exchange: [],
    variableOnly: false,
    persistSnapshot: false,
  }, {
    tenantId: 't1',
    nowIso: '2026-12-21T09:00:00Z',
    dailyBudget: 100,
    liveDynamicContext: {
      ibbLiveTrafficIndex: 88,
      ibbObservedAtIso: '2026-12-21T08:55:00Z',
      weatherSnapshots: [],
      roadClosures: [{
        roadCode: 'O-4',
        severity: 'HIGH',
        observedAtIso: '2026-12-21T08:00:00Z',
        sourceProvider: 'KGM_ROAD_CLOSURES',
      }],
    },
  });

  const alt = res.alternatives[0]!;
  assert.ok(alt.warnings.includes('DYNAMIC_TRAFFIC_DOUBLE_COUNT_PREVENTED'));
  assert.ok(alt.warnings.includes('KGM_CLOSURE_ON_CORRIDOR:O-4:HIGH'));
  assert.ok(alt.warnings.includes('TRUCK_RESTRICTIONS_UNVERIFIED_DIMENSIONS'));
  assert.equal(alt.dynamicContext?.trafficAdditionalDelayMinutes, 0);
});
