import assert from 'node:assert/strict';
import test from 'node:test';
import {
  routeEconomicsCompareRequestSchema,
  routeEconomicsCompareResponseSchema,
  smartRestPlanRequestSchema,
} from '@freightos/contracts';
import {
  OutsideTurkeyCoverageError,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
  clearValhallaDetourCache,
  compareRouteEconomics,
  createValhallaDetourMeasurer,
  evaluateTurkishTariffValidity,
  getAllTrRestFacilities,
  planSmartRestStops,
  simulateDriverHours,
  splitTurkishTollVat,
} from '@freightos/routing';

const IST_TO_ANKARA_GEOM: Array<[number, number]> = [
  [29.376, 40.822],
  [29.941, 40.766],
  [30.394, 40.756],
  [31.156, 40.844],
  [31.606, 40.735],
  [32.192, 40.665],
  [32.648, 40.214],
  [32.859, 39.933],
];

test('ROUTE-ECONOMICS-01: authorized KGM/BOT 2026 tariff registry, effective dates, and VAT split', () => {
  assert.equal(TURKISH_AUTHORIZED_TARIFF_SOURCES_2026.length, 20);
  assert.equal(evaluateTurkishTariffValidity('2026-12-31'), 'VALID');
  assert.equal(evaluateTurkishTariffValidity('2027-01-01'), 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(evaluateTurkishTariffValidity('2025-12-31'), 'NOT_YET_EFFECTIVE');
  assert.equal(evaluateTurkishTariffValidity('2026-06-30', 'BOT_2026_07'), 'NOT_YET_EFFECTIVE');
  assert.equal(evaluateTurkishTariffValidity('2026-07-01', 'BOT_2026_07'), 'VALID');
  assert.equal(evaluateTurkishTariffValidity('2026-10-18', 'BOT_2026_10'), 'NOT_YET_EFFECTIVE');
  assert.equal(evaluateTurkishTariffValidity('2026-10-19', 'BOT_2026_10'), 'VALID');

  const split = splitTurkishTollVat('1200.00', 'KDV_INCLUSIVE', '0.20');
  assert.equal(split.grossTry, '1200.00');
  assert.equal(split.netExVatTry, '1000.00');
  assert.equal(split.vatTry, '200.00');
});

test('ROUTE-ECONOMICS-01: compares FASTEST, SHORTEST, NO_TOLL, LOWEST_ECONOMIC_COST without equating NO_TOLL to cheapest', () => {
  const req = routeEconomicsCompareRequestSchema.parse({
    rankingMode: 'COST',
    baselineAlternativeId: 'alt-no-toll',
    effectiveDateIso: '2026-12-31',
    alternatives: [
      {
        alternativeId: 'alt-fastest',
        label: 'O-4 / KMO Otoyol (En Hızlı)',
        isTollFree: false,
        tollFreeEvidence: 'HAS_TOLL_EVENTS',
        dataSourceKind: 'LIVE_PROVIDER',
        actualDistanceKm: 413,
        emptyKm: 30,
        loadedKm: 383,
        drivingMinutes: 250,
        restAndBreakMinutes: 0,
        fuelCostTry: '5200.00',
        tollCostTry: '1200.00', // KDV dahil -> 1000.00 net
        tollTaxBasis: 'KDV_INCLUSIVE',
        tollOsmGapCount: 0,
        ferryCostTry: '0.00',
        driverCostTry: '1250.00',
        vehicleOperatingCostTry: '1800.00',
        revenueTry: '14000.00',
        tariffVersion: 'KGM_2026_01',
      },
      {
        alternativeId: 'alt-no-toll',
        label: 'D-100 Ücretsiz Yol (NO_TOLL)',
        isTollFree: true,
        tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
        parkingFeeStatus: 'KNOWN',
        dataSourceKind: 'LIVE_PROVIDER',
        actualDistanceKm: 448,
        emptyKm: 30,
        loadedKm: 418,
        drivingMinutes: 370,
        restAndBreakMinutes: 45,
        fuelCostTry: '6100.00',
        tollCostTry: '0.00',
        ferryCostTry: '0.00',
        driverCostTry: '2075.00',
        vehicleOperatingCostTry: '2050.00',
        restIncrementalCostTry: '225.00',
        baseIncludesRestTime: true, // duplicate rest MUST be prevented!
        revenueTry: '14000.00',
      },
      {
        alternativeId: 'alt-shortest-partial',
        label: 'Kısa Karma (Eksik Tarife)',
        isTollFree: false,
        tollFreeEvidence: 'HAS_TOLL_EVENTS',
        dataSourceKind: 'LIVE_PROVIDER',
        actualDistanceKm: 405,
        drivingMinutes: 310,
        fuelCostTry: '5400.00',
        tollCostTry: '480.00',
        tollOsmGapCount: 2, // incomplete toll coverage!
        ferryCostTry: '0.00',
        driverCostTry: '1550.00',
        vehicleOperatingCostTry: '1750.00',
        revenueTry: '14000.00',
        tariffVersion: 'KGM_2026_01',
      },
    ],
  });

  const res = compareRouteEconomics(req);
  routeEconomicsCompareResponseSchema.parse(res);

  // NO_TOLL is MORE expensive (10225.00) than tolled fastest (9250.00)!
  assert.equal(res.tollFreeMatchesCheapest, false);
  assert.ok(res.warnings.includes('TOLL_AVOIDANCE_IS_NOT_CHEAPEST_VERIFIED_ROUTE'));

  // Winner under COST MUST be alt-fastest (FULL 9250.00), NOT partial alt-shortest-partial!
  assert.equal(res.rows[0].alternativeId, 'alt-fastest');
  assert.equal(res.rows[0].costs.verifiedTotalCostTry, '9250.00');
  assert.equal(res.rows[0].costs.netProfitTry, '4750.00');
  assert.ok(res.rows[0].tags.includes('FASTEST'));
  assert.ok(res.rows[0].tags.includes('LOWEST_ECONOMIC_COST'));
  assert.ok(res.rows[0].tags.includes('HIGHEST_PROFIT'));

  // Cost per hour saved vs alt-no-toll baseline (415m -> 250m = 165m = 2.75h saved, saving 975 TRY)
  assert.equal(res.rows[0].deltasVsBaseline.deltaMinutes, -165);
  assert.equal(res.rows[0].deltasVsBaseline.costPerHourSavedReason, 'COMPUTED');
  assert.equal(res.rows[0].deltasVsBaseline.costPerHourSavedTry, '-354.55');

  // Duplicate rest-time prevented on NO_TOLL row
  const noTollRow = res.rows.find(r => r.alternativeId === 'alt-no-toll')!;
  assert.equal(noTollRow.costs.duplicateRestTimePrevented, true);
  assert.equal(noTollRow.costs.restIncrementalCostTry, '0.00');
  assert.equal(noTollRow.tollAvoidanceIsCheaper, false);

  // Partial toll coverage NEVER promoted to verifiedTotalCostTry or netProfitTry
  const partialRow = res.rows.find(r => r.alternativeId === 'alt-shortest-partial')!;
  assert.equal(partialRow.costs.economicScope, 'PARTIAL');
  assert.equal(partialRow.costs.verifiedTotalCostTry, null);
  assert.equal(partialRow.costs.netProfitTry, null);
  assert.ok(partialRow.costs.knownSubtotalTry !== null);
  assert.ok(partialRow.warnings.includes('PARTIAL_COST_NOT_PROMOTED_TO_TOTAL'));

  // VIEWER redaction strips all financial fields
  const redacted = compareRouteEconomics({ ...req, redactFinancials: true });
  assert.equal(redacted.financialsRedacted, true);
  for (const r of redacted.rows) {
    assert.equal(r.costs.verifiedTotalCostTry, null);
    assert.equal(r.costs.netProfitTry, null);
    assert.equal(r.costs.fuelCostTry, null);
    assert.equal(r.costs.economicScope, 'UNAVAILABLE');
  }
});

test('SMART-REST audit: full geometry check catches interior border crossing, prevents partial promotion & duplicate rest', async () => {
  // Interior point #1 crosses outside Türkiye while endpoints stay strictly inside TR
  await assert.rejects(
    () =>
      planSmartRestStops(
        smartRestPlanRequestSchema.parse({
          departureAtUtc: '2026-12-31T08:00:00Z',
          legs: [
            {
              legId: 'interior-leak',
              countryCode: 'TR',
              distanceKm: 200,
              drivingMinutes: 180,
              geometry: [[26.55, 41.67], [25.60, 42.10], [26.55, 41.67]],
            },
          ],
          measureRoadDetours: false,
        }),
      ),
    (err: unknown) => err instanceof OutsideTurkeyCoverageError && err.code === 'OUTSIDE_COVERAGE',
  );

  // Partial base CPIE + already-included rest time -> duplicate prevented, NEVER promoted to FULL total!
  const partialRes = await planSmartRestStops(
    smartRestPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [
        {
          legId: 'leg-ist-ank',
          countryCode: 'TR',
          distanceKm: 440,
          drivingMinutes: 300,
          geometry: IST_TO_ANKARA_GEOM,
        },
      ],
      driverState: {
        regime: 'EU_561_2006', // inapplicable to TR domestic -> warning required!
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
        multiManningKnown: true,
        fortnightlyDrivingKnown: true,
        fortnightlyDrivingUsedMinutes: 0,
      },
      vehicle: {
        vehicleType: 'VAN',
        grossKg: 3400,
        fuelLPer100Km: 12,
      },
      baseDrivingCpieTry: 5000,
      baseCpieScope: 'PARTIAL',
      baseCpieIncludesRestTime: true,
      fuelPriceTryPerLitre: 45,
      driverCostPerHourTry: 300,
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [c.facilityId, { detourKm: 2, detourMinutes: 4, approachKm: 2, approachMinutes: 4, source: 'VALHALLA_ROAD' as const }]),
        ),
      }),
    },
  );
  assert.equal(partialRes.economics.duplicateRestTimePrevented, true);
  assert.equal(partialRes.economics.incrementalBreakRestTimeCostTry, 0);
  assert.equal(partialRes.economics.adjustedCpieScope, 'PARTIAL');
  assert.equal(partialRes.economics.adjustedCpieTotalTry, null);
  assert.ok(partialRes.economics.knownSubtotalTry !== null);
  assert.ok(partialRes.warnings.includes('REGIME_EU_561_NOT_APPLICABLE_TO_DOMESTIC_TR_USE_KTY_M98'));
});

