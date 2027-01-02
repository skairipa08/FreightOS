import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  normalizeFuelTaxBasis,
  toCanonicalFuelTaxBasis,
  type FuelPlanRequest,
  type SmartRestLegInput,
  type TrFuelStationRecord,
} from '@freightos/contracts';
import {
  deriveRouteEconomicsInputFromAlternative,
  getAllTrFuelStations,
  getAllTrRestFacilities,
  isCoordInsideTurkey,
  planFuelStops,
  TR_FUEL_STATIONS_META,
  TR_REST_FACILITIES_META,
} from '@freightos/routing';

function approxDistM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dlat = (lat2 - lat1) * 111_320;
  const dlng = (lng2 - lng1) * 111_320 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot(dlat, dlng);
}

const IST_ANK_LEG: SmartRestLegInput = {
  legId: 'leg-ist-ank',
  countryCode: 'TR',
  distanceKm: 450,
  drivingMinutes: 300,
  trafficDelayMinutes: 0,
  waitMinutes: 0,
  geometry: [
    [29.01, 41.01],
    [29.95, 40.76],
    [31.16, 40.84],
    [32.19, 40.66],
    [32.86, 39.93],
  ],
};

function makeStation(overrides: Partial<TrFuelStationRecord>): TrFuelStationRecord {
  return {
    stationId: overrides.stationId ?? 'osm-st-1',
    osmId: overrides.osmId ?? 'n1001',
    name: overrides.name ?? 'Test TR İstasyon',
    brand: overrides.brand ?? 'Opet',
    operator: null,
    countryCode: 'TR',
    provincePlateCode: overrides.provincePlateCode ?? 41,
    provinceName: overrides.provinceName ?? 'Kocaeli',
    lat: overrides.lat ?? 40.76,
    lng: overrides.lng ?? 29.95,
    hgvAccess: overrides.hgvAccess ?? 'UNKNOWN',
    fuelTypes: overrides.fuelTypes ?? ['DIESEL'],
    openingHours: null,
    stationPriceTry: null,
    priceStatus: 'UNAVAILABLE',
    sourceKind: 'STATIC_OSM',
    sourceLabel: 'OSM_TURKEY_LATEST_ODBL',
    observedAtIso: '2026-12-20T15:52:37Z',
  };
}

test('W3-GC-01: catalog JSON normalizes FUSO casing, courier-2 mass, and payloadBasis', () => {
  const dbPath = resolve(__dirname, '../../../../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/database.json');
  const db = JSON.parse(readFileSync(dbPath, 'utf8')) as {
    records: Array<{ key: string; kind: string; manufacturer?: string; technical?: Record<string, unknown> }>;
  };
  assert.equal(db.records.filter(r => r.manufacturer === 'Fuso').length, 0, 'No lowercase Fuso records');
  assert.ok(db.records.filter(r => r.manufacturer === 'FUSO').length >= 11);

  const courier2 = db.records.find(r => r.key === 'courier-2');
  assert.ok(courier2?.technical);
  assert.equal(
    Number(courier2!.technical!.maxGrossKg) - Number(courier2!.technical!.curbKg),
    Number(courier2!.technical!.payloadKg),
  );
  const ford1833 = db.records.find(r => r.key === 'ford-1833-dc-4250');
  assert.equal(ford1833?.technical?.technicalGrossKg, 19000);
  assert.equal(ford1833?.technical?.declaredLegalKg, 18000);
  assert.equal(ford1833?.technical?.payloadBasis, 'UNKNOWN');
});

test('W3-GC-03: OSM fuel and rest catalogs have zero duplicate osmIds, zero <60m near-dups, and zero airport drop-offs', () => {
  const stations = getAllTrFuelStations();
  const facilities = getAllTrRestFacilities();
  assert.equal(TR_FUEL_STATIONS_META.license, 'ODbL-1.0');
  assert.equal(TR_REST_FACILITIES_META.license, 'ODbL-1.0');
  assert.equal(TR_FUEL_STATIONS_META.provinceCount, 81);
  assert.ok(facilities.length >= 850);

  const stOsm = new Set(stations.map(s => s.osmId));
  assert.equal(stOsm.size, stations.length, 'No duplicate station osmId');
  for (const s of stations) {
    assert.equal(s.stationPriceTry, null);
    assert.equal(s.priceStatus, 'UNAVAILABLE');
    assert.notEqual(s.brand, 'Ptrol ofisi');
    assert.notEqual(s.brand, 'shell');
    assert.equal(isCoordInsideTurkey(s.lng, s.lat), true);
  }

  const fOsm = new Set(facilities.map(f => f.osmId));
  assert.equal(fOsm.size, facilities.length, 'No duplicate facility osmId');
  for (const f of facilities) {
    assert.equal(f.availableSpaces, null);
    assert.equal(f.reservationSupported, false);
    assert.equal(/havaliman[ıi]|giden\s+yolcu|gelen\s+yolcu/i.test(f.name), false, `Unexpected airport entry: ${f.name}`);
    assert.equal(isCoordInsideTurkey(f.lng, f.lat), true);
  }
  assert.ok(facilities.some(f => f.amenities.includes('FUEL')), 'Co-located OSM fuel amenity verified');

  // Verify no <60m near-duplicates remain in rest facilities
  for (let i = 0; i < facilities.length; i++) {
    for (let j = i + 1; j < facilities.length; j++) {
      if (Math.abs(facilities[i].lat - facilities[j].lat) > 0.0007) continue;
      if (Math.abs(facilities[i].lng - facilities[j].lng) > 0.0008) continue;
      assert.ok(
        approxDistM(facilities[i].lat, facilities[i].lng, facilities[j].lat, facilities[j].lng) >= 60,
        `Near-duplicate rest facilities found: ${facilities[i].facilityId} / ${facilities[j].facilityId}`,
      );
    }
  }
});

