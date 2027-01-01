import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FUEL_TYPE_CODES,
  fuelPlanRequestSchema,
  fuelPlanResponseSchema,
  fuelReconcileRequestSchema,
  fuelReconcileResponseSchema,
  routeEconomicsCompareRequestSchema,
} from '@freightos/contracts';
import {
  OutsideTurkeyCoverageError,
  TR_FUEL_STATIONS_META,
  compareRouteEconomics,
  getAllTrFuelStations,
  planFuelStops,
  queryTrFuelStations,
  reconcileFuelExpenses,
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

test('FUEL-INTELLIGENCE-01: nationwide TR OSM fuel catalog is truthful, 81 provinces, zero fabricated prices', () => {
  const stations = getAllTrFuelStations();
  assert.ok(stations.length >= 1190, `Expected >=1190 deduplicated TR stations, got ${stations.length}`);
  assert.equal(stations.length, TR_FUEL_STATIONS_META.totalStations);
  assert.equal(TR_FUEL_STATIONS_META.license, 'ODbL-1.0');
  assert.equal(TR_FUEL_STATIONS_META.pumpPricesIncluded, false);

  const provinces = new Set<number>();
  for (const st of stations) {
    assert.equal(st.countryCode, 'TR');
    assert.equal(st.stationPriceTry, null);
    assert.equal(st.priceStatus, 'UNAVAILABLE');
    assert.equal(st.sourceKind, 'STATIC_OSM');
    assert.ok(st.lat >= 35.5 && st.lat <= 42.5);
    assert.ok(st.lng >= 25.5 && st.lng <= 45.0);
    provinces.add(st.provincePlateCode);
  }
  assert.equal(provinces.size, 81);

  const q = queryTrFuelStations({ provincePlateCode: 34, fuelType: 'DIESEL', limit: 20 });
  assert.ok(q.items.length >= 1);
  for (const item of q.items) {
    assert.equal(item.provincePlateCode, 34);
    assert.ok(item.fuelTypes.includes('DIESEL'));
    assert.equal(item.fuelTypes.length + item.unknownFuelTypes.length, FUEL_TYPE_CODES.length);
  }
});

test('FUEL-INTELLIGENCE-01: rejects outside-TR geometry (TR-ONLY-01)', async () => {
  await assert.rejects(
    () =>
      planFuelStops(
        fuelPlanRequestSchema.parse({
          departureAtUtc: '2026-12-31T08:00:00Z',
          legs: [
            {
              legId: 'outside-tr',
              countryCode: 'TR',
              distanceKm: 200,
              drivingMinutes: 150,
              geometry: [[26.55, 41.67], [25.60, 42.10], [26.55, 41.67]],
            },
          ],
          consumption: { baseLPer100Km: 32 },
          tank: { tankCapacityLitres: 1000, currentFuelLitres: 200, reserveFuelLitres: 60 },
        }),
      ),
    (err: unknown) => err instanceof OutsideTurkeyCoverageError && err.code === 'OUTSIDE_COVERAGE',
  );
});

test('FUEL-INTELLIGENCE-01: models tank/reserve, sequential refueling, consumption adjustments, and combines with rest stop', async () => {
  const res = await planFuelStops(
    fuelPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [
        {
          legId: 'ist-ank',
          countryCode: 'TR',
          distanceKm: 440,
          drivingMinutes: 300,
          geometry: IST_TO_ANKARA_GEOM,
        },
      ],
      consumption: {
        baseLPer100Km: 30,
        payloadKg: 20000,
        elevationGainM: 1200,
        ambientTempC: -2,
        headwindKmh: 15,
      },
      tank: {
        tankCapacityLitres: 600,
        currentFuelLitres: 140,
        reserveFuelLitres: 60,
      },
      baselinePriceTryPerLitre: '46.00',
      priceObservations: [
        {
          provincePlateCode: 14, // Bolu
          priceTryPerLitre: '43.50',
          sourceKind: 'EPDK_PROVINCE_MEDIAN',
          sourceLabel: 'EPDK İl Referans Test',
          observedAtIso: '2026-12-31T06:00:00Z',
        },
        {
          provincePlateCode: 41, // Kocaeli (stale!)
          priceTryPerLitre: '38.00',
          sourceKind: 'MANUAL_USER',
          sourceLabel: 'Eski fiyat',
          observedAtIso: '2026-11-01T00:00:00Z',
        },
      ],
      driverCostPerHourTry: 300,
      vehicleOperatingCostPerKmTry: 12,
      restStops: [
        {
          eventId: 'brk-1',
          routeKmAtStop: 200,
          lat: 40.75,
          lng: 30.8,
          durationMinutes: 45,
        },
      ],
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [
            c.facilityId,
            { detourKm: 3.0, detourMinutes: 5.0, approachKm: 1.5, approachMinutes: 2.5, source: 'VALHALLA_ROAD' as const },
          ]),
        ),
      }),
    },
  );

  fuelPlanResponseSchema.parse(res);
  assert.equal(res.consumption.accuracyGuaranteed, false);
  assert.ok(res.consumption.effectiveLPer100Km !== null && res.consumption.effectiveLPer100Km > 30);
  assert.ok(res.consumption.loadAdjustmentPct > 0);
  assert.ok(res.consumption.elevationAdjustmentPct > 0);
  assert.ok(res.consumption.environmentAdjustmentPct > 0);
  assert.ok(res.stops.length >= 1);
  assert.ok(res.totalPlannedFillLitres > 0);
  assert.equal(res.detourGatewayStatus, 'USED');
  assert.equal(res.warnings.includes('OSM_STATION_HGV_ACCESS_UNVERIFIED_IN_CATALOG'), true);

  // Unknown detour toll MUST prevent netSavingTry from being verified when effective detour > 0!
  for (const s of res.stops) {
    if (s.combinedWithRestEventId) {
      assert.equal(s.detourTollCostTry, '0.00');
    } else if (s.netSavingStatus !== 'NO_PRICE_DATA') {
      assert.equal(s.detourTollCostTry, null);
      assert.equal(s.netSavingTry, null);
      assert.equal(s.netSavingStatus, 'INCOMPLETE_COSTS');
    }
  }
});

