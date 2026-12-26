import { isValidLngLat, validateContinuousLineCoords, type LngLat } from './map-config';

export const MAX_CONTINUOUS_LEG_GAP_M = 150;

export interface PlaybackIndex {
  coords: LngLat[];
  /** Cumulative relative progress along the road polyline (strictly 0..1). */
  fractions: number[];
  /** Total authoritative road distance from the routing engine (Valhalla). */
  totalDistanceKm: number;
  /** Number of vertices in the indexed polyline. */
  pointCount: number;
}

export interface PlaybackSample {
  position: LngLat;
  /** Compass bearing in degrees [0, 360), clockwise from north. */
  bearing: number;
  /** Normalized progress in [0, 1]. */
  progress: number;
  /** Vertex index immediately before the interpolated sample. */
  segmentIndex: number;
  /** Authoritative completed distance scaled from Valhalla totalDistanceKm. */
  completedKm: number;
  /** Authoritative remaining distance scaled from Valhalla totalDistanceKm. */
  remainingKm: number;
  /** Route polyline already traversed up to `position`. */
  completedCoords: LngLat[];
  /** Route polyline remaining ahead from `position`. */
  remainingCoords: LngLat[];
}

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Local equirectangular step weight strictly for smooth animation interpolation between
 * dense consecutive road vertices (~10-40 m apart) returned by Valhalla.
 * NEVER used for routing, matching, empty km, economic ranking, or displayed total distance.
 */
function stepWeight(a: LngLat, b: LngLat): number {
  const meanLatRad = ((a[1] + b[1]) * 0.5) * DEG_TO_RAD;
  const dx = (b[0] - a[0]) * DEG_TO_RAD * Math.cos(meanLatRad) * EARTH_RADIUS_M;
  const dy = (b[1] - a[1]) * DEG_TO_RAD * EARTH_RADIUS_M;
  return Math.hypot(dx, dy);
}

/**
 * Computes initial compass bearing (degrees clockwise from North, 0..360) between two road vertices.
 */
export function computeBearing(from: LngLat, to: LngLat): number {
  const lat1 = from[1] * DEG_TO_RAD;
  const lat2 = to[1] * DEG_TO_RAD;
  const dLng = (to[0] - from[0]) * DEG_TO_RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/**
 * Shortest-angle linear interpolation between two compass bearings (avoids 359° -> 1° spin).
 */
export function lerpBearing(a: number, b: number, t: number): number {
  const delta = ((((b - a) % 360) + 540) % 360) - 180;
  return ((a + delta * t) + 360) % 360;
}

/**
 * Validates and joins multi-leg geometries strictly for continuous truck playback.
 * Returns `null` if ANY leg is malformed (contains an invalid coordinate or < 2 vertices)
 * OR if consecutive legs are disconnected beyond `maxGapMeters`.
 */
export function joinContinuousLegs(
  legs: ReadonlyArray<{ geometry: ReadonlyArray<readonly [number, number]> }> | undefined | null,
  maxGapMeters = MAX_CONTINUOUS_LEG_GAP_M,
): LngLat[] | null {
  if (!legs || legs.length === 0) return null;
  const combined: LngLat[] = [];
  for (let i = 0; i < legs.length; i += 1) {
    const validated = validateContinuousLineCoords(legs[i].geometry);
    if (!validated) return null;
    if (combined.length > 0) {
      const prevEnd = combined[combined.length - 1];
      const nextStart = validated[0];
      if (stepWeight(prevEnd, nextStart) > maxGapMeters) {
        return null;
      }
    }
    for (const pt of validated) {
      const prev = combined[combined.length - 1];
      if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
        combined.push(pt);
      }
    }
  }
  return combined.length >= 2 ? combined : null;
}

/**
 * Indexes an authoritative continuous road geometry polyline for constant-speed visual playback.
 * Returns `null` if ANY vertex is invalid `[lng, lat]`, fewer than 2 vertices remain,
 * or total distance is non-positive (never skips malformed intermediate vertices).
 */
