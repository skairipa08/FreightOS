import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDynamicCpieComparison,
  computeIstanbulRouteShare,
  convertCurrencyStrict,
  estimateRouteFuelAndRefueling,
  evaluateTolls,
  evaluateTurkishTrafficDelay,
  evaluateWeatherRoadRisk,
  extractRouteTurkeyProvincePlates,
  findTurkeyProvinceByPoint,
  sampleWeatherAlongRouteAtEtas,
} from '@freightos/routing';

const TCMB_FX = [
  {
    date: '2026-12-18',
    from: 'EUR' as const,
    to: 'TRY' as const,
    rate: '55.032200',
    kind: 'MANUAL' as const,
    source: { label: 'TCMB_FX:2026/239', evidence: 'A' as const, validOn: '2026-12-18' },
  },
  {
    date: '2026-12-18',
    from: 'TRY' as const,
    to: 'EUR' as const,
    rate: (1 / 55.0322).toFixed(8),
    kind: 'MANUAL' as const,
    source: { label: 'TCMB_FX:2026/239', evidence: 'A' as const, validOn: '2026-12-18' },
  },
];

test('AUD-05-R: authoritative 81-province admin_level=4 polygon lookup replaces nearest-city guessing', () => {
  assert.equal(findTurkeyProvinceByPoint(41.01, 28.98)?.plate, 34); // Istanbul
  assert.equal(findTurkeyProvinceByPoint(40.80, 29.43)?.plate, 41); // Gebze / Kocaeli
  assert.equal(findTurkeyProvinceByPoint(40.77, 30.40)?.plate, 54); // Sakarya
  assert.equal(findTurkeyProvinceByPoint(40.73, 31.61)?.plate, 14); // Bolu
  assert.equal(findTurkeyProvinceByPoint(39.93, 32.86)?.plate, 6);  // Ankara
  assert.equal(findTurkeyProvinceByPoint(38.42, 27.14)?.plate, 35); // Izmir
  assert.equal(findTurkeyProvinceByPoint(37.07, 37.38)?.plate, 27); // Gaziantep
  assert.equal(findTurkeyProvinceByPoint(52.52, 13.40), null);      // Berlin -> outside TR

  const routePlates = extractRouteTurkeyProvincePlates([
    [41.01, 28.98],
    [40.80, 29.43],
    [40.77, 30.40],
    [40.73, 31.61],
    [39.93, 32.86],
  ]);
  assert.deepEqual(routePlates, [34, 41, 54, 14, 6]);
});

test('AUD-11-R: refueling stop validates distance, remaining fuel, free tank capacity, detour fuel/toll/time', () => {
  const basePrices = [
    { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL' as const, granularity: 'PROVINCE' as const, provincePlateCode: 34, provinceName: 'İSTANBUL', priceTry: '88.00', effectiveDate: '2026-12-18', freshness: 'LIVE' as const, isAuthorizedCommercial: true, unit: 'Litre' },
    { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL' as const, granularity: 'PROVINCE' as const, provincePlateCode: 41, provinceName: 'KOCAELİ', priceTry: '82.00', effectiveDate: '2026-12-18', freshness: 'LIVE' as const, isAuthorizedCommercial: true, unit: 'Litre' },
  ];

  // Full verified case: free tank = 600 - 150 = 450L; requested 500L capped to 450L -> gross = 6*450 = 2700
  // detour 10km * 0.3 * 82 = 246 fuel + 100 toll + 0.5h * 400 = 200 time -> net = 2154.00
  const ok = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 41],
    distanceKm: 200,
    litresPer100Km: 30,
    tankRefuelLitres: 500,
    tankCapacityLitres: 600,
    remainingFuelLitres: 150,
    distanceToStopKmByProvince: { 41: 60 },
    detourKmByProvince: { 41: 10 },
    detourTollTryByProvince: { 41: 100 },
    detourMinutesByProvince: { 41: 30 },
    driverHourlyCostTry: 400,
    day: '2026-12-18',
    targetCurrency: 'TRY',
    exchange: TCMB_FX,
    prices: basePrices,
  });
  assert.equal(ok.recommendedRefuelStop?.recommendationKind, 'NET_SAVINGS_VERIFIED');
  assert.equal(ok.recommendedRefuelStop?.freeTankCapacityLitres, '450.00');
  assert.equal(ok.recommendedRefuelStop?.estimatedTankSavingsTry, '2700.00');
  assert.equal(ok.recommendedRefuelStop?.detourFuelCostTry, '246.00');
  assert.equal(ok.recommendedRefuelStop?.detourTollCostTry, '100.00');
  assert.equal(ok.recommendedRefuelStop?.detourTimeCostTry, '200.00');
  assert.equal(ok.recommendedRefuelStop?.netSavingsTry, '2154.00');

  // Range exceeded (remaining fuel 15L -> ~50km range, stop at 60km + 10km detour = 70km)
  const outOfRange = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 41],
    distanceKm: 200,
    litresPer100Km: 30,
    tankRefuelLitres: 300,
    tankCapacityLitres: 600,
    remainingFuelLitres: 15,
    distanceToStopKmByProvince: { 41: 60 },
    detourKmByProvince: { 41: 10 },
    detourTollTryByProvince: { 41: 0 },
    detourMinutesByProvince: { 41: 15 },
    driverHourlyCostTry: 400,
    day: '2026-12-18',
    targetCurrency: 'TRY',
    exchange: TCMB_FX,
    prices: basePrices,
  });
  assert.equal(outOfRange.recommendedRefuelStop?.recommendationKind, 'RANGE_EXCEEDED');

  // Missing detour toll/time -> INFORMATIONAL_ONLY
  const infoOnly = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 41],
    distanceKm: 200,
    litresPer100Km: 30,
    tankRefuelLitres: 300,
    tankCapacityLitres: 600,
    remainingFuelLitres: 100,
    distanceToStopKmByProvince: { 41: 60 },
    detourKmByProvince: { 41: 10 },
    day: '2026-12-18',
    targetCurrency: 'TRY',
    exchange: TCMB_FX,
    prices: basePrices,
  });
  assert.equal(infoOnly.recommendedRefuelStop?.recommendationKind, 'INFORMATIONAL_ONLY');
});