test('FUEL-INTELLIGENCE-01: future price timestamp rejected, VIEWER financials redacted', async () => {
  const res = await planFuelStops(
    fuelPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [
        {
          legId: 'ist-ank',
          countryCode: 'TR',
          distanceKm: 440,
          drivingMinutes: 300,
          geometry: IST_TO_ANKARA_GEOM,
        },
      ],
      consumption: { baseLPer100Km: 32 },
      tank: { tankCapacityLitres: 500, currentFuelLitres: 120, reserveFuelLitres: 50 },
      baselinePriceTryPerLitre: '46.00',
      priceObservations: [
        {
          provincePlateCode: 41,
          priceTryPerLitre: '40.00',
          sourceKind: 'MANUAL_USER',
          sourceLabel: 'Future price test',
          observedAtIso: '2027-01-05T00:00:00Z',
        },
      ],
      measureRoadDetours: false,
      redactFinancials: true,
    }),
  );

  assert.equal(res.financialsRedacted, true);
  assert.equal(res.totalPlannedFuelSpendTry, null);
  assert.equal(res.totalVerifiedNetSavingsTry, null);
  for (const s of res.stops) {
    assert.equal(s.priceTryPerLitre, null);
    assert.equal(s.netSavingTry, null);
    assert.equal(s.estimatedFuelCostTry, null);
  }
});

test('FUEL-INTELLIGENCE-01: Decimal-safe planned vs actual fuel reconciliation', () => {
  const over = reconcileFuelExpenses(
    fuelReconcileRequestSchema.parse({
      plannedLitres: '250.000',
      plannedTotalTry: '11000.00',
      actualEntries: [
        { litres: '150.250', totalAmountTry: '6761.25', occurredAtIso: '2026-12-31T10:00:00Z' },
        { litres: '105.000', totalAmountTry: '4725.00', occurredAtIso: '2026-12-31T14:00:00Z' },
      ],
    }),
  );
  fuelReconcileResponseSchema.parse(over);
  assert.equal(over.actualLitres, '255.250');
  assert.equal(over.actualTotalTry, '11486.25');
  assert.equal(over.effectivePriceTryPerLitre, '45.0000');
  assert.equal(over.varianceLitres, '5.250');
  assert.equal(over.varianceTry, '486.25');
  assert.equal(over.reconciliationStatus, 'OVER_BUDGET');

  const missingActual = reconcileFuelExpenses(
    fuelReconcileRequestSchema.parse({
      plannedLitres: '200.000',
      plannedTotalTry: '9000.00',
      actualEntries: [],
    }),
  );
  assert.equal(missingActual.reconciliationStatus, 'MISSING_ACTUALS');
});

