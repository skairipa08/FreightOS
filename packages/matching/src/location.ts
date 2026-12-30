import type { LocationEvaluationResult, MatchingEvaluationOptions, MatchingListingInput, MatchingVehicleInput } from './types';

function normalizeCity(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase('en-US');
}

/**
 * Evaluates recorded asset location and candidate-scoped road distance.
 * Binding Route & Distance Decision:
 * - Great-circle Haversine / straight-line / crow-flies distances MUST NEVER
 *   be computed or returned for operational matching, empty km, or CPIE.
 * - Being in the same city NEVER automatically sets emptyKm = 0.
 * - Unknown road distances remain `null` with distanceKind `'UNAVAILABLE'`.
 */
export function evaluateLocation(params: {
  listing: MatchingListingInput;
  vehicle: MatchingVehicleInput;
  options: MatchingEvaluationOptions;
}): LocationEvaluationResult {
  const { listing, vehicle, options } = params;
  const terms = listing.terms;

  const manualLoc = options.manualLocation ?? null;
  const vehicleCity = manualLoc?.city ?? vehicle.lastKnownCity ?? options.lastTripDestination?.city ?? null;
  const vehicleCountry = manualLoc?.country ?? vehicle.lastKnownCountry ?? options.lastTripDestination?.country ?? null;
  const recordedAt = manualLoc?.recordedAt ?? vehicle.locationRecordedAt ?? options.lastTripDestination?.recordedAt ?? null;
  const source: LocationEvaluationResult['source'] = manualLoc
    ? manualLoc.source
    : vehicle.lastKnownCity && vehicle.lastKnownCountry
      ? (vehicle.locationSource ?? 'MANUAL')
      : options.lastTripDestination
        ? 'LAST_TRIP_DESTINATION'
        : 'UNAVAILABLE';

  let emptyKm: number | null = null;
  let emptyKmExplicitZero = false;
  let distanceKind: LocationEvaluationResult['distanceKind'] = 'UNAVAILABLE';
  if (options.manualEmptyKm !== undefined) {
    const parsed = Number(options.manualEmptyKm);
    if (Number.isFinite(parsed) && parsed >= 0) {
      emptyKm = options.distanceSource === 'PROVIDER_TRUCK_ROUTE' ? parsed : Math.round(parsed);
      emptyKmExplicitZero = parsed === 0;
      distanceKind = options.distanceSource ?? 'USER_PROVIDED';
    }
  }

  let loadedKm: number | null = null;
  if (options.manualLoadedKm !== undefined) {
    const parsed = Number(options.manualLoadedKm);
    if (Number.isFinite(parsed) && parsed >= 0) {
      loadedKm = Math.round(parsed);
    }
  }

  let corridorMatch: LocationEvaluationResult['corridorMatch'] = 'UNKNOWN';
  if (
    vehicleCity && vehicleCountry
    && normalizeCity(vehicleCity) === normalizeCity(terms.originCity)
    && vehicleCountry.toUpperCase() === terms.originCountry.toUpperCase()
  ) {
    corridorMatch = 'SAME_CITY';
  } else if (vehicleCountry && vehicleCountry.toUpperCase() === terms.originCountry.toUpperCase()) {
    corridorMatch = 'SAME_COUNTRY';
  } else if (emptyKm !== null) {
    corridorMatch = 'ROAD_DISTANCE_KNOWN';
  }

  let score0To1 = 0;
  if (corridorMatch === 'SAME_CITY') {
    score0To1 = 1;
  } else if (emptyKm !== null) {
    // Verified/user-provided road empty km: 0 km -> 1.0, 500+ km -> 0.1
    score0To1 = Math.max(0.1, Math.min(1, 1 - emptyKm / 550));
  } else if (corridorMatch === 'SAME_COUNTRY') {
    score0To1 = 0.6;
  } else if (source !== 'UNAVAILABLE') {
    score0To1 = 0.25;
  }

  return {
    vehicleCity,
    vehicleCountry,
    recordedAt,
    source,
    distanceKind,
    emptyKm,
    emptyKmExplicitZero,
    loadedKm,
    corridorMatch,
    timingVerified: false,
    score0To1: Number(score0To1.toFixed(4)),
  };
}
