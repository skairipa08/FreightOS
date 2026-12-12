import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CustomRoutingAdapter,
  HereRoutingAdapter,
  PtvRoutingAdapter,
  applyManualTollOverride,
  buildHereTruckRouteParams,
  buildPtvTruckRouteParams,
  buildTruckRouteProfile,
  evaluateRouteRestrictions,
  evaluateTimeDependentTolls,
  evaluateTolls,
  type AdapterRouteLegInput,
  type VehicleProfileAssetInput,
} from '@freightos/routing';
import type { ResolvedLocation, TollChargeEvent } from '@freightos/contracts';

function makeLocation(city: string, countryCode: string, lat: number, lng: number, address: string): ResolvedLocation {
  return {
    id: null,
    kind: 'PICKUP_POINT',
    source: 'EVALUATION_SUITE',
    precision: 'GATE_EXACT',
    geocodingProvider: null,
    verificationStatus: 'VERIFIED',
    updatedAt: '2026-12-15T08:00:00Z',
    countryCode,
    city,
    postalCode: null,
    timeZone: countryCode === 'TR' ? 'Europe/Istanbul' : 'Europe/Berlin',
    confidence: 0.99,
    originalAddress: address,
    normalizedAddress: address,
    lat,
    lng,
    gateLat: lat,
    gateLng: lng,
    gateOperationalOffsetM: 25,
    doorToDoorVerified: true,
    approximateWarning: false,
    alternatives: [],
  };
}

function makeAsset(overrides: Partial<VehicleProfileAssetInput> = {}): VehicleProfileAssetInput {
  return {
    vehicleId: '22222222-2222-4222-8222-222222222222',
    vehicleType: 'TRACTOR',
    trailerId: '33333333-3333-4333-8333-333333333333',
    tractorCurbKg: 7800,
    trailerCurbKg: 6700,
    tractorMaxGrossKg: 18000,
    technicalMaxCombinationKg: 40000,
    totalLengthMm: 16500,
    totalWidthMm: 2550,
    totalHeightMm: 3950,
    axleCount: 5,
    axleLoadsKg: [7500, 11500, 8000, 8000, 8000],
    euroClass: 'EURO_6',
    co2Class: 'CLASS_1',
    fuelEnergyType: 'DIESEL',
    payloadKg: 18000,
    ...overrides,
  };
}

