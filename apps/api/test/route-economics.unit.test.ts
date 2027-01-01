import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RoutingService } from '../src/routing';
import type { ApiRequest } from '../src/http';
import {
  routeCalculateResponseSchema,
  routeEconomicsCompareRequestSchema,
  routeEconomicsCompareResponseSchema,
  smartRestPlanRequestSchema,
  type RouteAlternative,
  type RouteCalculateResponse,
} from '@freightos/contracts';
import {
  OutsideTurkeyCoverageError,
  RouteEconomicsValidationError,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2027,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL,
  TURKISH_BRIDGE_TARIFFS_2027_VERIFIED,
  TURKISH_TARIFF_2027_CHECKED_UNTIL,
  TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM,
  clearValhallaDetourCache,
  compareRouteEconomics,
  createValhallaDetourMeasurer,
  deriveRouteEconomicsInputFromAlternative,
  evaluateTurkishTariffValidity,
  getAllTrRestFacilities,
  getTurkishTariffPublishingSummary,
  isTurkishTariffSourceMatrixIngested,
  isTurkishTariffVersionMatrixIngested,
  planSmartRestStops,
  resolveTurkishTariffDateIstanbul,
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

  const res = compareRouteEconomics(req, {
    trustedProvenanceByAltId: new Set(['alt-fastest', 'alt-no-toll', 'alt-shortest-partial']),
  });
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
  const redacted = compareRouteEconomics({ ...req, redactFinancials: true }, {
    trustedProvenanceByAltId: new Set(['alt-fastest', 'alt-no-toll', 'alt-shortest-partial']),
  });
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
    {
      trustedProvenanceByAltId: new Set(['short-drive-high-wait', 'clean-250']),
    },
  );
  assert.equal(timeCmp.rows[0].alternativeId, 'clean-250');
  assert.equal(timeCmp.rows[0].totalJourneyMinutes, 250);
  assert.equal(timeCmp.rows[1].totalJourneyMinutes, 320);
});

test('ROUTE-ECONOMICS-FIX-02: preserves 2026 hashes, verifies 2027 official sources and fails closed without matrix ingest', () => {
  assert.equal(TURKISH_AUTHORIZED_TARIFF_SOURCES_2026.length, 20);
  assert.equal(TURKISH_AUTHORIZED_TARIFF_SOURCES_2027.length, 20);
  assert.equal(TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL.length, 40);
  assert.equal(TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM, '2027-01-01');
  assert.equal(TURKISH_TARIFF_2027_CHECKED_UNTIL, '2027-01-01');

  // Historical 2026 hashes MUST differ from replaced 2027 PDFs and stay preserved.
  for (const s2026 of TURKISH_AUTHORIZED_TARIFF_SOURCES_2026) {
    const s2027 = TURKISH_AUTHORIZED_TARIFF_SOURCES_2027.find(s => s.sourceId === s2026.sourceId)!;
    assert.ok(s2027);
    assert.notEqual(s2026.sourceSha256, s2027.sourceSha256, `SHA must differ for #${s2026.sourceId}`);
    assert.equal(s2026.matrixIngested, true);
    assert.equal(s2027.matrixIngested, true);
    assert.equal(s2026.effectiveTo, '2026-12-31');
    assert.equal(s2027.effectiveTo, null);
    assert.equal(s2027.checkedUntil, '2027-01-01');
  }

  // Exact bridge fares verified from official 2027 PDFs (15 Temmuz/FSM, Osmangazi, YSS, 1915 Çanakkale).
  assert.equal(TURKISH_BRIDGE_TARIFFS_2027_VERIFIED.length, 4);
  assert.equal(TURKISH_BRIDGE_TARIFFS_2027_VERIFIED[0].faresByClassTry[1], '75.00');
  assert.equal(TURKISH_BRIDGE_TARIFFS_2027_VERIFIED[1].faresByClassTry[1], '1290.00');
  assert.equal(TURKISH_BRIDGE_TARIFFS_2027_VERIFIED[2].faresByClassTry[1], '125.00');
  assert.equal(TURKISH_BRIDGE_TARIFFS_2027_VERIFIED[3].faresByClassTry[1], '1290.00');

  // Versioned validity & per-document matrix ingestion status: never extend validity without evidence!
  assert.equal(isTurkishTariffVersionMatrixIngested('KGM_2026_01'), true);
  assert.equal(isTurkishTariffVersionMatrixIngested('BOT_2026_07'), true);
  assert.equal(isTurkishTariffVersionMatrixIngested('KGM_2027_01'), true);
  assert.equal(isTurkishTariffVersionMatrixIngested('BOT_2027_01'), true);
  assert.equal(isTurkishTariffVersionMatrixIngested(null), false);
  assert.equal(isTurkishTariffSourceMatrixIngested('5-AnadoluOtoyoluCamlica-Akinci.pdf', 'KGM_2027_01'), true);
  assert.equal(isTurkishTariffSourceMatrixIngested('unknown-tunnel.pdf', 'KGM_2027_01'), false);
  assert.deepEqual(getTurkishTariffPublishingSummary(), {
    published2027Status: 'INGESTED',
    ingestedCount: 20,
    totalCount: 20,
  });

  assert.equal(evaluateTurkishTariffValidity('2026-12-31', 'KGM_2026_01'), 'VALID');
  assert.equal(evaluateTurkishTariffValidity('2027-01-01', 'KGM_2026_01'), 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(evaluateTurkishTariffValidity('2027-01-01', 'BOT_2026_07'), 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(evaluateTurkishTariffValidity('2027-01-01', 'BOT_2026_10'), 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(evaluateTurkishTariffValidity('2026-12-31', 'KGM_2027_01'), 'NOT_YET_EFFECTIVE');
  assert.equal(evaluateTurkishTariffValidity('2027-01-01', 'KGM_2027_01'), 'VALID');
  assert.equal(evaluateTurkishTariffValidity('2027-01-02', 'KGM_2027_01'), 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(evaluateTurkishTariffValidity('2027-01-01', 'BOT_2027_01'), 'VALID');
  assert.equal(evaluateTurkishTariffValidity('2027-01-02', 'BOT_2027_01'), 'EXPIRED_AFTER_CHECKED_UNTIL');

  // Ingested 2027 matrix on 2027-01-01 is VALID and FULL when provenance is verified.
  const res2027 = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'COST',
      effectiveDateIso: '2027-01-01',
      alternatives: [
        {
          alternativeId: 'alt-2027',
          label: 'O-4 2027 (Ingested)',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          dataSourceKind: 'LIVE_PROVIDER',
          tariffVersion: 'KGM_2027_01',
          actualDistanceKm: 413,
          drivingMinutes: 250,
          fuelCostTry: '5200.00',
          tollCostTry: '1500.00',
          ferryCostTry: '0.00',
          driverCostTry: '1250.00',
          vehicleOperatingCostTry: '1800.00',
        },
      ],
    }),
    { trustedProvenanceByAltId: new Set(['alt-2027']) },
  );
  assert.equal(res2027.rows[0].costs.tollTariffValidity, 'VALID');
  assert.equal(res2027.rows[0].costs.tariffMatrixPending, false);
  assert.equal(res2027.rows[0].costs.economicScope, 'FULL');
  assert.equal(res2027.rows[0].costs.verifiedTotalCostTry, '9500.00');

  // Conservative checkedUntil: '2027-01-01' MUST still expire on '2027-01-02'!
  const expired2027 = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'COST',
      effectiveDateIso: '2027-01-02',
      alternatives: [
        {
          alternativeId: 'alt-2027-exp',
          label: 'O-4 2027-01-02 (Past checkedUntil)',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          dataSourceKind: 'LIVE_PROVIDER',
          tariffVersion: 'KGM_2027_01',
          actualDistanceKm: 413,
          drivingMinutes: 250,
          fuelCostTry: '5200.00',
          tollCostTry: '1500.00',
          ferryCostTry: '0.00',
          driverCostTry: '1250.00',
          vehicleOperatingCostTry: '1800.00',
        },
      ],
    }),
    { trustedProvenanceByAltId: new Set(['alt-2027-exp']) },
  );
  assert.equal(expired2027.rows[0].costs.tollTariffValidity, 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(expired2027.rows[0].costs.economicScope, 'PARTIAL');
  assert.equal(expired2027.rows[0].costs.verifiedTotalCostTry, null);

  // Fail-closed regression: unknown/un-ingested sourceDocument or un-ingested matrix CANNOT be promoted to FULL!
  const unknownSourceRes = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'COST',
      effectiveDateIso: '2027-01-01',
      alternatives: [
        {
          alternativeId: 'alt-unknown-src',
          label: 'Un-ingested Private Tunnel',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          dataSourceKind: 'LIVE_PROVIDER',
          tariffVersion: null,
          tollCrossingEvents: [
            {
              crossingAtIso: '2027-01-01T10:00:00+03:00',
              tariffVersion: 'AVR_2027_01',
              sourceDocument: 'avrasya-tuneli.pdf',
            },
          ],
          actualDistanceKm: 20,
          drivingMinutes: 20,
          fuelCostTry: '300.00',
          tollCostTry: '300.00',
          ferryCostTry: '0.00',
          driverCostTry: '200.00',
          vehicleOperatingCostTry: '200.00',
        },
      ],
    }),
    { trustedProvenanceByAltId: new Set(['alt-unknown-src']) },
  );
  assert.equal(unknownSourceRes.rows[0].costs.tollTariffValidity, 'UNKNOWN');
  assert.equal(unknownSourceRes.rows[0].costs.economicScope, 'PARTIAL');
  assert.equal(unknownSourceRes.rows[0].costs.verifiedTotalCostTry, null);
  assert.ok(unknownSourceRes.rows[0].warnings.includes('TARIFF_VERSION_OR_DATE_UNVERIFIED'));

  // Explicit un-ingested matrix fixture (matrixIngested: false) preserves TARIFF_MATRIX_NOT_INGESTED / PARTIAL guard
  const sampleDoc = TURKISH_AUTHORIZED_TARIFF_SOURCES_2027.find(s => s.sourceDocument === '1-15Temmuz-FSM.pdf')!;
  const prevIngested = sampleDoc.matrixIngested;
  (sampleDoc as { matrixIngested: boolean }).matrixIngested = false;
  try {
    const pendingRes = compareRouteEconomics(
      routeEconomicsCompareRequestSchema.parse({
        rankingMode: 'COST',
        effectiveDateIso: '2027-01-01',
        alternatives: [
          {
            alternativeId: 'alt-2027-pending',
            label: 'Un-ingested Source Fixture',
            isTollFree: false,
            tollFreeEvidence: 'HAS_TOLL_EVENTS',
            dataSourceKind: 'LIVE_PROVIDER',
            tariffVersion: 'KGM_2027_01',
            tollCrossingEvents: [
              {
                crossingAtIso: '2027-01-01T10:00:00+03:00',
                tariffVersion: 'KGM_2027_01',
                sourceDocument: '1-15Temmuz-FSM.pdf',
              },
            ],
            actualDistanceKm: 50,
            drivingMinutes: 40,
            fuelCostTry: '500.00',
            tollCostTry: '426.00',
            ferryCostTry: '0.00',
            driverCostTry: '300.00',
            vehicleOperatingCostTry: '400.00',
          },
        ],
      }),
      { trustedProvenanceByAltId: new Set(['alt-2027-pending']) },
    );
    assert.equal(pendingRes.rows[0].costs.tollTariffValidity, 'VALID');
    assert.equal(pendingRes.rows[0].costs.tariffMatrixPending, true);
    assert.equal(pendingRes.rows[0].costs.economicScope, 'PARTIAL');
    assert.equal(pendingRes.rows[0].costs.verifiedTotalCostTry, null);
    assert.ok(pendingRes.rows[0].warnings.includes('TARIFF_MATRIX_NOT_INGESTED'));
    assert.ok(pendingRes.rows[0].costs.unknownComponents.includes('TOLL_TARIFF_MATRIX_PENDING'));
  } finally {
    (sampleDoc as { matrixIngested?: boolean }).matrixIngested = prevIngested;
  }
});