test('SMART-REST audit: rolling 24h TR KTY Md. 98 ceiling & dataset-scoped detour cache/quota/provenance', async () => {
  const sim = simulateDriverHours({
    departureAtUtc: '2026-12-31T08:00:00Z',
    driverState: {
      regime: 'TR_KTY_M98',
      regimeSelected: true,
      historyKnown: true,
      multiManning: false,
      multiManningKnown: true,
      fortnightlyDrivingKnown: true,
      fortnightlyDrivingUsedMinutes: 0,
      dailyDrivingUsedMinutes: 360, // 6h already used in rolling 24h window!
      drivingSinceLastBreakMinutes: 0,
      weeklyDrivingUsedMinutes: 360,
      extendedDailyDrivingUsedThisWeek: 0,
      reducedDailyRestsUsedSinceWeeklyRest: 0,
      hoursSinceLastWeeklyRest: 12,
      allowSplitBreak15Plus30: false,
    },
    segments: [
      { segmentId: 's1', countryCode: 'TR', drivingMinutes: 240, trafficDelayMinutes: 0, waitMinutes: 0 },
    ],
  });
  assert.ok(sim.summary.warnings.includes('TR_KTY_M98_ROLLING_24H_LIMIT_CHECKED'));
  // Only 180m (3h) left in rolling 24h window -> MUST schedule daily rest before 240m completes!
  assert.ok(sim.summary.totalDailyRestMinutes >= 540);

  clearValhallaDetourCache();
  let calls = 0;
  let quotaCalls = 0;
  const measurer = createValhallaDetourMeasurer({
    gatewayBaseUrl: 'http://127.0.0.1:8077',
    datasetId: 'ds-a',
    artifactSha256: 'abc123',
    avoidTolls: true,
    objectives: ['SHORTEST'],
    beforeAttempt: () => {
      quotaCalls += 1;
      return quotaCalls <= 10;
    },
    fetchFn: async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          datasetId: 'ds-a',
          artifactSha256: 'abc123',
          alternatives: [{ distanceKm: 100, drivingMinutes: 80 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const facs = getAllTrRestFacilities().slice(0, 1);
  const first = await measurer({
    anchorCoord: [31.156, 40.844],
    legStartCoord: [29.376, 40.822],
    legEndCoord: [32.859, 39.933],
    candidates: facs,
  });
  assert.equal(first.gatewayStatus, 'USED');
  assert.equal(first.provenance?.verified, true);
  assert.equal(calls, 4); // base + via1 + via2 + approach

  // Same dataset & options -> served entirely from dataset-scoped cache!
  const second = await measurer({
    anchorCoord: [31.156, 40.844],
    legStartCoord: [29.376, 40.822],
    legEndCoord: [32.859, 39.933],
    candidates: facs,
  });
  assert.equal(second.provenance?.cacheHits, 4);
  assert.equal(calls, 4);

  // Different datasetId -> MUST miss cache and check provenance mismatch!
  const mismatched = createValhallaDetourMeasurer({
    gatewayBaseUrl: 'http://127.0.0.1:8077',
    datasetId: 'ds-b',
    artifactSha256: 'def456',
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          datasetId: 'ds-a',
          artifactSha256: 'abc123',
          alternatives: [{ distanceKm: 100, drivingMinutes: 80 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  const badRes = await mismatched({
    anchorCoord: [31.156, 40.844],
    legStartCoord: [29.376, 40.822],
    legEndCoord: [32.859, 39.933],
    candidates: facs,
  });
  assert.equal(badRes.gatewayStatus, 'UNAVAILABLE');
  assert.equal(badRes.detours[facs[0].facilityId].reason, 'PROVENANCE_MISMATCH');
  assert.equal(badRes.provenance?.verified, false);
});

test('SMART-REST audit: ADR detour fails closed (UNAVAILABLE) instead of ignoring tunnel rules', async () => {
  const measurer = createValhallaDetourMeasurer({
    gatewayBaseUrl: 'http://127.0.0.1:8077',
    vehicle: { adrClass: 'CLASS_3', adrTunnelCode: 'C' },
    fetchFn: async () => {
      throw new Error('Must not call gateway when ADR cannot be verified');
    },
  });
  const facs = getAllTrRestFacilities().slice(0, 1);
  const res = await measurer({
    anchorCoord: [31.156, 40.844],
    legStartCoord: [29.376, 40.822],
    legEndCoord: [32.859, 39.933],
    candidates: facs,
  });
  assert.equal(res.gatewayStatus, 'UNAVAILABLE');
  assert.equal(res.detours[facs[0].facilityId].reason, 'ADR_RESTRICTIONS_UNVERIFIED_IN_GATEWAY');
});

test('ROUTE-ECONOMICS-01 audit: exhausted continuous allowance never reopens via modulo & traffic/wait included in time ranking', async () => {
  // Driver starts with 100m driven; mandatory break occurs at 170m (270m total). A 4m detour MUST be EXCEEDS_DRIVING_LIMIT!
  const reachPlan = await planSmartRestStops(
    smartRestPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [
        {
          legId: 'prior-100',
          countryCode: 'TR',
          distanceKm: 350,
          drivingMinutes: 250,
          geometry: IST_TO_ANKARA_GEOM,
        },
      ],
      driverState: {
        regime: 'TR_KTY_M98',
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
        multiManningKnown: true,
        fortnightlyDrivingKnown: true,
        fortnightlyDrivingUsedMinutes: 100,
        drivingSinceLastBreakMinutes: 100,
        dailyDrivingUsedMinutes: 100,
        weeklyDrivingUsedMinutes: 100,
      },
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [c.facilityId, { detourKm: 2, detourMinutes: 4, approachKm: 2, approachMinutes: 4, source: 'VALHALLA_ROAD' as const }]),
        ),
      }),
    },
  );
  assert.equal(reachPlan.scheduledStops[0].reachabilityStatus, 'EXCEEDS_DRIVING_LIMIT');
  assert.equal(reachPlan.planStatus, 'COMPLIANT_WITH_WARNINGS');

  // 200m driving + 120m traffic/wait = 320m MUST rank behind 250m zero-wait route under TIME!
  const timeCmp = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'TIME',
      alternatives: [
        {
          alternativeId: 'short-drive-high-wait',
          label: 'Beklemeli Rota',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 200,
          drivingMinutes: 200,
          trafficDelayMinutes: 80,
          waitMinutes: 40,
          fuelCostTry: '3000.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '1500.00',
          vehicleOperatingCostTry: '1000.00',
        },
        {
          alternativeId: 'clean-250',
          label: 'Açık Rota',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 230,
          drivingMinutes: 250,
          trafficDelayMinutes: 0,
          waitMinutes: 0,
          fuelCostTry: '3200.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '1250.00',
          vehicleOperatingCostTry: '1100.00',
        },
      ],
    }),
  );
  assert.equal(timeCmp.rows[0].alternativeId, 'clean-250');
  assert.equal(timeCmp.rows[0].totalJourneyMinutes, 250);
  assert.equal(timeCmp.rows[1].totalJourneyMinutes, 320);
});