test('AUD-19-R: partial toll warnings propagate through evaluateTolls (never VERIFIED_PRICED)', () => {
  const toll = evaluateTolls({
    rawEvents: [
      {
        chargeEventId: 'b1',
        chargeKey: 'b1',
        country: 'TR',
        operator: 'OTOYOL_AS',
        chargeType: 'BRIDGE',
        segmentId: 'TR_B_OSMANGAZI#x0',
        crossingAt: '2026-12-18T08:00:00Z',
        vehicleClass: '4',
        amount: '2950.00',
        currency: 'TRY',
        normalizedAmount: '2950.00',
        normalizedCurrency: 'TRY',
        taxBasis: 'GROSS',
        tariffVersion: 'BOT_2026_07',
        source: 'KGM_2026_OFFICIAL_PDF',
        calculatedAt: '2026-12-18T08:00:00Z',
        coverageStatus: 'VERIFIED_PRICED',
        vignetteOwnership: 'NOT_APPLICABLE',
        vignetteValidityWindow: null,
        additionalCashOutflow: '2950.00',
        accountingAllocatedAmount: '2950.00',
        isParentSummary: false,
        manualOverride: null,
      },
    ],
    countryStats: [
      { countryCode: 'TR', distanceKm: 106, tollRoadKm: 10, freeRoadKm: 96, unknownTollKm: 0 },
    ],
    targetCurrency: 'TRY',
    day: '2026-12-18',
    exchange: TCMB_FX,
    existingVignettes: [],
    providerCapability: null,
    unresolvedWarnings: ['TOLL_UNRESOLVED:TR_O4_ANADOLU:SINGLE_GATE_SESSION_0:GEBZE'],
  });
  assert.equal(toll.coverageStatus, 'PARTIAL');
  assert.equal(toll.completeTotalAmount, null);
  assert.equal(toll.knownTotalAmount, '2950.00');
});