test('Sprint 11 · Real-provider 12-case routing & toll evaluation suite + manual pilot inputs', async () => {
  const heavyProfile = buildTruckRouteProfile(makeAsset());
  const rigidProfile = buildTruckRouteProfile(
    makeAsset({
      vehicleType: 'RIGID',
      trailerId: null,
      trailerCurbKg: 0,
      technicalMaxCombinationKg: 18000,
      totalLengthMm: 9500,
      axleCount: 2,
      axleLoadsKg: [7500, 10500],
      payloadKg: 8500,
    }),
  );

  // Case 1-5: Corridor adapter request parameter integrity (Gemlik-Gebze, Düzce-Sakarya, İstanbul-Ankara, TR-DE, same-city facilities)
  const corridors: Array<{ id: string; origin: ResolvedLocation; dest: ResolvedLocation; avoidTolls?: boolean }> = [
    {
      id: 'C01_GEMLIK_GEBZE',
      origin: makeLocation('Gemlik', 'TR', 40.4319, 29.1564, 'Borusan Port Gate, Gemlik, TR'),
      dest: makeLocation('Gebze', 'TR', 40.7931, 29.5214, 'Dilovası OSB Gate 3, Gebze, TR'),
    },
    {
      id: 'C02_DUZCE_SAKARYA',
      origin: makeLocation('Düzce', 'TR', 40.8438, 31.1565, 'Düzce 1. OSB, TR'),
      dest: makeLocation('Sakarya', 'TR', 40.7131, 30.3619, 'Arifiye 1. OSB, Sakarya, TR'),
    },
    {
      id: 'C03_ISTANBUL_ANKARA',
      origin: makeLocation('İstanbul', 'TR', 41.1562, 28.6231, 'Hadımköy Lojistik, İstanbul, TR'),
      dest: makeLocation('Ankara', 'TR', 39.9699, 32.5784, 'Sincan OSB, Ankara, TR'),
    },
    {
      id: 'C04_TR_DE',
      origin: makeLocation('İstanbul', 'TR', 41.1562, 28.6231, 'Hadımköy, İstanbul, TR'),
      dest: makeLocation('München', 'DE', 48.1449, 11.6902, 'GVZ Riem, München, DE'),
    },
    {
      id: 'C05_SAME_CITY_TWO_FACILITIES',
      origin: makeLocation('Gebze', 'TR', 40.8581, 29.4095, 'TOSB Otomotiv Yan Sanayi, Gebze, TR'),
      dest: makeLocation('Gebze', 'TR', 40.7852, 29.5256, 'Dilovası İskele, Gebze, TR'),
    },
  ];

  for (const c of corridors) {
    const legInput: AdapterRouteLegInput = {
      origin: c.origin,
      destination: c.dest,
      profile: heavyProfile,
      departureAtIso: '2026-12-15T08:00:00Z',
      currency: 'EUR',
      objectives: ['FASTEST', 'SHORTEST'],
      avoidTolls: Boolean(c.avoidTolls),
      avoidFerry: false,
      avoidCountries: [],
    };
    const hereParams = buildHereTruckRouteParams(legInput);
    const ptvParams = buildPtvTruckRouteParams(legInput);

    assert.equal(hereParams.get('transportMode'), 'truck', `${c.id}: HERE must use truck mode`);
    assert.notEqual(hereParams.get('origin'), hereParams.get('destination'), `${c.id}: same-city distinct facilities must keep distinct coordinates`);
    assert.equal(ptvParams.get('profile'), 'EUR_TRAILER_TRUCK', `${c.id}: PTV must use trailer truck profile`);
  }

  // Case 6: Axle & weight profile differentiation
  const hereHeavy = buildHereTruckRouteParams({
    origin: corridors[0].origin,
    destination: corridors[0].dest,
    profile: heavyProfile,
    departureAtIso: '2026-12-15T08:00:00Z',
    currency: 'EUR',
    objectives: ['FASTEST'],
    avoidTolls: false,
    avoidFerry: false,
    avoidCountries: [],
  });
  const hereRigid = buildHereTruckRouteParams({
    origin: corridors[0].origin,
    destination: corridors[0].dest,
    profile: rigidProfile,
    departureAtIso: '2026-12-15T08:00:00Z',
    currency: 'EUR',
    objectives: ['FASTEST'],
    avoidTolls: false,
    avoidFerry: false,
    avoidCountries: [],
  });
  assert.notEqual(hereHeavy.get('vehicle[axleCount]'), hereRigid.get('vehicle[axleCount]'));
  assert.notEqual(hereHeavy.get('vehicle[grossWeight]'), hereRigid.get('vehicle[grossWeight]'));

  const ptvRigid = buildPtvTruckRouteParams({
    origin: corridors[0].origin,
    destination: corridors[0].dest,
    profile: rigidProfile,
    departureAtIso: '2026-12-15T08:00:00Z',
    currency: 'EUR',
    objectives: ['FASTEST'],
    avoidTolls: false,
    avoidFerry: false,
    avoidCountries: [],
  });
  assert.equal(ptvRigid.get('profile'), 'EUR_TRUCK_40T');
  assert.equal(ptvRigid.get('vehicle[numberOfAxles]'), '2');

  // Case 7: Bridge vs non-bridge alternative parameters
  const noTollParams = buildHereTruckRouteParams({
    origin: corridors[0].origin,
    destination: corridors[0].dest,
    profile: heavyProfile,
    departureAtIso: '2026-12-15T08:00:00Z',
    currency: 'EUR',
    objectives: ['SHORTEST'],
    avoidTolls: true,
    avoidFerry: false,
    avoidCountries: [],
  });
  assert.equal(noTollParams.get('avoid[features]'), 'tollRoad');

  // Case 8: Missing toll data -> NEVER silently 0
  const missingTollSummary = evaluateTolls({
    rawEvents: [],
    countryStats: [{ countryCode: 'RS', distanceKm: 320, tollRoadKm: 280, freeRoadKm: 40, unknownTollKm: 280 }],
    targetCurrency: 'EUR',
    day: '2026-12-15',
    exchange: [],
    existingVignettes: [],
    providerCapability: null,
  });
  assert.equal(missingTollSummary.coverageStatus, 'UNAVAILABLE');
  assert.equal(missingTollSummary.completeTotalAmount, null);

  // Case 9: Restricted route (height 4.20m > 4.00m bridge restriction)
  const overHeightProfile = buildTruckRouteProfile(makeAsset({ totalHeightMm: 4200 }));
  const restrictions = evaluateRouteRestrictions({
    profile: overHeightProfile,
    providerCapability: null,
    providerCheckedDimensions: ['HEIGHT', 'WEIGHT'],
    providerSignals: [
      {
        dimension: 'HEIGHT',
        severity: 'VIOLATION',
        code: 'MAX_HEIGHT_4000_MM',
        countryCode: 'DE',
        segmentId: 'seg-de-1',
        limitValue: '4000mm',
        vehicleValue: '4200mm',
        message: 'Bridge clearance 4.00m exceeded',
      },
    ],
  });
  assert.equal(restrictions.height, 'VIOLATION');
  assert.ok(restrictions.violations.length > 0);

  // Case 10: Loaded outbound vs empty return leg
  assert.equal(heavyProfile.actualTotalCombinationKg, 7800 + 6700 + 18000);
  const emptyReturnProfile = buildTruckRouteProfile(makeAsset({ payloadKg: 0 }));
  assert.equal(emptyReturnProfile.actualTotalCombinationKg, 7800 + 6700);

  // Case 11: Tariff validity boundary (RO TollRo >= 2026-10-01 transition)
  const roEvent: TollChargeEvent = {
    chargeEventId: 'ro-vig-1',
    segmentId: 'seg-ro-1',
    country: 'RO',
    operator: 'CNAIR',
    chargeType: 'VIGNETTE',
    chargeKey: 'RO_ROVINIETA',
    amount: '11.00',
    currency: 'EUR',
    normalizedAmount: '11.00',
    normalizedCurrency: 'EUR',
    coverageStatus: 'VERIFIED_PRICED',
    vignetteOwnership: 'NEW_PURCHASE_REQUIRED',
    vignetteValidityWindow: null,
    crossingAt: '2026-10-02T09:00:00Z',
    isParentSummary: false,
    vehicleClass: 'EURO_6',
    taxBasis: 'NET',
    tariffVersion: 'RO_VIGNETTE_2026',
    source: 'PROVIDER_TARIFF',
    calculatedAt: '2026-10-02T09:00:00Z',
    additionalCashOutflow: '11.00',
    accountingAllocatedAmount: '11.00',
    manualOverride: null,
  };
  const segEntryMap = new Map([['seg-ro-1', { entryAtUtc: '2026-10-02T09:00:00Z', localTimeZone: 'Europe/Bucharest', distanceKm: 420 }]]);
  const timeDep = evaluateTimeDependentTolls({
    rawEvents: [roEvent],
    countryStats: [{ countryCode: 'RO', distanceKm: 420, tollRoadKm: 420, freeRoadKm: 0, unknownTollKm: 0 }],
    targetCurrency: 'EUR',
    day: '2026-10-02',
    exchange: [],
    existingVignettes: [],
    providerCapability: null,
    segmentEntryById: segEntryMap,
    grossWeightKg: 40000,
  });
  assert.equal(timeDep.tariffChanged, true);
  assert.equal(timeDep.tollSummary.events[0]?.tariffVersion, 'RO_TOLLRO_2026_10');

  // Case 12: Shared toll anti-double-counting (parent summary + duplicate vignette in same validity window)
  const parentSummary: TollChargeEvent = {
    ...roEvent,
    chargeEventId: 'hu-parent',
    country: 'HU',
    chargeType: 'DISTANCE_TOLL',
    chargeKey: 'HU_SUMMARY',
    amount: '90.00',
    isParentSummary: true,
  };
  const childToll: TollChargeEvent = {
    ...roEvent,
    chargeEventId: 'hu-child',
    country: 'HU',
    chargeType: 'DISTANCE_TOLL',
    chargeKey: 'HU_M1',
    amount: '45.00',
    isParentSummary: false,
  };
  const vigA: TollChargeEvent = {
    ...roEvent,
    chargeEventId: 'bg-vig-a',
    country: 'BG',
    chargeType: 'VIGNETTE',
    chargeKey: 'BG_VIG_DAY',
    amount: '12.00',
    vignetteValidityWindow: { from: '2026-12-15T00:00:00Z', to: '2026-12-15T23:59:59Z' },
  };
  const vigB: TollChargeEvent = { ...vigA, chargeEventId: 'bg-vig-b' };

  const dedupSummary = evaluateTolls({
    rawEvents: [parentSummary, childToll, vigA, vigB],
    countryStats: [
      { countryCode: 'HU', distanceKm: 200, tollRoadKm: 200, freeRoadKm: 0, unknownTollKm: 0 },
      { countryCode: 'BG', distanceKm: 150, tollRoadKm: 150, freeRoadKm: 0, unknownTollKm: 0 },
    ],
    targetCurrency: 'EUR',
    day: '2026-12-15',
    exchange: [],
    existingVignettes: [],
    providerCapability: null,
  });
  assert.equal(dedupSummary.doubleCountCheckPassed, true);
  assert.equal(dedupSummary.vignetteDeduplicatedCount, 1);
  assert.equal(dedupSummary.knownTotalAmount, '57.00'); // 45.00 (child only) + 12.00 (single vignette)

  // Unconfigured adapters fail closed with PROVIDER_UNCONFIGURED
  const hereUnconf = new HereRoutingAdapter();
  const ptvUnconf = new PtvRoutingAdapter();
  const customUnconf = new CustomRoutingAdapter();
  assert.equal(hereUnconf.getCapability().configured, false);
  assert.equal(ptvUnconf.getCapability().configured, false);
  assert.equal(customUnconf.getCapability().configured, false);
  await assert.rejects(
    () => hereUnconf.geocode({ kind: 'CITY_COUNTRY', city: 'Gemlik', country: 'TR' }, new AbortController().signal),
    { code: 'PROVIDER_UNCONFIGURED' },
  );

  // Sourced USER_PROVIDED manual toll fallback preserves provenance
  const manualToll = applyManualTollOverride({
    event: childToll,
    amount: '52.50',
    currency: 'EUR',
    targetCurrency: 'EUR',
    day: '2026-12-15',
    exchange: [],
    actorId: '00000000-0000-4000-8000-000000000099',
    nowIso: '2026-12-15T08:05:00Z',
    reason: 'Pilot HGS/OGS faturası doğrulandı',
    sourceLabel: 'KGM_HGS_RECEIPT_2026_12_15',
  });
  assert.ok(manualToll);
  assert.equal(manualToll.source, 'MANUAL_OVERRIDE:KGM_HGS_RECEIPT_2026_12_15');
  assert.equal(manualToll.normalizedAmount, '52.50');
});
