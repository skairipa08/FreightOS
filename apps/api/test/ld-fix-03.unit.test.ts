import assert from 'node:assert/strict';
import test from 'node:test';
import { driverInitialStateInputSchema } from '@freightos/contracts';
import {
  DEFAULT_PROVIDER_CAPABILITIES,
  ProviderExecutor,
  QuotaTracker,
  TruckRoutingEngine,
  deduplicateAndTagAlternatives,
  estimateRouteFuelAndRefueling,
  type RoutingProviderAdapter,
} from '@freightos/routing';
import { resolveRouteWaitHours } from '../src/matching.js';

function makeIstanbulCorridorAdapter(): RoutingProviderAdapter {
  const cap = {
    ...DEFAULT_PROVIDER_CAPABILITIES.CUSTOM,
    configured: true,
    isSyntheticTestOnly: false,
    supportsTruckRestrictions: true,
    supportsTolls: true,
    supportsTraffic: false,
    supportsLiveTraffic: false,
    supportsWeather: false,
    verifiedTollCountries: ['TR'],
  };
  return {
    providerId: 'CUSTOM',
    providerVersion: 'test-1.0',
    getCapability: () => cap,
    async geocode(input) {
      const lat = input.lat ?? 41.01;
      const lng = input.lng ?? 28.98;
      return {
        status: 'RESOLVED',
        location: {
          id: null,
          kind: 'COORDINATES',
          source: 'CUSTOM',
          precision: 'GATE_EXACT',
          geocodingProvider: 'CUSTOM',
          verificationStatus: 'VERIFIED',
          updatedAt: '2026-12-20T09:00:00Z',
          countryCode: 'TR',
          city: input.city ?? 'Istanbul',
          postalCode: null,
          timeZone: 'Europe/Istanbul',
          confidence: 1,
          originalAddress: input.city ?? `${lat},${lng}`,
          normalizedAddress: input.city ?? `${lat},${lng}`,
          lat,
          lng,
          gateLat: lat,
          gateLng: lng,
          gateOperationalOffsetM: 0,
          doorToDoorVerified: true,
          approximateWarning: false,
          alternatives: [],
        },
        alternatives: [],
        warnings: [],
      };
    },
    async calculateTruckLeg() {
      // 4 of 4 geometry points in Istanbul province (34) so scoped Istanbul share = 100%
      // 255 min driving (4h15m): a severe İBB delay pushes total active driving/work past EU 561 4h30m break threshold!
      const geom: Array<[number, number]> = [
        [41.01, 28.80],
        [41.02, 28.90],
        [41.03, 29.02],
        [41.00, 29.15],
      ];
      return {
        providerId: 'CUSTOM',
        providerVersion: 'test-1.0',
        dataSourceKind: 'LIVE_PROVIDER',
        alternatives: [
          {
            providerRouteId: 'ist-main',
            label: 'Istanbul Transit (Verified Toll)',
            objectiveHint: 'FASTEST',
            distanceKm: 280,
            drivingMinutes: 255,
            geometry: geom,
            countryStats: [
              { countryCode: 'TR', distanceKm: 280, tollRoadKm: 280, freeRoadKm: 0, unknownTollKm: 0, explicitlyVerifiedFree: false },
            ],
            segments: [
              {
                segmentId: 'seg-ist-1',
                sequence: 0,
                countryCode: 'TR',
                roadName: 'O-3 / TEM',
                roadClass: 'MOTORWAY',
                isTollRoad: true,
                distanceKm: 280,
                drivingMinutes: 255,
                trafficDelayIncludedInEta: false,
                trafficDelayMinutesIncluded: 0,
                elevationGainM: null,
                averageGradePct: null,
                borderWaitMinutes: null,
              },
            ],
            tollEvents: [
              {
                chargeEventId: 'ev-ist-1',
                chargeKey: 'TR:KGM:IST:ev-ist-1',
                country: 'TR',
                operator: 'KGM',
                chargeType: 'DISTANCE_TOLL',
                segmentId: 'seg-ist-1',
                crossingAt: '2026-12-20T09:30:00Z',
                vehicleClass: 'HGS_4',
                amount: '150.00',
                currency: 'TRY',
                normalizedAmount: '150.00',
                normalizedCurrency: 'TRY',
                taxBasis: 'GROSS',
                tariffVersion: '2026-01',
                source: 'KGM_TOLLS',
                calculatedAt: '2026-12-20T09:00:00Z',
                coverageStatus: 'VERIFIED_PRICED',
                vignetteOwnership: 'NOT_APPLICABLE',
                vignetteValidityWindow: null,
                additionalCashOutflow: '150.00',
                accountingAllocatedAmount: '150.00',
                isParentSummary: false,
                manualOverride: null,
              },
            ],
            restrictionSignals: [],
            checkedDimensions: ['height', 'width', 'length', 'weight'],
            warnings: [],
          },
        ],
      };
    },
  };
}

