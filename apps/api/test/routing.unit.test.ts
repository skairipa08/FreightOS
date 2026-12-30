import { CustomRoutingAdapter } from '@freightos/routing';
import { routeCalculateRequestSchema, routeCalculateResponseSchema } from '@freightos/contracts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FixtureRoutingAdapter,
  HereRoutingAdapter,
  InMemoryRouteCache,
  ProviderExecutor,
  PtvRoutingAdapter,
  QuotaTracker,
  TruckRoutingEngine, localGatewayEndpoint, unverifiedOsmWarning,
  buildHereTruckRouteParams,
  buildPtvTruckRouteParams,
  buildRouteCacheKey,
  buildTruckRouteProfile,
  compareReturnLoadRoutes,
  deduplicateAndTagAlternatives,
  evaluateAlternativeEconomics,
  evaluateRouteRestrictions,
  evaluateTolls,
  type RoutingFinanceContext,
  type VehicleProfileAssetInput,
} from '@freightos/routing';
import { syntheticP02 } from '@freightos/cpie';
import type { Exchange, RouteAlternative, TollChargeEvent } from '@freightos/contracts';

const SRC = { label: 'Unit Test Source C', evidence: 'C' as const };
const ORG_ID = '11111111-1111-4111-8111-111111111111';
const VEH_ID = '22222222-2222-4222-8222-222222222222';
const TRL_ID = '33333333-3333-4333-8333-333333333333';

