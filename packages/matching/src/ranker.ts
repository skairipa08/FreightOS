import type {
  EligibilityStatus,
  MatchingAlternative,
  MatchingCandidate,
  MatchingSortObjective,
} from '@freightos/contracts';
import { evaluateEconomics } from './economics';
import { evaluateEligibility } from './eligibility';
import { evaluateLocation } from './location';
import { DEFAULT_MATCHING_WEIGHTS, MATCHING_POLICY_VERSION } from './policy';
import type {
  EligibilityEvaluationResult,
  EvidenceClass,
  LocationEvaluationResult,
  MatchingDriverInput,
  MatchingEvaluationOptions,
  MatchingListingInput,
  MatchingTripWindow,
  MatchingVehicleInput,
  RankedSearchOutput,
} from './types';

const ELIGIBILITY_ORDER: Record<EligibilityStatus, number> = {
  ELIGIBLE: 0,
  CONDITIONAL: 1,
  INELIGIBLE: 2,
};

const EVIDENCE_ORDER: Record<EvidenceClass, number> = {
  A: 0,
  B: 1,
  C: 2,
  U: 3,
};

const SCOPE_ORDER: Record<MatchingCandidate['economic']['economicScope'], number> = {
  FULL: 0,
  VARIABLE: 1,
  UNAVAILABLE: 2,
};

export function computeUrgency(listing: MatchingListingInput, nowIso: string): MatchingCandidate['urgency'] {
  const nowMs = Date.parse(nowIso);
  const deadlineMs = Date.parse(listing.terms.deadline);
  const pickupMs = Date.parse(listing.terms.pickup.start);
  const hoursToDeadline = Number.isFinite(deadlineMs) ? Number(((deadlineMs - nowMs) / 3_600_000).toFixed(1)) : null;
  const hoursToPickup = Number.isFinite(pickupMs) ? Number(((pickupMs - nowMs) / 3_600_000).toFixed(1)) : null;

  // Rounded display hours lose precision at both ends of the urgency window.
  const dueSoon = (time: number) => time > nowMs && time - nowMs <= 86_400_000;
  if (dueSoon(deadlineMs)) {
    return { urgent: true, reason: 'DEADLINE_SOON', hoursToDeadline, hoursToPickup };
  }
  if (dueSoon(pickupMs)) {
    return { urgent: true, reason: 'PICKUP_SOON', hoursToDeadline, hoursToPickup };
  }
  return { urgent: false, reason: null, hoursToDeadline, hoursToPickup };
}

/**
 * Computes deterministic 0-100 operational fit index.
 * Missing data weights are NEVER redistributed to inflate scores.
 * Score is NOT an AI probability percentage.
 */
export function computeOperationalFit(params: {
  eligibility: EligibilityEvaluationResult;
  location: LocationEvaluationResult;
  listing: MatchingListingInput;
  nowIso: string;
}): {
  operationalFit: MatchingCandidate['operationalFit'];
  completenessRatio: number;
} {
  const { eligibility, location, listing, nowIso } = params;
  const weights = DEFAULT_MATCHING_WEIGHTS;

  // 1. Vehicle & capacity fit [0, 1]
  let vehicleCapacityScore = 0;
  if (eligibility.status !== 'INELIGIBLE') {
    if (eligibility.capacityUtilization !== null) {
      vehicleCapacityScore = Number((0.4 + 0.6 * eligibility.capacityUtilization).toFixed(4));
    } else {
      vehicleCapacityScore = 0.25;
    }
  }

  // 2. Timing & availability fit [0, 1]
  let timingAvailabilityScore = 0;
  if (!eligibility.reasons.some(r => r.dimension === 'TIMING' && r.severity === 'HARD_FAIL')) {
    const nowMs = Date.parse(nowIso);
    const pickupMs = Date.parse(listing.terms.pickup.start);
    const hoursAway = Math.max(0, (pickupMs - nowMs) / 3_600_000);
    timingAvailabilityScore = Number(Math.max(0.4, Math.min(1, 1 - hoursAway / (24 * 14))).toFixed(4));
    if (eligibility.reasons.some(r => r.code === 'DRIVER_UNASSIGNED' || r.code === 'ACTIVE_TRIP_ETA_UNVERIFIED')) {
      timingAvailabilityScore = Number((timingAvailabilityScore * 0.7).toFixed(4));
    }
  }

  // 3. Location & corridor fit [0, 1]
  const locationCorridorScore = eligibility.status === 'INELIGIBLE' ? 0 : location.score0To1;

  // 4. Data completeness [0, 1] — explicit penalty for every missing field (never redistributed)
  const totalTrackedChecks = 5;
  let missingCount = eligibility.missingFields.length;
  if (location.source === 'UNAVAILABLE') missingCount += 1;
  if (listing.terms.price === null) missingCount += 1;
  const completenessRatio = Number(Math.max(0, 1 - missingCount / (totalTrackedChecks + 2)).toFixed(4));
  const dataCompletenessScore = completenessRatio;

  const rawScore =
    vehicleCapacityScore * weights.vehicleCapacity
    + timingAvailabilityScore * weights.timingAvailability
    + locationCorridorScore * weights.locationCorridor
    + dataCompletenessScore * weights.dataCompleteness;

  const clamped = Math.max(0, Math.min(100, Number((rawScore * 100).toFixed(2))));

  return {
    completenessRatio,
    operationalFit: {
      score0To100: eligibility.status === 'INELIGIBLE' ? 0 : clamped,
      isAiProbability: false,
      policyVersion: MATCHING_POLICY_VERSION,
      weightsExperimental: true,
      breakdown: {
        vehicleCapacityScore,
        timingAvailabilityScore,
        locationCorridorScore,
        dataCompletenessScore,
        weights: {
          vehicleCapacity: weights.vehicleCapacity,
          timingAvailability: weights.timingAvailability,
          locationCorridor: weights.locationCorridor,
          dataCompleteness: weights.dataCompleteness,
        },
      },
    },
  };
}