function makeFinanceCtx() {
  return {
    currency: 'TRY' as const,
    date: '2026-12-20',
    configuration: 'TRACTOR_TRAILER' as const,
    curve: {
      energy: 'DIESEL' as const,
      unit: 'L_100KM' as const,
      configuration: 'TRACTOR_TRAILER' as const,
      basis: 'PAYLOAD_KG' as const,
      includesAdBlue: false,
      includesIdle: false,
      includesAuxiliary: false,
      source: { label: 'TEST_CURVE', evidence: 'A' as const },
      points: [
        { kg: '0', consumption: '24.00' },
        { kg: '20000', consumption: '32.00' },
      ],
    },
    fuelPrice: '87.10',
    fuelPriceCurrency: 'TRY' as const,
    fuelSource: { label: 'EPDK_FUEL_PETROL:2026-12-18', evidence: 'A' as const },
    commission: '0',
    commissionSource: { label: 'DIRECT_CONTRACT', evidence: 'A' as const },
    lines: [
      {
        category: 'DRIVER' as const,
        status: 'MEASURED' as const,
        quantity: '1',
        unit: 'h',
        unitPrice: '400.00',
        currency: 'TRY' as const,
        source: { label: 'PAYROLL_RATE', evidence: 'A' as const },
      },
      {
        category: 'ADBLUE' as const,
        status: 'NOT_APPLICABLE' as const,
        reason: 'INCLUDED_IN_TEST',
      },
      {
        category: 'MAINT' as const,
        status: 'ESTIMATED' as const,
        quantity: '1',
        unit: 'km',
        unitPrice: '4.50',
        currency: 'TRY' as const,
        source: { label: 'MAINT_CONTRACT', evidence: 'A' as const },
      },
      {
        category: 'TYRE' as const,
        status: 'ESTIMATED' as const,
        quantity: '1',
        unit: 'km',
        unitPrice: '2.00',
        currency: 'TRY' as const,
        source: { label: 'TYRE_CONTRACT', evidence: 'A' as const },
      },
      {
        category: 'INSURANCE' as const,
        status: 'QUOTED' as const,
        quantity: '1',
        unit: 'trip',
        unitPrice: '1500.00',
        currency: 'TRY' as const,
        source: { label: 'POLICY', evidence: 'A' as const },
      },
    ],
    exchange: [],
    restrictedByRole: false,
  };
}

test('AUD-19-R/30/31/33 & AUD-29: dynamic traffic changes real CPIE costs, profit, driver rest & is idempotent', async () => {
  const engine = new TruckRoutingEngine({
    adapters: [makeIstanbulCorridorAdapter()],
    primaryProvider: 'CUSTOM',
    executor: new ProviderExecutor({ timeoutMs: 5000, maxRetries: 0 }),
    quota: new QuotaTracker(100),
  });

  const baseReq = {
    pickupLocation: { kind: 'COORDINATES' as const, lat: 41.01, lng: 28.80, city: 'Istanbul', country: 'TR' },
    deliveryLocation: { kind: 'COORDINATES' as const, lat: 41.00, lng: 29.15, city: 'Istanbul', country: 'TR' },
    waypoints: [],
    departureAt: '2026-12-20T09:00:00Z',
    payloadKg: 15000,
    revenue: '25000.00',
    revenueCurrency: 'TRY' as const,
    currency: 'TRY' as const,
    objectives: ['FASTEST', 'LOWEST_ECONOMIC_COST'] as const,
    avoidTolls: false,
    avoidFerry: true,
    avoidCountries: [],
    existingVignettes: [],
    allowFallbackProvider: false,
    exchange: [],
    variableOnly: false,
    persistSnapshot: false,
    driverState: driverInitialStateInputSchema.parse({
      regime: 'EU_561_2006',
      regimeSelected: true,
      historyKnown: true,
      multiManning: false,
    }),
  };

  const baseline = await engine.calculateRoutes(
    { ...baseReq, objectives: [...baseReq.objectives] },
    {
      tenantId: 't1',
      nowIso: '2026-12-20T09:00:00Z',
      finance: makeFinanceCtx(),
      dailyBudget: 100,
      liveDynamicContext: null,
    },
  );
  const congested = await engine.calculateRoutes(
    { ...baseReq, objectives: [...baseReq.objectives] },
    {
      tenantId: 't1',
      nowIso: '2026-12-20T09:00:00Z',
      finance: makeFinanceCtx(),
      dailyBudget: 100,
      liveDynamicContext: {
        ibbLiveTrafficIndex: 80, // severe Istanbul congestion!
        ibbObservedAtIso: '2026-12-20T08:55:00Z',
        weatherSnapshots: [
          {
            provider: 'MET_NORWAY',
            gridLat: '41.01',
            gridLon: '28.98',
            validAt: '2026-12-20T10:00:00Z',
            fetchedAt: '2026-12-20T08:40:00Z',
            temperatureC: '1.0',
            precipitationMm: '6.0',
            snowCmPerHr: null,
            visibilityM: null,
            windSpeedKmh: '45.0',
          },
        ],
      },
    },
  );
  // AUD-29: Re-running with identical liveDynamicContext yields IDENTICAL results (no compounding!)
  const congestedRepeat = await engine.calculateRoutes(
    { ...baseReq, objectives: [...baseReq.objectives] },
    {
      tenantId: 't1',
      nowIso: '2026-12-20T09:00:00Z',
      finance: makeFinanceCtx(),
      dailyBudget: 100,
      liveDynamicContext: {
        ibbLiveTrafficIndex: 80,
        ibbObservedAtIso: '2026-12-20T08:55:00Z',
        weatherSnapshots: [
          {
            provider: 'MET_NORWAY',
            gridLat: '41.01',
            gridLon: '28.98',
            validAt: '2026-12-20T10:00:00Z',
            fetchedAt: '2026-12-20T08:40:00Z',
            temperatureC: '1.0',
            precipitationMm: '6.0',
            snowCmPerHr: null,
            visibilityM: null,
            windSpeedKmh: '45.0',
          },
        ],
      },
    },
  );

  const bAlt = baseline.alternatives[0]!;
  const cAlt = congested.alternatives[0]!;
  const rAlt = congestedRepeat.alternatives[0]!;

  assert.ok((cAlt.trafficSummary?.totalDelayMinutes ?? 0) > (bAlt.trafficSummary?.totalDelayMinutes ?? 0));
  assert.ok(cAlt.totalCalendarMinutes > bAlt.totalCalendarMinutes);
  assert.ok(cAlt.economicSummary?.totalCost !== null && bAlt.economicSummary?.totalCost !== null);
  assert.ok(
    Number(cAlt.economicSummary!.totalCost) > Number(bAlt.economicSummary!.totalCost),
    `Expected congested totalCost (${cAlt.economicSummary!.totalCost}) > baseline (${bAlt.economicSummary!.totalCost})`,
  );
  assert.ok(
    Number(cAlt.economicSummary!.profit) < Number(bAlt.economicSummary!.profit),
    `Expected congested profit (${cAlt.economicSummary!.profit}) < baseline (${bAlt.economicSummary!.profit})`,
  );
  assert.equal(cAlt.dynamicContext?.trafficSpeedBasis, 'CITYWIDE_INDEX_PROXY');
  assert.equal(cAlt.dynamicContext?.weatherRiskLevel, 'HIGH');
  assert.equal(cAlt.dynamicContext?.driverCostKnown, true);
  assert.equal(cAlt.dynamicContext?.fixedCostKnown, true);
  assert.equal(cAlt.dynamicContext?.consumptionCurveKnown, true);

  // AUD-29 strict idempotency check
  assert.equal(rAlt.trafficSummary?.totalDelayMinutes, cAlt.trafficSummary?.totalDelayMinutes);
  assert.equal(rAlt.totalCalendarMinutes, cAlt.totalCalendarMinutes);
  assert.equal(rAlt.economicSummary?.totalCost, cAlt.economicSummary?.totalCost);
  assert.equal(rAlt.economicSummary?.profit, cAlt.economicSummary?.profit);
});

