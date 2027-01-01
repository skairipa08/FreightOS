import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syntheticP02 } from '@freightos/cpie';
import {
  tripSignals, tripZone,
  driverInitialStateInputSchema,
  type CostInput,
  type RouteCalculateRequest,
} from '@freightos/contracts';
import {
  COUNTRY_TOLL_COVERAGE_MATRIX,
  FixtureRoutingAdapter,
  FixtureTrafficProvider,
  FixtureWeatherAdapter,
  OpenMeteoWeatherAdapter,
  ProviderExecutor,
  QuotaTracker,
  TruckRoutingEngine,
  buildRouteCacheKey,
  computeEffectiveCacheTtlSeconds,
  computeForwardBearingDeg,
  computeHeadwindAndCrosswind,
  computeNextTariffAndBanBoundaryMs,
  countryToDefaultTimeZone,
  evaluateEnvironmentalFuelImpact,
  evaluateTimeDependentTolls,
  formatLocalIsoInTimeZone,
  resolveCountryTollRegime,
  simulateDriverHours,
} from '@freightos/routing';
import { readConfig } from '../src/config';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

function sampleFinance() {
  const src = { label: 'Unit Policy', evidence: 'C' as const };
  const lines: CostInput[] = [
    { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'h', unitPrice: '28.00', currency: 'EUR', source: src },
    { category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: src },
    { category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: src },
    { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '90.00', currency: 'EUR', source: src },
    { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '110.00', currency: 'EUR', source: src },
  ];
  return {
    currency: 'EUR' as const,
    date: '2026-12-15',
    configuration: 'TRACTOR_TRAILER' as const,
    curve: syntheticP02,
    fuelPrice: '1.50',
    fuelPriceCurrency: 'EUR' as const,
    fuelSource: src,
    adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR' as const, source: src },
    commission: '0.05',
    commissionSource: src,
    targetMargin: '0.15',
    lines,
    exchange: [],
  };
}

function sampleAsset(payloadKg = 18000) {
  return {
    vehicleId: '22222222-2222-4222-8222-222222222222',
    vehicleType: 'TRACTOR' as const,
    trailerId: '33333333-3333-4333-8333-333333333333',
    tractorCurbKg: 7800,
    trailerCurbKg: 6700,
    tractorMaxGrossKg: 18000,
    technicalMaxCombinationKg: 40000,
    totalLengthMm: 16500,
    totalWidthMm: 2550,
    totalHeightMm: 4000,
    axleCount: 5,
    axleLoadsKg: [7500, 11500, 8000, 8000, 8000],
    euroClass: 'EURO_6' as const,
    co2Class: 'CLASS_1' as const,
    fuelEnergyType: 'DIESEL' as const,
    payloadKg,
  };
}

function makeDynamicEngine(opts: {
  traffic?: FixtureTrafficProvider;
  weather?: FixtureWeatherAdapter | OpenMeteoWeatherAdapter;
  executor?: ProviderExecutor;
  quota?: QuotaTracker;
} = {}) {
  return new TruckRoutingEngine({
    adapters: [new FixtureRoutingAdapter()],
    primaryProvider: 'FIXTURE',
    executor: opts.executor,
    quota: opts.quota,
    trafficProvider: opts.traffic ?? new FixtureTrafficProvider(),
    weatherProvider: opts.weather ?? new FixtureWeatherAdapter(),
  });
}

