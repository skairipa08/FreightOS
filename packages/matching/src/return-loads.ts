import type { ReturnLoadCandidate } from '@freightos/contracts';
import { evaluateReturnLoadEconomics } from './economics';
import { compareCandidates, evaluateCandidatePair } from './ranker';
import type {
  MatchingDriverInput,
  MatchingListingInput,
  MatchingTripWindow,
  MatchingVehicleInput,
  ReturnLoadEvaluationOptions,
} from './types';

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase('en-US');
}

export function evaluateReturnLoadCandidate(params: {
  listing: MatchingListingInput;
  vehicle: MatchingVehicleInput;
  trailer: MatchingVehicleInput | null;
  driver: MatchingDriverInput | null;
  openTrips: readonly MatchingTripWindow[];
  options: ReturnLoadEvaluationOptions;
}): ReturnLoadCandidate {
  const { listing, vehicle, trailer, driver, openTrips, options } = params;
  const baseCandidate = evaluateCandidatePair({
    listing,
    vehicle,
    trailer,
    driver,
    openTrips,
    options,
  });

  const targetCity = options.returnTargetCity ?? options.baselineTrip?.originCity ?? null;
  const targetCountry = options.returnTargetCountry ?? options.baselineTrip?.originCountry ?? null;

  const validApproachKm =
    baseCandidate.location.distanceKind !== 'UNAVAILABLE'
    && baseCandidate.location.emptyKm !== null
    && Number.isFinite(baseCandidate.location.emptyKm)
    && baseCandidate.location.emptyKm >= 0
      ? baseCandidate.location.emptyKm
      : null;

  let corridorAlignment: ReturnLoadCandidate['returnMatch']['corridorAlignment'] = 'OPEN_DIRECTION';
  if (
    targetCity && targetCountry
    && normalize(listing.terms.destinationCity) === normalize(targetCity)
    && listing.terms.destinationCountry.toUpperCase() === targetCountry.toUpperCase()
  ) {
    corridorAlignment = 'EXACT_TARGET_CITY';
  } else if (targetCountry && listing.terms.destinationCountry.toUpperCase() === targetCountry.toUpperCase()) {
    corridorAlignment = 'TARGET_COUNTRY';
  } else if (validApproachKm !== null && validApproachKm <= (options.maxDetourKm ?? 250)) {
    corridorAlignment = 'ROAD_CORRIDOR';
  }

  // Binding Rule: Never fall back to Haversine straight-line distance for return detour.
  const detourKmRoad = validApproachKm;
  const distanceKind = validApproachKm !== null ? baseCandidate.location.distanceKind : 'UNAVAILABLE';

  const returnEconomics = evaluateReturnLoadEconomics({
    listing,
    vehicle,
    trailer,
    location: {
      ...baseCandidate.location,
      score0To1: 0,
    },
    options,
  });

  return {
    ...baseCandidate,
    returnMatch: {
      corridorAlignment,
      detourKmRoad,
      distanceKind,
      deadheadSavingsClaimed: false,
      availableAfterTripAt: options.availableAfterIso ?? null,
    },
    returnEconomics,
  };
}

const ALIGNMENT_ORDER: Record<ReturnLoadCandidate['returnMatch']['corridorAlignment'], number> = {
  EXACT_TARGET_CITY: 0,
  TARGET_COUNTRY: 1,
  ROAD_CORRIDOR: 2,
  OPEN_DIRECTION: 3,
};

export function rankReturnLoadCandidates(candidates: readonly ReturnLoadCandidate[]): ReturnLoadCandidate[] {
  return [...candidates].sort((a, b) => {
    const baseDiff = compareCandidates(a, b, 'operational_fit');
    if (a.eligibility.status !== b.eligibility.status) return baseDiff;

    const alignDiff = ALIGNMENT_ORDER[a.returnMatch.corridorAlignment] - ALIGNMENT_ORDER[b.returnMatch.corridorAlignment];
    if (alignDiff !== 0) return alignDiff;

    if (a.returnEconomics.comparable !== b.returnEconomics.comparable) {
      return a.returnEconomics.comparable ? -1 : 1;
    }
    if (
      a.returnEconomics.comparable && b.returnEconomics.comparable
      && a.returnEconomics.economicScope === 'FULL' && b.returnEconomics.economicScope === 'FULL'
      && a.returnEconomics.incrementalProfit !== null && b.returnEconomics.incrementalProfit !== null
    ) {
      const diff = Number(b.returnEconomics.incrementalProfit) - Number(a.returnEconomics.incrementalProfit);
      if (Number.isFinite(diff) && diff !== 0) return diff > 0 ? 1 : -1;
    }
    return baseDiff;
  });
}