test('ROUTE-ECONOMICS-FIX-02: removes default LIVE_PROVIDER and rejects forged client provenance & conflicting tariff claims', () => {
  // Default dataSourceKind MUST be UNAVAILABLE (never LIVE_PROVIDER).
  const parsed = routeEconomicsCompareRequestSchema.parse({
    alternatives: [
      {
        alternativeId: 'omitted-source',
        label: 'Varsayılan Kaynak Testi',
        isTollFree: true,
        tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
        parkingFeeStatus: 'KNOWN',
        actualDistanceKm: 100,
        drivingMinutes: 80,
        fuelCostTry: '1000.00',
        tollCostTry: '0.00',
        ferryCostTry: '0.00',
        driverCostTry: '400.00',
        vehicleOperatingCostTry: '500.00',
      },
    ],
  });
  assert.equal(parsed.alternatives[0].dataSourceKind, 'UNAVAILABLE');

  // Forged client LIVE_PROVIDER assertion WITHOUT server provenance MUST be downgraded & excluded!
  const forged = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'COST',
      effectiveDateIso: '2026-12-31',
      alternatives: [
        {
          alternativeId: 'forged-live',
          label: 'Sahte LIVE İddiası',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          dataSourceKind: 'LIVE_PROVIDER',
          tariffVersion: 'KGM_2026_01',
          actualDistanceKm: 400,
          drivingMinutes: 240,
          fuelCostTry: '5000.00',
          tollCostTry: '1000.00',
          ferryCostTry: '0.00',
          driverCostTry: '1200.00',
          vehicleOperatingCostTry: '1500.00',
          revenueTry: '15000.00',
        },
      ],
    }),
  );
  assert.equal(forged.excludedUnverifiedCount, 1);
  assert.equal(forged.rows[0].dataSourceKind, 'UNAVAILABLE');
  assert.equal(forged.rows[0].costs.economicScope, 'PARTIAL');
  assert.equal(forged.rows[0].costs.verifiedTotalCostTry, null);
  assert.equal(forged.rows[0].costs.netProfitTry, null);
  assert.equal(forged.rows[0].tags.includes('LOWEST_ECONOMIC_COST'), false);
  assert.ok(forged.rows[0].warnings.includes('UNVERIFIED_CLIENT_PROVENANCE_REJECTED'));

  // Conflicting client tollTariffValidity claim MUST throw when rejectConflictingTariffClaims is true!
  assert.throws(
    () =>
      compareRouteEconomics(
        routeEconomicsCompareRequestSchema.parse({
          effectiveDateIso: '2027-01-01',
          alternatives: [
            {
              alternativeId: 'spoof-valid',
              label: 'Süresi Dolmuş Tarife VALID İddiası',
              isTollFree: false,
              tollFreeEvidence: 'HAS_TOLL_EVENTS',
              tollTariffValidity: 'VALID',
              tariffVersion: 'KGM_2026_01',
              actualDistanceKm: 200,
              drivingMinutes: 150,
              fuelCostTry: '2000.00',
              tollCostTry: '500.00',
              ferryCostTry: '0.00',
              driverCostTry: '800.00',
              vehicleOperatingCostTry: '900.00',
            },
          ],
        }),
        { rejectConflictingTariffClaims: true },
      ),
    (err: unknown) =>
      err instanceof RouteEconomicsValidationError
      && err.code === 'CONFLICTING_TARIFF_VALIDITY_CLAIM',
  );

  // Unversioned tolled route claiming VALID MUST also be rejected!
  assert.throws(
    () =>
      compareRouteEconomics(
        routeEconomicsCompareRequestSchema.parse({
          effectiveDateIso: '2026-12-15',
          alternatives: [
            {
              alternativeId: 'unversioned-spoof',
              label: 'Sürümsüz Tarife VALID İddiası',
              isTollFree: false,
              tollFreeEvidence: 'HAS_TOLL_EVENTS',
              tollTariffValidity: 'VALID',
              tariffVersion: null,
              actualDistanceKm: 200,
              drivingMinutes: 150,
              fuelCostTry: '2000.00',
              tollCostTry: '500.00',
              ferryCostTry: '0.00',
              driverCostTry: '800.00',
              vehicleOperatingCostTry: '900.00',
            },
          ],
        }),
        { rejectConflictingTariffClaims: true },
      ),
    (err: unknown) =>
      err instanceof RouteEconomicsValidationError
      && err.code === 'CONFLICTING_TARIFF_VALIDITY_CLAIM',
  );
});