export function evaluateCandidatePair(params: {
  listing: MatchingListingInput;
  vehicle: MatchingVehicleInput;
  trailer: MatchingVehicleInput | null;
  driver: MatchingDriverInput | null;
  openTrips: readonly MatchingTripWindow[];
  options: MatchingEvaluationOptions;
  alternatives?: MatchingAlternative[];
}): MatchingCandidate {
  const { listing, vehicle, trailer, driver, openTrips, options, alternatives = [] } = params;
  const eligibility = evaluateEligibility({ listing, vehicle, trailer, driver, openTrips, options });
  const location = evaluateLocation({ listing, vehicle, options });
  const economic = evaluateEconomics({ listing, vehicle, trailer, location, options });
  const { operationalFit, completenessRatio } = computeOperationalFit({
    eligibility,
    location,
    listing,
    nowIso: options.nowIso,
  });
  const urgency = computeUrgency(listing, options.nowIso);

  const missingFields = Array.from(new Set([
    ...eligibility.missingFields,
    ...(location.source === 'UNAVAILABLE' ? ['vehicleLocation'] : []),
    ...economic.missingCategories.map(c => `economic:${c}`),
  ]));

  const combinedEvidence: EvidenceClass = eligibility.status === 'INELIGIBLE'
    ? 'U'
    : economic.comparable
      ? economic.evidence
      : eligibility.status === 'CONDITIONAL'
        ? 'C'
        : economic.evidence;

  return {
    listing: {
      id: listing.id,
      owner: listing.owner,
      version: listing.version,
      status: listing.status,
      direct: listing.recipientId !== null,
      mine: listing.organizationId === options.organizationId,
      terms: listing.terms,
      publishedAt: listing.publishedAt,
      saved: listing.saved,
      ...(listing.recipient ? { recipient: listing.recipient } : {}),
      ...(listing.myBidStatus ? { myBidStatus: listing.myBidStatus } : {}),
    },
    listingVersion: listing.version,
    vehicleId: vehicle.id,
    vehiclePlate: vehicle.plate,
    trailerId: trailer?.id ?? null,
    trailerPlate: trailer?.plate ?? null,
    driverId: driver?.id ?? null,
    driverName: driver ? `${driver.firstName} ${driver.lastName}` : null,
    eligibility: {
      status: eligibility.status,
      legalComplianceDisclaimer: 'NOT_FULL_LEGAL_COMPLIANCE',
      reasons: eligibility.reasons,
    },
    operationalFit,
    economic,
    location: {
      vehicleCity: location.vehicleCity,
      vehicleCountry: location.vehicleCountry,
      recordedAt: location.recordedAt,
      source: location.source,
      distanceKind: location.distanceKind,
      emptyKm: location.emptyKm,
      emptyKmExplicitZero: location.emptyKmExplicitZero,
      loadedKm: location.loadedKm,
      corridorMatch: location.corridorMatch,
      timingVerified: false,
    },
    dataConfidence: {
      evidence: combinedEvidence,
      completenessRatio,
      missingFields,
    },
    urgency,
    alternatives,
    recommendationOnly: true,
  };
}