test('AUD-24/25/26: unknown driver/fixed costs remain null and FX conversion enforces dated official rates', () => {
  const res = buildDynamicCpieComparison([
    {
      alternativeId: 'a1',
      label: 'Missing Driver/Fixed',
      emptyApproachKm: 0,
      loadedKm: 200,
      baseDrivingMinutes: 150,
      waitingMinutes: 0,
      driverRestMinutes: 0,
      litresPer100KmLoaded: 30,
      litresPer100KmEmpty: 22,
      fuelPriceTryPerLitre: '87.10',
      verifiedTollTry: '500.00',
      tollComplete: true,
      driverHourlyCostTry: null,
      fixedAllocatedTry: null,
      revenueTry: '15000.00',
      trafficEval: evaluateTurkishTrafficDelay({ baseDrivingMinutes: 150, alreadyEmbeddedInEta: true, liveTrafficIndex: null, localHour: 10, isWeekend: false, departureHoursAhead: 1 }),
      weatherEval: evaluateWeatherRoadRisk({ temperatureC: 15, rainMmPerHr: 0, windSpeedKmh: 5 }),
      sources: ['TCMB_FX'],
    },
  ]);
  assert.equal(res[0]!.driverWaitCostTry, null);
  assert.equal(res[0]!.fixedCostTry, null);
  assert.equal(res[0]!.totalCostTry, null);
  assert.equal(res[0]!.comparable, false);
  assert.ok(res[0]!.missingComponents.includes('DRIVER_COST_MISSING'));
  assert.ok(res[0]!.missingComponents.includes('FIXED_COST_MISSING'));

  // AUD-26 dated FX validation
  assert.equal(convertCurrencyStrict('100.00', 'EUR', 'TRY', '2026-12-18', TCMB_FX), '5503.22');
  assert.equal(convertCurrencyStrict('100.00', 'EUR', 'TRY', '2026-12-19', TCMB_FX), null); // wrong date!
  assert.equal(convertCurrencyStrict('100.00', 'GBP', 'TRY', '2026-12-18', TCMB_FX), null); // missing pair!
});

test('AUD-27/28: multi-point ETA weather respects freshness/distance and İBB proxy scopes strictly to Istanbul portion', () => {
  const geom: Array<[number, number]> = [
    [41.01, 28.98], // Istanbul
    [40.80, 29.43], // Kocaeli
    [40.77, 30.40], // Sakarya
    [40.73, 31.61], // Bolu
    [39.93, 32.86], // Ankara
  ];
  const samples = sampleWeatherAlongRouteAtEtas({
    geometry: geom,
    totalDrivingMinutes: 360,
    departureAtIso: '2026-12-20T06:00:00Z',
    nowIso: '2026-12-20T06:00:00Z',
    sampleCount: 3,
    maxTimeDiffHours: 2,
    maxForecastAgeHours: 12,
    maxSpatialDegSum: 1.5,
    snapshots: [
      { gridLat: '41.01', gridLon: '28.98', validAt: '2026-12-20T06:00:00Z', fetchedAt: '2026-12-20T05:00:00Z' },
      // Stale forecast for midpoint -> MUST be rejected!
      { gridLat: '40.77', gridLon: '30.40', validAt: '2026-12-20T09:00:00Z', fetchedAt: '2026-12-18T00:00:00Z' },
      // Ankara ETA is 12:00Z, matching fresh snapshot!
      { gridLat: '39.93', gridLon: '32.86', validAt: '2026-12-20T12:00:00Z', fetchedAt: '2026-12-20T05:30:00Z' },
    ],
  });
  assert.equal(samples[0]!.status, 'MATCHED');
  assert.equal(samples[1]!.status, 'STALE_FORECAST');
  assert.equal(samples[2]!.status, 'MATCHED');

  // AUD-28: Istanbul -> Ankara 450km / 300min (1 of 5 points in Istanbul -> 20% = 90km / 60min)
  const share = computeIstanbulRouteShare(geom, 450, 300);
  assert.equal(share.touchesIstanbul, true);
  assert.equal(share.istanbulSampleRatio, 0.2);
  assert.equal(share.istanbulEstimatedMinutes, 60);

  const scoped = evaluateTurkishTrafficDelay({
    baseDrivingMinutes: 300,
    scopedDrivingMinutes: share.istanbulEstimatedMinutes,
    alreadyEmbeddedInEta: false,
    liveTrafficIndex: 70, // severe congestion (1.405x) -> MUST only add ~24m on 60m, NOT ~122m on 300m!
    liveIndexAgeMinutes: 5,
    localHour: 18,
    isWeekend: false,
    departureHoursAhead: 0.5,
  });
  assert.equal(scoped.speedBasis, 'CITYWIDE_INDEX_PROXY');
  assert.ok(scoped.additionalDelayMinutes > 15 && scoped.additionalDelayMinutes <= 35, `Expected scoped delay ~24m, got ${scoped.additionalDelayMinutes}m`);
  assert.ok(scoped.multiplier < 1.15);
});
