import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { syntheticP02 } from '@freightos/cpie';
import type { CostInput, Exchange, Source } from '@freightos/contracts';
import {
  evaluateCandidatePair,
  evaluateEconomics,
  evaluateEligibility,
  evaluateReturnLoadCandidate,
  evaluateReturnLoadEconomics,
  rankCandidates,
  type LocationEvaluationResult,
  type MatchingDriverInput,
  type MatchingFinanceContext,
  type MatchingListingInput,
  type MatchingTripWindow,
  type MatchingVehicleInput,
} from '@freightos/matching';

const NOW_ISO = '2026-12-15T10:00:00.000Z';
const CARRIER_ORG = '10000000-0000-4000-8000-000000000001';
const SHIPPER_ORG = '20000000-0000-4000-8000-000000000002';
const SRC_A: Source = { label: 'Verified telemetry', evidence: 'A' };

function makeListing(
  overrides: Partial<Omit<MatchingListingInput, 'terms'>> & { terms?: Partial<MatchingListingInput['terms']> } = {},
): MatchingListingInput {
  const { terms: termOverrides, ...rest } = overrides;
  return {
    id: '40000000-0000-4000-8000-000000000101',
    organizationId: SHIPPER_ORG,
    recipientId: null,
    owner: { id: SHIPPER_ORG, name: 'Hardening Shipper', verified: true },
    status: 'PUBLISHED',
    version: 1,
    publishedAt: '2026-12-14T10:00:00.000Z',
    saved: false,
    originLat: 41.0082,
    originLng: 28.9784,
    destinationLat: 48.1351,
    destinationLng: 11.582,
    ...rest,
    terms: {
      title: 'Istanbul -> Munich Hardening Load',
      originCountry: 'TR',
      originCity: 'Istanbul',
      destinationCountry: 'DE',
      destinationCity: 'Munich',
      pickup: { start: '2026-12-17T08:00:00.000Z', end: '2026-12-17T12:00:00.000Z' },
      delivery: { start: '2026-12-20T08:00:00.000Z', end: '2026-12-20T16:00:00.000Z' },
      category: 'Industrial',
      description: 'Regression hardening test load',
      weightKg: 18000,
      volumeM3: 70,
      pallets: 26,
      vehicleType: 'TRACTOR',
      trailerKind: 'CURTAINSIDER',
      mode: 'FTL',
      temperatureC: null,
      adr: false,
      equipment: 'Curtainsider',
      price: '3200.00',
      currency: 'EUR',
      taxBasis: 'NET',
      paymentDays: 30,
      deadline: '2026-12-16T18:00:00.000Z',
      conditions: null,
      originAddress: null,
      destinationAddress: null,
      contact: null,
      privateNote: null,
      ...termOverrides,
    },
  };
}

function makeTractor(overrides: Partial<MatchingVehicleInput> = {}): MatchingVehicleInput {
  return {
    id: '50000000-0000-4000-8000-000000000101',
    organizationId: CARRIER_ORG,
    plate: '34 HRD 01',
    type: 'TRACTOR',
    status: 'AVAILABLE',
    archivedAt: null,
    payloadKg: 24000,
    volumeM3: null,
    pallets: null,
    equipment: null,
    lastKnownCity: 'Istanbul',
    lastKnownCountry: 'TR',
    lastKnownLat: 41.0082,
    lastKnownLng: 28.9784,
    locationRecordedAt: '2026-12-15T08:00:00.000Z',
    locationSource: 'MANUAL',
    ...overrides,
  };
}

function makeTrailer(overrides: Partial<MatchingVehicleInput> = {}): MatchingVehicleInput {
  return {
    id: '50000000-0000-4000-8000-000000000102',
    organizationId: CARRIER_ORG,
    plate: '34 HRD TRL 01',
    type: 'TRAILER',
    status: 'AVAILABLE',
    archivedAt: null,
    payloadKg: 24000,
    volumeM3: 90,
    pallets: 33,
    equipment: 'Curtainsider',
    trailerKind: 'CURTAINSIDER',
    ...overrides,
  };
}