test('W3-GC-04: non-liquid energies fail closed and low-range window finds <15 km station', async () => {
  for (const energy of ['ELECTRIC', 'LNG', 'CNG', 'HYDROGEN'] as const) {
    const res = await planFuelStops({
      departureAtUtc: '2027-01-02T08:00:00Z',
      legs: [IST_ANK_LEG],
      consumption: {
        baseLPer100Km: 32,
        consumptionSource: 'VEHICLE_SPEC',
        payloadKg: 10000,
        fuelEnergyType: energy,
      },
      tank: { tankCapacityLitres: 400, currentFuelLitres: 100, reserveFuelLitres: 40 },
      priceObservations: [],
      maxPriceAgeDays: 7,
      maxDetourKm: 15,
      onlyVerifiedHgvAccess: false,
      restStops: [],
      measureRoadDetours: false,
      maxStops: 3,
      avoidTolls: false,
      avoidFerry: false,
      routeObjectives: ['FASTEST'],
      redactFinancials: false,
    });
    assert.equal(res.stops.length, 0);
    assert.equal(res.consumption.effectiveLPer100Km, null);
    assert.equal(res.savingsStatus, 'UNAVAILABLE');
    assert.equal(res.spendCoverageStatus, 'UNAVAILABLE');
    assert.ok(res.warnings.includes('UNSUPPORTED_NON_LIQUID_ENERGY_IN_FUEL_PLANNER'));
  }

  // Low remaining range (~10 km) still locates station at ~8 km along corridor
  const lowRangeLeg: SmartRestLegInput = {
    ...IST_ANK_LEG,
    geometry: [
      [29.01, 41.01],
      [29.09, 40.99], // ~8 km from start
      [29.95, 40.76],
      [31.16, 40.84],
      [32.19, 40.66],
      [32.86, 39.93],
    ],
  };
  const nearStation = makeStation({ stationId: 'st-near', osmId: 'n2001', lat: 40.99, lng: 29.09 });
  const lowRangeRes = await planFuelStops(
    {
      departureAtUtc: '2027-01-02T08:00:00Z',
      legs: [lowRangeLeg],
      consumption: { baseLPer100Km: 30, consumptionSource: 'VEHICLE_SPEC', payloadKg: 0 },
      tank: { tankCapacityLitres: 400, currentFuelLitres: 44, reserveFuelLitres: 40 },
      priceObservations: [],
      maxPriceAgeDays: 7,
      maxDetourKm: 15,
      onlyVerifiedHgvAccess: false,
      restStops: [],
      measureRoadDetours: false,
      maxStops: 3,
      avoidTolls: false,
      avoidFerry: false,
      routeObjectives: ['FASTEST'],
      redactFinancials: false,
    },
    { stations: [nearStation] },
  );
  assert.ok(lowRangeRes.stops.length >= 1, 'Station inside first 15 km found when range is low');
  assert.equal(lowRangeRes.stops[0].stationId, 'st-near');
});

test('W3-GC-05: dry-tank deficit surfaced and 220m co-located rest detour deduplicated', async () => {
  const farStation = makeStation({ stationId: 'st-far', osmId: 'n3001', lat: 40.76, lng: 29.95 });
  const res = await planFuelStops(
    {
      departureAtUtc: '2027-01-02T08:00:00Z',
      legs: [IST_ANK_LEG],
      consumption: { baseLPer100Km: 100, consumptionSource: 'VEHICLE_SPEC', payloadKg: 0 },
      tank: { tankCapacityLitres: 400, currentFuelLitres: 120, reserveFuelLitres: 10 },
      priceObservations: [],
      maxPriceAgeDays: 7,
      maxDetourKm: 25,
      onlyVerifiedHgvAccess: false,
      restStops: [{
        eventId: 'rest-1',
        routeKmAtStop: 108,
        lat: 40.7613, // ~145m away -> PROXIMITY_220M
        lng: 29.95,
        durationMinutes: 45,
        restDetourAlreadyCounted: true,
      }],
      measureRoadDetours: true,
      maxStops: 1,
      avoidTolls: false,
      avoidFerry: false,
      routeObjectives: ['FASTEST'],
      redactFinancials: false,
    },
    {
      stations: [farStation],
      measureDetours: async (input) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(input.candidates.map(c => [
          c.facilityId,
          { detourKm: 22, detourMinutes: 25, approachKm: 20, approachMinutes: 20, source: 'VALHALLA_ROAD' as const },
        ])),
      }),
    },
  );
  assert.equal(res.stops.length, 1);
  assert.ok(res.stops[0].fuelBeforeArrivalLitres < 0);
  assert.ok((res.stops[0].fuelDeficitLitres ?? 0) > 0);
  assert.equal(res.stops[0].reachableWithReserve, false);
  assert.ok(res.stops[0].warnings.includes('ARRIVES_EMPTY_UNREACHABLE'));
  assert.equal(res.stops[0].combinedWithRestEventId, 'rest-1');
  assert.equal(res.stops[0].colocationEvidence, 'PROXIMITY_220M');
  assert.equal(res.stops[0].restDetourDeduplicated, true);
  assert.equal(res.fuelDeficitWarning, true);
  // Deduplicated rest detour must not be counted again in totalVerifiedDetourKm/Minutes
  assert.equal(res.totalVerifiedDetourKm, 0);
  assert.equal(res.totalVerifiedDetourMinutes, 0);
});