test('FUEL-INTELLIGENCE-01 audit closure: unverified toll-free, missing parking, and synthetic routes blocked from FULL/verified profit', () => {
  const res = compareRouteEconomics(
    routeEconomicsCompareRequestSchema.parse({
      rankingMode: 'COST',
      effectiveDateIso: '2026-12-31',
      alternatives: [
        {
          alternativeId: 'unverified-zero-toll',
          label: 'Eksik Veri Ücretsiz İddiası',
          isTollFree: true,
          tollFreeEvidence: 'UNVERIFIED_MISSING_DATA',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 400,
          drivingMinutes: 300,
          fuelCostTry: '5000.00',
          tollCostTry: null,
          ferryCostTry: '0.00',
          driverCostTry: '1500.00',
          vehicleOperatingCostTry: '1500.00',
          revenueTry: '12000.00',
        },
        {
          alternativeId: 'unknown-parking',
          label: 'Park Ücreti Bilinmiyor',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          parkingFeeStatus: 'UNKNOWN_NOT_ASSUMED_ZERO',
          dataSourceKind: 'LIVE_PROVIDER',
          actualDistanceKm: 400,
          drivingMinutes: 300,
          restAndBreakMinutes: 45,
          fuelCostTry: '5000.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '1500.00',
          vehicleOperatingCostTry: '1500.00',
          restIncrementalCostTry: '0.00',
          baseIncludesRestTime: true,
          revenueTry: '12000.00',
        },
        {
          alternativeId: 'synthetic-cheap',
          label: 'Sentetik Ucuz Rota',
          isTollFree: true,
          tollFreeEvidence: 'VERIFIED_ZERO_TOLL',
          dataSourceKind: 'FIXTURE_SYNTHETIC',
          actualDistanceKm: 350,
          drivingMinutes: 250,
          fuelCostTry: '100.00',
          tollCostTry: '0.00',
          ferryCostTry: '0.00',
          driverCostTry: '100.00',
          vehicleOperatingCostTry: '100.00',
          revenueTry: '12000.00',
        },
      ],
    }),
    { trustedProvenanceByAltId: new Set(['unverified-zero-toll', 'unknown-parking']) },
  );

  assert.equal(res.excludedUnverifiedCount, 1);
  assert.ok(res.warnings.includes('SYNTHETIC_OR_UNVERIFIED_EXCLUDED_FROM_VERIFIED_RECOMMENDATION'));

  const unv = res.rows.find(r => r.alternativeId === 'unverified-zero-toll')!;
  assert.equal(unv.costs.economicScope, 'PARTIAL');
  assert.equal(unv.costs.verifiedTotalCostTry, null);
  assert.equal(unv.costs.netProfitTry, null);
  assert.ok(unv.warnings.includes('TOLL_FREE_UNVERIFIED_MISSING_DATA'));

  const park = res.rows.find(r => r.alternativeId === 'unknown-parking')!;
  assert.equal(park.costs.economicScope, 'PARTIAL');
  assert.equal(park.costs.verifiedTotalCostTry, null);
  assert.equal(park.costs.netProfitTry, null);
  assert.ok(park.warnings.includes('PARKING_FEE_UNKNOWN_NOT_ASSUMED_ZERO'));

  const syn = res.rows.find(r => r.alternativeId === 'synthetic-cheap')!;
  assert.equal(syn.costs.economicScope, 'PARTIAL');
  assert.equal(syn.costs.verifiedTotalCostTry, null);
  assert.equal(syn.tags.includes('LOWEST_ECONOMIC_COST'), false);
});