test('ROUTE-ECONOMICS-FIX-02: Europe/Istanbul midnight & year-boundary validation at actual toll-crossing times', () => {
  // 2026-12-31T20:59:59Z === 2026-12-31 23:59:59 Europe/Istanbul (UTC+3)
  assert.equal(resolveTurkishTariffDateIstanbul('2026-12-31T20:59:59Z'), '2026-12-31');
  // 2026-12-31T21:00:00Z === 2027-01-01 00:00:00 Europe/Istanbul (UTC+3)
  assert.equal(resolveTurkishTariffDateIstanbul('2026-12-31T21:00:00Z'), '2027-01-01');
  // Invalid calendar day & bare timestamp without offset MUST fail closed!
  assert.equal(resolveTurkishTariffDateIstanbul('2026-02-31'), null);
  assert.equal(resolveTurkishTariffDateIstanbul('2026-12-31T23:00:00'), null);

  // Server clock fallback uses Europe/Istanbul (21:30Z on Dec 31 is ALREADY 2027-01-01 in TR!)
  const clockRes = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      alternatives: [
        {
          alternativeId: 'clock-check',
          label: 'Gece Yarısı Saat Dilimi Testi',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          dataSourceKind: 'LIVE_PROVIDER',
          tariffVersion: 'KGM_2026_01',
          actualDistanceKm: 120,
          drivingMinutes: 90,
          fuelCostTry: '1500.00',
          tollCostTry: '300.00',
          ferryCostTry: '0.00',
          driverCostTry: '600.00',
          vehicleOperatingCostTry: '700.00',
        },
      ],
    }),
    {
      nowUtcIso: '2026-12-31T21:30:00Z',
      trustedProvenanceByAltId: new Set(['clock-check']),
    },
  );
  assert.equal(clockRes.effectiveDateIso, '2027-01-01');
  assert.equal(clockRes.effectiveDateSource, 'SERVER_CLOCK_TR');
  assert.equal(clockRes.rows[0].costs.tollTariffValidity, 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(clockRes.rows[0].costs.economicScope, 'PARTIAL');

  // Departs 23:30 TRT on 2026-12-31, crosses plaza at 00:05 TRT on 2027-01-01 -> MUST detect transition & expire 2026 tariff!
  const crossRes = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      departureAtIso: '2026-12-31T20:30:00Z',
      alternatives: [
        {
          alternativeId: 'midnight-crossing',
          label: 'Yılbaşı Gece Yarısı Gişe Geçişi',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          dataSourceKind: 'LIVE_PROVIDER',
          tariffVersion: 'KGM_2026_01',
          tollCrossingTimesIso: ['2026-12-31T20:45:00Z', '2026-12-31T21:05:00Z'],
          actualDistanceKm: 200,
          drivingMinutes: 120,
          fuelCostTry: '2400.00',
          tollCostTry: '600.00',
          ferryCostTry: '0.00',
          driverCostTry: '750.00',
          vehicleOperatingCostTry: '850.00',
        },
      ],
    }),
    { trustedProvenanceByAltId: new Set(['midnight-crossing']) },
  );
  assert.equal(crossRes.effectiveDateIso, '2026-12-31');
  assert.deepEqual(crossRes.rows[0].costs.checkedTariffDatesIso, ['2026-12-31', '2027-01-01']);
  assert.equal(crossRes.rows[0].costs.tollTariffValidity, 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(crossRes.rows[0].costs.economicScope, 'PARTIAL');
  assert.ok(crossRes.rows[0].warnings.includes('TOLL_CROSSING_DATE_TRANSITION'));
  assert.ok(crossRes.rows[0].warnings.includes('TARIFF_EXPIRED_AFTER_2026_12_31'));
});

test('ROUTE-ECONOMICS-FIX-02: integrates rest + fuel detour costs/times and fails closed on missing detour or core costs', () => {
  const res = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'COST',
      effectiveDateIso: '2026-12-31',
      alternatives: [
        {
          alternativeId: 'complete-detours',
          label: 'Mola + Yakıt Sapması Tam',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          parkingFeeStatus: 'KNOWN',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 420,
          drivingMinutes: 280,
          restAndBreakMinutes: 45,
          detourMinutes: 10,
          restIncrementalCostTry: '120.00',
          baseIncludesRestTime: false,
          fuelDetourMinutes: 15,
          fuelDetourCostTry: '180.00',
          baseIncludesFuelDetour: false,
          fuelCostTry: '5000.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '1400.00',
          vehicleOperatingCostTry: '1600.00',
        },
        {
          alternativeId: 'dup-fuel-detour',
          label: 'Yakıt Sapması Çift Sayım Engeli',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          parkingFeeStatus: 'KNOWN',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 420,
          drivingMinutes: 280,
          fuelDetourMinutes: 15,
          fuelDetourCostTry: '180.00',
          baseIncludesFuelDetour: true,
          fuelCostTry: '5180.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '1400.00',
          vehicleOperatingCostTry: '1600.00',
        },
        {
          alternativeId: 'missing-fuel-detour-cost',
          label: 'Yakıt Sapması Maliyeti Eksik',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          parkingFeeStatus: 'KNOWN',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 420,
          drivingMinutes: 280,
          fuelDetourMinutes: 12,
          fuelDetourCostTry: null,
          baseIncludesFuelDetour: false,
          fuelCostTry: '5000.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '1400.00',
          vehicleOperatingCostTry: '1600.00',
        },
        {
          alternativeId: 'missing-fuel-core',
          label: 'Temel Yakıt Maliyeti Eksik',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          parkingFeeStatus: 'KNOWN',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 420,
          drivingMinutes: 280,
          fuelCostTry: null,
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '1400.00',
          vehicleOperatingCostTry: '1600.00',
        },
      ],
    }),
    {
      trustedProvenanceByAltId: new Set([
        'complete-detours',
        'dup-fuel-detour',
        'missing-fuel-detour-cost',
        'missing-fuel-core',
      ]),
    },
  );

  const complete = res.rows.find(r => r.alternativeId === 'complete-detours')!;
  assert.equal(complete.totalJourneyMinutes, 350); // 280 + 45 + 10 + 15
  assert.equal(complete.costs.economicScope, 'FULL');
  assert.equal(complete.costs.verifiedTotalCostTry, '8300.00'); // 5000 + 1400 + 1600 + 120 + 180

  const dup = res.rows.find(r => r.alternativeId === 'dup-fuel-detour')!;
  assert.equal(dup.costs.duplicateFuelDetourPrevented, true);
  assert.equal(dup.costs.fuelDetourCostTry, '0.00');
  assert.equal(dup.costs.verifiedTotalCostTry, '8180.00');
  assert.ok(dup.warnings.includes('DUPLICATE_FUEL_DETOUR_COST_PREVENTED'));

  const missingDetour = res.rows.find(r => r.alternativeId === 'missing-fuel-detour-cost')!;
  assert.equal(missingDetour.costs.economicScope, 'PARTIAL');
  assert.equal(missingDetour.costs.verifiedTotalCostTry, null);
  assert.ok(missingDetour.costs.unknownComponents.includes('FUEL_DETOUR_COST_UNKNOWN'));

  const missingCore = res.rows.find(r => r.alternativeId === 'missing-fuel-core')!;
  assert.equal(missingCore.costs.economicScope, 'PARTIAL');
  assert.equal(missingCore.costs.verifiedTotalCostTry, null);
  assert.ok(missingCore.costs.unknownComponents.includes('FUEL_COST_UNKNOWN'));
});

