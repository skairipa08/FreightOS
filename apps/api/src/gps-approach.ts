// Do not let a cached city route stand in for a device fix.
export function matchesDeviceStart(fix: { lat: number; lng: number }, route: {
  providerUsed?: string | null;
  alternatives: readonly {
    emptyDistanceKm: number;
    legs: readonly { legKind: string; distanceKm: number; origin: { lat?: number | null; lng?: number | null } }[];
  }[];
}) {
  return route.providerUsed === 'CUSTOM' && route.alternatives.length > 0 && route.alternatives.every(alt => {
    const first = alt.legs[0];
    return first?.legKind === 'EMPTY_APPROACH' && first.distanceKm > 0 &&
      Math.abs(first.distanceKm - alt.emptyDistanceKm) < 0.01 &&
      first.origin.lat?.toFixed(3) === fix.lat.toFixed(3) && first.origin.lng?.toFixed(3) === fix.lng.toFixed(3);
  });
}