test('AUD-32: origin-only fuel price on a 5-province corridor is PARTIAL (never implies full coverage)', () => {
  const res = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 41, 54, 14, 6],
    distanceKm: 450,
    litresPer100Km: 30,
    day: '2026-12-20',
    targetCurrency: 'TRY',
    exchange: [],
    prices: [
      {
        provider: 'EPDK_FUEL_PETROL',
        fuelCategory: 'DIESEL',
        granularity: 'PROVINCE',
        provincePlateCode: 34,
        provinceName: 'İSTANBUL',
        priceTry: '87.10',
        effectiveDate: '2026-12-19',
        freshness: 'LIVE',
        isAuthorizedCommercial: true,
        unit: 'Litre',
      },
    ],
  });
  assert.equal(res.coverageStatus, 'PARTIAL');
  assert.deepEqual(res.coveredProvincePlates, [34]);
  assert.deepEqual(res.missingProvincePlates, [41, 54, 14, 6]);
  assert.equal(res.coverageRatio, 0.2);
  assert.ok(res.missingComponents.includes('PARTIAL_PROVINCE_FUEL_COVERAGE'));
});

const checkedTruck = {
  totalHeightMm: 3900, totalWidthMm: 2500, totalLengthMm: 16500, technicalMaxCombinationKg: 40000,
  axleCount: 5, payloadKg: 18000,
};