test('ROUTE-ECONOMICS-FIX-02: RoutingService enforces tenant isolation, rejects forged LIVE_PROVIDER & conflicting validity claims', async () => {
  const orgA = '11111111-1111-4111-8111-111111111111';
  const foreignSnapId = '22222222-2222-4222-8222-222222222222';
  const seenWhere: Array<Record<string, unknown>> = [];
  const fakeDb = {
    routeSnapshot: {
      findFirst: async (args: { where: Record<string, unknown> }) => {
        seenWhere.push(args.where);
        return null; // Simulate foreign org snapshot not visible in orgA scope
      },
    },
  };
  const fakeConfig = {
    nodeEnv: 'test',
    routing: {
      tenantDailyBudget: 100,
      timeoutMs: 1000,
      maxRetries: 0,
      fixtureEnabled: false,
      allowFixtureFallback: false,
      cacheTtlSeconds: 60,
      maxRecalculationIterations: 1,
    },
  };
  const service = new RoutingService(fakeConfig as never, fakeDb as never, {} as never, {} as never);
  const reqA = { scope: { organizationId: orgA, role: 'OWNER' } } as unknown as ApiRequest;

  // Cross-tenant snapshotId MUST return NotFoundException and query strictly scoped to orgA!
  await assert.rejects(
    () =>
      service.compareEconomics(
        reqA,
        routeEconomicsCompareRequestSchema.parse({
          snapshotId: foreignSnapId,
          effectiveDateIso: '2026-12-31',
          alternatives: [
            {
              alternativeId: 'alt-1',
              label: 'Cross-tenant attempt',
              isTollFree: true,
              tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
              parkingFeeStatus: 'KNOWN',
              dataSourceKind: 'LIVE_PROVIDER',
              actualDistanceKm: 100,
              drivingMinutes: 60,
              fuelCostTry: '1000.00',
              tollCostTry: '0.00',
              ferryCostTry: '0.00',
              driverCostTry: '500.00',
              vehicleOperatingCostTry: '500.00',
            },
          ],
        }),
      ),
    (err: unknown) => err instanceof NotFoundException,
  );
  assert.deepEqual(seenWhere[0], { id: foreignSnapId, organizationId: orgA });

  // Without snapshotId, client LIVE_PROVIDER assertion MUST be downgraded to UNAVAILABLE!
  const noSnap = await service.compareEconomics(
    reqA,
    routeEconomicsCompareRequestSchema.parse({
      effectiveDateIso: '2026-12-31',
      alternatives: [
        {
          alternativeId: 'client-live',
          label: 'Client asserted LIVE',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          parkingFeeStatus: 'KNOWN',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 100,
          drivingMinutes: 60,
          fuelCostTry: '1000.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '500.00',
          vehicleOperatingCostTry: '500.00',
        },
      ],
    }),
  );
  assert.equal(noSnap.rows[0].dataSourceKind, 'UNAVAILABLE');
  assert.equal(noSnap.excludedUnverifiedCount, 1);
  assert.equal(noSnap.rows[0].costs.economicScope, 'PARTIAL');

  // Conflicting client validity claim MUST return BadRequestException!
  await assert.rejects(
    () =>
      service.compareEconomics(
        reqA,
        routeEconomicsCompareRequestSchema.parse({
          effectiveDateIso: '2027-01-01',
          alternatives: [
            {
              alternativeId: 'spoof-claim',
              label: 'Expired tariff claimed VALID',
              isTollFree: false,
              tollFreeEvidence: 'HAS_TOLL_EVENTS',
              tollTariffValidity: 'VALID',
              tariffVersion: 'KGM_2026_01',
              actualDistanceKm: 100,
              drivingMinutes: 60,
              fuelCostTry: '1000.00',
              tollCostTry: '300.00',
              ferryCostTry: '0.00',
              driverCostTry: '500.00',
              vehicleOperatingCostTry: '500.00',
            },
          ],
        }),
      ),
    (err: unknown) => err instanceof BadRequestException,
  );

  // getTurkishTariffs exposes both historical 2026 and source-verified 2027 registries and rejects invalid dates!
  const tariffs = service.getTurkishTariffs(reqA, '2026-12-31T21:05:00Z');
  assert.equal(tariffs.effectiveDateIso, '2027-01-01');
  assert.equal(tariffs.validityOnDate, 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(tariffs.validity2027OnDate, 'VALID');
  assert.equal(tariffs.published2027Status, 'INGESTED');
  assert.equal(tariffs.sources.length, 20);
  assert.equal(tariffs.sources2027.length, 20);
  assert.throws(() => service.getTurkishTariffs(reqA, '2026-02-31'), (err: unknown) => err instanceof BadRequestException);
});

function buildSnapshotResponseFixture(opts?: {
  economicSummary?: RouteAlternative['economicSummary'] | 'PARTIAL' | 'NO_REVENUE' | 'NULL';
  tollTaxBasisEvent?: 'GROSS' | 'NET' | 'UNKNOWN';
  zeroRest?: boolean;
}): RouteCalculateResponse {
  const iso = '2026-12-30T08:00:00.000Z';
  const loc = (kind: 'PICKUP_POINT' | 'DELIVERY_POINT', city: string, lat: number, lng: number) => ({
    id: null,
    kind,
    source: 'USER_MAP_PIN',
    precision: 'STREET_SEGMENT' as const,
    geocodingProvider: 'HERE' as const,
    verificationStatus: 'VERIFIED' as const,
    updatedAt: iso,
    countryCode: 'TR',
    city,
    postalCode: null,
    timeZone: 'Europe/Istanbul',
    confidence: 0.99,
    originalAddress: null,
    normalizedAddress: `${lat}, ${lng}`,
    lat,
    lng,
    gateLat: null,
    gateLng: null,
    gateOperationalOffsetM: null,
    doorToDoorVerified: true,
    approximateWarning: false,
    alternatives: [],
  });
  const emptyToll = {
    coverageStatus: 'VERIFIED_FREE_ROAD' as const,
    currency: 'TRY' as const,
    knownTotalAmount: '0.00',
    completeTotalAmount: '0.00',
    cashOutflowAdditionalAmount: '0.00',
    accountingAllocatedAmount: '0.00',
    verifiedFreeRoadKm: 30,
    unknownTollKm: 0,
    doubleCountCheckPassed: true,
    vignetteDeduplicatedCount: 0,
    countryTotals: [],
    events: [],
    missingCountries: [],
  };
  const restrictions = {
    height: 'CHECKED_CLEAR' as const,
    width: 'CHECKED_CLEAR' as const,
    length: 'CHECKED_CLEAR' as const,
    totalWeight: 'CHECKED_CLEAR' as const,
    axleLoad: 'CHECKED_CLEAR' as const,
    truckBan: 'CHECKED_CLEAR' as const,
    adrTunnel: 'CHECKED_CLEAR' as const,
    lowEmissionZone: 'CHECKED_CLEAR' as const,
    timeDependentBan: 'CHECKED_CLEAR' as const,
    temporaryClosure: 'CHECKED_CLEAR' as const,
    seasonalRestriction: 'CHECKED_CLEAR' as const,
    vehicleRestrictionsChecked: true,
    legalClearanceConfirmed: true,
    checkedDimensions: ['HEIGHT'],
    unknownDimensions: [],
    violations: [],
    warnings: [],
    legalComplianceDisclaimer: 'NOT_FULL_LEGAL_COMPLIANCE' as const,
  };
  const seg = (
    segmentId: string,
    roadClass: 'MOTORWAY' | 'FERRY',
    distanceKm: number,
    drivingMinutes: number,
  ) => ({
    segmentId,
    sequence: 0,
    countryCode: 'TR',
    roadName: roadClass === 'FERRY' ? 'Eskihisar-Topçular' : 'O-4',
    roadClass,
    isTollRoad: roadClass === 'MOTORWAY',
    distanceKm,
    drivingMinutes,
    estimatedArrivalAt: iso,
    trafficDelayIncludedInEta: false,
    trafficDelayMinutesIncluded: 0,
    elevationGainM: 0,
    averageGradePct: 0,
    weatherSampleAtIso: iso,
    weatherCondition: null,
    windSpeedKmh: null,
    windDirectionDeg: null,
    borderWaitMinutes: null,
  });

  const taxBasis = opts?.tollTaxBasisEvent ?? 'GROSS';
  const tollSummary = {
    coverageStatus: 'PARTIAL' as const,
    currency: 'TRY' as const,
    knownTotalAmount: '1200.00',
    completeTotalAmount: '1200.00',
    cashOutflowAdditionalAmount: '1200.00',
    accountingAllocatedAmount: '1200.00',
    verifiedFreeRoadKm: 0,
    unknownTollKm: 12,
    doubleCountCheckPassed: true,
    vignetteDeduplicatedCount: 0,
    countryTotals: [],
    events: [
      {
        chargeEventId: 'tr-kgm-1',
        chargeKey: 'TR-KGM-O4',
        country: 'TR',
        operator: 'KGM',
        chargeType: 'DISTANCE_TOLL' as const,
        segmentId: 'seg-loaded-1',
        crossingAt: '2026-12-30T10:00:00Z',
        vehicleClass: '4',
        amount: '1200.00',
        currency: 'TRY' as const,
        normalizedAmount: '1200.00',
        normalizedCurrency: 'TRY' as const,
        taxBasis,
        tariffVersion: 'KGM_2026_01',
        source: 'HERE_TOLL',
        calculatedAt: iso,
        coverageStatus: 'VERIFIED_PRICED' as const,
        vignetteOwnership: 'NOT_APPLICABLE' as const,
        vignetteValidityWindow: null,
        additionalCashOutflow: '1200.00',
        accountingAllocatedAmount: '1200.00',
        isParentSummary: false,
        manualOverride: null,
      },
    ],
    missingCountries: [],
  };

  const fullLines: NonNullable<RouteAlternative['economicSummary']>['lines'] = [
    {
      category: 'DRIVER',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: '1250.00',
      amount: '1250.00',
      currency: 'TRY',
      source: { label: 'Policy', evidence: 'A' },
      calculatedAt: iso,
      confidence: 'A',
      assumption: null,
      reason: null,
    },
    {
      category: 'FERRY',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: '600.00',
      amount: '600.00',
      currency: 'TRY',
      source: { label: 'Policy', evidence: 'A' },
      calculatedAt: iso,
      confidence: 'A',
      assumption: null,
      reason: null,
    },
    {
      category: 'MAINT',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: '1800.00',
      amount: '1800.00',
      currency: 'TRY',
      source: { label: 'Policy', evidence: 'A' },
      calculatedAt: iso,
      confidence: 'A',
      assumption: null,
      reason: null,
    },
  ];

  let economicSummary: RouteAlternative['economicSummary'];
  if (opts?.economicSummary === 'NULL') {
    economicSummary = null;
  } else if (opts?.economicSummary === 'PARTIAL') {
    economicSummary = {
      comparable: false,
      economicScope: 'VARIABLE',
      currency: 'TRY',
      revenue: null,
      fuelLitres: '140.00',
      fuelCost: '5200.00',
      tollCost: '1200.00',
      knownCost: '6400.00',
      totalCost: null,
      profit: null,
      margin: null,
      breakEven: null,
      targetRevenue: null,
      costPerKm: null,
      profitPerKm: null,
      profitPerDay: null,
      vehicleDays: '1.00',
      coverage: 'PARTIAL',
      evidence: 'B',
      missingCategories: ['MAINT'],
      explanations: [],
      lines: fullLines.slice(0, 2),
      countryAllocation: [],
      redactedByRole: false,
    };
  } else if (opts?.economicSummary && typeof opts.economicSummary === 'object') {
    economicSummary = opts.economicSummary;
  } else {
    economicSummary = {
      comparable: true,
      economicScope: 'FULL',
      currency: 'TRY',
      revenue: opts?.economicSummary === 'NO_REVENUE' ? null : '15000.00',
      fuelLitres: '140.00',
      fuelCost: '5200.00',
      tollCost: '1200.00',
      knownCost: '10050.00',
      totalCost: '10050.00',
      profit: opts?.economicSummary === 'NO_REVENUE' ? null : '4950.00',
      margin: opts?.economicSummary === 'NO_REVENUE' ? null : '0.3300',
      breakEven: '10050.00',
      targetRevenue: '12000.00',
      costPerKm: '24.51',
      profitPerKm: '12.07',
      profitPerDay: '4950.00',
      vehicleDays: '1.00',
      coverage: 'FULL',
      evidence: 'A',
      missingCategories: [],
      explanations: [],
      lines: fullLines,
      countryAllocation: [],
      redactedByRole: false,
    };
  }

  return routeCalculateResponseSchema.parse({
    status: 'OK',
    snapshotId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    requestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    evaluatedAt: iso,
    cpieEngineVersion: '0.1.0',
    providerUsed: 'HERE',
    fallbackUsed: false,
    dataSourceKind: 'LIVE_PROVIDER',
    cacheHit: false,
    vehicleProfile: {
      vehicleId: null,
      trailerId: null,
      vehicleCategory: 'TRACTOR',
      combinationType: 'TRACTOR_TRAILER',
      totalLengthMm: 16500,
      totalWidthMm: 2550,
      totalHeightMm: 4000,
      tractorCurbKg: 7800,
      trailerCurbKg: 6700,
      payloadKg: 18000,
      actualTotalCombinationKg: 32500,
      technicalMaxCombinationKg: 40000,
      totalAxleCount: 5,
      axleLoadsKg: null,
      euroClass: 'EURO_6',
      co2Class: 'CLASS_1',
      adrClass: null,
      adrTunnelCode: 'NONE',
      fuelEnergyType: 'DIESEL',
      specialPermits: [],
      profileVersionHash: 'h'.repeat(64),
      missingFields: [],
    },
    alternatives: [
      {
        alternativeId: 'alt-snap-1',
        label: 'İstanbul -> Ankara (O-4 + Feribot)',
        objectivesMatched: ['FASTEST'],
        isRecommended: true,
        optimalityDisclaimer: 'BEST_AMONG_RETURNED_PROVIDER_ALTERNATIVES_NOT_GLOBAL_OPTIMUM',
        totalDistanceKm: 410,
        emptyDistanceKm: 30,
        loadedDistanceKm: 380,
        totalDrivingMinutes: 260,
        totalCalendarMinutes: opts?.zeroRest ? 300 : 345,
        geometryFingerprint: 'g'.repeat(64),
        countrySequence: ['TR'],
        legs: [
          {
            legId: 'leg-empty',
            legKind: 'EMPTY_APPROACH',
            sequence: 0,
            origin: loc('PICKUP_POINT', 'İstanbul', 41.0, 29.0),
            destination: loc('PICKUP_POINT', 'Gebze', 40.8, 29.4),
            payloadKg: 0,
            isLoaded: false,
            vehicleProfileHash: 'h'.repeat(64),
            distanceKm: 30,
            drivingMinutes: 30,
            calendarDurationMinutes: 30,
            departureAt: iso,
            arrivalAt: iso,
            driverRestIncluded: false,
            deliveryFeasibilityStatus: 'MEETS_WINDOW_VERIFIED',
            geometry: [[29.0, 41.0], [29.4, 40.8]],
            geometryFingerprint: 'g1',
            countryBreakdown: [],
            segments: [seg('seg-empty-1', 'FERRY', 30, 30)],
            tollSummary: emptyToll,
            restrictions,
            providerId: 'HERE',
            providerVersion: 'here-v8',
            dataSourceKind: 'LIVE_PROVIDER',
          },
          {
            legId: 'leg-loaded',
            legKind: 'LOADED_HAUL',
            sequence: 1,
            origin: loc('PICKUP_POINT', 'Gebze', 40.8, 29.4),
            destination: loc('DELIVERY_POINT', 'Ankara', 39.9, 32.8),
            payloadKg: 18000,
            isLoaded: true,
            vehicleProfileHash: 'h'.repeat(64),
            distanceKm: 380,
            drivingMinutes: 230,
            calendarDurationMinutes: 270,
            departureAt: iso,
            arrivalAt: iso,
            driverRestIncluded: !opts?.zeroRest,
            deliveryFeasibilityStatus: 'MEETS_WINDOW_VERIFIED',
            geometry: [[29.4, 40.8], [32.8, 39.9]],
            geometryFingerprint: 'g2',
            countryBreakdown: [],
            segments: [seg('seg-loaded-1', 'MOTORWAY', 380, 230)],
            tollSummary,
            restrictions,
            providerId: 'HERE',
            providerVersion: 'here-v8',
            dataSourceKind: 'LIVE_PROVIDER',
          },
        ],
        tollSummary,
        restrictions,
        economicSummary,
        routeConfidence: 'VERIFIED_TRUCK_ROUTE',
        doorToDoorVerified: true,
        dataSourceKind: 'LIVE_PROVIDER',
        providerId: 'HERE',
        providerVersion: 'here-v8',
        freshnessUpdatedAt: iso,
        warnings: [],
        durationBreakdown: {
          drivingMinutes: 260,
          trafficDelayMinutes: 25,
          waitMinutes: 15,
          loadingMinutes: 0,
          unloadingMinutes: 0,
          workingMinutes: 300,
          breakMinutes: opts?.zeroRest ? 0 : 45,
          restMinutes: 0,
          ferryMinutes: 0,
          calendarDurationMinutes: opts?.zeroRest ? 300 : 345,
        },
        driverCompliance: {
          regime: 'TR_KTY_M98',
          ruleVersion: 'TR_KTY_M98_2026-12-30',
          complianceStatus: 'COMPLIANT_VERIFIED',
          historyKnown: true,
          multiManning: false,
          totalDrivingMinutes: 260,
          totalBreakMinutes: opts?.zeroRest ? 0 : 45,
          totalDailyRestMinutes: 0,
          totalWeeklyRestMinutes: 0,
          totalWaitMinutes: 15,
          totalCalendarMinutes: opts?.zeroRest ? 300 : 345,
          scheduledEvents: [],
          warnings: [],
          deliveryWindow: {
            promisedByUtc: null,
            estimatedArrivalUtc: iso,
            status: 'NO_WINDOW_SPECIFIED',
            slackMinutes: null,
          },
        },
      },
    ],
    selectedAlternativeId: 'alt-snap-1',
    ambiguousLocations: [],
    quotaRemaining: 99,
    warnings: [],
    errorCode: null,
  });
}

function makeSnapshotRoutingService(snapResponse: RouteCalculateResponse) {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const snapId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const fakeDb = {
    routeSnapshot: {
      findFirst: async (args: { where: { id: string; organizationId: string } }) =>
        args.where.id === snapId && args.where.organizationId === orgId
          ? { id: snapId, organizationId: orgId, dataSourceKind: snapResponse.dataSourceKind, responseSnapshot: snapResponse }
          : null,
    },
  };
  const fakeConfig = {
    nodeEnv: 'test',
    routing: {
      tenantDailyBudget: 100,
      timeoutMs: 1000,
      maxRetries: 0,
      fixtureEnabled: false,
      allowFixtureFallback: false,
      cacheTtlSeconds: 60,
      maxRecalculationIterations: 1,
    },
  };
  const service = new RoutingService(fakeConfig as never, fakeDb as never, {} as never, {} as never);
  const req = { scope: { organizationId: orgId, role: 'OWNER' } } as unknown as ApiRequest;
  return { service, req, snapId };
}

test('F1 adversarial: RoutingService.compareEconomics rejects ALL tampered snapshot fields with 400 SNAPSHOT_INPUT_MISMATCH', async () => {
  const snap = buildSnapshotResponseFixture();
  const { service, req, snapId } = makeSnapshotRoutingService(snap);
  const baseAlt = deriveRouteEconomicsInputFromAlternative(snap.alternatives[0]!, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });

  const tamperedCases: Array<{ name: string; patch: Partial<typeof baseAlt> }> = [
    { name: 'fuelCostTry', patch: { fuelCostTry: '0.01' } },
    { name: 'tollCostTry', patch: { tollCostTry: '0.00' } },
    { name: 'vatRate', patch: { vatRate: '0.00' } },
    { name: 'parkingFeeStatus', patch: { parkingFeeStatus: 'KNOWN' } },
    { name: 'restAndBreakMinutes', patch: { restAndBreakMinutes: 0 } },
    { name: 'baseIncludesRestTime=false', patch: { baseIncludesRestTime: false } },
    { name: 'baseIncludesFuelDetour=true', patch: { baseIncludesFuelDetour: true } },
    { name: 'trafficDelayMinutes', patch: { trafficDelayMinutes: 0 } },
    { name: 'waitMinutes', patch: { waitMinutes: 0 } },
    { name: 'emptyKm', patch: { emptyKm: 0 } },
    { name: 'loadedKm', patch: { loadedKm: 1 } },
    { name: 'hasFerry', patch: { hasFerry: false } },
    { name: 'isTollFree+VERIFIED_ZERO_TOLL', patch: { isTollFree: true, tollFreeEvidence: 'VERIFIED_ZERO_TOLL' } },
    { name: 'tollOsmGapCount', patch: { tollOsmGapCount: 0 } },
    { name: 'tariffVersion', patch: { tariffVersion: 'BOT_2026_07' } },
    { name: 'tollCrossingTimesIso', patch: { tollCrossingTimesIso: ['2026-12-31T21:05:00Z'] } },
    { name: 'revenueTry', patch: { revenueTry: '999999.00' } },
  ];

  for (const tc of tamperedCases) {
    await assert.rejects(
      () =>
        service.compareEconomics(
          req,
          routeEconomicsCompareRequestSchema.parse({
            snapshotId: snapId,
            effectiveDateIso: '2026-12-30',
            alternatives: [{ ...baseAlt, ...tc.patch }],
          }),
        ),
      (err: unknown) => {
        if (!(err instanceof BadRequestException)) return false;
        const body = err.getResponse() as { code?: string };
        return body?.code === 'SNAPSHOT_INPUT_MISMATCH';
      },
      `Tampered field '${tc.name}' MUST throw 400 SNAPSHOT_INPUT_MISMATCH`,
    );
  }

  // Also verify baseIncludesRestTime: true tampering when snapshot has zero rest (server expects false)
  const zeroRestSnap = buildSnapshotResponseFixture({ zeroRest: true });
  const zeroRestSvc = makeSnapshotRoutingService(zeroRestSnap);
  const zeroRestAlt = deriveRouteEconomicsInputFromAlternative(zeroRestSnap.alternatives[0]!, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });
  assert.equal(zeroRestAlt.baseIncludesRestTime, false);
  await assert.rejects(
    () =>
      zeroRestSvc.service.compareEconomics(
        zeroRestSvc.req,
        routeEconomicsCompareRequestSchema.parse({
          snapshotId: zeroRestSvc.snapId,
          effectiveDateIso: '2026-12-30',
          alternatives: [{ ...zeroRestAlt, baseIncludesRestTime: true }],
        }),
      ),
    (err: unknown) =>
      err instanceof BadRequestException
      && (err.getResponse() as { code?: string })?.code === 'SNAPSHOT_INPUT_MISMATCH',
  );
});