function makeDriver(overrides: Partial<MatchingDriverInput> = {}): MatchingDriverInput {
  return {
    id: '60000000-0000-4000-8000-000000000101',
    organizationId: CARRIER_ORG,
    firstName: 'Mert',
    lastName: 'Aydin',
    status: 'AVAILABLE',
    archivedAt: null,
    licenseClass: 'CE',
    licenseExpires: '2028-01-01',
    ...overrides,
  };
}

function makeFullFinance(overrides: Partial<MatchingFinanceContext> = {}): MatchingFinanceContext {
  const lines: CostInput[] = [
    { category: 'ADBLUE', status: 'ESTIMATED', quantity: '20', unit: 'L', unitPrice: '0.60', currency: 'EUR', source: SRC_A },
    { category: 'TOLL', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.18', currency: 'EUR', source: SRC_A },
    { category: 'DRIVER', status: 'ESTIMATED', quantity: '3.33', unit: 'day', unitPrice: '150', currency: 'EUR', source: SRC_A },
    { category: 'MAINT', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: SRC_A },
    { category: 'TYRE', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: SRC_A },
    { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '80', currency: 'EUR', source: SRC_A },
    { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100', currency: 'EUR', source: SRC_A },
  ];
  return {
    currency: 'EUR',
    date: '2026-12-15',
    curve: syntheticP02,
    fuelPrice: '1.50',
    fuelPriceCurrency: 'EUR',
    fuelSource: SRC_A,
    commission: '0.05',
    commissionSource: SRC_A,
    targetMargin: '0.15',
    lines,
    exchange: [],
    ...overrides,
  };
}

describe('Sprint 08.5 · Matching & Economic Engine Hardening Regression Suite', () => {
  it('T1: unknown emptyKm must NOT default to 0 or produce FULL comparable profit (even in same city)', () => {
    const res = evaluateCandidatePair({
      listing: makeListing({ originLat: null, originLng: null, destinationLat: null, destinationLng: null }),
      vehicle: makeTractor({ lastKnownCity: 'Istanbul', lastKnownCountry: 'TR', lastKnownLat: null, lastKnownLng: null }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        // manualEmptyKm intentionally omitted
        finance: makeFullFinance(),
      },
    });
    assert.equal(res.location.emptyKm, null);
    assert.equal(res.economic.comparable, false);
    assert.notEqual(res.economic.coverage, 'FULL');
  });

  it('T2: explicit user-provided emptyKm=0 is accepted as USER_PROVIDED', () => {
    const res = evaluateCandidatePair({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '0',
        finance: makeFullFinance(),
      },
    });
    assert.equal(res.location.distanceKind, 'USER_PROVIDED');
    assert.equal(res.location.emptyKm, 0);
    assert.equal(res.economic.comparable, true);
    assert.equal(res.economic.coverage, 'FULL');
  });

  it('T3: Haversine / coordinates NEVER produce operational emptyKm, loadedKm, detourKm, or distanceKind', () => {
    const res = evaluateCandidatePair({
      listing: makeListing({
        originLat: 41.0082,
        originLng: 28.9784,
        destinationLat: 48.1351,
        destinationLng: 11.582,
      }),
      vehicle: makeTractor({
        lastKnownCity: 'Bursa',
        lastKnownCountry: 'TR',
        lastKnownLat: 40.1885,
        lastKnownLng: 29.061,
      }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        finance: makeFullFinance(),
      },
    });
    assert.equal(res.location.emptyKm, null);
    assert.equal(res.location.loadedKm, null);
    assert.equal(res.location.distanceKind, 'UNAVAILABLE');
    assert.notEqual(String(res.location.distanceKind), 'STRAIGHT_LINE_APPROXIMATE');
    assert.equal(res.economic.comparable, false);
  });

  it('T4: return load detour ignores coordinates when real road distance is absent', () => {
    const ret = evaluateReturnLoadCandidate({
      listing: makeListing({
        originLat: 48.1351,
        originLng: 11.582,
        destinationLat: 40.1885,
        destinationLng: 29.061,
        terms: { originCity: 'Munich', originCountry: 'DE', destinationCity: 'Bursa', destinationCountry: 'TR' },
      }),
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE', lastKnownLat: 48.1351, lastKnownLng: 11.582 }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        returnTargetCity: 'Istanbul',
        returnTargetCountry: 'TR',
        returnTargetLat: 41.0082,
        returnTargetLng: 28.9784,
        finance: makeFullFinance(),
      },
    });
    assert.equal(ret.returnMatch.distanceKind, 'UNAVAILABLE');
    assert.notEqual(String(ret.returnMatch.distanceKind), 'STRAIGHT_LINE_APPROXIMATE');
  });

  it('T5: return load outbound 20t + light 1t return must NOT lower round-trip fuel consumption below outbound-only fuel, and outbound 5t + heavy 20t return charges return leg & tolls accurately', () => {
    const lightReturn = makeListing({
      id: '40000000-0000-4000-8000-000000000105',
      terms: {
        title: 'Munich -> Istanbul 1t return',
        originCity: 'Munich',
        originCountry: 'DE',
        destinationCity: 'Istanbul',
        destinationCountry: 'TR',
        pickup: { start: '2026-12-20T18:00:00.000Z', end: '2026-12-20T22:00:00.000Z' },
        delivery: { start: '2026-12-21T18:00:00.000Z', end: '2026-12-22T12:00:00.000Z' },
        deadline: '2026-12-20T12:00:00.000Z',
        weightKg: 1000,
        price: '1200.00',
      },
    });
    const baseOpts = {
      nowIso: NOW_ISO,
      organizationId: CARRIER_ORG,
      availableAfterIso: '2026-12-20T16:00:00.000Z',
      returnTargetCity: 'Istanbul',
      returnTargetCountry: 'TR',
      manualLoadedKm: '100',
      manualEmptyKm: '0',
      returnPostEmptyKm: '0',
      baselineLoadedKm: '1800',
      baselineEmptyKm: '0',
      baselineEmptyReturnKm: '1800',
      baselinePayloadKg: 20000,
      baselineTrip: {
        id: '70000000-0000-4000-8000-000000000105',
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Munich',
        destinationCountry: 'DE',
        plannedPickup: '2026-12-17T08:00:00.000Z',
        plannedDelivery: '2026-12-20T16:00:00.000Z',
        revenue: '3200.00',
        currency: 'EUR' as const,
        payloadKg: 20000,
        loadedKm: '1800',
        emptyKm: '0',
        emptyReturnKm: '1800',
        driveHours: '26',
        waitHours: '2',
        vehicleDays: '3.33',
      },
      finance: makeFullFinance(),
    };
    const retLight = evaluateReturnLoadCandidate({
      listing: lightReturn,
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: baseOpts,
    });
    assert.equal(retLight.returnEconomics.comparable, true);
    // Outbound leg cost stays strictly fixed regardless of return weight!
    const heavyReturnSameOutbound = evaluateReturnLoadCandidate({
      listing: makeListing({
        ...lightReturn,
        terms: { ...lightReturn.terms, weightKg: 20000 },
      }),
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: baseOpts,
    });
    assert.equal(retLight.returnEconomics.outboundLegCost, heavyReturnSameOutbound.returnEconomics.outboundLegCost);
    assert.ok(
      Number(heavyReturnSameOutbound.returnEconomics.returnLoadedLegCost) > Number(retLight.returnEconomics.returnLoadedLegCost),
      '20t return load must cost more on return leg than 1t return load while outbound cost remains invariant',
    );
    assert.ok(Number(retLight.returnEconomics.costWithoutReturn) > Number(retLight.returnEconomics.outboundLegCost),
      'Scenario A without return must include empty return cost');

    // Outbound 5t + Return 20t + extra return toll check
    const heavyRetWithToll = evaluateReturnLoadCandidate({
      listing: makeListing({
        ...lightReturn,
        terms: { ...lightReturn.terms, weightKg: 20000, price: '2800.00' },
      }),
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        ...baseOpts,
        baselinePayloadKg: 5000,
        baselineTrip: { ...baseOpts.baselineTrip, payloadKg: 5000 },
        manualLoadedKm: '1750',
        manualEmptyKm: '50',
        returnPostEmptyKm: '20',
        baselineTollAmount: '250.00',
        returnTollAmount: '450.00',
      },
    });
    assert.equal(heavyRetWithToll.returnEconomics.comparable, true);
    assert.equal(heavyRetWithToll.returnEconomics.doubleCountingChecked, true);
    // Return loaded leg vs empty return includes extra 200 EUR toll delta + fuel delta
    assert.ok(Number(heavyRetWithToll.returnEconomics.incrementalCost) > 200);
  });

  it('T6: missing baselineTrip or missing baselineEmptyReturnKm prevents exact incremental profit and fullTripProfit', () => {
    const retNoBaseline = evaluateReturnLoadCandidate({
      listing: makeListing({
        terms: { originCity: 'Munich', originCountry: 'DE', destinationCity: 'Istanbul', destinationCountry: 'TR' },
      }),
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '50',
        returnPostEmptyKm: '0',
        baselineTrip: null,
        finance: makeFullFinance(),
      },
    });
    assert.equal(retNoBaseline.returnEconomics.comparable, false);
    assert.equal(retNoBaseline.returnEconomics.incrementalProfit, null);
    assert.equal(retNoBaseline.returnEconomics.fullTripProfit, null);
    assert.equal(retNoBaseline.returnEconomics.doubleCountingChecked, false);
  });

  it('ranks feasible approaches by known road kilometres and preserves missing distances', () => {
    const candidate = (id: number, km?: string, payloadKg = 24000) => evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-00000000010' + id }),
      vehicle: makeTractor(), trailer: { ...makeTrailer(), payloadKg }, driver: makeDriver(), openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG, manualLoadedKm: '850', manualEmptyKm: km },
    });
    const candidates = [candidate(1), candidate(2, '120'), candidate(3, '45'), candidate(4, '5', 1)];
    const { items } = rankCandidates({ candidates, sortBy: 'empty_km', includeConditional: true });
    assert.deepEqual(items.map(row => row.location.emptyKm), [45, 120, null]);
    assert.equal(items[2].location.distanceKind, 'UNAVAILABLE');
    assert.equal(candidates[3].eligibility.status, 'INELIGIBLE');
    const byFit = rankCandidates({ candidates, sortBy: 'operational_fit', includeConditional: true });
    assert.equal(byFit.items[0].listing.id, candidates[2].listing.id);
  });

  it('T7: VARIABLE (variableOnly) economic scope must NOT outrank FULL economic scope in profit sorting', () => {
    const fullCand = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000107', terms: { price: '2800.00' } }),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1000',
        manualEmptyKm: '0',
        finance: makeFullFinance({ variableOnly: false }),
      },
    });
    const varCand = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000108', terms: { price: '5000.00' } }),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1000',
        manualEmptyKm: '0',
        finance: makeFullFinance({ variableOnly: true }),
      },
    });
    assert.equal(fullCand.economic.comparable, true);
    assert.equal(fullCand.economic.economicScope, 'FULL');
    assert.equal(varCand.economic.comparable, false);
    assert.equal(varCand.economic.economicScope, 'VARIABLE');
    assert.equal(varCand.economic.coverage, 'VARIABLE');
    // Even if a ranker consumer receives synthetic profit on a VARIABLE item, FULL still ranks ahead
    const syntheticVarWithProfit = {
      ...varCand,
      economic: { ...varCand.economic, comparable: true, profit: '9999.00' },
    };
    const ranked = rankCandidates({ candidates: [syntheticVarWithProfit, fullCand], sortBy: 'total_profit' });
    assert.equal(ranked.items[0].listing.id, fullCand.listing.id);
  });

  it('T8: active IN_TRANSIT trip ending before future pickup separates current on-trip state from future CONDITIONAL availability, while MAINTENANCE stays INELIGIBLE', () => {
    const activeTrip: MatchingTripWindow = {
      id: '70000000-0000-4000-8000-000000000108',
      vehicleId: makeTractor().id,
      trailerId: makeTrailer().id,
      driverId: makeDriver().id,
      status: 'IN_TRANSIT',
      plannedPickup: '2026-12-14T08:00:00.000Z',
      plannedDelivery: '2026-12-16T18:00:00.000Z',
      deliveredAt: null,
    };
    const futureRes = evaluateEligibility({
      listing: makeListing(), // pickup 2026-12-17T08:00Z
      vehicle: makeTractor({ status: 'AVAILABLE' }),
      trailer: makeTrailer({ status: 'AVAILABLE' }),
      driver: makeDriver({ status: 'AVAILABLE' }),
      openTrips: [activeTrip],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    // Must NOT claim full verified ELIGIBLE while an active IN_TRANSIT trip lacks real ETA, and must NOT mark INELIGIBLE
    assert.equal(futureRes.status, 'CONDITIONAL');
    assert.ok(futureRes.reasons.some(r => r.code === 'ACTIVE_TRIP_ETA_UNVERIFIED'));

    const maintRes = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor({ status: 'MAINTENANCE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(maintRes.status, 'INELIGIBLE');
  });

  it('T9: overdue delayed active trip blocks false future availability', () => {
    const delayedTrip: MatchingTripWindow = {
      id: '70000000-0000-4000-8000-000000000109',
      vehicleId: makeTractor().id,
      trailerId: makeTrailer().id,
      driverId: makeDriver().id,
      status: 'IN_TRANSIT',
      plannedPickup: '2026-12-13T08:00:00.000Z',
      plannedDelivery: '2026-12-15T06:00:00.000Z', // 4 hours overdue vs NOW_ISO (10:00Z), deliveredAt null
      deliveredAt: null,
    };
    const res = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor({ status: 'AVAILABLE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [delayedTrip],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(res.status, 'INELIGIBLE');
    assert.ok(res.reasons.some(r => r.code === 'TRIP_DELAYED_AVAILABILITY_UNVERIFIED'));
  });

  it('T10: incompatible driver licenseClass (B for TRACTOR+TRAILER) produces INELIGIBLE', () => {
    const res = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver({ licenseClass: 'B' }),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(res.status, 'INELIGIBLE');
    assert.ok(res.reasons.some(r => r.code === 'DRIVER_LICENSE_CLASS_INCOMPATIBLE'));
  });

  it('T11: ADR declaration without verified certificate and REEFER without verified temperature range yield CONDITIONAL (not ELIGIBLE)', () => {
    const adrDeclared = evaluateEligibility({
      listing: makeListing({ terms: { adr: true } }),
      vehicle: makeTractor({ adrCertified: true }),
      trailer: makeTrailer(),
      driver: makeDriver({ adrCertified: true }),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(adrDeclared.status, 'CONDITIONAL');

    const reeferUnverified = evaluateEligibility({
      listing: makeListing({ terms: { trailerKind: 'REEFER', equipment: 'Reefer', temperatureC: -22 } }),
      vehicle: makeTractor(),
      trailer: makeTrailer({ trailerKind: 'REEFER', equipment: 'Reefer' }),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(reeferUnverified.status, 'CONDITIONAL');
  });

  it('T12: missing tractor payloadKg with known trailer payloadKg does NOT assume full combination weight compliance', () => {
    const res = evaluateEligibility({
      listing: makeListing({ terms: { weightKg: 18000 } }),
      vehicle: makeTractor({ payloadKg: null }),
      trailer: makeTrailer({ payloadKg: 24000 }),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(res.status, 'CONDITIONAL');
  });

  it('F5: existingEstimate with absent currency, mismatched currency, or mismatched fxSnapshot is NEVER reused (estimateFresh: false)', () => {
    const listing = makeListing();
    const vehicle = makeTractor();
    const trailer = makeTrailer();
    const location: LocationEvaluationResult = {
      vehicleCity: 'Istanbul',
      vehicleCountry: 'TR',
      recordedAt: NOW_ISO,
      source: 'MANUAL',
      distanceKind: 'USER_PROVIDED',
      emptyKm: 50,
      emptyKmExplicitZero: false,
      loadedKm: 1800,
      corridorMatch: 'ROAD_DISTANCE_KNOWN',
      timingVerified: false,
      score0To1: 0.9,
    };
    const fxV1: Exchange = { from: 'USD', to: 'EUR', rate: '0.90', date: '2026-12-15', source: SRC_A, kind: 'MANUAL' };
    const fxV2: Exchange = { from: 'USD', to: 'EUR', rate: '0.95', date: '2026-12-15', source: SRC_A, kind: 'MANUAL' };

    const baseExisting = {
      id: '90000000-0000-4000-8000-000000000501',
      listingVersion: listing.version,
      vehicleId: vehicle.id,
      trailerId: trailer.id,
      profit: '9999.00',
      totalCost: '111.00',
      margin: '0.900000',
      profitPerDay: '3000.00',
      coverage: 'FULL' as const,
      evidence: 'A' as const,
      fresh: true,
    };

    // Control: matching currency + matching fxSnapshot IS reused
    const reused = evaluateEconomics({
      listing,
      vehicle,
      trailer,
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '50',
        finance: makeFullFinance({
          exchange: [fxV1],
          existingEstimate: { ...baseExisting, currency: 'EUR', fxSnapshot: [fxV1] },
        }),
      },
    });
    assert.equal(reused.estimateFresh, true);
    assert.equal(reused.estimateId, baseExisting.id);

    // 1. Absent currency (currency: undefined) MUST NOT be reused
    const absentCurrency = evaluateEconomics({
      listing,
      vehicle,
      trailer,
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '50',
        finance: makeFullFinance({
          exchange: [fxV1],
          existingEstimate: { ...baseExisting, currency: undefined, fxSnapshot: [fxV1] },
        }),
      },
    });
    assert.equal(absentCurrency.estimateFresh, false);
    assert.equal(absentCurrency.estimateId, null);
    assert.notEqual(absentCurrency.profit, baseExisting.profit);

    // 2. Mismatched currency (TRY vs EUR) MUST NOT be reused even when FX rate exists
    const mismatchedCurrency = evaluateEconomics({
      listing,
      vehicle,
      trailer,
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '50',
        finance: makeFullFinance({
          currency: 'EUR',
          exchange: [fxV1],
          existingEstimate: { ...baseExisting, currency: 'TRY', fxSnapshot: [fxV1] },
        }),
      },
    });
    assert.equal(mismatchedCurrency.estimateFresh, false);
    assert.equal(mismatchedCurrency.estimateId, null);
    assert.notEqual(mismatchedCurrency.profit, baseExisting.profit);

    // 3. Mismatched fxSnapshot MUST NOT be reused; recomputes via calculateTrip
    const mismatchedFx = evaluateEconomics({
      listing,
      vehicle,
      trailer,
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '50',
        finance: makeFullFinance({
          currency: 'EUR',
          exchange: [fxV2],
          existingEstimate: { ...baseExisting, currency: 'EUR', fxSnapshot: [fxV1] },
        }),
      },
    });
    assert.equal(mismatchedFx.estimateFresh, false);
    assert.equal(mismatchedFx.estimateId, null);
    assert.notEqual(mismatchedFx.profit, baseExisting.profit);

    // 4. Same-currency listing/target (EUR -> EUR) with empty fxSnapshot is NOT invalidated by unrelated third-party FX (GBP -> EUR)
    const gbpEurFx: Exchange = { from: 'GBP', to: 'EUR', rate: '1.18', date: '2026-12-15', source: SRC_A, kind: 'MANUAL' };
    const sameCurrencyWithThirdPartyFx = evaluateEconomics({
      listing,
      vehicle,
      trailer,
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '50',
        finance: makeFullFinance({
          currency: 'EUR',
          exchange: [gbpEurFx],
          existingEstimate: { ...baseExisting, currency: 'EUR', fxSnapshot: [] },
        }),
      },
    });
    assert.equal(sameCurrencyWithThirdPartyFx.estimateFresh, true);
    assert.equal(sameCurrencyWithThirdPartyFx.estimateId, baseExisting.id);
  });

  it('F9: negative, null, empty-string, NaN, and Infinity distances NEVER throw DecimalError and return comparable: false with descriptive missingReasons', () => {
    const vehicle = makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' });
    const trailer = makeTrailer();
    const listing = makeListing({
      id: '40000000-0000-4000-8000-000000000509',
      terms: {
        originCity: 'Munich',
        originCountry: 'DE',
        destinationCity: 'Istanbul',
        destinationCountry: 'TR',
      },
    });
    const validLocation: LocationEvaluationResult = {
      vehicleCity: 'Munich',
      vehicleCountry: 'DE',
      recordedAt: NOW_ISO,
      source: 'MANUAL',
      distanceKind: 'USER_PROVIDED',
      emptyKm: 20,
      emptyKmExplicitZero: false,
      loadedKm: 1800,
      corridorMatch: 'ROAD_DISTANCE_KNOWN',
      timingVerified: false,
      score0To1: 0.9,
    };
    const validReturnOpts = {
      nowIso: NOW_ISO,
      organizationId: CARRIER_ORG,
      manualLoadedKm: '1800',
      manualEmptyKm: '20',
      returnPostEmptyKm: '10',
      baselineLoadedKm: '1800',
      baselineEmptyKm: '0',
      baselineEmptyReturnKm: '1800',
      baselinePayloadKg: 20000,
      baselineTrip: {
        id: '70000000-0000-4000-8000-000000000509',
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Munich',
        destinationCountry: 'DE',
        plannedPickup: '2026-12-17T08:00:00.000Z',
        plannedDelivery: '2026-12-20T16:00:00.000Z',
        revenue: '3200.00',
        currency: 'EUR' as const,
        payloadKg: 20000,
        loadedKm: '1800',
        emptyKm: '0',
        emptyReturnKm: '1800',
        driveHours: '26',
        waitHours: '2',
        vehicleDays: '3.33',
      },
      finance: makeFullFinance(),
    };

    const invalidValues: unknown[] = [-5, '-5', null, '', '  ', Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    const fieldExpectations: Array<{
      field:
        | 'manualLoadedKm'
        | 'manualEmptyKm'
        | 'location.emptyKm'
        | 'returnPostEmptyKm'
        | 'baselineLoadedKm'
        | 'baselineEmptyKm'
        | 'baselineEmptyReturnKm';
      expectedReason: string;
    }> = [
      { field: 'manualLoadedKm', expectedReason: 'RETURN_ROAD_DISTANCE_MISSING' },
      { field: 'manualEmptyKm', expectedReason: 'RETURN_APPROACH_DISTANCE_MISSING' },
      { field: 'location.emptyKm', expectedReason: 'RETURN_APPROACH_DISTANCE_MISSING' },
      { field: 'returnPostEmptyKm', expectedReason: 'RETURN_POST_EMPTY_DISTANCE_MISSING' },
      { field: 'baselineLoadedKm', expectedReason: 'BASELINE_LOADED_DISTANCE_MISSING' },
      { field: 'baselineEmptyKm', expectedReason: 'BASELINE_EMPTY_DISTANCE_MISSING' },
      { field: 'baselineEmptyReturnKm', expectedReason: 'BASELINE_EMPTY_RETURN_DISTANCE_MISSING' },
    ];

    for (const { field, expectedReason } of fieldExpectations) {
      for (const bad of invalidValues) {
        const location = field === 'location.emptyKm'
          ? { ...validLocation, emptyKm: bad as number }
          : validLocation;
        const opts = { ...validReturnOpts } as Record<string, unknown>;
        if (field === 'location.emptyKm') {
          delete opts.manualEmptyKm;
        } else {
          opts[field] = bad;
        }
        if (field === 'baselineLoadedKm') {
          opts.baselineTrip = { ...validReturnOpts.baselineTrip, loadedKm: bad as string };
        } else if (field === 'baselineEmptyKm') {
          opts.baselineTrip = { ...validReturnOpts.baselineTrip, emptyKm: bad as string };
        } else if (field === 'baselineEmptyReturnKm') {
          opts.baselineTrip = { ...validReturnOpts.baselineTrip, emptyReturnKm: bad as string };
        }
        const res = evaluateReturnLoadEconomics({
          listing,
          vehicle,
          trailer,
          location,
          options: opts as never,
        });
        assert.equal(res.comparable, false, `${field}=${String(bad)} must be non-comparable`);
        assert.ok(
          res.missingReasons.includes(expectedReason),
          `${field}=${String(bad)} expected missingReason ${expectedReason}, got ${JSON.stringify(res.missingReasons)}`,
        );
      }
    }

    // Also confirm evaluateEconomics never throws DecimalError on invalid manualLoadedKm / manualEmptyKm / location.emptyKm
    for (const bad of invalidValues) {
      const r1 = evaluateEconomics({
        listing,
        vehicle,
        trailer,
        location: validLocation,
        options: { ...validReturnOpts, manualLoadedKm: bad as string },
      });
      assert.equal(r1.comparable, false);
      assert.ok(r1.missingCategories.includes('ROAD_DISTANCE_MISSING'));

      const r2 = evaluateEconomics({
        listing,
        vehicle,
        trailer,
        location: validLocation,
        options: { ...validReturnOpts, manualEmptyKm: bad as string },
      });
      assert.equal(r2.comparable, false);
      assert.ok(r2.missingCategories.includes('EMPTY_ROAD_DISTANCE_MISSING'));

      const r3 = evaluateEconomics({
        listing,
        vehicle,
        trailer,
        location: { ...validLocation, emptyKm: bad as number },
        options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG, manualLoadedKm: '1800', finance: makeFullFinance() },
      });
      assert.equal(r3.comparable, false);
      assert.ok(r3.missingCategories.includes('EMPTY_ROAD_DISTANCE_MISSING'));
    }

    // Challenger F9 regression: evaluateCandidatePair / evaluateReturnLoadCandidate
    // MUST reject empty/whitespace strings ("", "   ") instead of leaking 0 km USER_PROVIDED.
    for (const blankStr of ['', '   ', null, undefined, Number.NaN, -5]) {
      const pairRes = evaluateCandidatePair({
        listing,
        vehicle,
        trailer,
        driver: null,
        openTrips: [],
        options: {
          nowIso: NOW_ISO,
          organizationId: CARRIER_ORG,
          manualEmptyKm: blankStr as string,
          manualLoadedKm: blankStr as string,
        },
      });
      assert.equal(pairRes.location.emptyKm, null, `manualEmptyKm=${JSON.stringify(blankStr)} must stay null`);
      assert.equal(pairRes.location.loadedKm, null, `manualLoadedKm=${JSON.stringify(blankStr)} must stay null`);
      assert.equal(pairRes.location.distanceKind, 'UNAVAILABLE');
      assert.equal(pairRes.location.emptyKmExplicitZero, false);

      const retCand = evaluateReturnLoadCandidate({
        listing,
        vehicle,
        trailer,
        driver: null,
        openTrips: [],
        options: {
          ...validReturnOpts,
          manualEmptyKm: blankStr as string,
          manualLoadedKm: blankStr as string,
        },
      });
      assert.equal(retCand.returnMatch.distanceKind, 'UNAVAILABLE');
      assert.equal(retCand.returnMatch.detourKmRoad, null);
    }
  });
});
