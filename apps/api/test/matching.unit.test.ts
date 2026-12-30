import { matchesDeviceStart } from '../src/gps-approach';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { syntheticP02 } from '@freightos/cpie';
import type { CostInput, Exchange, Source } from '@freightos/contracts';
import {
  DEFAULT_MATCHING_WEIGHTS,
  computeUrgency,
  evaluateCandidatePair,
  evaluateEligibility,
  evaluateReturnLoadCandidate,
  findAlternativeAssets,
  hasTimeOverlap,
  rankCandidates,
  type MatchingDriverInput,
  type MatchingFinanceContext,
  type MatchingListingInput,
  type MatchingTripWindow,
  type MatchingVehicleInput,
} from '@freightos/matching';

const NOW_ISO = '2026-12-15T10:00:00.000Z';
const CARRIER_ORG = '10000000-0000-4000-8000-000000000001';
const SHIPPER_ORG = '20000000-0000-4000-8000-000000000002';
const OTHER_ORG = '30000000-0000-4000-8000-000000000003';
const SRC_A: Source = { label: 'Verified telemetry', evidence: 'A' };
const SRC_U: Source = { label: 'Unverified source', evidence: 'U' };

function makeListing(
  overrides: Partial<Omit<MatchingListingInput, 'terms'>> & { terms?: Partial<MatchingListingInput['terms']> } = {},
): MatchingListingInput {
  const { terms: termOverrides, ...rest } = overrides;
  return {
    id: '40000000-0000-4000-8000-000000000001',
    organizationId: SHIPPER_ORG,
    recipientId: null,
    owner: { id: SHIPPER_ORG, name: 'Test Shipper', verified: true },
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
      title: 'Istanbul -> Munich Components',
      originCountry: 'TR',
      originCity: 'Istanbul',
      destinationCountry: 'DE',
      destinationCity: 'Munich',
      pickup: { start: '2026-12-17T08:00:00.000Z', end: '2026-12-17T12:00:00.000Z' },
      delivery: { start: '2026-12-20T08:00:00.000Z', end: '2026-12-20T16:00:00.000Z' },
      category: 'Industrial',
      description: 'Palletized parts',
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
    id: '50000000-0000-4000-8000-000000000001',
    organizationId: CARRIER_ORG,
    plate: '34 TR 001',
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
    id: '50000000-0000-4000-8000-000000000002',
    organizationId: CARRIER_ORG,
    plate: '34 DOR 001',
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
    id: '60000000-0000-4000-8000-000000000001',
    organizationId: CARRIER_ORG,
    firstName: 'Deniz',
    lastName: 'Kaya',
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

describe('Sprint 08 · Matching Domain Engine Unit & Property Tests', () => {
  it('marks compatible tractor + trailer + driver + listing as ELIGIBLE with disclaimer', () => {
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
    assert.equal(res.eligibility.status, 'ELIGIBLE');
    assert.equal(res.eligibility.legalComplianceDisclaimer, 'NOT_FULL_LEGAL_COMPLIANCE');
    assert.equal(res.operationalFit.isAiProbability, false);
    assert.equal(res.operationalFit.weightsExperimental, true);
    assert.equal(res.economic.comparable, true);
    assert.ok(Number(res.economic.profit) > 0);
    assert.equal(res.recommendationOnly, true);
  });

  it('accepts only a local truck approach bound to the device fix', () => {
    const fix = { lat: 40.21, lng: 29.04 };
    const leg = { legKind: 'EMPTY_APPROACH', origin: fix, distanceKm: 0.4 };
    const route = { providerUsed: 'CUSTOM', alternatives: [{ emptyDistanceKm: 0.4, legs: [leg] }] };
    assert.equal(matchesDeviceStart(fix, route), true);
    assert.equal(matchesDeviceStart({ ...fix, lng: 29.1 }, route), false);
    assert.equal(matchesDeviceStart(fix, { ...route, providerUsed: 'FIXTURE' }), false);
    assert.equal(matchesDeviceStart(fix, { ...route, alternatives: [] }), false);
    leg.legKind = 'LOADED';
    assert.equal(matchesDeviceStart(fix, route), false);
  });

  it('requires the assigned shift to cover the entire job', () => {
    const listing = makeListing();
    const run = (shiftWindow: string[]) => evaluateEligibility({
      listing, vehicle: makeTractor(), trailer: makeTrailer(), driver: makeDriver({ shiftWindow }),
      openTrips: [], options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    }).reasons.some(r => r.code === 'DRIVER_UNAVAILABLE');
    assert.equal(run([listing.terms.pickup.start, listing.terms.delivery.end]), false);
    assert.equal(run([listing.terms.pickup.start, listing.terms.pickup.end]), true);
  });

  it('rejects insufficient payload capacity including tractor-trailer intersection', () => {
    const res = evaluateEligibility({
      listing: makeListing({ terms: { weightKg: 22000 } }),
      vehicle: makeTractor({ payloadKg: 20000 }),
      trailer: makeTrailer({ payloadKg: 24000 }),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(res.status, 'INELIGIBLE');
    assert.ok(res.reasons.some(r => r.code === 'PAYLOAD_CAPACITY_EXCEEDED'));
  });

  it('rejects insufficient volume and pallet capacity', () => {
    const volFail = evaluateEligibility({
      listing: makeListing({ terms: { volumeM3: 100 } }),
      vehicle: makeTractor(),
      trailer: makeTrailer({ volumeM3: 90 }),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(volFail.status, 'INELIGIBLE');
    assert.ok(volFail.reasons.some(r => r.code === 'VOLUME_CAPACITY_EXCEEDED'));

    const palletFail = evaluateEligibility({
      listing: makeListing({ terms: { pallets: 34 } }),
      vehicle: makeTractor(),
      trailer: makeTrailer({ pallets: 33 }),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(palletFail.status, 'INELIGIBLE');
    assert.ok(palletFail.reasons.some(r => r.code === 'PALLET_CAPACITY_EXCEEDED'));
  });

  it('rejects wrong trailer kind or missing trailer for tractor', () => {
    const wrongKind = evaluateEligibility({
      listing: makeListing({ terms: { trailerKind: 'REEFER', temperatureC: 2 } }),
      vehicle: makeTractor(),
      trailer: makeTrailer({ trailerKind: 'CURTAINSIDER', equipment: 'Curtainsider' }),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(wrongKind.status, 'INELIGIBLE');
    assert.ok(wrongKind.reasons.some(r => r.code === 'TRAILER_KIND_MISMATCH'));

    const noTrailer = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: null,
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(noTrailer.status, 'INELIGIBLE');
    assert.ok(noTrailer.reasons.some(r => r.code === 'TRAILER_REQUIRED_FOR_TRACTOR'));
  });

  it('never treats unknown capacity as unlimited — marks CONDITIONAL', () => {
    const res = evaluateEligibility({
      listing: makeListing({ terms: { weightKg: 18000 } }),
      vehicle: makeTractor({ payloadKg: null }),
      trailer: makeTrailer({ payloadKg: null }),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(res.status, 'CONDITIONAL');
    assert.ok(res.reasons.some(r => r.code === 'PAYLOAD_UNKNOWN'));
  });

  it('marks vehicle in maintenance or driver unavailable/expired as INELIGIBLE', () => {
    const maint = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor({ status: 'MAINTENANCE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(maint.status, 'INELIGIBLE');
    assert.ok(maint.reasons.some(r => r.code === 'VEHICLE_UNAVAILABLE'));

    const onLeave = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver({ status: 'ON_LEAVE' }),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(onLeave.status, 'INELIGIBLE');
    assert.ok(onLeave.reasons.some(r => r.code === 'DRIVER_UNAVAILABLE'));

    const expiredLicense = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver({ licenseExpires: '2026-12-18' }),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(expiredLicense.status, 'INELIGIBLE');
    assert.ok(expiredLicense.reasons.some(r => r.code === 'DRIVER_LICENSE_EXPIRED'));
  });

  it('enforces half-open [pickup, delivery) overlap and allows exact back-to-back trips', () => {
    const overlapTrip: MatchingTripWindow = {
      id: '70000000-0000-4000-8000-000000000001',
      vehicleId: makeTractor().id,
      trailerId: makeTrailer().id,
      driverId: makeDriver().id,
      status: 'PLANNED',
      plannedPickup: '2026-12-18T00:00:00.000Z',
      plannedDelivery: '2026-12-19T12:00:00.000Z',
    };
    const overlapping = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [overlapTrip],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(overlapping.status, 'INELIGIBLE');
    assert.ok(overlapping.reasons.some(r => r.code === 'TRIP_VEHICLE_OVERLAP'));

    // Exact boundary: prior trip ends at 2026-12-17T08:00:00Z, listing pickup starts at 2026-12-17T08:00:00Z
    const backToBackTrip: MatchingTripWindow = {
      ...overlapTrip,
      plannedPickup: '2026-12-15T12:00:00.000Z',
      plannedDelivery: '2026-12-17T08:00:00.000Z',
    };
    assert.equal(
      hasTimeOverlap(
        Date.parse('2026-12-15T12:00:00.000Z'),
        Date.parse('2026-12-17T08:00:00.000Z'),
        Date.parse('2026-12-17T08:00:00.000Z'),
        Date.parse('2026-12-20T16:00:00.000Z'),
      ),
      false,
    );
    const backToBack = evaluateEligibility({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [backToBackTrip],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(backToBack.status, 'ELIGIBLE');
  });

  it('blocks expired listings and unauthorized direct requests', () => {
    const expired = evaluateEligibility({
      listing: makeListing({ terms: { deadline: '2026-12-15T09:00:00.000Z' } }),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(expired.status, 'INELIGIBLE');
    assert.ok(expired.reasons.some(r => r.code === 'LISTING_EXPIRED'));

    const unauthDirect = evaluateEligibility({
      listing: makeListing({ recipientId: OTHER_ORG }),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    assert.equal(unauthDirect.status, 'INELIGIBLE');
    assert.ok(unauthDirect.reasons.some(r => r.code === 'UNAUTHORIZED_DIRECT_REQUEST'));
  });

  it('prioritizes equally fitting loads by exact urgency', () => {
    const pickup = { ...makeListing().terms.pickup, start: '2026-12-15T10:00:00.001Z' };
    assert.equal(computeUrgency(makeListing({ terms: { pickup } }), NOW_ISO).reason, 'PICKUP_SOON');
    const candidate = (deadline: string, suffix: string) => evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-0000000000' + suffix, terms: { deadline } }),
      vehicle: makeTractor(), trailer: makeTrailer(), driver: makeDriver(), openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    const later = candidate('2026-12-16T10:00:00.001Z', '11');
    const boundary = candidate('2026-12-16T10:00:00.000Z', '12');
    const imminent = candidate('2026-12-15T10:00:00.001Z', '13');
    assert.equal(later.urgency.urgent, false);
    assert.equal(boundary.urgency.urgent, true);
    assert.equal(imminent.urgency.urgent, true);
    assert.equal(candidate(NOW_ISO, '14').urgency.urgent, false);
    const ranked = rankCandidates({ candidates: [later, boundary, imminent], sortBy: 'operational_fit', includeConditional: true });
    assert.deepEqual(ranked.items.map(item => item.listing.id), [imminent, boundary, later].map(item => item.listing.id));
  });

  it('never allows high profit or urgency to override hard constraints', () => {
    const highProfitInvalid = evaluateCandidatePair({
      listing: makeListing({
        id: '40000000-0000-4000-8000-000000000010',
        terms: {
          weightKg: 35000, // exceeds 24000 kg capacity
          price: '99000.00',
          deadline: '2026-12-15T14:00:00.000Z', // urgent
        },
      }),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG, manualLoadedKm: '1800', manualEmptyKm: '0', finance: makeFullFinance() },
    });
    const modestValid = evaluateCandidatePair({
      listing: makeListing({
        id: '40000000-0000-4000-8000-000000000011',
        terms: { weightKg: 15000, price: '2600.00' },
      }),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG, manualLoadedKm: '1800', manualEmptyKm: '0', finance: makeFullFinance() },
    });
    assert.equal(highProfitInvalid.urgency.urgent, true);
    assert.equal(highProfitInvalid.eligibility.status, 'INELIGIBLE');
    assert.equal(highProfitInvalid.operationalFit.score0To100, 0);

    const ranked = rankCandidates({
      candidates: [highProfitInvalid, modestValid],
      sortBy: 'total_profit',
      includeIneligible: true,
    });
    assert.equal(ranked.items[0].listing.id, modestValid.listing.id);
    assert.equal(ranked.items[1].listing.id, highProfitInvalid.listing.id);
  });

  it('sorts deterministically with tie-breaking, economic objectives, and unknown-profit separation', () => {
    const opts = { nowIso: NOW_ISO, organizationId: CARRIER_ORG, manualLoadedKm: '1800', manualEmptyKm: '50', finance: makeFullFinance() };
    const c1 = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000021', terms: { price: '3100.00' } }),
      vehicle: makeTractor(), trailer: makeTrailer(), driver: makeDriver(), openTrips: [], options: opts,
    });
    const c2 = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000022', terms: { price: '3900.00' } }),
      vehicle: makeTractor(), trailer: makeTrailer(), driver: makeDriver(), openTrips: [],
      options: { ...opts, vehicleDays: '10.00', manualEmptyKm: '120' }, // higher total profit, lower profit/day, more empty km
    });
    const cMissingFx = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000023', terms: { price: '4500.00', currency: 'TRY' } }),
      vehicle: makeTractor(), trailer: makeTrailer(), driver: makeDriver(), openTrips: [], options: opts,
    });

    assert.equal(cMissingFx.economic.comparable, false);
    assert.ok(cMissingFx.economic.missingCategories.includes('FX_MISSING'));

    const byTotalProfit = rankCandidates({ candidates: [cMissingFx, c1, c2], sortBy: 'total_profit' });
    assert.deepEqual(byTotalProfit.items.map(i => i.listing.id), [c2.listing.id, c1.listing.id, cMissingFx.listing.id]);

    const byProfitPerDay = rankCandidates({ candidates: [cMissingFx, c1, c2], sortBy: 'profit_per_day' });
    assert.deepEqual(byProfitPerDay.items.map(i => i.listing.id), [c1.listing.id, c2.listing.id, cMissingFx.listing.id]);

    const byEmptyKm = rankCandidates({ candidates: [c2, c1], sortBy: 'empty_km' });
    assert.deepEqual(byEmptyKm.items.map(i => i.listing.id), [c1.listing.id, c2.listing.id]);

    // Tie-breaking determinism across reversed input order
    const tieA = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000031' }),
      vehicle: makeTractor(), trailer: makeTrailer(), driver: makeDriver(), openTrips: [], options: opts,
    });
    const tieB = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000032' }),
      vehicle: makeTractor(), trailer: makeTrailer(), driver: makeDriver(), openTrips: [], options: opts,
    });
    const r1 = rankCandidates({ candidates: [tieB, tieA], sortBy: 'operational_fit' });
    const r2 = rankCandidates({ candidates: [tieA, tieB], sortBy: 'operational_fit' });
    assert.deepEqual(r1.items.map(i => i.listing.id), r2.items.map(i => i.listing.id));
    assert.equal(r1.items[0].listing.id, tieA.listing.id);
  });

  it('excludes U-class curves and straight-line distance from CPIE economic decisions', () => {
    const uCurveRes = evaluateCandidatePair({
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
        finance: makeFullFinance({ curve: { ...syntheticP02, source: SRC_U } }),
      },
    });
    assert.equal(uCurveRes.economic.comparable, false);
    assert.equal(uCurveRes.economic.evidence, 'U');
    assert.ok(uCurveRes.economic.explanations.includes('U_CLASS_CURVE_EXCLUDED'));

    // Straight-line coordinates exist, but no manualLoadedKm -> approximate distance labeled, NOT fed into CPIE
    const approxOnly = evaluateCandidatePair({
      listing: makeListing(),
      vehicle: makeTractor({ lastKnownCity: 'Bursa', lastKnownCountry: 'TR', lastKnownLat: 40.1885, lastKnownLng: 29.061 }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG, finance: makeFullFinance() },
    });
    assert.equal(approxOnly.location.distanceKind, 'UNAVAILABLE');
    assert.equal(approxOnly.location.emptyKm, null);
    assert.equal(approxOnly.location.loadedKm, null);
    assert.equal(approxOnly.location.timingVerified, false);
    assert.equal(approxOnly.economic.comparable, false);
    assert.ok(approxOnly.economic.missingCategories.includes('ROAD_DISTANCE_MISSING'));
    assert.ok(approxOnly.economic.missingCategories.includes('EMPTY_ROAD_DISTANCE_MISSING'));
  });

  it('computes return load incremental profit via CPIE without double-counting outbound costs', () => {
    const returnListing = makeListing({
      id: '40000000-0000-4000-8000-000000000040',
      terms: {
        title: 'Munich -> Istanbul Return',
        originCountry: 'DE',
        originCity: 'Munich',
        destinationCountry: 'TR',
        destinationCity: 'Istanbul',
        pickup: { start: '2026-12-20T18:00:00.000Z', end: '2026-12-20T22:00:00.000Z' },
        delivery: { start: '2026-12-23T12:00:00.000Z', end: '2026-12-23T18:00:00.000Z' },
        deadline: '2026-12-20T12:00:00.000Z',
        price: '2400.00',
      },
    });

    const ret = evaluateReturnLoadCandidate({
      listing: returnListing,
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        availableAfterIso: '2026-12-20T16:00:00.000Z',
        returnTargetCity: 'Istanbul',
        returnTargetCountry: 'TR',
        manualLoadedKm: '1800',
        manualEmptyKm: '50',
        baselineLoadedKm: '1800',
        baselineEmptyKm: '100',
        baselineEmptyReturnKm: '1800',
        returnPostEmptyKm: '0',
        baselinePayloadKg: 15000,
        baselineTrip: {
          id: '70000000-0000-4000-8000-000000000099',
          originCity: 'Istanbul',
          originCountry: 'TR',
          destinationCity: 'Munich',
          destinationCountry: 'DE',
          plannedPickup: '2026-12-17T08:00:00.000Z',
          plannedDelivery: '2026-12-20T16:00:00.000Z',
          revenue: '3200.00',
          currency: 'EUR',
          payloadKg: 15000,
          loadedKm: '1800',
          emptyKm: '100',
          emptyReturnKm: '1800',
          driveHours: '26',
          waitHours: '4',
          vehicleDays: '3.33',
        },
        finance: makeFullFinance({
          lines: [
            { category: 'ADBLUE', status: 'ESTIMATED', quantity: '20', unit: 'L', unitPrice: '0.60', currency: 'EUR', source: SRC_A },
            { category: 'TOLL', status: 'ESTIMATED', quantity: '3600', unit: 'km', unitPrice: '0.18', currency: 'EUR', source: SRC_A },
            { category: 'DRIVER', status: 'ESTIMATED', quantity: '6.33', unit: 'day', unitPrice: '150', currency: 'EUR', source: SRC_A },
            { category: 'MAINT', status: 'ESTIMATED', quantity: '3600', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: SRC_A },
            { category: 'TYRE', status: 'ESTIMATED', quantity: '3600', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: SRC_A },
            { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '80', currency: 'EUR', source: SRC_A },
            { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100', currency: 'EUR', source: SRC_A },
          ],
        }),
      },
    });

    assert.equal(ret.returnMatch.corridorAlignment, 'EXACT_TARGET_CITY');
    assert.equal(ret.returnMatch.deadheadSavingsClaimed, false);
    assert.equal(ret.returnEconomics.doubleCountingChecked, true);
    assert.equal(ret.returnEconomics.comparable, true);

    const revDiff = Number(ret.returnEconomics.revenueWithReturn) - Number(ret.returnEconomics.revenueWithoutReturn);
    const costDiff = Number(ret.returnEconomics.costWithReturn) - Number(ret.returnEconomics.costWithoutReturn);
    assert.equal(Number(ret.returnEconomics.incrementalProfit).toFixed(2), (revDiff - costDiff).toFixed(2));
  });

  it('ranks eligible alternative trucks by their own approach and never borrows the primary position', () => {
    const near = makeTractor({ lastKnownCity: 'Bursa' });
    const far = makeTractor({ id: '50000000-0000-4000-8000-000000000095', lastKnownCity: 'Ankara' });
    const unknown = makeTractor({ id: '50000000-0000-4000-8000-000000000096', lastKnownCity: 'Istanbul' });
    const alts = findAlternativeAssets({
      listing: makeListing(), vehicles: [unknown, far, near, makeTrailer()], drivers: [makeDriver()], openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG, manualEmptyKm: '0',
        manualLocation: { city: 'Lyon', country: 'FR', source: 'MANUAL' } },
      approachFor: motor => ({ manualEmptyKm: motor === near ? '0.4' : motor === far ? '450' : undefined }),
    });
    assert.deepEqual(alts.map(a => [a.approachCity, a.approachKm]), [['Bursa', 0.4], ['Ankara', 450], ['Istanbul', null]]);
  });

  it('marks ADR unverified as CONDITIONAL and suggests alternatives when primary vehicle fails', () => {
    const adrListing = makeListing({ terms: { adr: true } });
    const maintTractor = makeTractor({ status: 'MAINTENANCE' });
    const backupTractor = makeTractor({ id: '50000000-0000-4000-8000-000000000099', plate: '34 ALT 99' });

    const alts = findAlternativeAssets({
      listing: adrListing,
      vehicles: [maintTractor, backupTractor, makeTrailer()],
      drivers: [makeDriver()],
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
      excludeVehicleId: maintTractor.id,
    });
    assert.equal(alts.length, 1);
    assert.equal(alts[0].vehiclePlate, '34 ALT 99');
    assert.equal(alts[0].eligibilityStatus, 'CONDITIONAL');
    assert.ok(alts[0].reasons.some(r => r.code === 'ADR_CERTIFICATION_UNVERIFIED'));
  });

  it('enforces weights sum to 1.0 and property-based invariants over 100 generated scenarios', () => {
    const sum =
      DEFAULT_MATCHING_WEIGHTS.vehicleCapacity
      + DEFAULT_MATCHING_WEIGHTS.timingAvailability
      + DEFAULT_MATCHING_WEIGHTS.locationCorridor
      + DEFAULT_MATCHING_WEIGHTS.dataCompleteness;
    assert.ok(Math.abs(sum - 1) < 1e-9);

    // Deterministic seeded LCG PRNG
    let seed = 421337;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const fx: Exchange[] = [{ from: 'USD', to: 'EUR', rate: '0.92', date: '2026-12-15', source: SRC_A, kind: 'MANUAL' }];
    for (let i = 0; i < 100; i++) {
      const weight = 1000 + Math.floor(nextRand() * 35000);
      const price = (1200 + Math.floor(nextRand() * 4500)).toFixed(2);
      const emptyKm = String(Math.floor(nextRand() * 450));
      const candidate = evaluateCandidatePair({
        listing: makeListing({
          id: `40000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
          terms: { weightKg: weight, price, currency: nextRand() > 0.2 ? 'EUR' : 'USD' },
        }),
        vehicle: makeTractor({ payloadKg: nextRand() > 0.1 ? 24000 : null }),
        trailer: makeTrailer({ payloadKg: nextRand() > 0.1 ? 24000 : null }),
        driver: makeDriver({ status: nextRand() > 0.15 ? 'AVAILABLE' : 'ON_LEAVE' }),
        openTrips: [],
        options: {
          nowIso: NOW_ISO,
          organizationId: CARRIER_ORG,
          manualLoadedKm: '1200',
          manualEmptyKm: emptyKm,
          finance: makeFullFinance({ exchange: fx }),
        },
      });

      const score = candidate.operationalFit.score0To100;
      assert.ok(Number.isFinite(score) && score >= 0 && score <= 100);
      const b = candidate.operationalFit.breakdown;
      for (const dim of [b.vehicleCapacityScore, b.timingAvailabilityScore, b.locationCorridorScore, b.dataCompletenessScore]) {
        assert.ok(Number.isFinite(dim) && dim >= 0 && dim <= 1);
      }
      if (candidate.eligibility.status === 'INELIGIBLE') {
        assert.equal(score, 0);
      } else {
        const weighted = b.vehicleCapacityScore * b.weights.vehicleCapacity
          + b.timingAvailabilityScore * b.weights.timingAvailability
          + b.locationCorridorScore * b.weights.locationCorridor
          + b.dataCompletenessScore * b.weights.dataCompleteness;
        assert.equal(score, Number((weighted * 100).toFixed(2)));
      }
      if (weight > 24000) {
        assert.equal(candidate.eligibility.status, 'INELIGIBLE');
      }
    }
  });
});