export function findAlternativeAssets(params: {
  approachFor?: (motor: MatchingVehicleInput, trailer: MatchingVehicleInput | null) =>
    Pick<MatchingEvaluationOptions, 'lastTripDestination' | 'manualEmptyKm'>;
  listing: MatchingListingInput;
  vehicles: readonly MatchingVehicleInput[];
  drivers: readonly MatchingDriverInput[];
  openTrips: readonly MatchingTripWindow[];
  options: MatchingEvaluationOptions;
  excludeVehicleId?: string;
  limit?: number;
}): MatchingAlternative[] {
  const { listing, vehicles, drivers, openTrips, options, excludeVehicleId, limit = 3 } = params;
  const motorVehicles = vehicles.filter(v => v.type !== 'TRAILER' && v.id !== excludeVehicleId && v.archivedAt === null);
  const trailers = vehicles.filter(v => v.type === 'TRAILER' && v.archivedAt === null);
  const availableDrivers = drivers.filter(d => d.archivedAt === null && d.status === 'AVAILABLE');
  const defaultDriver = availableDrivers[0] ?? null;

  const alternatives: MatchingAlternative[] = [];
  for (const motor of motorVehicles) {
    const candidateTrailers: Array<MatchingVehicleInput | null> = motor.type === 'TRACTOR' ? trailers : motor.space?.maxTowKg?[null,...trailers.filter(t=>t.space?.couplingRef===motor.space?.couplingRef)]:[null];
    for (const tr of candidateTrailers) {
      const eligibility = evaluateEligibility({
        listing,
        vehicle: motor,
        trailer: tr,
        driver: defaultDriver,
        openTrips,
        options,
      });
      if (eligibility.status === 'INELIGIBLE') continue;
      // A selected vehicle's position and distance never belong to another truck.
      const approach = params.approachFor?.(motor, tr);
      const location = evaluateLocation({ listing, vehicle: motor, options: {
        nowIso: options.nowIso, organizationId: options.organizationId, ...approach,
      } });
      const { operationalFit } = computeOperationalFit({
        eligibility,
        location,
        listing,
        nowIso: options.nowIso,
      });
      alternatives.push({
        approachCity: location.vehicleCity, approachKm: location.emptyKm === null ? null : Number(approach?.manualEmptyKm),
        vehicleId: motor.id,
        vehiclePlate: motor.plate,
        vehicleType: motor.type,
        trailerId: tr?.id ?? null,
        trailerPlate: tr?.plate ?? null,
        driverId: defaultDriver?.id ?? null,
        driverName: defaultDriver ? `${defaultDriver.firstName} ${defaultDriver.lastName}` : null,
        eligibilityStatus: eligibility.status,
        operationalFitScore: operationalFit.score0To100,
        reasons: eligibility.reasons,
      });
    }
  }

  alternatives.sort((a, b) => {
    const tierDiff = ELIGIBILITY_ORDER[a.eligibilityStatus] - ELIGIBILITY_ORDER[b.eligibilityStatus];
    if (tierDiff !== 0) return tierDiff;
    if (a.approachKm != null && b.approachKm != null && a.approachKm !== b.approachKm) return a.approachKm - b.approachKm;
    if ((a.approachKm == null) !== (b.approachKm == null)) return a.approachKm == null ? 1 : -1;
    if (b.operationalFitScore !== a.operationalFitScore) return b.operationalFitScore - a.operationalFitScore;
    const vidDiff = a.vehicleId.localeCompare(b.vehicleId, 'en');
    if (vidDiff !== 0) return vidDiff;
    return (a.trailerId ?? '').localeCompare(b.trailerId ?? '', 'en');
  });

  return alternatives.slice(0, limit);
}

function compareEconomicDescending(
  aEcon: MatchingCandidate['economic'],
  aValue: string | null,
  bEcon: MatchingCandidate['economic'],
  bValue: string | null,
): number {
  // Never mix VARIABLE or UNAVAILABLE economic scopes against FULL economic cost comparability
  const aFullComparable = aEcon.comparable && aEcon.economicScope === 'FULL' && !aEcon.syntheticDistanceUsed;
  const bFullComparable = bEcon.comparable && bEcon.economicScope === 'FULL' && !bEcon.syntheticDistanceUsed;
  if (aFullComparable !== bFullComparable) return aFullComparable ? -1 : 1;

  const scopeDiff = SCOPE_ORDER[aEcon.economicScope] - SCOPE_ORDER[bEcon.economicScope];
  if (scopeDiff !== 0) return scopeDiff;

  if (!aFullComparable || aValue === null || bValue === null) return 0;
  const diff = Number(bValue) - Number(aValue);
  return diff === 0 ? 0 : diff > 0 ? 1 : -1;
}