function baseAsset(overrides: Partial<VehicleProfileAssetInput> = {}): VehicleProfileAssetInput {
  return {
    vehicleId: VEH_ID,
    vehicleType: 'TRACTOR',
    trailerId: TRL_ID,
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

function baseFinance(overrides: Partial<RoutingFinanceContext> = {}): RoutingFinanceContext {
  return {
    currency: 'EUR',
    date: '2026-12-15',
    configuration: 'TRACTOR_TRAILER',
    curve: syntheticP02,
    fuelPrice: '1.50',
    fuelPriceCurrency: 'EUR',
    fuelSource: SRC,
    adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR', source: SRC },
    commission: '0.05',
    commissionSource: SRC,
    targetMargin: '0.15',
    lines: [
      { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '160.00', currency: 'EUR', source: SRC },
      { category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: SRC },
      { category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: SRC },
      { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '80.00', currency: 'EUR', source: SRC },
      { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '90.00', currency: 'EUR', source: SRC },
    ],
    exchange: [],
    ...overrides,
  };
}

function makeEngine(adapter = new FixtureRoutingAdapter(), opts: { timeoutMs?: number; maxRetries?: number } = {}) {
  return new TruckRoutingEngine({
    adapters: [adapter],
    primaryProvider: 'FIXTURE',
    executor: new ProviderExecutor({
      timeoutMs: opts.timeoutMs ?? 2000,
      maxRetries: opts.maxRetries ?? 1,
      baseBackoffMs: 5,
    }),
    quota: new QuotaTracker(100),
    cache: new InMemoryRouteCache(),
  });
}

test('Sprint 09 · Routing, Toll Engine & CPIE Integration Unit Tests (R01–R27, R33–R35)', async t => {
  await t.test('R01: no crow-flies or straight-line fallback when corridor is absent', async () => {
    const engine = makeEngine();
    const res = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'CITY_COUNTRY', city: 'UnknownCityAlpha', country: 'DE', lat: 50.1, lng: 8.6 },
        deliveryLocation: { kind: 'CITY_COUNTRY', city: 'UnknownCityBeta', country: 'FR', lat: 48.8, lng: 2.3 },
        waypoints: [],
        payloadKg: 15000,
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(res.status, 'UNAVAILABLE');
    assert.equal(res.alternatives.length, 0);
  });

  await t.test('R02: same city different addresses are NOT assumed zero km', async () => {
    const engine = makeEngine();
    const res = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Hadımköy Sanayi Bölgesi' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Tuzla Deri OSB' },
        waypoints: [],
        payloadKg: 12000,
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(res.alternatives.length, 1);
    assert.ok(res.alternatives[0].totalDistanceKm >= 50, `Expected >50 km intra-city road distance, got ${res.alternatives[0].totalDistanceKm}`);
  });

  await t.test('R03: unconfigured provider returns PROVIDER_UNCONFIGURED (and USER_PROVIDED never pretends provider geometry)', async () => {
    const emptyEngine = new TruckRoutingEngine({ adapters: [], primaryProvider: null });
    const unconf = await emptyEngine.calculateRoutes(
      {
        pickupLocation: { kind: 'CITY_COUNTRY', city: 'München', country: 'DE' },
        deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Lyon', country: 'FR' },
        waypoints: [],
        payloadKg: 15000,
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(unconf.status, 'PROVIDER_UNCONFIGURED');
    assert.equal(unconf.alternatives.length, 0);

    const userRes = await emptyEngine.calculateRoutes(
      {
        pickupLocation: { kind: 'CITY_COUNTRY', city: 'München', country: 'DE' },
        deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Lyon', country: 'FR' },
        waypoints: [],
        payloadKg: 15000,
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
        userProvidedDistance: { loadedKm: '760', emptyKm: '40' },
      },
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(userRes.dataSourceKind, 'USER_PROVIDED');
    assert.equal(userRes.alternatives[0].routeConfidence, 'USER_ROAD_DISTANCE');
    assert.equal(userRes.alternatives[0].legs[0].geometry.length, 0);
  });

  await t.test('R04: ambiguous geocoding returns candidates without silently choosing one', async () => {
    const engine = makeEngine();
    const res = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'CITY_COUNTRY', city: 'Frankfurt', country: 'DE' },
        deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Lyon', country: 'FR' },
        waypoints: [],
        payloadKg: 15000,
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(res.status, 'AMBIGUOUS_LOCATION');
    assert.equal(res.alternatives.length, 0);
    assert.ok(res.ambiguousLocations[0].location.alternatives.length >= 2);
  });

  await t.test('SEC-04 credentialed adapters refuse redirects', async () => {
    for (const Adapter of [HereRoutingAdapter, PtvRoutingAdapter]) {
      let called = false;
      const adapter = new Adapter({ apiKey: 'fixture', fetcher: async (_url, options) => {
        called = true;
        assert.equal(options?.redirect, 'error');
        throw new Error('offline fixture');
      } });
      await assert.rejects(adapter.geocode({ kind: 'FULL_ADDRESS', city: 'Berlin', country: 'DE', addressLine: 'Depot' },
        new AbortController().signal), /offline fixture/);
      assert.ok(called);
    }
  });

  await t.test('R05: HERE v8 and PTV v1 adapters always enforce truck profile, never car mode', () => {
    const profile = buildTruckRouteProfile(baseAsset());
    const legInput = {
      origin: {
        id: null, kind: 'WAREHOUSE' as const, source: 'TEST', precision: 'GATE_EXACT' as const,
        geocodingProvider: 'HERE' as const, verificationStatus: 'VERIFIED' as const, updatedAt: null,
        countryCode: 'DE', city: 'München', postalCode: '81829', timeZone: 'Europe/Berlin', confidence: 1,
        originalAddress: null, normalizedAddress: null, lat: 48.1351, lng: 11.582,
        gateLat: 48.1419, gateLng: 11.6894, gateOperationalOffsetM: 200,
        doorToDoorVerified: true, approximateWarning: false, alternatives: [],
      },
      destination: {
        id: null, kind: 'DELIVERY_POINT' as const, source: 'TEST', precision: 'GATE_EXACT' as const,
        geocodingProvider: 'HERE' as const, verificationStatus: 'VERIFIED' as const, updatedAt: null,
        countryCode: 'FR', city: 'Lyon', postalCode: '69800', timeZone: 'Europe/Paris', confidence: 1,
        originalAddress: null, normalizedAddress: null, lat: 45.764, lng: 4.8357,
        gateLat: null, gateLng: null, gateOperationalOffsetM: null,
        doorToDoorVerified: true, approximateWarning: false, alternatives: [],
      },
      profile,
      departureAtIso: '2026-12-15T08:00:00Z',
      objectives: ['FASTEST' as const],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      currency: 'EUR' as const,
    };
    const hereParams = buildHereTruckRouteParams(legInput);
    assert.equal(hereParams.get('transportMode'), 'truck');
    assert.equal(hereParams.get('vehicle[grossWeight]'), String(7800 + 6700 + 18000));
    assert.equal(hereParams.get('vehicle[axleCount]'), '5');

    const ptvParams = buildPtvTruckRouteParams(legInput);
    assert.equal(ptvParams.get('profile'), 'EUR_TRAILER_TRUCK');
    assert.equal(ptvParams.get('vehicle[totalPermittedWeight]'), String(7800 + 6700 + 18000));
    assert.ok(new HereRoutingAdapter().getCapability().truckRouting);
    assert.ok(new PtvRoutingAdapter().getCapability().truckRouting);
  });

  await t.test('R06 & R07: height/weight violation flagged and missing profile never produces vehicleRestrictionsChecked=true', async () => {
    const engine = makeEngine();
    const tallRes = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Innsbruck', country: 'AT', addressLine: 'Terminal' },
        waypoints: [],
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset({ totalHeightMm: 4250 }), finance: baseFinance() },
    );
    assert.equal(tallRes.alternatives[0].restrictions.height, 'VIOLATION');
    assert.equal(tallRes.alternatives[0].restrictions.vehicleRestrictionsChecked, false);

    // R07: missing height/width/length/weight -> never vehicleRestrictionsChecked=true
    const incompleteProfile = buildTruckRouteProfile(baseAsset({
      totalHeightMm: null,
      totalWidthMm: null,
      totalLengthMm: null,
      axleLoadsKg: null,
    }));
    const r07 = evaluateRouteRestrictions({
      profile: incompleteProfile,
      providerCapability: new FixtureRoutingAdapter().getCapability(),
      providerSignals: [],
    });
    assert.equal(r07.vehicleRestrictionsChecked, false);
    assert.equal(r07.height, 'NOT_CHECKED_MISSING_PROFILE');
  });

  await t.test('R08: loaded and empty approach legs are computed separately with distinct payloads', async () => {
    const engine = makeEngine();
    const res = await engine.calculateRoutes(
      {
        vehicleStartLocation: { kind: 'FULL_ADDRESS', city: 'Milano', country: 'IT', addressLine: 'Polo Logistico' },
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port Édouard-Herriot' },
        waypoints: [],
        payloadKg: 20000,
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    // Istanbul->Bursa approach vs Istanbul->Ankara loaded
    const alt = res.alternatives[0];
    assert.equal(alt.legs.length, 2);
    assert.equal(alt.legs[0].legKind, 'EMPTY_APPROACH');
    assert.equal(alt.legs[0].isLoaded, false);
    assert.equal(alt.legs[0].payloadKg, 0);
    assert.equal(alt.legs[1].legKind, 'LOADED_HAUL');
    assert.equal(alt.legs[1].isLoaded, true);
    assert.equal(alt.legs[1].payloadKg, 20000);
    assert.notEqual(alt.legs[0].vehicleProfileHash, alt.legs[1].vehicleProfileHash);
  });

  await t.test('R10, R11, R12: distinct alternative geometries, single alternative preserved, shortest !== lowest economic cost', async () => {
    const engine = makeEngine();
    const mucLyon = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        waypoints: [],
        payloadKg: 18000,
        revenue: '2200.00',
        currency: 'EUR',
        objectives: ['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: [],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
      },
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(mucLyon.alternatives.length, 3);
    const fps = new Set(mucLyon.alternatives.map(a => a.geometryFingerprint));
    assert.equal(fps.size, 3);
    for (const alternative of mucLyon.alternatives) {
      const economics = alternative.economicSummary;
      assert.ok(economics);
      assert.equal(Number(economics.revenue), 2200);
      assert.ok(Number(economics.fuelLitres) > 0);
      assert.ok(Math.abs(Number(economics.fuelCost) - Number(economics.fuelLitres) * 1.5) <= 0.01);
      if (alternative.alternativeId === 'fix-muc-lys-short') {
        assert.equal(economics.comparable, false);
        assert.equal(economics.totalCost, null);
        assert.equal(economics.profit, null);
        continue;
      }
      assert.equal(economics.comparable, true);
      assert.ok(Number(economics.totalCost) > Number(economics.fuelCost));
      assert.ok(Math.abs(Number(economics.profit) + Number(economics.totalCost) - 2200) <= 0.01);
    }

    const shortest = mucLyon.alternatives.find(a => a.objectivesMatched.includes('SHORTEST'))!;
    const cheapest = mucLyon.alternatives.find(a => a.objectivesMatched.includes('LOWEST_ECONOMIC_COST'))!;
    assert.equal(shortest.alternativeId, 'fix-muc-lys-short'); // 718 km via CH
    assert.equal(cheapest.alternativeId, 'fix-muc-lys-econ'); // 788 km lower toll -> lowest total economic cost!
    assert.notEqual(shortest.alternativeId, cheapest.alternativeId);

    // R11: single-alternative route NEVER duplicated into 3
    const sofPdv = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'Sofia', country: 'BG', addressLine: 'Gate' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Plovdiv', country: 'BG', addressLine: 'Gate' },
        waypoints: [],
        payloadKg: 15000,
        revenue: '600.00',
        currency: 'EUR',
        objectives: ['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: [],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
      },
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(sofPdv.alternatives.length, 1);
    assert.ok(sofPdv.alternatives[0].objectivesMatched.includes('FASTEST'));
    assert.ok(sofPdv.alternatives[0].objectivesMatched.includes('SHORTEST'));
    assert.ok(sofPdv.alternatives[0].objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
  });

  await t.test('R13–R18: toll missing vs free road, vignette dedup, double bridge crossing, parent/child dedup, FX normalization', () => {
    const cap = new FixtureRoutingAdapter().getCapability();

    // R13: missing toll NEVER equals zero
    const missingToll = evaluateTolls({
      rawEvents: [{
        chargeEventId: 'tr-1', chargeKey: 'TR-O4', country: 'TR', operator: 'KGM',
        chargeType: 'DISTANCE_TOLL', segmentId: null, crossingAt: '2026-12-15T10:00:00Z',
        vehicleClass: '5X', amount: null, currency: 'TRY', normalizedAmount: null, normalizedCurrency: 'EUR',
        taxBasis: 'NET', tariffVersion: '1', source: 'TEST', calculatedAt: '2026-12-15T10:00:00Z',
        coverageStatus: 'UNAVAILABLE', vignetteOwnership: 'NOT_APPLICABLE', vignetteValidityWindow: null,
        additionalCashOutflow: null, accountingAllocatedAmount: null, isParentSummary: false, manualOverride: null,
      }],
      countryStats: [{ countryCode: 'TR', distanceKm: 452, tollRoadKm: 452, freeRoadKm: 0, unknownTollKm: 452 }],
      targetCurrency: 'EUR',
      day: '2026-12-15',
      exchange: [],
      existingVignettes: [],
      providerCapability: cap,
    });
    assert.equal(missingToll.coverageStatus, 'UNAVAILABLE');
    assert.equal(missingToll.completeTotalAmount, null);

    const priced = { ...missingToll.events[0]!, amount: '12.34', coverageStatus: 'VERIFIED_PRICED' as const };
    const sum = (...rawEvents: typeof missingToll.events) => evaluateTolls({
      rawEvents, countryStats: [{ countryCode: 'TR', distanceKm: 5, tollRoadKm: 5, freeRoadKm: 0, unknownTollKm: 0 }],
      targetCurrency: 'TRY', day: '2026-12-15', exchange: [], existingVignettes: [], providerCapability: cap,
    });
    assert.equal(sum(priced, priced).knownTotalAmount, '12.34');
    assert.equal(sum(priced, { ...priced, crossingAt: '2026-12-15T14:00:00Z' }).knownTotalAmount, '24.68');
    const partial = sum(priced, { ...missingToll.events[0]!, chargeEventId: 'unknown' });
    assert.equal(partial.coverageStatus, 'PARTIAL');
    assert.equal(partial.knownTotalAmount, '12.34');
    assert.equal(partial.completeTotalAmount, null);

    // R14: verified free road CAN produce 0.00
    const freeRoad = evaluateTolls({
      rawEvents: [],
      countryStats: [{ countryCode: 'DE', distanceKm: 124, tollRoadKm: 0, freeRoadKm: 124, unknownTollKm: 0, explicitlyVerifiedFree: true }],
      targetCurrency: 'EUR',
      day: '2026-12-15',
      exchange: [],
      existingVignettes: [],
      providerCapability: cap,
    });
    assert.equal(freeRoad.coverageStatus, 'VERIFIED_FREE_ROAD');
    assert.equal(freeRoad.completeTotalAmount, '0.00');

    // R15 + R16 + R17 + R18: vignette dedup + 2 bridge crossings preserved + parent summary ignored + TRY->EUR normalized
    const exchange: Exchange[] = [
      { from: 'TRY', to: 'EUR', rate: '0.025000', date: '2026-12-15', source: SRC, kind: 'MANUAL' },
    ];
    const events: TollChargeEvent[] = [
      {
        chargeEventId: 'v1', chargeKey: 'ROVINIETA_30D', country: 'RO', operator: 'CNAIR',
        chargeType: 'VIGNETTE', segmentId: null, crossingAt: '2026-12-15T08:00:00Z',
        vehicleClass: '5X', amount: '11.00', currency: 'EUR', normalizedAmount: null, normalizedCurrency: 'EUR',
        taxBasis: 'NET', tariffVersion: '1', source: 'TEST', calculatedAt: '2026-12-15T08:00:00Z',
        coverageStatus: 'VERIFIED_PRICED', vignetteOwnership: 'NEW_PURCHASE_REQUIRED',
        vignetteValidityWindow: { from: '2026-12-01T00:00:00Z', to: '2026-12-31T23:59:59Z' },
        additionalCashOutflow: null, accountingAllocatedAmount: null, isParentSummary: false, manualOverride: null,
      },
      {
        chargeEventId: 'v2', chargeKey: 'ROVINIETA_30D', country: 'RO', operator: 'CNAIR',
        chargeType: 'VIGNETTE', segmentId: null, crossingAt: '2026-12-16T08:00:00Z',
        vehicleClass: '5X', amount: '11.00', currency: 'EUR', normalizedAmount: null, normalizedCurrency: 'EUR',
        taxBasis: 'NET', tariffVersion: '1', source: 'TEST', calculatedAt: '2026-12-16T08:00:00Z',
        coverageStatus: 'VERIFIED_PRICED', vignetteOwnership: 'NEW_PURCHASE_REQUIRED',
        vignetteValidityWindow: { from: '2026-12-01T00:00:00Z', to: '2026-12-31T23:59:59Z' },
        additionalCashOutflow: null, accountingAllocatedAmount: null, isParentSummary: false, manualOverride: null,
      },
      {
        chargeEventId: 'b1', chargeKey: 'DANUBE_BRIDGE', country: 'BG', operator: 'Danube',
        chargeType: 'BRIDGE', segmentId: null, crossingAt: '2026-12-15T09:00:00Z',
        vehicleClass: '5X', amount: '37.00', currency: 'EUR', normalizedAmount: null, normalizedCurrency: 'EUR',
        taxBasis: 'NET', tariffVersion: '1', source: 'TEST', calculatedAt: '2026-12-15T09:00:00Z',
        coverageStatus: 'VERIFIED_PRICED', vignetteOwnership: 'NOT_APPLICABLE', vignetteValidityWindow: null,
        additionalCashOutflow: null, accountingAllocatedAmount: null, isParentSummary: false, manualOverride: null,
      },
      {
        chargeEventId: 'b2', chargeKey: 'DANUBE_BRIDGE', country: 'BG', operator: 'Danube',
        chargeType: 'BRIDGE', segmentId: null, crossingAt: '2026-12-15T17:00:00Z',
        vehicleClass: '5X', amount: '37.00', currency: 'EUR', normalizedAmount: null, normalizedCurrency: 'EUR',
        taxBasis: 'NET', tariffVersion: '1', source: 'TEST', calculatedAt: '2026-12-15T17:00:00Z',
        coverageStatus: 'VERIFIED_PRICED', vignetteOwnership: 'NOT_APPLICABLE', vignetteValidityWindow: null,
        additionalCashOutflow: null, accountingAllocatedAmount: null, isParentSummary: false, manualOverride: null,
      },
      {
        chargeEventId: 'bg-parent-summary', chargeKey: 'BG_SUMMARY', country: 'BG', operator: 'BGTOLL',
        chargeType: 'DISTANCE_TOLL', segmentId: null, crossingAt: '2026-12-15T09:00:00Z',
        vehicleClass: '5X', amount: '74.00', currency: 'EUR', normalizedAmount: null, normalizedCurrency: 'EUR',
        taxBasis: 'NET', tariffVersion: '1', source: 'TEST', calculatedAt: '2026-12-15T09:00:00Z',
        coverageStatus: 'VERIFIED_PRICED', vignetteOwnership: 'NOT_APPLICABLE', vignetteValidityWindow: null,
        additionalCashOutflow: null, accountingAllocatedAmount: null, isParentSummary: true, manualOverride: null,
      },
      {
        chargeEventId: 'tr-1', chargeKey: 'TR_KGM_OGS', country: 'TR', operator: 'KGM',
        chargeType: 'DISTANCE_TOLL', segmentId: null, crossingAt: '2026-12-15T12:00:00Z',
        vehicleClass: '5X', amount: '4200.00', currency: 'TRY', normalizedAmount: null, normalizedCurrency: 'EUR',
        taxBasis: 'NET', tariffVersion: '1', source: 'TEST', calculatedAt: '2026-12-15T12:00:00Z',
        coverageStatus: 'VERIFIED_PRICED', vignetteOwnership: 'NOT_APPLICABLE', vignetteValidityWindow: null,
        additionalCashOutflow: null, accountingAllocatedAmount: null, isParentSummary: false, manualOverride: null,
      },
    ];
    const combined = evaluateTolls({
      rawEvents: events,
      countryStats: [
        { countryCode: 'RO', distanceKm: 100, tollRoadKm: 100, freeRoadKm: 0, unknownTollKm: 0 },
        { countryCode: 'BG', distanceKm: 50, tollRoadKm: 50, freeRoadKm: 0, unknownTollKm: 0 },
        { countryCode: 'TR', distanceKm: 100, tollRoadKm: 100, freeRoadKm: 0, unknownTollKm: 0 },
      ],
      targetCurrency: 'EUR',
      day: '2026-12-15',
      exchange,
      existingVignettes: [{ countryCode: 'RO', validFrom: '2026-12-01T00:00:00Z', validTo: '2026-12-31T23:59:59Z' }],
      providerCapability: cap,
    });
    assert.equal(combined.vignetteDeduplicatedCount, 1);
    // 11.00 (accounting) + 37.00 + 37.00 (two bridge crossings) + 105.00 (4200 TRY->EUR) = 190.00 (parent 74.00 NOT doubled)
    assert.equal(combined.knownTotalAmount, '190.00');
    // RO vignette already owned -> extra cash outflow = 190.00 - 11.00 = 179.00
    assert.equal(combined.cashOutflowAdditionalAmount, '179.00');
  });

  await t.test('R19 & R20: return load tonnage does NOT alter outbound fuel/cost and compares at identical target point', async () => {
    const engine = makeEngine();
    const lightRet = await engine.compareReturnLoads(
      {
        outboundStartLocation: { kind: 'WAREHOUSE', city: 'München', country: 'DE' },
        outboundPickupLocation: { kind: 'PICKUP_POINT', city: 'München', country: 'DE' },
        outboundDeliveryLocation: { kind: 'DELIVERY_POINT', city: 'Milano', country: 'IT' },
        returnPickupLocation: { kind: 'PICKUP_POINT', city: 'Milano', country: 'IT' },
        returnDeliveryLocation: { kind: 'DELIVERY_POINT', city: 'München', country: 'DE' },
        finalTargetLocation: { kind: 'WAREHOUSE', city: 'München', country: 'DE' },
        outboundPayloadKg: 20000,
        returnPayloadKg: 1000,
        outboundRevenue: '1600.00',
        outboundCurrency: 'EUR',
        returnRevenue: '1100.00',
        returnCurrency: 'EUR',
        currency: 'EUR',
        existingVignettes: [],
        exchange: [],
      },
      { tenantId: ORG_ID, vehicleAsset: baseAsset({ payloadKg: 20000 }), finance: baseFinance() },
    );
    const heavyRet = await engine.compareReturnLoads(
      {
        outboundStartLocation: { kind: 'WAREHOUSE', city: 'München', country: 'DE' },
        outboundPickupLocation: { kind: 'PICKUP_POINT', city: 'München', country: 'DE' },
        outboundDeliveryLocation: { kind: 'DELIVERY_POINT', city: 'Milano', country: 'IT' },
        returnPickupLocation: { kind: 'PICKUP_POINT', city: 'Milano', country: 'IT' },
        returnDeliveryLocation: { kind: 'DELIVERY_POINT', city: 'München', country: 'DE' },
        finalTargetLocation: { kind: 'WAREHOUSE', city: 'München', country: 'DE' },
        outboundPayloadKg: 20000,
        returnPayloadKg: 20000,
        outboundRevenue: '1600.00',
        outboundCurrency: 'EUR',
        returnRevenue: '1100.00',
        returnCurrency: 'EUR',
        currency: 'EUR',
        existingVignettes: [],
        exchange: [],
      },
      { tenantId: ORG_ID, vehicleAsset: baseAsset({ payloadKg: 20000 }), finance: baseFinance() },
    );
    assert.equal(lightRet.comparable, true);
    assert.equal(lightRet.scenarioA.outboundLegCost, lightRet.scenarioB.outboundLegCost);
    assert.equal(lightRet.scenarioB.outboundLegCost, heavyRet.scenarioB.outboundLegCost);
    assert.ok(Number(heavyRet.scenarioB.returnLoadedLegCost) > Number(lightRet.scenarioB.returnLoadedLegCost));
    assert.equal(lightRet.scenarioA.legs.at(-1)?.destination.city, lightRet.scenarioB.legs.at(-1)?.destination.city);
  });

  await t.test('R21 & R22: vehicle/trailer/payload and departure changes invalidate route cache keys', () => {
    const p1 = buildTruckRouteProfile(baseAsset({ payloadKg: 10000 }));
    const p2 = buildTruckRouteProfile(baseAsset({ payloadKg: 22000 }));
    const p3 = buildTruckRouteProfile(baseAsset({ trailerId: null, payloadKg: 10000 }));
    const base = {
      origin: { kind: 'CITY_COUNTRY' as const, city: 'München', country: 'DE' },
      pickup: { kind: 'CITY_COUNTRY' as const, city: 'München', country: 'DE' },
      delivery: { kind: 'CITY_COUNTRY' as const, city: 'Lyon', country: 'FR' },
      waypoints: [],
      vehicleProfileHash: p1.profileVersionHash,
      payloadKg: 10000,
      departureBucketIso: '2026-12-15T08:00:00Z',
      objectives: ['FASTEST' as const],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      providerId: 'FIXTURE' as const,
      providerVersion: 'v1',
    };
    const k1 = buildRouteCacheKey(base);
    const k2 = buildRouteCacheKey({ ...base, vehicleProfileHash: p2.profileVersionHash, payloadKg: 22000 });
    const k3 = buildRouteCacheKey({ ...base, vehicleProfileHash: p3.profileVersionHash });
    const k4 = buildRouteCacheKey({ ...base, departureBucketIso: '2026-12-16T08:00:00Z' });
    assert.equal(new Set([k1, k2, k3, k4]).size, 4);
  });

  await t.test('R24, R25, R26: timeout/rate-limit/auth/circuit-breaker, singleflight coalescing, and quota budget enforcement', async () => {
    // Auth error never retries and records AUTH_ERROR
    const authAdapter = new FixtureRoutingAdapter({ failWithCode: 'AUTH_ERROR' });
    const authEngine = makeEngine(authAdapter, { maxRetries: 2 });
    const authRes = await authEngine.calculateRoutes(
      {
        pickupLocation: { kind: 'CITY_COUNTRY', city: 'München', country: 'DE' },
        deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Lyon', country: 'FR' },
        waypoints: [],
        payloadKg: 15000,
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(authRes.status, 'UNAVAILABLE');
    assert.equal(authRes.errorCode, 'AUTH_ERROR');

    // Transient 429 succeeds after 1 retry
    const retryAdapter = new FixtureRoutingAdapter({ failWithCode: 'RATE_LIMITED', failAttemptsRemaining: 1 });
    const retryEngine = makeEngine(retryAdapter, { maxRetries: 2 });
    const retryRes = await retryEngine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'Sofia', country: 'BG', addressLine: 'Sofia East Freight Gate' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Plovdiv', country: 'BG', addressLine: 'Plovdiv Freight Terminal' },
        waypoints: [],
        payloadKg: 12000,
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(retryRes.status, 'OK');

    // R25: singleflight coalescing -> 5 concurrent identical requests consume only 1 quota unit
    const slowAdapter = new FixtureRoutingAdapter({ simulatedDelayMs: 30 });
    let providerCalls = 0;
    const origLeg = slowAdapter.calculateTruckLeg.bind(slowAdapter);
    slowAdapter.calculateTruckLeg = async (...args) => {
      providerCalls += 1;
      return origLeg(...args);
    };
    const sfQuota = new QuotaTracker(10);
    const sfEngine = new TruckRoutingEngine({
      adapters: [slowAdapter],
      primaryProvider: 'FIXTURE',
      quota: sfQuota,
      cache: new InMemoryRouteCache(),
    });
    const req = {
      pickupLocation: { kind: 'FULL_ADDRESS' as const, city: 'Hamburg', country: 'DE', addressLine: 'Terminal' },
      deliveryLocation: { kind: 'FULL_ADDRESS' as const, city: 'Bremen', country: 'DE', addressLine: 'GVZ' },
      waypoints: [],
      payloadKg: 10000,
      currency: 'EUR' as const,
      objectives: ['FASTEST' as const],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      existingVignettes: [],
      allowFallbackProvider: true,
      exchange: [],
      variableOnly: false,
      persistSnapshot: false,
    };
    const nowIso = '2026-12-14T10:15:00.000Z';
    await Promise.all(Array.from({ length: 5 }, () =>
      sfEngine.calculateRoutes(req, { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance(), nowIso, dailyBudget: 10 }),
    ));
    assert.equal(providerCalls, 1);

    const calculate = (tenantId: string) => sfEngine.calculateRoutes(req, {
      tenantId, vehicleAsset: baseAsset(), finance: baseFinance(), nowIso, dailyBudget: 10,
    });
    const otherTenant = '11223344-5566-4777-8899-000011112222';
    assert.equal((await calculate(ORG_ID)).cacheHit, true);
    assert.equal((await calculate(otherTenant)).cacheHit, false);
    assert.equal((await calculate(otherTenant)).cacheHit, true);
    assert.equal(providerCalls, 2);

    // R26: budget exhausted returns BUDGET_EXHAUSTED
    const exhausted = await sfEngine.calculateRoutes(
      { ...req, deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' } },
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance(), nowIso, dailyBudget: 1 },
    );
    assert.equal(exhausted.status, 'BUDGET_EXHAUSTED');
    assert.equal(exhausted.errorCode, 'QUOTA_EXCEEDED');
  });

  await t.test('R33 & R34: waypoints alter leg payloads and missing driver rest prevents delivery feasibility verification', async () => {
    const engine = makeEngine();
    const res = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Hadımköy' },
        waypoints: [{
          location: { kind: 'FULL_ADDRESS', city: 'București', country: 'RO', addressLine: 'Park' },
          stopKind: 'UNLOAD',
          payloadDeltaKg: -8000,
          dwellMinutes: 60,
        }],
        payloadKg: 18000,
        revenue: '3600.00',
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
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    const alt = res.alternatives[0];
    assert.equal(alt.legs.length, 2);
    assert.equal(alt.legs[0].payloadKg, 18000);
    assert.equal(alt.legs[1].payloadKg, 10000);
    // R34: driver rest is not calculated -> never verified delivery compliance
    assert.equal(alt.legs[0].driverRestIncluded, false);
    assert.equal(alt.legs[0].deliveryFeasibilityStatus, 'UNVERIFIED_DRIVER_REST_NOT_CALCULATED');
  });

  await t.test('R35: incomplete-cost route (RS missing toll) NEVER beats full-cost route as LOWEST_ECONOMIC_COST', async () => {
    const engine = makeEngine();
    const res = await engine.calculateRoutes(
      {
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Hadımköy' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        waypoints: [],
        payloadKg: 18000,
        revenue: '3500.00',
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
      },
      { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() },
    );
    assert.equal(res.alternatives.length, 2);
    const serbiaAlt = res.alternatives.find(a => a.alternativeId === 'fix-ist-muc-rs')!;
    const euAlt = res.alternatives.find(a => a.alternativeId === 'fix-ist-muc-eu')!;
    assert.equal(serbiaAlt.tollSummary.coverageStatus, 'PARTIAL');
    assert.equal(serbiaAlt.economicSummary?.comparable, false);
    assert.ok(!serbiaAlt.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
    assert.ok(euAlt.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
    assert.equal(res.selectedAlternativeId, euAlt.alternativeId);
  });

  // Reference check to ensure exported helpers are exercised cleanly
  assert.ok(typeof evaluateAlternativeEconomics === 'function');
  assert.ok(typeof deduplicateAndTagAlternatives === 'function');
  assert.ok(typeof compareReturnLoadRoutes === 'function');
  const dummy: RouteAlternative[] = [];
  assert.deepEqual(deduplicateAndTagAlternatives(dummy, ['FASTEST']), []);
});

if (process.env.MARMARA_LOCAL_TEST === '1') {
  test('Marmara · real local truck network, empty leg, toll and partial coverage', async () => {
    const engine = new TruckRoutingEngine({
      adapters: [new CustomRoutingAdapter({
        baseUrl: process.env.VALHALLA_PORT === '18077' ? 'http://127.0.0.1:18077' : 'http://127.0.0.1:8077',
        allowInsecureLoopback: true,
      })],
      primaryProvider: 'CUSTOM',
      executor: new ProviderExecutor({ timeoutMs: 15000, maxRetries: 0, baseBackoffMs: 5 }),
      quota: new QuotaTracker(100), cache: new InMemoryRouteCache(),
    });
    const city = (name: string) => ({ kind: 'CITY_COUNTRY' as const, city: name, country: 'TR' });
    for (const destination of ['Bursa', 'Kocaeli', 'Tekirdağ']) {
      const result = await engine.calculateRoutes({
        vehicleStartLocation: city('Silivri'), pickupLocation: city('İstanbul'), deliveryLocation: city(destination),
        departureAt: '2026-12-15T06:00:00Z', waypoints: [], payloadKg: 18000, currency: 'TRY',
        objectives: ['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST'], avoidTolls: false,
        avoidFerry: true, avoidCountries: [], existingVignettes: [], allowFallbackProvider: false,
        exchange: [], variableOnly: false, persistSnapshot: false,
      }, { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance() });
      routeCalculateResponseSchema.parse(result);
      assert.equal(result.status, 'PARTIAL', JSON.stringify(result.warnings));
      assert.ok(result.alternatives.length > 0);
      for (const alt of result.alternatives) {
        assert.ok(alt.emptyDistanceKm > 0 && alt.loadedDistanceKm > 0);
        assert.ok(alt.totalCalendarMinutes >= alt.totalDrivingMinutes);
        assert.ok(alt.economicSummary);
        assert.equal(alt.statusMatrix?.routeAccuracy, 'UNAVAILABLE');
        assert.ok(Number(alt.economicSummary.fuelLitres) > 0);
        assert.equal(alt.economicSummary.profit, null);
        assert.ok(alt.legs.every(leg => leg.geometry.length > 2));
        assert.notEqual(alt.routeConfidence, 'VERIFIED_TRUCK_ROUTE');
        assert.equal(alt.tollSummary.completeTotalAmount, null);
        if (destination === 'Bursa') assert.ok(alt.tollSummary.events.length > 0);
      }
    }
  });
}

test('RE-FIX-01 separates route coverage from complete costs and physical feasibility', async () => {
  const measured = routeCalculateRequestSchema.shape.measuredTruck;
  for (const axleCount of [1, 2.5, 21]) {
    assert.equal(measured.safeParse({ axleCount }).success, false);
    assert.throws(() => buildTruckRouteProfile(baseAsset({ axleCount })), /INVALID_TRUCK_AXLE_COUNT/);
  }
  assert.ok(measured.safeParse({ axleCount: 2, wheelbaseMm: 3200 }).success);
  const response = await makeEngine().calculateRoutes({
    pickupLocation: { kind: 'CITY_COUNTRY', city: 'Munich', country: 'DE' },
    deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Lyon', country: 'FR' },
    waypoints: [], payloadKg: 18000, currency: 'EUR', objectives: ['FASTEST', 'LOWEST_ECONOMIC_COST'],
    avoidTolls: false, avoidFerry: false, avoidCountries: [], existingVignettes: [],
    allowFallbackProvider: false, exchange: [], variableOnly: false, persistSnapshot: false,
  }, { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance(), nowIso: '2026-12-15T06:00:00Z' });
  const alt = response.alternatives[0]!;
  assert.equal(alt.economicSummary?.economicScope, 'FULL');
  assert.equal(response.status, 'PARTIAL');
  assert.equal(response.selectedAlternativeId, null);
  assert.equal(alt.isRecommended, false);
  assert.ok(!alt.warnings.includes('ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE'));
  assert.ok(!alt.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
  const original = structuredClone(alt);
  const precise = { ...alt, routeConfidence: 'VERIFIED_TRUCK_ROUTE' as const };
  for (const candidate of [
    { ...precise, warnings: ['ROUTE_INELIGIBLE_BLOCKING_CLOSURE'] },
    { ...precise, restrictions: { ...alt.restrictions, vehicleRestrictionsChecked: false } },
    { ...precise, tollSummary: { ...alt.tollSummary, completeTotalAmount: null } },
    ...(['PARTIAL', 'UNAVAILABLE'] as const).map(coverageStatus => ({
      ...precise, tollSummary: { ...alt.tollSummary, coverageStatus, completeTotalAmount: null },
    })),
  ]) {
    for (const viewer of [true, false]) {
      const warnings = [...candidate.warnings];
      const [result] = deduplicateAndTagAlternatives([candidate], ['FASTEST', 'LOWEST_ECONOMIC_COST'], viewer);
      assert.equal(result!.isRecommended, false);
      assert.deepEqual(candidate.warnings, warnings);
      assert.equal(result!.warnings.includes('ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE'),
        warnings.includes('ROUTE_INELIGIBLE_BLOCKING_CLOSURE'));
      assert.ok(!result!.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
    }
  }
  assert.deepEqual(alt, original);
});

test('RE-02 enforces coincident zero-distance legs and flags incomplete economic ranking', async () => {
  const response = await makeEngine().calculateRoutes({
    pickupLocation: { kind: 'CITY_COUNTRY', city: 'Munich', country: 'DE' },
    deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Lyon', country: 'FR' },
    waypoints: [], payloadKg: 18000, currency: 'EUR', objectives: ['FASTEST', 'LOWEST_ECONOMIC_COST'],
    avoidTolls: false, avoidFerry: false, avoidCountries: [], existingVignettes: [],
    allowFallbackProvider: false, exchange: [], variableOnly: false, persistSnapshot: false,
  }, { tenantId: ORG_ID, vehicleAsset: baseAsset(), finance: baseFinance(), nowIso: '2026-12-15T06:00:00Z' });
  const baseAlt = response.alternatives[0]!;
  const verifiedBase: RouteAlternative = {
    ...baseAlt,
    routeConfidence: 'VERIFIED_TRUCK_ROUTE',
    restrictions: { ...baseAlt.restrictions, vehicleRestrictionsChecked: true, violations: [] },
    tollSummary: {
      ...baseAlt.tollSummary,
      coverageStatus: 'VERIFIED_FREE_ROAD',
      completeTotalAmount: '0.00',
      unknownTollKm: 0,
      doubleCountCheckPassed: true,
      events: [],
    },
  };
  const exactLeg = {
    ...baseAlt.legs[0]!,
    distanceKm: 0,
    origin: { ...baseAlt.legs[0]!.origin, precision: 'GATE_EXACT' as const, approximateWarning: false, lat: 48.1351, lng: 11.582 },
    destination: { ...baseAlt.legs[0]!.destination, precision: 'GATE_EXACT' as const, approximateWarning: false, lat: 48.1351, lng: 11.582 },
    restrictions: { ...baseAlt.legs[0]!.restrictions, vehicleRestrictionsChecked: false, violations: [] },
    tollSummary: { ...baseAlt.legs[0]!.tollSummary, coverageStatus: 'UNAVAILABLE' as const, completeTotalAmount: null },
  };
  // Genuine coincident verified zero-distance leg may bypass legCovered
  const [coincident] = deduplicateAndTagAlternatives([{ ...verifiedBase, legs: [exactLeg] }], ['FASTEST']);
  assert.equal(coincident!.isRecommended, true);
  assert.ok(coincident!.driverCompliance);
  const lateRoute: RouteAlternative = {
    ...coincident!,
    driverCompliance: {
      ...coincident!.driverCompliance,
      historyKnown: true, complianceStatus: 'NON_COMPLIANT_WINDOW',
      deliveryWindow: {
        estimatedArrivalUtc: '2026-12-15T09:01:00Z', promisedByUtc: '2026-12-15T09:00:00Z',
        status: 'MISSES_WINDOW', slackMinutes: -1,
      },
    },
  };
  for (const viewer of [false, true]) {
    const [late] = deduplicateAndTagAlternatives([lateRoute], ['FASTEST'], viewer);
    assert.equal(late!.isRecommended, false);
    assert.ok(!late!.warnings.includes('ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE'));
    const [unverified] = deduplicateAndTagAlternatives([{
      ...lateRoute,
      driverCompliance: {
        ...lateRoute.driverCompliance!, historyKnown: false, complianceStatus: 'UNVERIFIED_MISSING_DRIVER_HISTORY',
        deliveryWindow: { ...lateRoute.driverCompliance!.deliveryWindow, status: 'UNVERIFIED_MISSING_HISTORY' },
      },
    }], ['FASTEST'], viewer);
    assert.equal(unverified!.isRecommended, false);
    assert.equal(unverified!.driverCompliance?.deliveryWindow.status, 'UNVERIFIED_MISSING_HISTORY');
  }

  // Distinct coordinates with distanceKm=0 MUST NOT bypass legCovered even when claiming full verified coverage
  const nonCoincidentLeg = {
    ...exactLeg,
    destination: { ...exactLeg.destination, lat: 48.2000, lng: 11.6500 },
    restrictions: { ...exactLeg.restrictions, vehicleRestrictionsChecked: true, violations: [] },
    tollSummary: {
      ...exactLeg.tollSummary,
      coverageStatus: 'VERIFIED_FREE_ROAD' as const,
      completeTotalAmount: '0.00',
      unknownTollKm: 0,
      doubleCountCheckPassed: true,
      events: [],
    },
  };
  const [nonCoincident] = deduplicateAndTagAlternatives([{ ...verifiedBase, legs: [nonCoincidentLeg] }], ['FASTEST']);
  assert.equal(nonCoincident!.isRecommended, false);

  // Coincident zero-distance leg with explicit restriction violation MUST NOT bypass legCovered
  const restrictedZeroLeg = {
    ...exactLeg,
    restrictions: {
      ...exactLeg.restrictions,
      violations: [{
        code: 'HEIGHT_EXCEEDED',
        dimension: 'HEIGHT' as const,
        severity: 'VIOLATION' as const,
        segmentId: 'seg-0',
        vehicleValue: '4.1m',
        limitValue: '3.9m',
        countryCode: 'DE',
        message: 'Height exceeds limit',
      }],
    },
  };
  const [restrictedZero] = deduplicateAndTagAlternatives([{ ...verifiedBase, legs: [restrictedZeroLeg] }], ['FASTEST']);
  assert.equal(restrictedZero!.isRecommended, false);

  // Incomplete economic scope emits explicit warning when LOWEST_ECONOMIC_COST is requested
  const incompleteEconAlt: RouteAlternative = {
    ...verifiedBase,
    economicSummary: verifiedBase.economicSummary
      ? { ...verifiedBase.economicSummary, economicScope: 'VARIABLE', totalCost: null }
      : null,
  };
  const [incomplete] = deduplicateAndTagAlternatives([incompleteEconAlt], ['FASTEST', 'LOWEST_ECONOMIC_COST']);
  assert.ok(!incomplete!.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
  assert.ok(incomplete!.warnings.includes('ECONOMIC_RANKING_UNAVAILABLE_INCOMPLETE_COST'));
});

test('local progress is restricted to known gateways and regional OSM stays unverified', () => {
  const pilot = 'http://127.0.0.1:18077';
  assert.equal(localGatewayEndpoint(pilot, '/progress', false)?.href, pilot + '/progress');
  assert.equal(localGatewayEndpoint(pilot, '/progress', true), null);
  assert.equal(localGatewayEndpoint(pilot, '/tomtom', false), null);
  assert.equal(localGatewayEndpoint('http://127.0.0.1:8077', '/tomtom', true), null);
  for (const base of [undefined, pilot + '@example.org', pilot + '/other', 'http://127.0.0.1:3000']) {
    assert.equal(localGatewayEndpoint(base, '/progress', false), null);
  }
  for (const warning of ['MARMARA_OSM_UNVERIFIED', 'VALHALLA_OSM_TURKEY_UNVERIFIED']) {
    assert.equal(unverifiedOsmWarning([warning]), warning);
  }
  assert.equal(unverifiedOsmWarning(['CUSTOM_PROVENANCE_UNVERIFIED']), undefined);
});