test('F1 & F6 adversarial: unverified client overrides/null or partial snapshots & UNKNOWN tollTaxBasis NEVER yield FULL or verified netProfitTry', async () => {
  // 1. economicSummary === null with client-injected costs & revenue -> PARTIAL, verifiedTotalCostTry: null, netProfitTry: null
  const nullEconSnap = buildSnapshotResponseFixture({ economicSummary: 'NULL' });
  const nullSvc = makeSnapshotRoutingService(nullEconSnap);
  const nullAlt = deriveRouteEconomicsInputFromAlternative(nullEconSnap.alternatives[0]!, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });
  const nullRes = await nullSvc.service.compareEconomics(
    nullSvc.req,
    routeEconomicsCompareRequestSchema.parse({
      snapshotId: nullSvc.snapId,
      effectiveDateIso: '2026-12-30',
      alternatives: [
        {
          ...nullAlt,
          fuelCostTry: '4000.00',
          driverCostTry: '1200.00',
          vehicleOperatingCostTry: '1500.00',
          ferryCostTry: '500.00',
          revenueTry: '25000.00',
        },
      ],
    }),
  );
  assert.notEqual(nullRes.rows[0].costs.economicScope, 'FULL');
  assert.equal(nullRes.rows[0].costs.verifiedTotalCostTry, null);
  assert.equal(nullRes.rows[0].costs.netProfitTry, null);
  assert.ok(nullRes.rows[0].warnings.includes('CLIENT_FINANCIAL_OVERRIDE_UNVERIFIED'));

  // 2. PARTIAL snapshot where client fills missing costs & revenue -> NEVER FULL or netProfitTry
  const partialSnap = buildSnapshotResponseFixture({ economicSummary: 'PARTIAL' });
  const partialSvc = makeSnapshotRoutingService(partialSnap);
  const partialAlt = deriveRouteEconomicsInputFromAlternative(partialSnap.alternatives[0]!, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });
  const partialRes = await partialSvc.service.compareEconomics(
    partialSvc.req,
    routeEconomicsCompareRequestSchema.parse({
      snapshotId: partialSvc.snapId,
      effectiveDateIso: '2026-12-30',
      alternatives: [
        {
          ...partialAlt,
          vehicleOperatingCostTry: '1800.00',
          revenueTry: '25000.00',
        },
      ],
    }),
  );
  assert.notEqual(partialRes.rows[0].costs.economicScope, 'FULL');
  assert.equal(partialRes.rows[0].costs.verifiedTotalCostTry, null);
  assert.equal(partialRes.rows[0].costs.netProfitTry, null);
  assert.ok(partialRes.rows[0].warnings.includes('CLIENT_FINANCIAL_OVERRIDE_UNVERIFIED'));

  // 3. Snapshot with revenue: null where client injects revenueTry / detourMinutes / restIncrementalCostTry
  const noRevSnap = buildSnapshotResponseFixture({ economicSummary: 'NO_REVENUE' });
  const noRevSvc = makeSnapshotRoutingService(noRevSnap);
  const noRevAlt = deriveRouteEconomicsInputFromAlternative(noRevSnap.alternatives[0]!, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });
  const noRevRes = await noRevSvc.service.compareEconomics(
    noRevSvc.req,
    routeEconomicsCompareRequestSchema.parse({
      snapshotId: noRevSvc.snapId,
      effectiveDateIso: '2026-12-30',
      alternatives: [
        {
          ...noRevAlt,
          revenueTry: '30000.00',
          detourMinutes: 15,
          restIncrementalCostTry: '100.00',
        },
      ],
    }),
  );
  assert.notEqual(noRevRes.rows[0].costs.economicScope, 'FULL');
  assert.equal(noRevRes.rows[0].costs.verifiedTotalCostTry, null);
  assert.equal(noRevRes.rows[0].costs.netProfitTry, null);
  assert.ok(noRevRes.rows[0].warnings.includes('CLIENT_FINANCIAL_OVERRIDE_UNVERIFIED'));

  // 4. F6: tollTaxBasis === 'UNKNOWN' in snapshot stays PARTIAL with netProfitTry: null
  const unkTaxSnap = buildSnapshotResponseFixture({ tollTaxBasisEvent: 'UNKNOWN' });
  // Clear unknownTollKm on snapshot so tollTaxBasis='UNKNOWN' is the sole blocker against FULL
  unkTaxSnap.alternatives[0]!.tollSummary.coverageStatus = 'VERIFIED_PRICED';
  unkTaxSnap.alternatives[0]!.tollSummary.unknownTollKm = 0;
  const unkSvc = makeSnapshotRoutingService(unkTaxSnap);
  const unkAlt = deriveRouteEconomicsInputFromAlternative(unkTaxSnap.alternatives[0]!, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });
  assert.equal(unkAlt.tollTaxBasis, 'UNKNOWN');
  const unkRes = await unkSvc.service.compareEconomics(
    unkSvc.req,
    routeEconomicsCompareRequestSchema.parse({
      snapshotId: unkSvc.snapId,
      effectiveDateIso: '2026-12-30',
      alternatives: [unkAlt],
    }),
  );
  assert.equal(unkRes.rows[0].costs.economicScope, 'PARTIAL');
  assert.equal(unkRes.rows[0].costs.verifiedTotalCostTry, null);
  assert.equal(unkRes.rows[0].costs.netProfitTry, null);
  assert.ok(unkRes.rows[0].warnings.includes('TOLL_TAX_BASIS_UNKNOWN_NOT_PROMOTED_TO_FULL'));

  // 5. Challenger direct TS guard: NaN/Infinity/-1 numeric fields in compareRouteEconomics do not leak NaN totals
  const nanRes = compareRouteEconomics({
    rankingMode: 'BALANCED',
    alternatives: [
      {
        ...unkAlt,
        drivingMinutes: Number.NaN,
        actualDistanceKm: -1,
      },
    ],
    redactFinancials: false,
    effectiveDateIso: '2026-12-30',
  });
  assert.equal(Number.isFinite(nanRes.rows[0].totalJourneyMinutes), true);
  assert.equal(nanRes.rows[0].actualDistanceKm, 0);
});