test('W3-GC-06: taxBasis normalization excludes EXCLUSIVE and KDV_EXCLUSIVE from retail pump pricing', async () => {
  assert.equal(normalizeFuelTaxBasis('INCLUSIVE'), 'KDV_INCLUSIVE');
  assert.equal(normalizeFuelTaxBasis('EXCLUSIVE'), 'KDV_EXCLUSIVE');
  assert.equal(toCanonicalFuelTaxBasis('KDV_INCLUSIVE'), 'INCLUSIVE');
  assert.equal(toCanonicalFuelTaxBasis('KDV_EXCLUSIVE'), 'EXCLUSIVE');

  const st = makeStation({ stationId: 'st-tax', osmId: 'n4001', lat: 40.76, lng: 29.95 });
  const baseReq: FuelPlanRequest = {
    departureAtUtc: '2027-01-02T08:00:00Z',
    legs: [IST_ANK_LEG],
    consumption: { baseLPer100Km: 32, consumptionSource: 'VEHICLE_SPEC', payloadKg: 0 },
    tank: { tankCapacityLitres: 400, currentFuelLitres: 100, reserveFuelLitres: 60 },
    priceObservations: [
      {
        stationId: 'st-tax',
        priceTryPerLitre: '38.50',
        sourceKind: 'MANUAL_USER',
        sourceLabel: 'Wholesale card ex-VAT',
        observedAtIso: '2027-01-02T07:00:00Z',
        taxBasis: 'EXCLUSIVE',
      },
      {
        provincePlateCode: 41,
        priceTryPerLitre: '39.10',
        sourceKind: 'MANUAL_USER',
        sourceLabel: 'Ex-VAT KDV_EXCLUSIVE',
        observedAtIso: '2027-01-02T07:00:00Z',
        taxBasis: 'KDV_EXCLUSIVE',
      },
    ],
    maxPriceAgeDays: 7,
    maxDetourKm: 15,
    onlyVerifiedHgvAccess: false,
    restStops: [],
    measureRoadDetours: false,
    maxStops: 1,
    avoidTolls: false,
    avoidFerry: false,
    routeObjectives: ['FASTEST'],
    redactFinancials: false,
  };
  const res = await planFuelStops(baseReq, { stations: [st] });
  assert.equal(res.stops.length, 1);
  assert.equal(res.stops[0].priceTryPerLitre, null);
  assert.equal(res.totalPlannedFuelSpendTry, null);
  assert.equal(res.spendCoverageStatus, 'UNAVAILABLE');
  assert.ok(res.stops[0].warnings.includes('TAX_BASIS_EXCLUDED_NOT_RETAIL_PUMP'));

  // VIEWER redaction hides all monetary totals
  const redacted = await planFuelStops({ ...baseReq, redactFinancials: true }, { stations: [st] });
  assert.equal(redacted.financialsRedacted, true);
  assert.equal(redacted.totalPlannedFuelSpendTry, null);
  assert.equal(redacted.totalVerifiedNetSavingsTry, null);
  assert.equal(redacted.totalVerifiedDetourCostTry, null);
  assert.equal(redacted.totalJourneyFuelAndDetourCostTry, null);

  // Route economics helper links fuelPlan cleanly without breaking defaults
  const econ = deriveRouteEconomicsInputFromAlternative(
    {
      alternativeId: 'alt-1',
      label: 'En hızlı',
      objectivesMatched: ['FASTEST'],
      totalDistanceKm: 450,
      emptyDistanceKm: 0,
      loadedDistanceKm: 450,
      totalDrivingMinutes: 300,
      legs: [],
      dataSourceKind: 'UNAVAILABLE',
    } as unknown as Parameters<typeof deriveRouteEconomicsInputFromAlternative>[0],
    { fuelPlan: res },
  );
  assert.equal(econ.fuelDetourMinutes, 0);
  assert.equal(econ.baseIncludesFuelDetour, false);
});