export function compareCandidates(a: MatchingCandidate, b: MatchingCandidate, sortBy: MatchingSortObjective): number {
  // 1. Mandatory eligibility tier ALWAYS dominates (ELIGIBLE < CONDITIONAL < INELIGIBLE)
  const tierDiff = ELIGIBILITY_ORDER[a.eligibility.status] - ELIGIBILITY_ORDER[b.eligibility.status];
  if (tierDiff !== 0) return tierDiff;

  // 2. Primary user sort objective
  let primaryDiff = 0;
  switch (sortBy) {
    case 'total_profit':
      primaryDiff = compareEconomicDescending(a.economic, a.economic.profit, b.economic, b.economic.profit);
      break;
    case 'profit_per_day':
      primaryDiff = compareEconomicDescending(a.economic, a.economic.profitPerDay, b.economic, b.economic.profitPerDay);
      break;
    case 'profit_margin':
      primaryDiff = compareEconomicDescending(a.economic, a.economic.margin, b.economic, b.economic.margin);
      break;
    case 'empty_km': {
      const aKnown = a.location.emptyKm !== null && a.location.distanceKind !== 'UNAVAILABLE';
      const bKnown = b.location.emptyKm !== null && b.location.distanceKind !== 'UNAVAILABLE';
      if (aKnown !== bKnown) primaryDiff = aKnown ? -1 : 1;
      else if (aKnown && bKnown) primaryDiff = a.location.emptyKm! - b.location.emptyKm!;
      break;
    }
    case 'upcoming_pickup':
      primaryDiff = Date.parse(a.listing.terms.pickup.start) - Date.parse(b.listing.terms.pickup.start);
      break;
    case 'operational_fit':
    default:
      primaryDiff = b.operationalFit.score0To100 - a.operationalFit.score0To100;
      break;
  }
  if (primaryDiff !== 0) return primaryDiff;

  // 3. Deterministic tie-breakers
  if (a.urgency.urgent !== b.urgency.urgent) return a.urgency.urgent ? -1 : 1;
  if (a.urgency.urgent && b.urgency.urgent) {
    const due = (candidate: MatchingCandidate) => Date.parse(candidate.urgency.reason === 'DEADLINE_SOON'
      ? candidate.listing.terms.deadline : candidate.listing.terms.pickup.start);
    const urgencyDiff = due(a) - due(b);
    if (urgencyDiff !== 0) return urgencyDiff;
  }
  if (b.operationalFit.score0To100 !== a.operationalFit.score0To100) {
    return b.operationalFit.score0To100 - a.operationalFit.score0To100;
  }
  const aEmpty = a.location.emptyKm ?? Number.POSITIVE_INFINITY;
  const bEmpty = b.location.emptyKm ?? Number.POSITIVE_INFINITY;
  if (aEmpty !== bEmpty) return aEmpty - bEmpty;

  const evDiff = EVIDENCE_ORDER[a.dataConfidence.evidence] - EVIDENCE_ORDER[b.dataConfidence.evidence];
  if (evDiff !== 0) return evDiff;

  const listingDiff = a.listing.id.localeCompare(b.listing.id, 'en');
  if (listingDiff !== 0) return listingDiff;

  const vehicleDiff = a.vehicleId.localeCompare(b.vehicleId, 'en');
  if (vehicleDiff !== 0) return vehicleDiff;

  return (a.trailerId ?? '').localeCompare(b.trailerId ?? '', 'en');
}

export function rankCandidates(params: {
  candidates: readonly MatchingCandidate[];
  sortBy: MatchingSortObjective;
  includeConditional?: boolean;
  includeIneligible?: boolean;
}): RankedSearchOutput {
  const { candidates, sortBy, includeConditional = true, includeIneligible = false } = params;
  const counts = {
    eligible: 0,
    conditional: 0,
    ineligible: 0,
  };
  for (const item of candidates) {
    if (item.eligibility.status === 'ELIGIBLE') counts.eligible += 1;
    else if (item.eligibility.status === 'CONDITIONAL') counts.conditional += 1;
    else counts.ineligible += 1;
  }

  const filtered = candidates.filter(c => {
    if (c.eligibility.status === 'CONDITIONAL' && !includeConditional) return false;
    if (c.eligibility.status === 'INELIGIBLE' && !includeIneligible) return false;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => compareCandidates(a, b, sortBy));
  return { items: sorted, counts };
}