test('FUEL-INTELLIGENCE-01 Codex review: approach fuel balance, no distant rest zeroing, no rejected detour fallback', async () => {
  // 1. All candidates exceed maxDetourKm (20 km > 15 km) -> MUST NOT fall back to a rejected station!
  const rejected = await planFuelStops(
    fuelPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [{ legId: 'l1', countryCode: 'TR', distanceKm: 440, drivingMinutes: 300, geometry: IST_TO_ANKARA_GEOM }],
      consumption: { baseLPer100Km: 30 },
      tank: { tankCapacityLitres: 500, currentFuelLitres: 120, reserveFuelLitres: 60 },
      maxDetourKm: 15,
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [c.facilityId, { detourKm: 20, detourMinutes: 25, approachKm: 10, approachMinutes: 12, source: 'VALHALLA_ROAD' as const }]),
        ),
      }),
    },
  );
  assert.equal(rejected.stops.length, 0);
  assert.ok(rejected.warnings.includes('NO_STATION_WITHIN_MAX_DETOUR_KM'));

  // 2. Approach distance (20 km = 6 L at 30 L/100km) MUST be deducted from arrival fuel balance!
  const approachDrop = await planFuelStops(
    fuelPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [{ legId: 'l2', countryCode: 'TR', distanceKm: 440, drivingMinutes: 300, geometry: IST_TO_ANKARA_GEOM }],
      consumption: { baseLPer100Km: 30 },
      tank: { tankCapacityLitres: 500, currentFuelLitres: 110, reserveFuelLitres: 80 },
      maxDetourKm: 25,
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [c.facilityId, { detourKm: 24, detourMinutes: 30, approachKm: 20, approachMinutes: 24, source: 'VALHALLA_ROAD' as const }]),
        ),
      }),
    },
  );
  assert.ok(approachDrop.stops.length >= 1);
  const s0 = approachDrop.stops[0];
  const expectedArrivalFuel = Math.round((110 - (s0.routeKmAtStop + 20) * 0.3) * 10) / 10;
  assert.equal(s0.fuelBeforeArrivalLitres, expectedArrivalFuel);
  assert.equal(s0.reachableWithReserve, expectedArrivalFuel >= 80 - 0.05);

  // Also test an unreachable stop when 20 km approach pushes fuel strictly below reserve
  const strictFail = await planFuelStops(
    fuelPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [{ legId: 'l2b', countryCode: 'TR', distanceKm: 440, drivingMinutes: 300, geometry: IST_TO_ANKARA_GEOM }],
      consumption: { baseLPer100Km: 30 },
      tank: { tankCapacityLitres: 500, currentFuelLitres: 100, reserveFuelLitres: 80 },
      maxDetourKm: 25,
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [c.facilityId, { detourKm: 24, detourMinutes: 30, approachKm: 20, approachMinutes: 24, source: 'VALHALLA_ROAD' as const }]),
        ),
      }),
    },
  );
  assert.ok(strictFail.stops.length >= 1);
  assert.equal(strictFail.stops[0].reachableWithReserve, false);
  assert.ok(strictFail.stops[0].warnings.includes('ARRIVES_BELOW_RESERVE_FUEL'));

  // 3. Distant rest stop (several km away) MUST NOT zero marginal detour or toll cost!
  const noZero = await planFuelStops(
    fuelPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T08:00:00Z',
      legs: [{ legId: 'l3', countryCode: 'TR', distanceKm: 440, drivingMinutes: 300, geometry: IST_TO_ANKARA_GEOM }],
      consumption: { baseLPer100Km: 30 },
      tank: { tankCapacityLitres: 600, currentFuelLitres: 120, reserveFuelLitres: 60 },
      baselinePriceTryPerLitre: '46.00',
      driverCostPerHourTry: 300,
      vehicleOperatingCostPerKmTry: 12,
      priceObservations: [
        { provincePlateCode: 14, priceTryPerLitre: '42.00', sourceKind: 'EPDK_PROVINCE_MEDIAN', sourceLabel: 'Test', observedAtIso: '2026-12-31T07:00:00Z' },
        { provincePlateCode: 41, priceTryPerLitre: '42.00', sourceKind: 'EPDK_PROVINCE_MEDIAN', sourceLabel: 'Test', observedAtIso: '2026-12-31T07:00:00Z' },
      ],
      restStops: [{ eventId: 'distant-brk', routeKmAtStop: 100, lat: 40.70, lng: 30.10, durationMinutes: 45 }],
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [c.facilityId, { detourKm: 5, detourMinutes: 8, approachKm: 2.5, approachMinutes: 4, source: 'VALHALLA_ROAD' as const }]),
        ),
      }),
    },
  );
  assert.ok(noZero.stops.length >= 1);
  for (const s of noZero.stops) {
    assert.equal(s.combinedWithRestEventId, null);
    assert.equal(s.detourTollCostTry, null);
    assert.notEqual(s.netSavingStatus, 'VERIFIED_SAVING');
  }
});
