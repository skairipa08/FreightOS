import type {
  RouteObjective,
  RoutingLocationInput,
  RoutingProviderId,
} from '@freightos/contracts';

/**
 * Binding Route & Distance Policy (Sprint 08.5 + Sprint 09):
 * - Great-circle / Haversine / crow-flies / straight-line distances MUST NEVER
 *   be computed or returned for operational matching, empty km, ETA, tolls, or CPIE.
 * - Unknown road distances stay UNAVAILABLE (never zero).
 * - Two different addresses in the same city NEVER assume 0 km automatically.
 */
export const BINDING_ROUTING_POLICY = {
  forbidHaversine: true,
  forbidStraightLineMultiplier: true,
  forbidCarRoutingForTrucks: true,
  forbidSameCityZeroAssumption: true,
  unknownDistanceStatus: 'UNAVAILABLE' as const,
} as const;

export function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export function normalizeLocationKey(loc: RoutingLocationInput): string {
  if (loc.gateLat != null && loc.gateLng != null) {
    return `${loc.kind}:gate:${loc.gateLat.toFixed(5)},${loc.gateLng.toFixed(5)}:${normalizeText(loc.country)}`;
  }
  if (loc.lat != null && loc.lng != null) {
    return `${loc.kind}:coord:${loc.lat.toFixed(5)},${loc.lng.toFixed(5)}:${normalizeText(loc.country)}`;
  }
  return [
    loc.kind,
    normalizeText(loc.addressLine),
    normalizeText(loc.postalCode),
    normalizeText(loc.city),
    normalizeText(loc.country),
    loc.selectedAlternativeId ?? '',
  ].join('|');
}

/**
 * Pure synchronous deterministic 64-hex digest (FNV-1a multi-lane) safe in both Node.js and browsers.
 * Never uses Math.random() or Date.now().
 */
export function deterministicDigest(input: string): string {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5];
  const lanes = [...seeds];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    for (let l = 0; l < lanes.length; l += 1) {
      let h = lanes[l] ^ ((code + l * 31) & 0xffff);
      h = Math.imul(h, 0x01000193);
      h ^= h >>> 13;
      lanes[l] = h >>> 0;
    }
  }
  return lanes.map(n => n.toString(16).padStart(8, '0')).join('');
}

export function computeGeometryFingerprint(points: ReadonlyArray<readonly [number, number]>): string {
  if (points.length === 0) return 'EMPTY_GEOMETRY';
  const serialized = points.map(([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`).join(';');
  return deterministicDigest(serialized);
}

export function buildRouteCacheKey(params: {
  origin: RoutingLocationInput;
  pickup: RoutingLocationInput;
  delivery: RoutingLocationInput;
  waypoints: ReadonlyArray<{ location: RoutingLocationInput; payloadDeltaKg: number; stopKind: string }>;
  vehicleProfileHash: string;
  payloadKg: number;
  departureBucketIso: string;
  objectives: readonly RouteObjective[];
  avoidTolls: boolean;
  avoidFerry: boolean;
  avoidCountries: readonly string[];
  providerId: RoutingProviderId;
  providerVersion: string;
}): string {
  const canonical = JSON.stringify({
    origin: normalizeLocationKey(params.origin),
    pickup: normalizeLocationKey(params.pickup),
    delivery: normalizeLocationKey(params.delivery),
    waypoints: params.waypoints.map(w => ({
      loc: normalizeLocationKey(w.location),
      delta: w.payloadDeltaKg,
      kind: w.stopKind,
    })),
    profile: params.vehicleProfileHash,
    payloadKg: params.payloadKg,
    isLoaded: params.payloadKg > 0,
    departureBucket: params.departureBucketIso.slice(0, 13), // hour bucket
    objectives: [...params.objectives].sort(),
    avoidTolls: params.avoidTolls,
    avoidFerry: params.avoidFerry,
    avoidCountries: [...params.avoidCountries].map(c => c.toUpperCase()).sort(),
    providerId: params.providerId,
    providerVersion: params.providerVersion,
  });
  return `rt_${deterministicDigest(canonical)}`;
}

export function areSameCityDifferentAddresses(a: RoutingLocationInput, b: RoutingLocationInput): boolean {
  if (!a.city || !b.city) return false;
  if (normalizeText(a.city) !== normalizeText(b.city)) return false;
  if ((a.country ?? '').toUpperCase() !== (b.country ?? '').toUpperCase()) return false;
  const addrA = normalizeText(a.addressLine ?? a.postalCode ?? '');
  const addrB = normalizeText(b.addressLine ?? b.postalCode ?? '');
  if (addrA && addrB && addrA !== addrB) return true;
  if (a.lat != null && b.lat != null && a.lng != null && b.lng != null) {
    return Math.abs(a.lat - b.lat) > 0.0005 || Math.abs(a.lng - b.lng) > 0.0005;
  }
  return true;
}
