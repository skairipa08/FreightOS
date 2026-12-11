import type { LocationEvaluationResult, MatchingEvaluationOptions, MatchingListingInput, MatchingVehicleInput } from './types';

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine straight-line distance in km.
 * Explicitly labeled STRAIGHT_LINE_APPROXIMATE — never truck road km.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function normalizeCity(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase('en-US');
}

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

  const vLat = manualLoc?.lat ?? vehicle.lastKnownLat ?? null;
  const vLng = manualLoc?.lng ?? vehicle.lastKnownLng ?? null;
  const oLat = listing.originLat ?? null;
  const oLng = listing.originLng ?? null;

  let emptyKm: number | null = null;
  let distanceKind: LocationEvaluationResult['distanceKind'] = 'UNAVAILABLE';
  if (options.manualEmptyKm !== undefined) {
    const parsed = Number(options.manualEmptyKm);
    if (Number.isFinite(parsed) && parsed >= 0) {
      emptyKm = Math.round(parsed);
      distanceKind = 'USER_PROVIDED';
    }
  } else if (vLat !== null && vLng !== null && oLat !== null && oLng !== null) {
    emptyKm = haversineKm(vLat, vLng, oLat, oLng);
    distanceKind = 'STRAIGHT_LINE_APPROXIMATE';
  }

  let loadedKm: number | null = null;
  if (options.manualLoadedKm !== undefined) {
    const parsed = Number(options.manualLoadedKm);
    if (Number.isFinite(parsed) && parsed >= 0) {
      loadedKm = Math.round(parsed);
    }
  } else if (oLat !== null && oLng !== null && listing.destinationLat != null && listing.destinationLng != null) {
    loadedKm = haversineKm(oLat, oLng, listing.destinationLat, listing.destinationLng);
  }

  let corridorMatch: LocationEvaluationResult['corridorMatch'] = 'UNKNOWN';
  if (vehicleCity && vehicleCountry && normalizeCity(vehicleCity) === normalizeCity(terms.originCity)
    && vehicleCountry.toUpperCase() === terms.originCountry.toUpperCase()) {
    corridorMatch = 'SAME_CITY';
  } else if (vehicleCountry && vehicleCountry.toUpperCase() === terms.originCountry.toUpperCase()) {
    corridorMatch = 'SAME_COUNTRY';
  } else if (emptyKm !== null && emptyKm <= 300) {
    corridorMatch = 'PROXIMITY';
  }

  let score0To1 = 0;
  if (corridorMatch === 'SAME_CITY') {
    score0To1 = 1;
  } else if (emptyKm !== null) {
    // 0 km -> 1.0, 500+ km -> 0.1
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
    loadedKm,
    corridorMatch,
    timingVerified: false,
    score0To1: Number(score0To1.toFixed(4)),
  };
}