test('Sprint 09.5 · Time-Aware, Environmental & Dynamic Cost Estimation Unit Tests', async t => {
  await t.test('Audit 1.1 & 1.2: RO TollRo / NL Trucktoll regime transitions & PROVIDER_DOCUMENTED vs LIVE_VERIFIED', () => {
    const preRo = resolveCountryTollRegime('RO', '2026-09-15T10:00:00Z', 40000);
    assert.equal(preRo.regime, 'VIGNETTE');
    const postRoHgv = resolveCountryTollRegime('RO', '2026-10-01T08:00:00Z', 40000);
    assert.equal(postRoHgv.regime, 'DISTANCE_TOLL');
    assert.equal(postRoHgv.operator, 'CNAIR TollRo');
    assert.equal(postRoHgv.tariffVersion, 'RO_TOLLRO_2026_10');
    const postRoLight = resolveCountryTollRegime('RO', '2026-10-15T08:00:00Z', 3500);
    assert.equal(postRoLight.regime, 'VIGNETTE');

    const postNlHgv = resolveCountryTollRegime('NL', '2026-07-05T08:00:00Z', 40000);
    assert.equal(postNlHgv.regime, 'DISTANCE_TOLL');
    assert.equal(postNlHgv.tariffVersion, 'NL_TRUCKTOLL_2026_07');

    // No country is falsely marked LIVE_VERIFIED without live provider credentials
    assert.ok(COUNTRY_TOLL_COVERAGE_MATRIX.every(c => c.liveVerified === false && c.supportStatus !== 'LIVE_VERIFIED'));
    const deEntry = COUNTRY_TOLL_COVERAGE_MATRIX.find(c => c.countryCode === 'DE');
    assert.equal(deEntry?.supportStatus, 'PROVIDER_DOCUMENTED');
  });

  await t.test('Audit 1.3 & 1.5: Operation-level billing units & PROCESS_LOCAL_SINGLEFLIGHT scope', async () => {
    const exec = new ProviderExecutor({ timeoutMs: 2000, maxRetries: 2, baseBackoffMs: 1 });
    assert.equal(exec.singleflightScope, 'PROCESS_LOCAL_SINGLEFLIGHT');
    const quota = new QuotaTracker(100);
    const engine = makeDynamicEngine({ executor: exec, quota });
    assert.equal(engine.getStatus().singleflightScope, 'PROCESS_LOCAL_SINGLEFLIGHT');

    const req: RouteCalculateRequest = {
      pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
      deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
      waypoints: [],
      departureAt: '2026-12-15T08:00:00Z',
      payloadKg: 18000,
      revenue: '2400.00',
      currency: 'EUR',
      objectives: ['FASTEST', 'LOWEST_ECONOMIC_COST'],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: ['CH'],
      existingVignettes: [],
      allowFallbackProvider: true,
      exchange: [],
      variableOnly: false,
      persistSnapshot: false,
    };
    const res = await engine.calculateRoutes(req, { tenantId: ORG_ID, nowIso: '2026-12-15T07:00:00Z', vehicleAsset: sampleAsset(), finance: sampleFinance() });
    assert.equal(res.status, 'OK');
    assert.ok((res.billingBreakdown?.geocodeUnits ?? 0) >= 2);
    assert.ok((res.billingBreakdown?.routeLegUnits ?? 0) >= 1);
    assert.ok((res.billingBreakdown?.totalUnits ?? 0) >= 3);
  });

  await t.test('Audit 1.4 & 1.7: Production fail-closed fixture guard & cache key / TTL boundary clamping', () => {
    const validEnv = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
      WEB_ORIGINS: 'https://freightos.example.com',
    };
    assert.throws(() => readConfig({ ...validEnv, ROUTING_ALLOW_FIXTURE: 'true' }));
    assert.throws(() => readConfig({ ...validEnv, ROUTING_PRIMARY_PROVIDER: 'FIXTURE' }));
    assert.throws(() => readConfig({ ...validEnv, ROUTING_FALLBACK_PROVIDER: 'FIXTURE' }));
    assert.throws(() => readConfig({ ...validEnv, WEATHER_ALLOW_FIXTURE: 'true' }));

    const baseKeyParams = {
      origin: { kind: 'CITY_COUNTRY' as const, city: 'München', country: 'DE' },
      pickup: { kind: 'CITY_COUNTRY' as const, city: 'München', country: 'DE' },
      delivery: { kind: 'CITY_COUNTRY' as const, city: 'Lyon', country: 'FR' },
      waypoints: [],
      vehicleProfileHash: 'abc123',
      payloadKg: 18000,
      departureBucketIso: '2026-12-15T08:05:00Z',
      departureLocalDate: '2026-12-15',
      tariffRegimeKey: '2026-12-15:HGV',
      driverContextHash: 'drv1',
      environmentalContextHash: 'env1',
      objectives: ['FASTEST' as const],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      providerId: 'FIXTURE' as const,
      providerVersion: 'fixture-0.9',
    };
    const k1 = buildRouteCacheKey(baseKeyParams);
    const kDiffRegime = buildRouteCacheKey({ ...baseKeyParams, tariffRegimeKey: '2026-12-16:HGV' });
    const kDiffDriver = buildRouteCacheKey({ ...baseKeyParams, driverContextHash: 'drv2' });
    assert.notEqual(k1, kDiffRegime);
    assert.notEqual(k1, kDiffDriver);

    // TTL clamped to 120 seconds when tariff midnight boundary is 2 minutes away
    const nowMs = Date.parse('2026-12-15T23:58:00Z');
    const midnightMs = Date.parse('2026-12-16T00:00:00Z');
    assert.equal(
      computeEffectiveCacheTtlSeconds({ providerTtlSeconds: 1800, nowMs, nextTariffBoundaryMs: midnightMs }),
      120,
    );
  });

  await t.test('Weather matched strictly to segment ETA (NOT departure) + horizon limit + OpenMeteo license gate', async () => {
    const engine = makeDynamicEngine();
    const mornRes = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Hadımköy' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        waypoints: [],
        departureAt: '2026-12-15T06:00:00Z',
        payloadKg: 18000,
        revenue: '3600.00',
        currency: 'EUR',
        objectives: ['FASTEST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: ['RS'],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
      },
      { tenantId: ORG_ID, nowIso: '2026-12-15T05:00:00Z', vehicleAsset: sampleAsset(), finance: sampleFinance() },
    );
    const alt = mornRes.alternatives[0];
    assert.ok(alt.weatherSummary);
    assert.ok(alt.weatherSummary.samples.length >= 2);
    const segs = alt.legs.flatMap(l => l.segments);
    // Downstream segment AT/DE arrives ~15-24h later -> different ETA hour & weather than departure segment TR!
    assert.notEqual(segs[0].entryAtUtc?.slice(0, 13), segs[segs.length - 1].entryAtUtc?.slice(0, 13));
    const firstWx = segs[0].weatherSample;
    const lastWx = segs[segs.length - 1].weatherSample;
    assert.ok(firstWx && lastWx);
    assert.notEqual(firstWx.etaUtc, lastWx.etaUtc);
    assert.notEqual(firstWx.temperatureC, lastWx.temperatureC);

    // Forecast beyond 16d (384h) horizon MUST NOT fabricate weather forecasts
    const farRes = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        waypoints: [],
        departureAt: '2027-02-01T08:00:00Z',
        payloadKg: 18000,
        currency: 'EUR',
        objectives: ['FASTEST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: [],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
      },
      { tenantId: ORG_ID, nowIso: '2026-12-15T08:00:00Z', vehicleAsset: sampleAsset(), finance: sampleFinance() },
    );
    assert.equal(farRes.alternatives[0].weatherSummary?.coverageStatus, 'HORIZON_EXCEEDED');
    assert.ok(farRes.alternatives[0].weatherSummary?.samples.every(s => s.horizonExceeded && s.temperatureC === null));

    // Unlicensed OpenMeteoWeatherAdapter stays UNAVAILABLE (no unauthorized live calls)
    const openMeteo = new OpenMeteoWeatherAdapter({ commercialLicenseConfirmed: false });
    assert.equal(openMeteo.configured, false);
    const wxBlocked = await openMeteo.getBatchForecast(
      [{ sampleId: 's1', legId: 'l1', segmentId: 'seg1', lat: 48.1, lng: 11.5, etaUtc: '2026-12-15T10:00:00Z', reason: 'PERIODIC_STEP' }],
      { nowUtc: '2026-12-15T08:00:00Z' },
    );
    assert.equal(wxBlocked.coverageStatus, 'UNAVAILABLE');
    assert.equal(wxBlocked.batchQueryCount, 0);
  });

  await t.test('Vector wind conversion (meteorological windFromDeg vs segment bearing)', () => {
    // Northbound bearing (0°), wind blowing FROM North (0°) -> pure headwind (+40 km/h)
    const bearingNorth = computeForwardBearingDeg([11.5, 48.0], [11.5, 49.0]);
    assert.ok(bearingNorth !== null && bearingNorth < 1);
    const hw = computeHeadwindAndCrosswind({ windSpeedKmh: 40, windFromDeg: 0, segmentBearingDeg: bearingNorth });
    assert.ok((hw.headwindKmh ?? 0) > 39.5);
    assert.ok((hw.crosswindKmh ?? 99) < 1);

    // Wind blowing FROM South (180°) going North (0°) -> pure tailwind (-40 km/h)
    const tw = computeHeadwindAndCrosswind({ windSpeedKmh: 40, windFromDeg: 180, segmentBearingDeg: bearingNorth });
    assert.ok((tw.headwindKmh ?? 0) < -39.5);

    // Perpendicular wind FROM East (90°) -> 0 headwind, 40 crosswind
    const cw = computeHeadwindAndCrosswind({ windSpeedKmh: 40, windFromDeg: 90, segmentBearingDeg: bearingNorth });
    assert.ok(Math.abs(cw.headwindKmh ?? 99) < 1);
    assert.ok((cw.crosswindKmh ?? 0) > 39.5);
  });

  await t.test('ETA shift triggers time-dependent toll (AT night tariff & vignette expiry across midnight)', () => {
    const segById = new Map([
      ['seg-at', { entryAtUtc: '2026-12-15T22:30:00Z', localTimeZone: 'Europe/Vienna', distanceKm: 120 }],
    ]);
    const res = evaluateTimeDependentTolls({
      rawEvents: [
        {
          chargeEventId: 'at-night-test',
          chargeKey: 'AT_GOMAUT',
          country: 'AT',
          operator: 'ASFINAG',
          chargeType: 'DISTANCE_TOLL',
          segmentId: 'seg-at',
          crossingAt: '2026-12-15T14:00:00Z',
          vehicleClass: '5-axle EURO_6',
          amount: '100.00',
          currency: 'EUR',
          normalizedAmount: '100.00',
          normalizedCurrency: 'EUR',
          taxBasis: 'NET',
          tariffVersion: 'ASFINAG_2026',
          source: 'FIXTURE',
          calculatedAt: '2026-12-15T08:00:00Z',
          coverageStatus: 'VERIFIED_PRICED',
          vignetteOwnership: 'NOT_APPLICABLE',
          vignetteValidityWindow: null,
          additionalCashOutflow: '100.00',
          accountingAllocatedAmount: '100.00',
          isParentSummary: false,
          manualOverride: null,
        },
        {
          chargeEventId: 'ro-vig-expire',
          chargeKey: 'ROVINIETA',
          country: 'RO',
          operator: 'CNAIR',
          chargeType: 'VIGNETTE',
          segmentId: null,
          crossingAt: '2026-12-15T23:00:00Z',
          vehicleClass: '5-axle',
          amount: '11.00',
          currency: 'EUR',
          normalizedAmount: '11.00',
          normalizedCurrency: 'EUR',
          taxBasis: 'NET',
          tariffVersion: 'ROV_7D',
          source: 'FIXTURE',
          calculatedAt: '2026-12-15T08:00:00Z',
          coverageStatus: 'VERIFIED_PRICED',
          vignetteOwnership: 'EXISTING_VALID',
          vignetteValidityWindow: null,
          additionalCashOutflow: '0.00',
          accountingAllocatedAmount: '11.00',
          isParentSummary: false,
          manualOverride: null,
        },
      ],
      countryStats: [
        { countryCode: 'AT', distanceKm: 120, tollRoadKm: 120, freeRoadKm: 0, unknownTollKm: 0 },
        { countryCode: 'RO', distanceKm: 100, tollRoadKm: 100, freeRoadKm: 0, unknownTollKm: 0 },
      ],
      targetCurrency: 'EUR',
      day: '2026-12-15',
      exchange: [],
      // Existing RO vignette expires before delayed arrival at RO border
      existingVignettes: [{ countryCode: 'RO', validFrom: '2026-12-01T00:00:00Z', validTo: '2026-12-15T22:00:00Z' }],
      providerCapability: null,
      segmentEntryById: segById,
      segmentEntryByCountry: new Map([
        ['RO', { entryAtUtc: '2026-12-16T01:00:00Z', localTimeZone: 'Europe/Bucharest', distanceKm: 100 }],
      ]),
      grossWeightKg: 40000,
    });
    assert.equal(res.tariffChanged, true);
    assert.ok(res.nightTariffAppliedCountries.includes('AT'));
    const atEv = res.tollSummary.events.find(e => e.chargeEventId === 'at-night-test')!;
    assert.equal(atEv.normalizedAmount, '112.00'); // +12% night surcharge
    assert.ok(atEv.tariffVersion.includes('NIGHT_22_05'));
    const roEv = res.tollSummary.events.find(e => e.chargeEventId === 'ro-vig-expire')!;
    // Past 2026-10-01 HGV RO transitions or vignette ownership flips cleanly
    assert.ok(roEv.vignetteOwnership !== 'EXISTING_VALID' || roEv.chargeType === 'DISTANCE_TOLL');
  });

  await t.test('Anti-double-count: provider traffic, idle-included curve, and wait vs rest hours', async () => {
    // 1) Provider already baked 45m traffic into ETA -> FixtureTrafficProvider adds 0 additional delay
    const traffic = new FixtureTrafficProvider({ simulatedIncidentsByCountry: { DE: { description: 'A8 roadworks', delayMinutes: 35 } } });
    const preIncluded = await traffic.getTrafficForSegments({
      nowUtc: '2026-12-15T08:00:00Z',
      segments: [{
        segmentId: 's1',
        countryCode: 'DE',
        roadClass: 'MOTORWAY',
        distanceKm: 120,
        drivingMinutes: 100,
        entryAtUtc: '2026-12-15T09:00:00Z',
        localTimeZone: 'Europe/Berlin',
        trafficDelayIncludedInEta: true,
        trafficDelayMinutesIncluded: 45,
      }],
    });
    assert.equal(preIncluded.segmentResults[0].additionalDelayMinutes, 0);

    // 2) Live incident MUST NOT apply blindly to departures > 6h in the future
    const futureRes = await traffic.getTrafficForSegments({
      nowUtc: '2026-12-15T08:00:00Z',
      segments: [{
        segmentId: 's2',
        countryCode: 'DE',
        roadClass: 'MOTORWAY',
        distanceKm: 120,
        drivingMinutes: 100,
        entryAtUtc: '2026-12-18T09:00:00Z',
        localTimeZone: 'Europe/Berlin',
        trafficDelayIncludedInEta: false,
        trafficDelayMinutesIncluded: 0,
      }],
    });
    assert.equal(futureRes.mode, 'LIVE_IGNORED_FUTURE_DEPARTURE');
    assert.equal(futureRes.segmentResults[0].incidents.length, 0);

    // 3) Environmental idle fuel skipped when curve.includesIdle === true
    const engine = makeDynamicEngine();
    const res = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        waypoints: [],
        departureAt: '2026-12-15T08:00:00Z',
        payloadKg: 18000,
        currency: 'EUR',
        objectives: ['FASTEST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: [],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
      },
      { tenantId: ORG_ID, nowIso: '2026-12-15T08:00:00Z', vehicleAsset: sampleAsset(), finance: sampleFinance() },
    );
    const legs = res.alternatives[0].legs;
    const idleGuardEnv = evaluateEnvironmentalFuelImpact({
      legs,
      curve: { ...syntheticP02, includesIdle: true, includesAuxiliary: true },
      isReeferEquipment: true,
      fuelPricePerLitre: 1.5,
      currency: 'EUR',
      nowUtc: '2026-12-15T08:00:00Z',
      idleWaitHoursTotal: 4,
    });
    assert.equal(idleGuardEnv.idleLitres, null);
    assert.equal(idleGuardEnv.reeferAuxLitres, null);
    assert.equal(idleGuardEnv.calibrationStatus, 'UNVERIFIED_ENGINEERING_ESTIMATE');
    assert.equal(idleGuardEnv.provenance.confidence, 'LOW');
  });

  await t.test('EU 561/2006 & AETR driver hours, unknown history guard, DST & midnight crossings', () => {
    // Unknown history MUST NEVER return COMPLIANT_VERIFIED or MEETS_WINDOW
    const unknownRes = simulateDriverHours({
      departureAtUtc: '2026-12-15T08:00:00Z',
      promisedDeliveryAtUtc: '2026-12-17T08:00:00Z',
      segments: [{ segmentId: 's1', countryCode: 'DE', drivingMinutes: 650, trafficDelayMinutes: 0, waitMinutes: 60 }],
    });
    assert.equal(unknownRes.summary.complianceStatus, 'UNVERIFIED_MISSING_DRIVER_HISTORY');
    assert.equal(unknownRes.summary.deliveryWindow.status, 'UNVERIFIED_MISSING_HISTORY');
    assert.ok(unknownRes.summary.totalBreakMinutes >= 45);
    assert.ok(unknownRes.summary.totalDailyRestMinutes >= 540);

    // Known history with 4.5h continuous break + 9h/10h daily + split break 15+30m + border wait != legal rest
    const splitInput: Parameters<typeof simulateDriverHours>[0] = {
      departureAtUtc: '2026-12-15T08:00:00Z',
      promisedDeliveryAtUtc: '2026-12-16T12:00:00Z',
      driverState: {
        regime: 'EU_561_2006',
        multiManning: false,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 0,
        fortnightlyDrivingUsedMinutes: 0,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 0,
        lastWeeklyRestWasReduced: false,
        allowSplitBreak15Plus30: true,
      },
      segments: [{ segmentId: 's1', countryCode: 'DE', drivingMinutes: 300, trafficDelayMinutes: 0, waitMinutes: 120 }],
    };
    const splitRes = simulateDriverHours(splitInput);
    const eta = splitRes.summary.deliveryWindow.estimatedArrivalUtc;
    const exact = simulateDriverHours({ ...splitInput, promisedDeliveryAtUtc: eta });
    assert.equal(exact.summary.deliveryWindow.status, 'MEETS_WINDOW');
    assert.equal(exact.summary.deliveryWindow.slackMinutes, 0);
    const late = simulateDriverHours({ ...splitInput, promisedDeliveryAtUtc: new Date(Date.parse(eta) - 1).toISOString() });
    assert.equal(late.summary.deliveryWindow.status, 'MISSES_WINDOW');
    assert.equal(late.summary.deliveryWindow.slackMinutes, -1);
    assert.equal(late.summary.complianceStatus, 'NON_COMPLIANT_WINDOW');
    assert.equal(splitRes.summary.complianceStatus, 'COMPLIANT_VERIFIED');
    assert.equal(splitRes.summary.deliveryWindow.status, 'MEETS_WINDOW');
    assert.ok(splitRes.summary.scheduledEvents.some(e => e.kind === 'SPLIT_BREAK_15M'));
    assert.ok(splitRes.summary.scheduledEvents.some(e => e.kind === 'SPLIT_BREAK_30M'));

    // Multi-manning allows > 11h combined driving before 9h rest cycle
    const multiMan = simulateDriverHours({
      departureAtUtc: '2026-12-15T06:00:00Z',
      driverState: {
        regime: 'AETR',
        multiManning: true,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 0,
        fortnightlyDrivingUsedMinutes: 0,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 0,
        lastWeeklyRestWasReduced: false,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's1', countryCode: 'TR', drivingMinutes: 1250, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.ok(multiMan.summary.scheduledEvents.some(e => e.kind === 'MULTI_MANNING_REST_9H'));

    // DST spring-forward (+01:00 -> +02:00) & fall-back (+02:00 -> +01:00) + midnight crossing in Europe/Berlin
    assert.equal(countryToDefaultTimeZone('DE'), 'Europe/Berlin');
    assert.equal(formatLocalIsoInTimeZone('2026-03-29T00:30:00Z', 'Europe/Berlin'), '2026-03-29T01:30:00+01:00');
    assert.equal(formatLocalIsoInTimeZone('2026-03-29T01:30:00Z', 'Europe/Berlin'), '2026-03-29T03:30:00+02:00');
    assert.equal(formatLocalIsoInTimeZone('2026-10-25T00:30:00Z', 'Europe/Berlin'), '2026-10-25T02:30:00+02:00');
    assert.equal(formatLocalIsoInTimeZone('2026-10-25T01:30:00Z', 'Europe/Berlin'), '2026-10-25T02:30:00+01:00');
  });

  await t.test('Bounded recalculation loop, sensitivity scenarios without P10/P50/P90, and return-load payload isolation', async () => {
    const engine = makeDynamicEngine();
    const calc = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Hadımköy' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        waypoints: [],
        departureAt: '2026-12-15T06:00:00Z',
        promisedDeliveryAt: '2026-12-19T18:00:00Z',
        payloadKg: 20000,
        revenue: '3900.00',
        currency: 'EUR',
        driverState: {
          regime: 'EU_561_2006',
          multiManning: false,
          historyKnown: true,
          drivingSinceLastBreakMinutes: 0,
          dailyDrivingUsedMinutes: 0,
          weeklyDrivingUsedMinutes: 0,
          fortnightlyDrivingUsedMinutes: 0,
          extendedDailyDrivingUsedThisWeek: 0,
          reducedDailyRestsUsedSinceWeeklyRest: 0,
          hoursSinceLastWeeklyRest: 0,
          lastWeeklyRestWasReduced: false,
          allowSplitBreak15Plus30: false,
        },
        objectives: ['FASTEST', 'LOWEST_ECONOMIC_COST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: ['RS'],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
        maxRecalculationIterations: 3,
      },
      { tenantId: ORG_ID, nowIso: '2026-12-15T05:30:00Z', vehicleAsset: sampleAsset(20000), finance: sampleFinance() },
    );

    const alt = calc.alternatives[0];
    assert.ok(alt.recalculationReport);
    assert.ok(alt.recalculationReport.iterationsRun >= 1 && alt.recalculationReport.iterationsRun <= 3);
    assert.ok(alt.scenarios && alt.scenarios.length === 3);
    assert.ok(alt.scenarios.every(s => s.disclaimer === 'SENSITIVITY_SCENARIO_NO_CALIBRATED_PROBABILITY'));
    assert.equal(alt.scenarios.map(s => s.scenarioKind).join(','), 'BASE,OPTIMISTIC,PESSIMISTIC');
    assert.ok(alt.statusMatrix);
    assert.equal(alt.statusMatrix.legalCompliance, alt.driverCompliance?.complianceStatus);

    // Return-load outbound cost remains preserved when return payload changes
    const retLight = await engine.compareReturnLoads(
      {
        outboundStartLocation: { kind: 'CITY_COUNTRY', city: 'München', country: 'DE' },
        outboundPickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        outboundDeliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        returnPickupLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        returnDeliveryLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        finalTargetLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        outboundDepartureAt: '2026-12-15T08:00:00Z',
        outboundPayloadKg: 18000,
        returnPayloadKg: 5000,
        outboundRevenue: '2200.00',
        outboundCurrency: 'EUR',
        returnRevenue: '1400.00',
        returnCurrency: 'EUR',
        currency: 'EUR',
        existingVignettes: [],
        exchange: [],
      },
      { tenantId: ORG_ID, nowIso: '2026-12-15T08:00:00Z', vehicleAsset: sampleAsset(18000), finance: sampleFinance() },
    );
    const retHeavy = await engine.compareReturnLoads(
      {
        outboundStartLocation: { kind: 'CITY_COUNTRY', city: 'München', country: 'DE' },
        outboundPickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        outboundDeliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        returnPickupLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        returnDeliveryLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        finalTargetLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        outboundDepartureAt: '2026-12-15T08:00:00Z',
        outboundPayloadKg: 18000,
        returnPayloadKg: 24000,
        outboundRevenue: '2200.00',
        outboundCurrency: 'EUR',
        returnRevenue: '1400.00',
        returnCurrency: 'EUR',
        currency: 'EUR',
        existingVignettes: [],
        exchange: [],
      },
      { tenantId: ORG_ID, nowIso: '2026-12-15T08:00:00Z', vehicleAsset: sampleAsset(18000), finance: sampleFinance() },
    );
    assert.equal(retLight.scenarioA.outboundLegCost, retHeavy.scenarioA.outboundLegCost);
    assert.equal(retLight.scenarioB.outboundLegCost, retHeavy.scenarioB.outboundLegCost);
    assert.notEqual(retLight.scenarioB.returnLoadedLegCost, retHeavy.scenarioB.returnLoadedLegCost);
  });

  await t.test('R2.1: Art. 8(4) reduced daily rest resets on weekly rest (not calendar week) & AETR vs EU 561 separation', () => {
    // Starts Sunday evening with 3 reduced daily rests already used since last weekly rest.
    // Crosses Sunday->Monday calendar week boundary during driving, yet reducedRestsUsed must NOT reset until a weekly rest!
    const sundayIntoMonday = simulateDriverHours({
      departureAtUtc: '2026-12-20T18:00:00Z',
      driverState: {
        regime: 'EU_561_2006',
        multiManning: false,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 2000,
        fortnightlyDrivingUsedMinutes: 3000,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 3,
        hoursSinceLastWeeklyRest: 48,
        lastWeeklyRestWasReduced: false,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's-mon', countryCode: 'DE', drivingMinutes: 1400, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    const dailyRestsBeforeWeekly = sundayIntoMonday.summary.scheduledEvents.filter(
      e => e.kind === 'DAILY_REST_11H' || e.kind === 'DAILY_REST_REDUCED_9H' || e.kind === 'WEEKLY_REST_45H' || e.kind === 'WEEKLY_REST_REDUCED_24H',
    );
    // First daily rest occurs after Sunday->Monday midnight yet before any weekly rest -> MUST be 11h (3 reduced already used)
    assert.equal(dailyRestsBeforeWeekly[0]?.kind, 'DAILY_REST_11H');
    // Verify weekly rest resets reduced daily rest counter when a weekly rest runs
    const afterWeeklyReset = simulateDriverHours({
      departureAtUtc: '2026-12-20T18:00:00Z',
      driverState: {
        regime: 'EU_561_2006',
        multiManning: false,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 3300,
        fortnightlyDrivingUsedMinutes: 3300,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 3,
        hoursSinceLastWeeklyRest: 140,
        lastWeeklyRestWasReduced: false,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's-reset', countryCode: 'DE', drivingMinutes: 700, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    const wkIdx = afterWeeklyReset.summary.scheduledEvents.findIndex(
      e => e.kind === 'WEEKLY_REST_45H' || e.kind === 'WEEKLY_REST_REDUCED_24H',
    );
    assert.ok(wkIdx >= 0);
    const dailyAfterWeekly = afterWeeklyReset.summary.scheduledEvents
      .slice(wkIdx + 1)
      .find(e => e.kind === 'DAILY_REST_11H' || e.kind === 'DAILY_REST_REDUCED_9H');
    assert.equal(dailyAfterWeekly?.kind, 'DAILY_REST_REDUCED_9H');

    // EU 561 emits EU 2020/1054 cabin-ban warning on 45h weekly rest; AETR does NOT
    const euWeekly = simulateDriverHours({
      departureAtUtc: '2026-12-15T06:00:00Z',
      driverState: {
        regime: 'EU_561_2006',
        multiManning: false,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 3360,
        fortnightlyDrivingUsedMinutes: 3360,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 100,
        lastWeeklyRestWasReduced: true,
        weeklyRestCompensationOwedMinutes: 0,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's-eu', countryCode: 'DE', drivingMinutes: 120, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.ok(euWeekly.summary.warnings.includes('EU_2020_1054_REGULAR_45H_WEEKLY_REST_PROHIBITED_IN_CABIN'));
    assert.ok(euWeekly.summary.scheduledEvents.some(e => e.kind === 'WEEKLY_REST_45H'));

    const aetrWeekly = simulateDriverHours({
      departureAtUtc: '2026-12-15T06:00:00Z',
      driverState: {
        regime: 'AETR',
        multiManning: false,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 3360,
        fortnightlyDrivingUsedMinutes: 3360,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 100,
        lastWeeklyRestWasReduced: true,
        weeklyRestCompensationOwedMinutes: 0,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's-aetr', countryCode: 'TR', drivingMinutes: 120, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.ok(!aetrWeekly.summary.warnings.includes('EU_2020_1054_REGULAR_45H_WEEKLY_REST_PROHIBITED_IN_CABIN'));
    assert.ok(aetrWeekly.summary.scheduledEvents.some(e => e.kind === 'WEEKLY_REST_45H'));
    assert.equal(euWeekly.summary.totalDrivingMinutes, 120);
    assert.equal(aetrWeekly.summary.totalDrivingMinutes, 120);
    assert.ok(euWeekly.summary.warnings.includes('WEEKLY_DRIVING_LIMIT_REQUIRES_NEXT_CALENDAR_WEEK'));
    assert.ok(aetrWeekly.summary.warnings.includes('WEEKLY_DRIVING_LIMIT_REQUIRES_NEXT_CALENDAR_WEEK'));
    // EU/AETR Tuesday 56h exhausted -> 45h weekly rest still in same UTC calendar week -> waits past Monday 00:00 UTC before driving 120m
    assert.equal(euWeekly.estimatedArrivalUtc, '2026-12-21T02:00:00.000Z');
    assert.equal(aetrWeekly.estimatedArrivalUtc, '2026-12-21T02:00:00.000Z');
  });

  await t.test('F3: mid-week weekly rest does NOT reset fortnightlyDrive, multi-week simulations complete without early break, & edge inputs terminate cleanly', () => {
    // 1. Mid-week (Wednesday) weekly rest under EU_561_2006 MUST NOT reset fortnightlyDrive!
    // Prior: 50h prev week + 35h current week = 85h (5100m), 144h since weekly rest -> Wednesday weekly rest runs,
    // yet only 5h remains in 90h fortnightly cap before Monday 00:00 UTC. A 10h trip (600m) with Friday deadline MUST fail window!
    const midWeekRes = simulateDriverHours({
      departureAtUtc: '2026-12-16T08:00:00Z',
      promisedDeliveryAtUtc: '2026-12-18T20:00:00Z',
      driverState: {
        regime: 'EU_561_2006',
        regimeSelected: true,
        multiManning: false,
        multiManningKnown: true,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 2100, // 35h this calendar week
        fortnightlyDrivingUsedMinutes: 5100, // 85h across two-week window (50h prior + 35h current)
        fortnightlyDrivingKnown: true,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 144, // triggers immediate Wednesday weekly rest
        lastWeeklyRestWasReduced: false,
        weeklyRestCompensationKnown: true,
        weeklyRestCompensationOwedMinutes: 0,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's-midweek', countryCode: 'DE', drivingMinutes: 600, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.ok(midWeekRes.summary.scheduledEvents.some(e => e.kind === 'WEEKLY_REST_45H' || e.kind === 'WEEKLY_REST_REDUCED_24H'));
    assert.ok(midWeekRes.summary.warnings.includes('FORTNIGHTLY_DRIVING_LIMIT_REQUIRES_MULTI_WEEK_REST'));
    assert.notEqual(midWeekRes.summary.complianceStatus, 'COMPLIANT_VERIFIED');
    assert.equal(midWeekRes.summary.complianceStatus, 'NON_COMPLIANT_WINDOW');
    assert.equal(midWeekRes.summary.deliveryWindow.status, 'MISSES_WINDOW');
    assert.equal(midWeekRes.summary.totalDrivingMinutes, 600);
    assert.equal(midWeekRes.perSegment.length, 1);
    assert.ok(Date.parse(midWeekRes.estimatedArrivalUtc) > Date.parse('2026-12-21T00:00:00Z'));

    // 2. 90h fortnightly exhaustion across TR_KTY_M98, EU_561_2006, and AETR completes remainingSegDrive === 0 across Monday 00:00
    for (const [regime, countryCode, expectedMinArrivalIso] of [
      ['TR_KTY_M98', 'TR', '2026-12-20T21:00:00Z'], // Monday 00:00 Europe/Istanbul
      ['EU_561_2006', 'DE', '2026-12-21T00:00:00Z'], // Monday 00:00 UTC
      ['AETR', 'TR', '2026-12-21T00:00:00Z'], // Monday 00:00 UTC
    ] as const) {
      const multiWeek = simulateDriverHours({
        departureAtUtc: '2026-12-16T06:00:00Z',
        driverState: {
          regime,
          regimeSelected: true,
          multiManning: false,
          multiManningKnown: true,
          historyKnown: true,
          drivingSinceLastBreakMinutes: 0,
          dailyDrivingUsedMinutes: 0,
          weeklyDrivingUsedMinutes: 2700,
          fortnightlyDrivingUsedMinutes: 5400, // 90h already exhausted
          fortnightlyDrivingKnown: true,
          extendedDailyDrivingUsedThisWeek: 0,
          reducedDailyRestsUsedSinceWeeklyRest: 0,
          hoursSinceLastWeeklyRest: 72,
          lastWeeklyRestWasReduced: false,
          weeklyRestCompensationKnown: true,
          weeklyRestCompensationOwedMinutes: 0,
          allowSplitBreak15Plus30: false,
        },
        segments: [{ segmentId: `s-90h-${regime}`, countryCode, drivingMinutes: 300, trafficDelayMinutes: 0, waitMinutes: 0 }],
      });
      assert.equal(multiWeek.summary.totalDrivingMinutes, 300);
      assert.equal(multiWeek.perSegment.length, 1);
      assert.ok(multiWeek.summary.warnings.includes('FORTNIGHTLY_DRIVING_LIMIT_REQUIRES_MULTI_WEEK_REST'));
      assert.ok(Date.parse(multiWeek.estimatedArrivalUtc) > Date.parse(expectedMinArrivalIso));
      assert.equal(multiWeek.summary.deliveryWindow.estimatedArrivalUtc, multiWeek.estimatedArrivalUtc);
    }

    // 3. Negative / NaN / Infinity inputs and TR_KTY_M98 rolling24h sub-millisecond edge cases terminate cleanly
    for (const badNum of [-10, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      for (const regime of ['TR_KTY_M98', 'EU_561_2006', 'AETR'] as const) {
        const safeRes = simulateDriverHours({
          departureAtUtc: '2026-12-15T08:00:00Z',
          driverState: {
            regime,
            regimeSelected: true,
            multiManning: false,
            multiManningKnown: true,
            historyKnown: true,
            drivingSinceLastBreakMinutes: badNum as number,
            dailyDrivingUsedMinutes: badNum as number,
            weeklyDrivingUsedMinutes: badNum as number,
            fortnightlyDrivingUsedMinutes: badNum as number,
            fortnightlyDrivingKnown: true,
            extendedDailyDrivingUsedThisWeek: badNum as number,
            reducedDailyRestsUsedSinceWeeklyRest: badNum as number,
            hoursSinceLastWeeklyRest: badNum as number,
            lastWeeklyRestWasReduced: false,
            weeklyRestCompensationKnown: true,
            weeklyRestCompensationOwedMinutes: badNum as number,
            allowSplitBreak15Plus30: false,
          },
          segments: [{ segmentId: 's-bad', countryCode: 'TR', drivingMinutes: badNum as number, trafficDelayMinutes: badNum as number, waitMinutes: badNum as number }],
        });
        assert.equal(safeRes.summary.totalDrivingMinutes, 0);
      }
    }

    // Sub-millisecond rolling 24h threshold edge cases on TR_KTY_M98 MUST NOT stall or throw
    const subMsRolling = simulateDriverHours({
      departureAtUtc: '2026-12-15T08:00:00Z',
      driverState: {
        regime: 'TR_KTY_M98',
        regimeSelected: true,
        multiManning: false,
        multiManningKnown: true,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 539.99999,
        weeklyDrivingUsedMinutes: 540,
        fortnightlyDrivingUsedMinutes: 540,
        fortnightlyDrivingKnown: true,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 12,
        lastWeeklyRestWasReduced: false,
        weeklyRestCompensationKnown: true,
        weeklyRestCompensationOwedMinutes: 0,
        allowSplitBreak15Plus30: false,
      },
      segments: [
        { segmentId: 's-subms-1', countryCode: 'TR', drivingMinutes: 0.0001, trafficDelayMinutes: 0, waitMinutes: 0 },
        { segmentId: 's-subms-2', countryCode: 'TR', drivingMinutes: 60, trafficDelayMinutes: 0, waitMinutes: 0 },
      ],
    });
    assert.ok(subMsRolling.summary.totalDailyRestMinutes >= 540);
    assert.equal(subMsRolling.perSegment.length, 2);

    // Challenger F3 regressions:
    // (a) TR_KTY_M98 27h drive MUST NOT double-emit DAILY_REST_REDUCED_9H or burn 2 reduced rests on 1 continuous rest
    const trMultiDay = simulateDriverHours({
      departureAtUtc: '2026-12-28T05:00:00Z',
      driverState: {
        regime: 'TR_KTY_M98',
        regimeSelected: true,
        multiManning: false,
        multiManningKnown: true,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 0,
        fortnightlyDrivingUsedMinutes: 0,
        fortnightlyDrivingKnown: true,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 0,
        lastWeeklyRestWasReduced: false,
        weeklyRestCompensationKnown: true,
        weeklyRestCompensationOwedMinutes: 0,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's-tr-27h', countryCode: 'TR', drivingMinutes: 1620, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.equal(trMultiDay.summary.totalDrivingMinutes, 1620);
    const trEvents = trMultiDay.summary.scheduledEvents;
    for (let i = 1; i < trEvents.length; i++) {
      assert.ok(
        !(trEvents[i - 1]?.kind === 'DAILY_REST_REDUCED_9H' && trEvents[i]?.kind === 'DAILY_REST_REDUCED_9H'),
        'Must never emit consecutive back-to-back DAILY_REST_REDUCED_9H events',
      );
    }

    // (b) Monday 00:00 rollover wait <45m MUST NOT falsely reset dailyDrive or sinceBreak
    const shortMondayWait = simulateDriverHours({
      departureAtUtc: '2026-12-27T23:30:00.000Z',
      driverState: {
        regime: 'EU_561_2006',
        regimeSelected: true,
        multiManning: false,
        multiManningKnown: true,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 260,
        dailyDrivingUsedMinutes: 530,
        weeklyDrivingUsedMinutes: 3360,
        fortnightlyDrivingUsedMinutes: 5400,
        fortnightlyDrivingKnown: true,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 0,
        lastWeeklyRestWasReduced: false,
        weeklyRestCompensationKnown: true,
        weeklyRestCompensationOwedMinutes: 0,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's-short-wait', countryCode: 'DE', drivingMinutes: 300, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.equal(shortMondayWait.summary.totalDrivingMinutes, 300);
    assert.ok(
      shortMondayWait.summary.totalDailyRestMinutes >= 540,
      `30m Monday wait must NOT erase dailyDrive=530 (got totalDailyRestMinutes=${shortMondayWait.summary.totalDailyRestMinutes})`,
    );
  });

  await t.test('R2.2: Refuse COMPLIANT_VERIFIED on missing regime/multiManning/fortnightly/compensation & apply owed weekly compensation', () => {
    const parsedPartial = driverInitialStateInputSchema.parse({ historyKnown: true });
    const missingRes = simulateDriverHours({
      departureAtUtc: '2026-12-15T08:00:00Z',
      promisedDeliveryAtUtc: '2026-12-16T18:00:00Z',
      driverState: parsedPartial,
      segments: [{ segmentId: 's1', countryCode: 'DE', drivingMinutes: 180, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.equal(missingRes.summary.complianceStatus, 'UNVERIFIED_MISSING_DRIVER_HISTORY');
    assert.equal(missingRes.summary.deliveryWindow.status, 'UNVERIFIED_MISSING_HISTORY');
    assert.ok(missingRes.summary.warnings.includes('DRIVER_REGIME_SELECTION_MISSING'));
    assert.ok(missingRes.summary.warnings.includes('DRIVER_MULTI_MANNING_STATUS_UNKNOWN'));
    assert.ok(missingRes.summary.warnings.includes('DRIVER_FORTNIGHTLY_DRIVING_HISTORY_UNKNOWN'));
    assert.ok(missingRes.summary.warnings.includes('DRIVER_WEEKLY_REST_COMPENSATION_UNKNOWN'));

    // Explicit false confirmation flags must also refuse COMPLIANT_VERIFIED
    const unconfirmedFlagRes = simulateDriverHours({
      departureAtUtc: '2026-12-15T08:00:00Z',
      driverState: driverInitialStateInputSchema.parse({
        regime: 'EU_561_2006',
        regimeSelected: false,
        multiManning: false,
        multiManningKnown: true,
        historyKnown: true,
        fortnightlyDrivingUsedMinutes: 0,
        fortnightlyDrivingKnown: true,
        lastWeeklyRestWasReduced: false,
        weeklyRestCompensationKnown: true,
      }),
      segments: [{ segmentId: 's1', countryCode: 'DE', drivingMinutes: 120, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    assert.equal(unconfirmedFlagRes.summary.complianceStatus, 'UNVERIFIED_MISSING_DRIVER_HISTORY');
    assert.ok(unconfirmedFlagRes.summary.warnings.includes('DRIVER_REGIME_SELECTION_MISSING'));

    // Owed compensation (21h = 1260m from prior 24h reduced weekly rest) added to next WEEKLY_REST_45H
    const compRes = simulateDriverHours({
      departureAtUtc: '2026-12-15T06:00:00Z',
      driverState: {
        regime: 'EU_561_2006',
        regimeSelected: true,
        multiManning: false,
        multiManningKnown: true,
        historyKnown: true,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
        weeklyDrivingUsedMinutes: 3360,
        fortnightlyDrivingUsedMinutes: 3360,
        fortnightlyDrivingKnown: true,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 120,
        lastWeeklyRestWasReduced: true,
        weeklyRestCompensationKnown: true,
        weeklyRestCompensationOwedMinutes: 1260,
        allowSplitBreak15Plus30: false,
      },
      segments: [{ segmentId: 's1', countryCode: 'DE', drivingMinutes: 120, trafficDelayMinutes: 0, waitMinutes: 0 }],
    });
    const weeklyEv = compRes.summary.scheduledEvents.find(e => e.kind === 'WEEKLY_REST_45H');
    assert.ok(weeklyEv);
    assert.equal(weeklyEv.durationMinutes, 2700 + 1260);
    assert.equal(compRes.summary.totalWeeklyRestMinutes, 3960);
  });

  await t.test('R2.3: economicSummary.totalCost and LOWEST_ECONOMIC_COST selection are invariant to uncalibrated environmentalFuelImpact', async () => {
    const calmEngine = makeDynamicEngine({
      weather: new FixtureWeatherAdapter({
        scenarioOverride: { temperatureC: 18, rainMmPerHr: 0, snowCmPerHr: 0, windSpeedKmh: 0, windFromDeg: 180 },
      }),
    });
    const harshEngine = makeDynamicEngine({
      weather: new FixtureWeatherAdapter({
        scenarioOverride: { temperatureC: -12, rainMmPerHr: 8, snowCmPerHr: 2, windSpeedKmh: 65, windFromDeg: 0 },
      }),
    });
    const baseReq: RouteCalculateRequest = {
      pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
      deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
      waypoints: [],
      departureAt: '2026-12-15T08:00:00Z',
      payloadKg: 18000,
      revenue: '2400.00',
      currency: 'EUR',
      objectives: ['LOWEST_ECONOMIC_COST'],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      existingVignettes: [],
      allowFallbackProvider: true,
      exchange: [],
      variableOnly: false,
      persistSnapshot: false,
    };
    const [calmRes, harshRes] = await Promise.all([
      calmEngine.calculateRoutes(baseReq, { tenantId: ORG_ID, nowIso: '2026-12-15T07:00:00Z', vehicleAsset: sampleAsset(), finance: sampleFinance() }),
      harshEngine.calculateRoutes(baseReq, { tenantId: ORG_ID, nowIso: '2026-12-15T07:00:00Z', vehicleAsset: sampleAsset(), finance: sampleFinance() }),
    ]);
    assert.equal(calmRes.selectedAlternativeId, harshRes.selectedAlternativeId);
    for (let i = 0; i < calmRes.alternatives.length; i += 1) {
      assert.equal(
        calmRes.alternatives[i].economicSummary?.totalCost,
        harshRes.alternatives[i].economicSummary?.totalCost,
      );
      assert.equal(calmRes.alternatives[i].environmentalFuelImpact?.calibrationStatus, 'UNVERIFIED_ENGINEERING_ESTIMATE');
    }
    assert.notEqual(
      calmRes.alternatives[0].environmentalFuelImpact?.totalDeltaLitres,
      harshRes.alternatives[0].environmentalFuelImpact?.totalDeltaLitres,
    );
  });

  await t.test('R2.4: Convergence loop blocks early exit when restriction window or forecast horizon changes under <10m shift', async () => {
    // 5-minute traffic delay in DE pushes segment entry into AT night restriction window (21:57 -> 22:02 local)
    // and forecast horizon boundary even though shift < 10 minutes!
    const traffic = new FixtureTrafficProvider({
      simulatedIncidentsByCountry: {
        DE: { description: 'Minor congestion near border', delayMinutes: 5 },
      },
    });
    const engine = makeDynamicEngine({
      traffic,
      weather: new FixtureWeatherAdapter({ horizonLimitHours: 6 }),
    });
    const res = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Hadımköy' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        waypoints: [],
        departureAt: '2026-12-15T06:00:00Z',
        payloadKg: 18000,
        revenue: '3600.00',
        currency: 'EUR',
        driverState: {
          regime: 'EU_561_2006',
          regimeSelected: true,
          multiManning: false,
          multiManningKnown: true,
          historyKnown: true,
          drivingSinceLastBreakMinutes: 0,
          dailyDrivingUsedMinutes: 0,
          weeklyDrivingUsedMinutes: 0,
          fortnightlyDrivingUsedMinutes: 0,
          fortnightlyDrivingKnown: true,
          extendedDailyDrivingUsedThisWeek: 0,
          reducedDailyRestsUsedSinceWeeklyRest: 0,
          hoursSinceLastWeeklyRest: 0,
          lastWeeklyRestWasReduced: false,
          weeklyRestCompensationKnown: true,
          allowSplitBreak15Plus30: false,
        },
        objectives: ['FASTEST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: ['RS'],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
        maxRecalculationIterations: 3,
      },
      { tenantId: ORG_ID, nowIso: '2026-12-15T05:30:00Z', vehicleAsset: sampleAsset(), finance: sampleFinance() },
    );
    const alt = res.alternatives[0];
    assert.ok(alt.recalculationReport);
    assert.ok(alt.recalculationReport.iterationsRun >= 2);
    assert.ok(
      alt.legs.some(l => l.restrictions.warnings.some(w => w.code === 'AT_NIGHT_HGV_RESTRICTION_WINDOW')),
    );
  });

  await t.test('R2.5: Explicit departure minute cache precision & local tariff/ban + forecast TTL clamping', () => {
    const baseKeyParams = {
      origin: { kind: 'CITY_COUNTRY' as const, city: 'München', country: 'DE' },
      pickup: { kind: 'CITY_COUNTRY' as const, city: 'München', country: 'DE' },
      delivery: { kind: 'CITY_COUNTRY' as const, city: 'Lyon', country: 'FR' },
      waypoints: [],
      vehicleProfileHash: 'abc123',
      payloadKg: 18000,
      departureTimeZone: 'Europe/Vienna',
      driverContextHash: 'drv1',
      environmentalContextHash: 'env1',
      objectives: ['FASTEST' as const],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      providerId: 'FIXTURE' as const,
      providerVersion: 'fixture-0.9',
    };

    // Explicit departure times within the same 15-min UTC bucket MUST NOT collide
    const kExplicit01 = buildRouteCacheKey({
      ...baseKeyParams,
      departureBucketIso: '2026-12-15T08:01:00Z',
      isExplicitDeparture: true,
    });
    const kExplicit14 = buildRouteCacheKey({
      ...baseKeyParams,
      departureBucketIso: '2026-12-15T08:14:00Z',
      isExplicitDeparture: true,
    });
    assert.notEqual(kExplicit01, kExplicit14);

    // Crossing AT 22:00 local night tariff boundary (20:55Z=21:55 CET vs 21:05Z=22:05 CET) MUST NOT collide
    const kPreNight = buildRouteCacheKey({
      ...baseKeyParams,
      departureBucketIso: '2026-12-15T20:55:00Z',
      isExplicitDeparture: true,
    });
    const kPostNight = buildRouteCacheKey({
      ...baseKeyParams,
      departureBucketIso: '2026-12-15T21:05:00Z',
      isExplicitDeparture: true,
    });
    assert.notEqual(kPreNight, kPostNight);

    // Omitted departure ("leave now", isExplicitDeparture=false) still uses 15-min UTC bucketing
    const kLeaveNow01 = buildRouteCacheKey({
      ...baseKeyParams,
      departureBucketIso: '2026-12-15T08:01:00Z',
      isExplicitDeparture: false,
    });
    const kLeaveNow14 = buildRouteCacheKey({
      ...baseKeyParams,
      departureBucketIso: '2026-12-15T08:14:00Z',
      isExplicitDeparture: false,
    });
    assert.equal(kLeaveNow01, kLeaveNow14);

    // Local 22:00 Vienna boundary (20:45Z -> 21:45 CET -> 21:00Z = 900s away) clamps TTL before UTC midnight!
    const nowMs = Date.parse('2026-12-15T20:45:00Z');
    const boundaryMs = computeNextTariffAndBanBoundaryMs({ nowMs, timeZone: 'Europe/Vienna' });
    assert.equal(boundaryMs, Date.parse('2026-12-15T21:00:00Z'));
    assert.equal(
      computeEffectiveCacheTtlSeconds({
        providerTtlSeconds: 3600,
        nowMs,
        nextTariffBoundaryMs: boundaryMs,
        forecastValidUntilMs: Date.parse('2026-12-15T20:50:00Z'), // 300s away
      }),
      300,
    );
  });
});

test('sub-minute road segments preserve ETA across midnight and round only the total up', () => {
  for (const [count, minutes, arrival] of [
    [10, 4, '2026-12-16T00:02:00.000Z'],
    [11, 5, '2026-12-16T00:02:24.000Z'],
  ] as const) {
    const result = simulateDriverHours({
      departureAtUtc: '2026-12-15T23:58:00Z',
      segments: Array.from({ length: count }, (_, i) => ({
        segmentId: String(i), countryCode: 'TR', drivingMinutes: 0.4, trafficDelayMinutes: 0, waitMinutes: 0,
      })),
    });
    assert.equal(result.estimatedArrivalUtc, arrival);
    assert.equal(result.summary.totalCalendarMinutes, minutes);
  }
});

test('fractional segment boundaries cannot skip or invent a mandatory break', () => {
  const drive = (durations: number[]) => simulateDriverHours({
    departureAtUtc: '2026-12-15T08:00:00Z',
    segments: durations.map((drivingMinutes, i) => ({
      segmentId: String(i), countryCode: 'TR', drivingMinutes, trafficDelayMinutes: 0, waitMinutes: 0,
    })),
  }).estimatedArrivalUtc;
  assert.equal(drive([269.6, 0.4]), '2026-12-15T12:30:00.000Z');
  assert.equal(drive([269.6, 0.8]), '2026-12-15T13:15:24.000Z');
  assert.equal(drive([269.6, 0.8]), drive([270.4]));
});
test('tracking signals require fresh fixes and distinguish zone changes, ETA and late arrivals', () => {
  const now = Date.parse('2027-01-01T10:00:00Z');
  const deadline = '2027-01-01T10:30:00Z';
  const zone = tripZone.parse({ south: 40, north: 41, west: 28, east: 29 });
  assert.equal(tripZone.safeParse({ ...zone, south: 42 }).success, false);
  const fix = { lat: 40.5, lng: 28.5, accuracy: 10, recordedAt: new Date(now).toISOString() };
  const view = { fix, canShare: false, progress: { onRoute: true, remainingMinutes: 30, trafficDelay: 7 } };
  assert.deepEqual(tripSignals(view, deadline, now, zone), {
    inside: true, eta: Date.parse(deadline), late: false, approaching: true, offRoute: false,
  });
  const moved = { ...view, fix: { ...fix, lng: 30 }, progress: { onRoute: false, remainingMinutes: 31 } };
  assert.deepEqual(tripSignals(moved, deadline, now, zone), {
    inside: false, eta: Date.parse(deadline) + 60000, late: true, approaching: false, offRoute: true,
  });
  assert.equal(tripSignals({ ...view, progress: null }, deadline, now)?.eta, null);
  assert.equal(tripSignals(view, deadline, now + 90000, zone), null);
  assert.equal(tripSignals(view, deadline, now - 1, zone), null);
  assert.equal(tripSignals({ ...view, fix: null }, deadline, now, zone), null);
});