test('AUD-03/33: incomplete toll (PARTIAL) cannot win LOWEST_ECONOMIC_COST even with lower displayed cost', async () => {
  const baseCap = {
    ...DEFAULT_PROVIDER_CAPABILITIES.CUSTOM,
    configured: true,
    isSyntheticTestOnly: false,
    supportsTruckRestrictions: true,
    supportsTolls: true,
    supportsTraffic: false,
    supportsLiveTraffic: false,
    supportsWeather: false,
    verifiedTollCountries: ['TR'],
  };
  const adapter: RoutingProviderAdapter = {
    providerId: 'CUSTOM',
    providerVersion: 'test-1.0',
    getCapability: () => baseCap,
    async geocode(input) {
      const lat = input.lat ?? 41.01;
      const lng = input.lng ?? 28.98;
      return {
        status: 'RESOLVED',
        location: {
          id: null,
          kind: 'COORDINATES',
          source: 'CUSTOM',
          precision: 'GATE_EXACT',
          geocodingProvider: 'CUSTOM',
          verificationStatus: 'VERIFIED',
          updatedAt: '2026-12-20T09:00:00Z',
          countryCode: 'TR',
          city: input.city ?? 'Istanbul',
          postalCode: null,
          timeZone: 'Europe/Istanbul',
          confidence: 1,
          originalAddress: input.city ?? `${lat},${lng}`,
          normalizedAddress: input.city ?? `${lat},${lng}`,
          lat,
          lng,
          gateLat: lat,
          gateLng: lng,
          gateOperationalOffsetM: 0,
          doorToDoorVerified: true,
          approximateWarning: false,
          alternatives: [],
        },
        alternatives: [],
        warnings: [],
      };
    },
    async calculateTruckLeg() {
      return {
        providerId: 'CUSTOM',
        providerVersion: 'test-1.0',
        dataSourceKind: 'LIVE_PROVIDER',
        provenanceEvidence: {
          verified: true, trustAnchorVerified: true, checksumVerifiedByComparison: true,
          gatewayIdentity: 'fixture', datasetId: 'fixture', datasetVersion: '1',
          datasetChecksum: 'a'.repeat(64), checksumAlgorithm: 'SHA256',
          license: 'fixture', checkedAt: new Date().toISOString(), reasons: [],
        },
        alternatives: [
          {
            providerRouteId: 'partial-cheap',
            label: 'Partial Toll Route',
            objectiveHint: 'FASTEST',
            distanceKm: 100,
            drivingMinutes: 80,
            geometry: [[41.01, 28.98], [40.80, 29.40]],
            countryStats: [
              { countryCode: 'TR', distanceKm: 100, tollRoadKm: 50, freeRoadKm: 0, unknownTollKm: 50, explicitlyVerifiedFree: false },
            ],
            segments: [
              {
                segmentId: 's1',
                sequence: 0,
                countryCode: 'TR',
                roadName: 'O-4',
                roadClass: 'MOTORWAY',
                isTollRoad: true,
                distanceKm: 100,
                drivingMinutes: 80,
                trafficDelayIncludedInEta: false,
                trafficDelayMinutesIncluded: 0,
                elevationGainM: null,
                averageGradePct: null,
                borderWaitMinutes: null,
              },
            ],
            tollEvents: [
              {
                chargeEventId: 'ev1',
                chargeKey: 'TR:KGM:O4:ev1',
                country: 'TR',
                operator: 'KGM',
                chargeType: 'DISTANCE_TOLL',
                segmentId: 's1',
                crossingAt: '2026-12-20T09:30:00Z',
                vehicleClass: 'HGS_4',
                amount: '10.00',
                currency: 'TRY',
                normalizedAmount: '10.00',
                normalizedCurrency: 'TRY',
                taxBasis: 'GROSS',
                tariffVersion: '2026-01',
                source: 'KGM_TOLLS',
                calculatedAt: '2026-12-20T09:00:00Z',
                coverageStatus: 'VERIFIED_PRICED',
                vignetteOwnership: 'NOT_APPLICABLE',
                vignetteValidityWindow: null,
                additionalCashOutflow: '10.00',
                accountingAllocatedAmount: '10.00',
                isParentSummary: false,
                manualOverride: null,
              },
              {
                chargeEventId: 'ev2',
                chargeKey: 'TR:KGM:BR:ev2',
                country: 'TR',
                operator: 'KGM',
                chargeType: 'BRIDGE',
                segmentId: 's1',
                crossingAt: '2026-12-20T09:45:00Z',
                vehicleClass: 'HGS_4',
                amount: null,
                currency: 'TRY',
                normalizedAmount: null,
                normalizedCurrency: 'TRY',
                taxBasis: 'UNKNOWN',
                tariffVersion: '2026-01',
                source: 'KGM_TOLLS',
                calculatedAt: '2026-12-20T09:00:00Z',
                coverageStatus: 'UNAVAILABLE',
                vignetteOwnership: 'NOT_APPLICABLE',
                vignetteValidityWindow: null,
                additionalCashOutflow: null,
                accountingAllocatedAmount: null,
                isParentSummary: false,
                manualOverride: null,
              },
            ],
            restrictionSignals: [],
            checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT'],
            warnings: ['TOLL_COVERAGE_PARTIAL'],
          },
          {
            providerRouteId: 'full-verified',
            label: 'Verified Toll Route',
            objectiveHint: 'LOWEST_ECONOMIC_COST',
            distanceKm: 110,
            drivingMinutes: 90,
            geometry: [[41.01, 28.98], [40.90, 29.30], [40.80, 29.40]],
            countryStats: [
              { countryCode: 'TR', distanceKm: 110, tollRoadKm: 110, freeRoadKm: 0, unknownTollKm: 0, explicitlyVerifiedFree: false },
            ],
            segments: [
              {
                segmentId: 's2',
                sequence: 0,
                countryCode: 'TR',
                roadName: 'O-5',
                roadClass: 'MOTORWAY',
                isTollRoad: true,
                distanceKm: 110,
                drivingMinutes: 90,
                trafficDelayIncludedInEta: false,
                trafficDelayMinutesIncluded: 0,
                elevationGainM: null,
                averageGradePct: null,
                borderWaitMinutes: null,
              },
            ],
            tollEvents: [
              {
                chargeEventId: 'ev3',
                chargeKey: 'TR:KGM:O5:ev3',
                country: 'TR',
                operator: 'KGM',
                chargeType: 'DISTANCE_TOLL',
                segmentId: 's2',
                crossingAt: '2026-12-20T09:30:00Z',
                vehicleClass: 'HGS_4',
                amount: '410.00',
                currency: 'TRY',
                normalizedAmount: '410.00',
                normalizedCurrency: 'TRY',
                taxBasis: 'GROSS',
                tariffVersion: '2026-01',
                source: 'KGM_TOLLS',
                calculatedAt: '2026-12-20T09:00:00Z',
                coverageStatus: 'VERIFIED_PRICED',
                vignetteOwnership: 'NOT_APPLICABLE',
                vignetteValidityWindow: null,
                additionalCashOutflow: '410.00',
                accountingAllocatedAmount: '410.00',
                isParentSummary: false,
                manualOverride: null,
              },
            ],
            restrictionSignals: [],
            checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT'],
            warnings: [],
          },
        ],
      };
    },
  };

  const engine = new TruckRoutingEngine({
    adapters: [adapter],
    primaryProvider: 'CUSTOM',
    executor: new ProviderExecutor({ timeoutMs: 5000, maxRetries: 0 }),
    quota: new QuotaTracker(100),
  });
  const res = await engine.calculateRoutes(
    {
      pickupLocation: { kind: 'COORDINATES', lat: 41.01, lng: 28.98, city: 'Istanbul', country: 'TR' },
      deliveryLocation: { kind: 'COORDINATES', lat: 40.80, lng: 29.40, city: 'Kocaeli', country: 'TR' },
      waypoints: [],
      departureAt: '2026-12-20T09:00:00Z',
      payloadKg: 15000,
      revenue: '25000.00',
      revenueCurrency: 'TRY',
      currency: 'TRY',
      objectives: ['FASTEST', 'LOWEST_ECONOMIC_COST'],
      avoidTolls: false,
      avoidFerry: true,
      avoidCountries: [],
      existingVignettes: [],
      allowFallbackProvider: false,
      exchange: [],
      variableOnly: false,
      persistSnapshot: false,
      driverState: driverInitialStateInputSchema.parse({
        regime: 'EU_561_2006',
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
      }),
    },
    {
      vehicleAsset: checkedTruck,
      tenantId: 't1',
      nowIso: '2026-12-20T09:00:00Z',
      finance: makeFinanceCtx(),
      dailyBudget: 100,
      liveDynamicContext: null,
    },
  );

  const tagged = deduplicateAndTagAlternatives(res.alternatives, ['FASTEST', 'LOWEST_ECONOMIC_COST'], false);
  const partialAlt = tagged.find((a) => a.label === 'Partial Toll Route')!;
  const verifiedAlt = tagged.find((a) => a.label === 'Verified Toll Route')!;
  assert.equal(partialAlt.tollSummary.coverageStatus, 'PARTIAL');
  assert.ok(!partialAlt.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
  assert.equal(verifiedAlt.tollSummary.coverageStatus, 'VERIFIED_PRICED');
  assert.ok(verifiedAlt.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
  assert.equal(verifiedAlt.isRecommended, true);
});

test('AUD-35: resolveRouteWaitHours eliminates invented 120-min fallback and embedded delay double-counting', () => {
  // Traffic delay with 0 compliance wait -> exact traffic delay (0.50h), NEVER 2.50h!
  assert.equal(
    resolveRouteWaitHours({
      trafficSummary: { totalDelayMinutes: 30, includedInProviderEta: false },
      driverCompliance: { totalWaitMinutes: 0 },
    }),
    '0.50',
  );
  // Both reported -> exact sum (1.25h)
  assert.equal(
    resolveRouteWaitHours({
      trafficSummary: { totalDelayMinutes: 30, includedInProviderEta: false },
      driverCompliance: { totalWaitMinutes: 45 },
    }),
    '1.25',
  );
  // Embedded traffic delay -> never double-counted
  assert.equal(
    resolveRouteWaitHours({
      trafficSummary: { totalDelayMinutes: 45, includedInProviderEta: true },
      driverCompliance: { totalWaitMinutes: 0 },
    }),
    undefined,
  );
  assert.equal(
    resolveRouteWaitHours({
      trafficSummary: { totalDelayMinutes: 45, includedInProviderEta: true },
      driverCompliance: { totalWaitMinutes: 30 },
    }),
    '0.50',
  );
  // Zero reported -> returns undefined so legitimate baseline policy (options.waitHours ?? '2') applies unchanged
  assert.equal(
    resolveRouteWaitHours({
      trafficSummary: { totalDelayMinutes: 0, includedInProviderEta: false },
      driverCompliance: { totalWaitMinutes: 0 },
    }),
    undefined,
  );
  // Explicit user override always preserved
  assert.equal(
    resolveRouteWaitHours(
      {
        trafficSummary: { totalDelayMinutes: 90, includedInProviderEta: false },
        driverCompliance: { totalWaitMinutes: 60 },
      },
      '1.50',
    ),
    '1.50',
  );
});

test('AUD-29/35: embedded provider traffic delay is never double-counted by live İBB proxy', async () => {
  const baseCap = {
    ...DEFAULT_PROVIDER_CAPABILITIES.CUSTOM,
    configured: true,
    isSyntheticTestOnly: false,
    supportsTruckRestrictions: true,
    supportsTolls: true,
    supportsTraffic: true,
    supportsLiveTraffic: true,
    supportsWeather: false,
    verifiedTollCountries: ['TR'],
  };
  const embeddedAdapter: RoutingProviderAdapter = {
    providerId: 'CUSTOM',
    providerVersion: 'test-1.0',
    getCapability: () => baseCap,
    async geocode(input) {
      const lat = input.lat ?? 41.01;
      const lng = input.lng ?? 28.98;
      return {
        status: 'RESOLVED',
        location: {
          id: null,
          kind: 'COORDINATES',
          source: 'CUSTOM',
          precision: 'GATE_EXACT',
          geocodingProvider: 'CUSTOM',
          verificationStatus: 'VERIFIED',
          updatedAt: '2026-12-20T09:00:00Z',
          countryCode: 'TR',
          city: input.city ?? 'Istanbul',
          postalCode: null,
          timeZone: 'Europe/Istanbul',
          confidence: 1,
          originalAddress: input.city ?? `${lat},${lng}`,
          normalizedAddress: input.city ?? `${lat},${lng}`,
          lat,
          lng,
          gateLat: lat,
          gateLng: lng,
          gateOperationalOffsetM: 0,
          doorToDoorVerified: true,
          approximateWarning: false,
          alternatives: [],
        },
        alternatives: [],
        warnings: [],
      };
    },
    async calculateTruckLeg() {
      return {
        providerId: 'CUSTOM',
        providerVersion: 'test-1.0',
        dataSourceKind: 'LIVE_PROVIDER',
        alternatives: [
          {
            providerRouteId: 'emb-1',
            label: 'Embedded Traffic Route',
            objectiveHint: 'FASTEST',
            distanceKm: 100,
            drivingMinutes: 120,
            geometry: [[41.01, 28.80], [41.02, 28.95], [41.00, 29.15]],
            countryStats: [
              { countryCode: 'TR', distanceKm: 100, tollRoadKm: 100, freeRoadKm: 0, unknownTollKm: 0, explicitlyVerifiedFree: false },
            ],
            segments: [
              {
                segmentId: 's-emb-1',
                sequence: 0,
                countryCode: 'TR',
                roadName: 'O-3',
                roadClass: 'MOTORWAY',
                isTollRoad: true,
                distanceKm: 100,
                drivingMinutes: 120,
                trafficDelayIncludedInEta: true,
                trafficDelayMinutesIncluded: 35,
                elevationGainM: null,
                averageGradePct: null,
                borderWaitMinutes: null,
              },
            ],
            tollEvents: [],
            restrictionSignals: [],
            checkedDimensions: ['height', 'width', 'length', 'weight'],
            warnings: [],
          },
        ],
      };
    },
  };

  const engine = new TruckRoutingEngine({
    adapters: [embeddedAdapter],
    primaryProvider: 'CUSTOM',
    executor: new ProviderExecutor({ timeoutMs: 5000, maxRetries: 0 }),
    quota: new QuotaTracker(100),
  });
  const res = await engine.calculateRoutes(
    {
      pickupLocation: { kind: 'COORDINATES', lat: 41.01, lng: 28.80, city: 'Istanbul', country: 'TR' },
      deliveryLocation: { kind: 'COORDINATES', lat: 41.00, lng: 29.15, city: 'Istanbul', country: 'TR' },
      waypoints: [],
      departureAt: '2026-12-20T09:00:00Z',
      payloadKg: 15000,
      revenue: '25000.00',
      revenueCurrency: 'TRY',
      currency: 'TRY',
      objectives: ['FASTEST'],
      avoidTolls: false,
      avoidFerry: true,
      avoidCountries: [],
      existingVignettes: [],
      allowFallbackProvider: false,
      exchange: [],
      variableOnly: false,
      persistSnapshot: false,
      driverState: driverInitialStateInputSchema.parse({
        regime: 'EU_561_2006',
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
      }),
    },
    {
      tenantId: 't1',
      nowIso: '2026-12-20T09:00:00Z',
      finance: makeFinanceCtx(),
      dailyBudget: 100,
      liveDynamicContext: {
        ibbLiveTrafficIndex: 90,
        ibbObservedAtIso: '2026-12-20T08:55:00Z',
        weatherSnapshots: [],
      },
    },
  );
  const alt = res.alternatives[0]!;
  assert.equal(alt.dynamicContext?.trafficAdditionalDelayMinutes, 0);
  assert.equal(alt.trafficSummary?.includedInProviderEta, true);
  assert.equal(resolveRouteWaitHours(alt), undefined);
});

test('MAIN-CONSOLIDATION: compareReturnLoads applies liveDynamicContext and prevents embedded double-count', async () => {
  const makeCap = (embedded: boolean) => ({
    ...DEFAULT_PROVIDER_CAPABILITIES.CUSTOM,
    configured: true,
    isSyntheticTestOnly: false,
    supportsTruckRestrictions: true,
    supportsTolls: true,
    supportsTraffic: embedded,
    supportsLiveTraffic: embedded,
    supportsWeather: false,
    supportedCountries: ['TR'],
    partialCountries: [],
    unverifiedCountries: [],
  });
  const makeAdapter = (embedded: boolean): RoutingProviderAdapter => ({
    providerId: 'CUSTOM',
    providerVersion: 'return-test-1.0',
    getCapability: () => makeCap(embedded),
    async geocode(input) {
      const isAnkara = input.city === 'Ankara';
      const lat = isAnkara ? 39.9208 : 41.01;
      const lng = isAnkara ? 32.8541 : 28.98;
      return {
        status: 'RESOLVED',
        location: {
          id: null,
          kind: 'CITY_COUNTRY',
          source: 'CUSTOM',
          precision: 'GATE_EXACT',
          geocodingProvider: 'CUSTOM',
          verificationStatus: 'VERIFIED',
          updatedAt: '2026-12-20T09:00:00Z',
          countryCode: 'TR',
          city: input.city ?? (isAnkara ? 'Ankara' : 'Istanbul'),
          postalCode: null,
          timeZone: 'Europe/Istanbul',
          confidence: 1,
          originalAddress: input.city ?? `${lat},${lng}`,
          normalizedAddress: `${input.city ?? (isAnkara ? 'Ankara' : 'Istanbul')}, TR`,
          lat,
          lng,
          gateLat: lat,
          gateLng: lng,
          gateOperationalOffsetM: 0,
          doorToDoorVerified: true,
          approximateWarning: false,
          alternatives: [],
        },
        alternatives: [],
        warnings: [],
      };
    },
    async calculateTruckLeg({ origin }) {
      const approach = origin.city === 'Izmir';
      return {
        providerId: 'CUSTOM',
        providerVersion: 'return-test-1.0',
        dataSourceKind: 'LIVE_PROVIDER',
        alternatives: [
          {
            providerRouteId: 'ret-1',
            label: 'Istanbul-Ankara Route',
            objectiveHint: 'FASTEST',
            distanceKm: 120,
            drivingMinutes: 120,
            geometry: approach ? [[38.42, 27.14], [39.92, 32.85]] : [[41.01, 28.80], [41.02, 28.95], [41.00, 29.15]],
            countryStats: [
              { countryCode: 'TR', distanceKm: 120, tollRoadKm: 0, freeRoadKm: 120, unknownTollKm: 0, explicitlyVerifiedFree: true },
            ],
            segments: [
              {
                segmentId: approach ? 'seg-izm-ank' : 'seg-ist-ank',
                sequence: 0,
                countryCode: 'TR',
                roadName: 'O-4',
                roadClass: 'MOTORWAY',
                isTollRoad: false,
                distanceKm: 120,
                drivingMinutes: 120,
                trafficDelayIncludedInEta: embedded,
                trafficDelayMinutesIncluded: embedded ? 18 : 0,
                elevationGainM: null,
                averageGradePct: null,
                borderWaitMinutes: null,
              },
            ],
            tollEvents: [],
            restrictionSignals: [],
            checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT'],
            warnings: [],
          },
        ],
      };
    },
  });

  const req = {
    outboundStartLocation: { kind: 'CITY_COUNTRY' as const, city: 'Istanbul', country: 'TR' },
    outboundPickupLocation: { kind: 'CITY_COUNTRY' as const, city: 'Istanbul', country: 'TR' },
    outboundDeliveryLocation: { kind: 'CITY_COUNTRY' as const, city: 'Ankara', country: 'TR' },
    returnPickupLocation: { kind: 'CITY_COUNTRY' as const, city: 'Ankara', country: 'TR' },
    returnDeliveryLocation: { kind: 'CITY_COUNTRY' as const, city: 'Istanbul', country: 'TR' },
    finalTargetLocation: { kind: 'CITY_COUNTRY' as const, city: 'Istanbul', country: 'TR' },
    outboundDepartureAt: '2026-12-20T09:00:00Z',
    returnDepartureAt: '2026-12-20T12:00:00Z',
    outboundPayloadKg: 15000,
    returnPayloadKg: 12000,
    outboundRevenue: '25000.00',
    outboundCurrency: 'TRY' as const,
    returnRevenue: '18000.00',
    returnCurrency: 'TRY' as const,
    currency: 'TRY' as const,
    existingVignettes: [],
    exchange: [],
  };
  const liveCtx = {
    ibbLiveTrafficIndex: 90,
    ibbObservedAtIso: '2026-12-20T08:55:00Z',
    weatherSnapshots: [],
  };

  const nonEmbEngine = new TruckRoutingEngine({
    adapters: [makeAdapter(false)],
    primaryProvider: 'CUSTOM',
    executor: new ProviderExecutor({ timeoutMs: 5000, maxRetries: 0 }),
    quota: new QuotaTracker(100),
  });
  const incomplete = await nonEmbEngine.compareReturnLoads(req, {
    tenantId: 't1', nowIso: '2026-12-20T09:00:00Z', finance: makeFinanceCtx(), dailyBudget: 100,
  });
  assert.equal(incomplete.comparable, false);
  assert.equal(incomplete.status, 'PARTIAL');
  const checkDeadline = async (engine: TruckRoutingEngine, embedded: boolean, includeTraffic = true) => {
    const result = await engine.calculateRoutes({
      pickupLocation: req.outboundPickupLocation, deliveryLocation: req.outboundDeliveryLocation,
      departureAt: req.outboundDepartureAt, promisedDeliveryAt: '2026-12-20T11:00:00Z', includeTraffic,
      waypoints: [], payloadKg: req.outboundPayloadKg, currency: 'TRY', objectives: ['FASTEST'],
      avoidTolls: false, avoidFerry: false, avoidCountries: [], existingVignettes: [],
      allowFallbackProvider: false, exchange: [], variableOnly: false, persistSnapshot: false,
      driverState: driverInitialStateInputSchema.parse({
        regime: 'EU_561_2006', regimeSelected: true, historyKnown: true,
        multiManning: false, fortnightlyDrivingUsedMinutes: 0, lastWeeklyRestWasReduced: false,
      }),
    }, { vehicleAsset: checkedTruck, tenantId: 't1', nowIso: req.outboundDepartureAt,
      finance: makeFinanceCtx(), dailyBudget: 100, liveDynamicContext: liveCtx });
    const alt = result.alternatives[0]!;
    const window = alt.driverCompliance!.deliveryWindow;
    const delayed = !embedded && includeTraffic;
    assert.equal(window.status, delayed ? 'MISSES_WINDOW' : 'MEETS_WINDOW');
    assert.equal(alt.legs.at(-1)!.arrivalAt, window.estimatedArrivalUtc);
    assert.equal(alt.legs.at(-1)!.deliveryFeasibilityStatus, delayed ? 'MISSES_WINDOW_VERIFIED' : 'MEETS_WINDOW_VERIFIED');
    assert.equal(alt.totalCalendarMinutes, 120 + (alt.dynamicContext?.trafficAdditionalDelayMinutes ?? 0));
    assert.equal(Date.parse(window.estimatedArrivalUtc), Date.parse(req.outboundDepartureAt) + alt.totalCalendarMinutes * 60000);
    if (delayed) assert.equal(alt.isRecommended, false);
    else assert.equal(alt.totalCalendarMinutes, 120);
  };
  await checkDeadline(nonEmbEngine, false);
  await checkDeadline(nonEmbEngine, false, false);
  const timed = (nowIso: string) => nonEmbEngine.calculateRoutes({
    vehicleStartLocation: { kind: 'CITY_COUNTRY', city: 'Izmir', country: 'TR' },
    pickupLocation: req.returnPickupLocation, deliveryLocation: req.returnDeliveryLocation,
    departureAt: req.outboundDepartureAt, waypoints: [], payloadKg: req.outboundPayloadKg,
    currency: 'TRY', objectives: ['FASTEST'], avoidTolls: false, avoidFerry: false,
    avoidCountries: [], existingVignettes: [], allowFallbackProvider: false,
    exchange: [], variableOnly: false, persistSnapshot: false,
  }, { vehicleAsset: checkedTruck, tenantId: 't1', nowIso, finance: makeFinanceCtx(),
    dailyBudget: 100, liveDynamicContext: { ...liveCtx, ibbObservedAtIso: '2026-12-20T08:16:00Z' } });
  const fresh = await timed('2026-12-20T09:00:00Z');
  const legs = fresh.alternatives[0]!.legs;
  assert.equal(legs[0]!.calendarDurationMinutes, 120);
  assert.ok(legs[1]!.calendarDurationMinutes > 120);
  assert.equal(legs[0]!.arrivalAt, legs[1]!.departureAt);
  assert.equal((await timed('2026-12-20T09:00:01Z')).cacheHit, true);
  const expired = await timed('2026-12-20T09:01:01Z');
  assert.equal(expired.cacheHit, false);
  assert.equal(expired.alternatives[0]!.legs[1]!.calendarDurationMinutes, 120);
  const baseRes = await nonEmbEngine.compareReturnLoads(req, { vehicleAsset: checkedTruck, tenantId: 't1', nowIso: '2026-12-20T09:00:00Z', finance: makeFinanceCtx(), dailyBudget: 100, liveDynamicContext: null });
  const liveRes = await nonEmbEngine.compareReturnLoads(req, { vehicleAsset: checkedTruck, tenantId: 't1', nowIso: '2026-12-20T09:00:00Z', finance: makeFinanceCtx(), dailyBudget: 100, liveDynamicContext: liveCtx });

  assert.equal(baseRes.status, 'OK');
  assert.equal(liveRes.status, 'OK');
  assert.ok(liveRes.warnings.some((w) => w.startsWith('DYNAMIC_TRAFFIC_PROXY:IBB_SCOPED_IST_')));
  assert.ok(
    (liveRes.scenarioA.legs[0]?.calendarDurationMinutes ?? 0) > (baseRes.scenarioA.legs[0]?.calendarDurationMinutes ?? 0),
    'Live İBB context must increase leg calendar duration when not embedded',
  );

  const embEngine = new TruckRoutingEngine({
    adapters: [makeAdapter(true)],
    primaryProvider: 'CUSTOM',
    executor: new ProviderExecutor({ timeoutMs: 5000, maxRetries: 0 }),
    quota: new QuotaTracker(100),
  });
  const embRes = await embEngine.compareReturnLoads(req, { vehicleAsset: checkedTruck, tenantId: 't1', nowIso: '2026-12-20T09:00:00Z', finance: makeFinanceCtx(), dailyBudget: 100, liveDynamicContext: liveCtx });
  assert.equal(embRes.status, 'OK');
  await checkDeadline(embEngine, true);
  assert.ok(embRes.warnings.includes('DYNAMIC_TRAFFIC_DOUBLE_COUNT_PREVENTED'));
  assert.equal(embRes.warnings.some((w) => w.startsWith('DYNAMIC_TRAFFIC_PROXY:')), false);
});

test('MAIN-AUDIT MA-02: InMemoryRouteCache isolates tenantId and financial inputs', async () => {
  const cap = {
    ...DEFAULT_PROVIDER_CAPABILITIES.CUSTOM,
    configured: true,
    isSyntheticTestOnly: false,
    supportsTruckRestrictions: true,
    supportsTolls: true,
    supportedCountries: ['TR'],
    partialCountries: [],
    unverifiedCountries: [],
  };
  const adapter: RoutingProviderAdapter = {
    providerId: 'CUSTOM',
    providerVersion: 'audit-ma02-1.0',
    getCapability: () => cap,
    async geocode(input) {
      const isAnkara = input.city === 'Ankara';
      const lat = isAnkara ? 39.9208 : 41.01;
      const lng = isAnkara ? 32.8541 : 28.98;
      return {
        status: 'RESOLVED',
        location: {
          id: null, kind: 'CITY_COUNTRY', source: 'CUSTOM', precision: 'CITY_APPROXIMATE',
          geocodingProvider: 'CUSTOM', verificationStatus: 'VERIFIED', updatedAt: '2026-12-20T09:00:00Z',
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
        providerVersion: 'audit-ma02-1.0',
        dataSourceKind: 'LIVE_PROVIDER',
        alternatives: [{
          providerRouteId: 'ma02-1',
          label: 'Istanbul-Ankara',
          objectiveHint: 'FASTEST',
          distanceKm: 120,
          drivingMinutes: 120,
          geometry: [[41.01, 28.80], [41.02, 28.95], [41.00, 29.15]],
          countryStats: [{ countryCode: 'TR', distanceKm: 120, tollRoadKm: 0, freeRoadKm: 120, unknownTollKm: 0, explicitlyVerifiedFree: true }],
          segments: [{
            segmentId: 'seg-1', sequence: 0, countryCode: 'TR', roadName: 'O-4', roadClass: 'MOTORWAY',
            isTollRoad: false, distanceKm: 120, drivingMinutes: 120,
            trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0,
            elevationGainM: null, averageGradePct: null, borderWaitMinutes: null,
          }],
          tollEvents: [], restrictionSignals: [], checkedDimensions: ['height', 'width', 'length', 'weight'], warnings: [],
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
  const baseReq = {
    pickupLocation: { kind: 'CITY_COUNTRY' as const, city: 'Istanbul', country: 'TR' },
    deliveryLocation: { kind: 'CITY_COUNTRY' as const, city: 'Ankara', country: 'TR' },
    waypoints: [],
    departureAt: '2026-12-20T09:00:00Z',
    payloadKg: 10000,
    revenue: '20000.00',
    revenueCurrency: 'TRY' as const,
    currency: 'TRY' as const,
    objectives: ['FASTEST' as const],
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
  };
  const finA = { ...makeFinanceCtx(), fuelPrice: '80.00' };
  const finB = { ...makeFinanceCtx(), fuelPrice: '50.00' };

  const a1 = await eng.calculateRoutes(baseReq, { tenantId: 'tenant-A', nowIso: '2026-12-20T09:00:00Z', finance: finA, dailyBudget: 100, liveDynamicContext: null });
  const a2 = await eng.calculateRoutes(baseReq, { tenantId: 'tenant-A', nowIso: '2026-12-20T09:00:00Z', finance: finA, dailyBudget: 100, liveDynamicContext: null });
  const b1 = await eng.calculateRoutes({ ...baseReq, revenue: '45000.00' }, { tenantId: 'tenant-B', nowIso: '2026-12-20T09:00:00Z', finance: finB, dailyBudget: 100, liveDynamicContext: null });

  assert.equal(a1.cacheHit, false);
  assert.equal(a2.cacheHit, true, 'Same tenant and financial inputs must reuse cache');
  assert.equal(b1.cacheHit, false, 'Different tenant or financial inputs must NEVER share cache entry');
  assert.notEqual(
    b1.alternatives[0]?.economicSummary?.profit,
    a1.alternatives[0]?.economicSummary?.profit,
  );
});