test('G12 · Wave 1: midnight year-rollover & same-day mixed KGM+BOT tollCrossingEvents validate FULL + reject tampered events', async () => {
  // 1. Midnight year-rollover (2026-12-31T23:30+03:00 KGM_2026_01 + 2027-01-01T00:30+03:00 KGM_2027_01) -> VALID & FULL
  const rolloverRes = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'COST',
      departureAtIso: '2026-12-31T23:00:00+03:00',
      alternatives: [
        {
          alternativeId: 'g12-rollover',
          label: 'O-4 Gece Yarısı Geçişi (2026 -> 2027)',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          dataSourceKind: 'LIVE_PROVIDER',
          tariffVersion: null,
          tollCrossingTimesIso: [
            '2026-12-31T23:30:00+03:00',
            '2027-01-01T00:30:00+03:00',
          ],
          tollCrossingEvents: [
            {
              crossingAtIso: '2026-12-31T23:30:00+03:00',
              tariffVersion: 'KGM_2026_01',
              sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf',
            },
            {
              crossingAtIso: '2027-01-01T00:30:00+03:00',
              tariffVersion: 'KGM_2027_01',
              sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf',
            },
          ],
          actualDistanceKm: 413,
          drivingMinutes: 250,
          fuelCostTry: '5200.00',
          tollCostTry: '1500.00',
          ferryCostTry: '0.00',
          driverCostTry: '1250.00',
          vehicleOperatingCostTry: '1800.00',
          revenueTry: '15000.00',
        },
      ],
    }),
    { trustedProvenanceByAltId: new Set(['g12-rollover']) },
  );
  assert.equal(rolloverRes.rows[0].costs.tollTariffValidity, 'VALID');
  assert.equal(rolloverRes.rows[0].costs.tariffMatrixPending, false);
  assert.equal(rolloverRes.rows[0].costs.economicScope, 'FULL');
  assert.equal(rolloverRes.rows[0].costs.verifiedTotalCostTry, '9500.00');
  assert.equal(rolloverRes.rows[0].costs.netProfitTry, '5500.00');
  assert.ok(rolloverRes.rows[0].warnings.includes('TOLL_CROSSING_DATE_TRANSITION'));
  assert.deepEqual(rolloverRes.rows[0].costs.checkedTariffDatesIso, ['2026-12-31', '2027-01-01']);

  // 2. Same-day mixed KGM + BOT (2027-01-01: KGM_2027_01 + BOT_2027_01) derived from snapshot alternative
  const mixedSnap = buildSnapshotResponseFixture({ zeroRest: true });
  const baseEvent = mixedSnap.alternatives[0]!.tollSummary.events[0]!;
  const iso = mixedSnap.evaluatedAt;
  const mixedAlt = mixedSnap.alternatives[0]!;
  mixedAlt.tollSummary.coverageStatus = 'VERIFIED_PRICED';
  mixedAlt.tollSummary.unknownTollKm = 0;
  mixedAlt.tollSummary.knownTotalAmount = '4113.00';
  mixedAlt.tollSummary.completeTotalAmount = '4113.00';
  mixedAlt.tollSummary.events = [
    {
      ...baseEvent,
      chargeEventId: 'ev-kgm-2027',
      chargeKey: 'TR_O4_ANADOLU|s0|GEBZE|AKINCI|4',
      operator: 'KGM',
      crossingAt: '2027-01-01T08:00:00+03:00',
      amount: '863.00',
      normalizedAmount: '863.00',
      tariffVersion: 'KGM_2027_01',
      source: 'KGM_2027_01_PDF:5-AnadoluOtoyoluCamlica-Akinci.pdf#d5d47c6d8d3b',
      calculatedAt: iso,
    },
    {
      ...baseEvent,
      chargeEventId: 'ev-bot-2027',
      chargeKey: 'TR_B_OSMANGAZI|x0|DİLOVASI|ALTINOVA|4|2027-01-01',
      operator: 'OTOYOL_AS',
      chargeType: 'BRIDGE',
      crossingAt: '2027-01-01T09:30:00+03:00',
      amount: '3250.00',
      normalizedAmount: '3250.00',
      tariffVersion: 'BOT_2027_01',
      source: 'BOT_2027_01_PDF:2-Osmangazi.pdf#d9819e14586c',
      calculatedAt: iso,
    },
  ];
  const derivedMixed = deriveRouteEconomicsInputFromAlternative(mixedAlt, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });
  assert.equal(derivedMixed.tariffVersion, null);
  assert.equal(derivedMixed.tollCrossingEvents?.length, 2);

  const mixedSvc = makeSnapshotRoutingService(mixedSnap);
  const mixedCmp = await mixedSvc.service.compareEconomics(
    mixedSvc.req,
    routeEconomicsCompareRequestSchema.parse({
      snapshotId: mixedSvc.snapId,
      departureAtIso: '2027-01-01T07:30:00+03:00',
      alternatives: [derivedMixed],
    }),
  );
  assert.equal(mixedCmp.rows[0].costs.tollTariffValidity, 'VALID');
  assert.equal(mixedCmp.rows[0].costs.tariffMatrixPending, false);
  assert.equal(mixedCmp.rows[0].costs.economicScope, 'FULL');
  assert.ok(mixedCmp.rows[0].costs.verifiedTotalCostTry !== null);

  // 3. Adversarial Wave 0 F1: tampering with tollCrossingEvents MUST fail with 400 SNAPSHOT_INPUT_MISMATCH
  const tamperedCases: Array<{
    name: string;
    events: NonNullable<typeof derivedMixed.tollCrossingEvents>;
  }> = [
    {
      name: 'tampered tariffVersion',
      events: [
        { ...derivedMixed.tollCrossingEvents![0]!, tariffVersion: 'KGM_2026_01' },
        derivedMixed.tollCrossingEvents![1]!,
      ],
    },
    {
      name: 'tampered crossingAtIso',
      events: [
        { ...derivedMixed.tollCrossingEvents![0]!, crossingAtIso: '2026-12-31T23:55:00+03:00' },
        derivedMixed.tollCrossingEvents![1]!,
      ],
    },
    {
      name: 'tampered sourceDocument',
      events: [
        { ...derivedMixed.tollCrossingEvents![0]!, sourceDocument: '1-15Temmuz-FSM.pdf' },
        derivedMixed.tollCrossingEvents![1]!,
      ],
    },
    {
      name: 'dropped crossing event',
      events: [derivedMixed.tollCrossingEvents![0]!],
    },
  ];
  for (const tc of tamperedCases) {
    await assert.rejects(
      () =>
        mixedSvc.service.compareEconomics(
          mixedSvc.req,
          routeEconomicsCompareRequestSchema.parse({
            snapshotId: mixedSvc.snapId,
            departureAtIso: '2027-01-01T07:30:00+03:00',
            alternatives: [{ ...derivedMixed, tollCrossingEvents: tc.events }],
          }),
        ),
      (err: unknown) => {
        if (!(err instanceof BadRequestException)) return false;
        const body = err.getResponse() as { code?: string; details?: { mismatchedFields?: string[] } };
        return body?.code === 'SNAPSHOT_INPUT_MISMATCH'
          && Boolean(body?.details?.mismatchedFields?.includes('tollCrossingEvents'));
      },
      `Tampered tollCrossingEvents (${tc.name}) MUST reject with SNAPSHOT_INPUT_MISMATCH`,
    );
  }

  // Challenger P1 regression: 6-digit microseconds from Python datetime.isoformat() MUST NOT be dropped
  const microSnap = buildSnapshotResponseFixture({ zeroRest: true });
  const microAlt = microSnap.alternatives[0]!;
  microAlt.tollSummary.coverageStatus = 'VERIFIED_PRICED';
  microAlt.tollSummary.unknownTollKm = 0;
  const microEvent = microAlt.tollSummary.events[0]!;
  microEvent.crossingAt = '2027-01-01T10:04:31.920000+03:00';
  microEvent.tariffVersion = 'KGM_2027_01';
  microEvent.source = 'KGM_2027_01_PDF:5-AnadoluOtoyoluCamlica-Akinci.pdf#d5d47c6d8d3b';
  const microSvc = makeSnapshotRoutingService(microSnap);
  const microDerived = deriveRouteEconomicsInputFromAlternative(microAlt, {
    parentDataSourceKind: 'LIVE_PROVIDER',
    provenanceVerified: true,
  });
  assert.equal(microDerived.tollCrossingTimesIso?.length, 1);
  assert.equal(microDerived.tollCrossingEvents?.length, 1);
  const microRes = await microSvc.service.compareEconomics(
    microSvc.req,
    routeEconomicsCompareRequestSchema.parse({
      snapshotId: microSvc.snapId,
      departureAtIso: '2027-01-01T09:00:00+03:00',
      alternatives: [microDerived],
    }),
  );
  assert.equal(microRes.rows[0].costs.tollTariffValidity, 'VALID');
  assert.equal(microRes.rows[0].costs.economicScope, 'FULL');
});