export function createPlaybackIndex(
  rawCoords: ReadonlyArray<readonly [number, number]>,
  authoritativeTotalDistanceKm: number,
): PlaybackIndex | null {
  if (!Number.isFinite(authoritativeTotalDistanceKm) || authoritativeTotalDistanceKm <= 0) {
    return null;
  }
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
    return null;
  }
  const coords: LngLat[] = [];
  for (const pt of rawCoords) {
    if (!isValidLngLat(pt)) return null;
    const prev = coords[coords.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      coords.push([pt[0], pt[1]]);
    }
  }
  if (coords.length < 2) return null;

  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    total += stepWeight(coords[i - 1], coords[i]);
    cum.push(total);
  }
  if (total <= 0) return null;

  const fractions = cum.map(d => d / total);
  fractions[fractions.length - 1] = 1;
  return {
    coords,
    fractions,
    totalDistanceKm: authoritativeTotalDistanceKm,
    pointCount: coords.length,
  };
}

/**
 * Samples interpolated truck position, bearing, authoritative distance readout,
 * and split completed/remaining geometries at normalized progress `t ∈ [0, 1]`.
 */
export function samplePlayback(index: PlaybackIndex, rawProgress: number): PlaybackSample {
  const progress = Math.max(0, Math.min(1, Number.isFinite(rawProgress) ? rawProgress : 0));
  const { coords, fractions, totalDistanceKm } = index;
  const lastIdx = coords.length - 1;

  if (progress <= 0) {
    return {
      position: [coords[0][0], coords[0][1]],
      bearing: computeBearing(coords[0], coords[1]),
      progress: 0,
      segmentIndex: 0,
      completedKm: 0,
      remainingKm: totalDistanceKm,
      completedCoords: [coords[0]],
      remainingCoords: coords.slice(),
    };
  }
  if (progress >= 1) {
    return {
      position: [coords[lastIdx][0], coords[lastIdx][1]],
      bearing: computeBearing(coords[lastIdx - 1], coords[lastIdx]),
      progress: 1,
      segmentIndex: lastIdx - 1,
      completedKm: totalDistanceKm,
      remainingKm: 0,
      completedCoords: coords.slice(),
      remainingCoords: [coords[lastIdx]],
    };
  }

  // Binary search for segment containing `progress`
  let lo = 0;
  let hi = lastIdx - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fractions[mid] <= progress) lo = mid;
    else hi = mid - 1;
  }

  const segStart = fractions[lo];
  const segEnd = fractions[lo + 1];
  const span = segEnd - segStart;
  const localT = span > 0 ? (progress - segStart) / span : 0;

  const a = coords[lo];
  const b = coords[lo + 1];
  const position: LngLat = [
    a[0] + (b[0] - a[0]) * localT,
    a[1] + (b[1] - a[1]) * localT,
  ];

  // Smooth bearing slightly across vertex transitions using lookahead segment
  const segBearing = computeBearing(a, b);
  let bearing = segBearing;
  if (lo < lastIdx - 1 && localT > 0.65) {
    const nextBearing = computeBearing(b, coords[lo + 2]);
    bearing = lerpBearing(segBearing, nextBearing, (localT - 0.65) / 0.35 * 0.5);
  } else if (lo > 0 && localT < 0.35) {
    const prevBearing = computeBearing(coords[lo - 1], a);
    bearing = lerpBearing(prevBearing, segBearing, 0.5 + (localT / 0.35) * 0.5);
  }

  const completedCoords = coords.slice(0, lo + 1);
  completedCoords.push(position);
  const remainingCoords: LngLat[] = [position, ...coords.slice(lo + 1)];

  const completedKm = totalDistanceKm * progress;
  const remainingKm = Math.max(0, totalDistanceKm - completedKm);

  return {
    position,
    bearing,
    progress,
    segmentIndex: lo,
    completedKm,
    remainingKm,
    completedCoords,
    remainingCoords,
  };
}
