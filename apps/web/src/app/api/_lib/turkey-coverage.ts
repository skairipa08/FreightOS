import rawBoundary from './turkey-osm-boundary.json';

interface OsmBoundaryFile {
  source: string;
  osmRelationId: number;
  osmPbfMd5: string;
  license: string;
  attribution: string;
  simplifyToleranceDeg: number;
  rawVertexCount: number;
  vertexCount: number;
  bbox: [number, number, number, number];
  polygons: number[][][][];
}

const BOUNDARY = rawBoundary as unknown as OsmBoundaryFile;

/**
 * Authoritative OSM-derived Türkiye national administrative boundary metadata.
 * Extracted from OpenStreetMap relation/174737 (ISO3166-1=TR, admin_level=2)
 * in Geofabrik turkey-latest.osm.pbf (MD5 a1a0119710114b7ca5b20ec9da4b2c0d).
 *
 * NOTE: Used strictly for coverage admission gating — NEVER for routing,
 * distance, empty-km, or CPIE math.
 */
export const TURKEY_BOUNDARY_METADATA = {
  source: BOUNDARY.source,
  osmRelationId: BOUNDARY.osmRelationId,
  osmPbfMd5: BOUNDARY.osmPbfMd5,
  license: BOUNDARY.license,
  attribution: BOUNDARY.attribution,
  simplifyToleranceDeg: BOUNDARY.simplifyToleranceDeg,
  rawVertexCount: BOUNDARY.rawVertexCount,
  vertexCount: BOUNDARY.vertexCount,
} as const;

export const TURKEY_OUTER_BBOX: [number, number, number, number] = [
  BOUNDARY.bbox[0],
  BOUNDARY.bbox[1],
  BOUNDARY.bbox[2],
  BOUNDARY.bbox[3],
];

// Matches the Douglas-Peucker simplification tolerance (~111 m) so valid border
// gates/coastal roads inside the raw 72,929-vertex OSM relation are never falsely
// clipped, while neighboring foreign cities/islands remain strictly excluded.
const EDGE_TOLERANCE_DEG = BOUNDARY.simplifyToleranceDeg;
const EDGE_TOLERANCE_SQ = EDGE_TOLERANCE_DEG * EDGE_TOLERANCE_DEG;

function pointInRing(lat: number, lng: number, ring: ReadonlyArray<ReadonlyArray<number>>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function isNearRingEdge(lat: number, lng: number, ring: ReadonlyArray<ReadonlyArray<number>>): boolean {
  for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i][0];
    const ay = ring[i][1];
    const bx = ring[i + 1][0];
    const by = ring[i + 1][1];
    const dx = bx - ax;
    const dy = by - ay;
    const d2 = dx * dx + dy * dy;
    let cx = ax;
    let cy = ay;
    if (d2 > 0) {
      const t = Math.max(0, Math.min(1, ((lng - ax) * dx + (lat - ay) * dy) / d2));
      cx = ax + t * dx;
      cy = ay + t * dy;
    }
    const ex = lng - cx;
    const ey = lat - cy;
    if (ex * ex + ey * ey <= EDGE_TOLERANCE_SQ) {
      return true;
    }
  }
  return false;
}

export function isInsideTurkeyPolygon(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (
    lng < TURKEY_OUTER_BBOX[0] - EDGE_TOLERANCE_DEG
    || lng > TURKEY_OUTER_BBOX[2] + EDGE_TOLERANCE_DEG
    || lat < TURKEY_OUTER_BBOX[1] - EDGE_TOLERANCE_DEG
    || lat > TURKEY_OUTER_BBOX[3] + EDGE_TOLERANCE_DEG
  ) {
    return false;
  }
  for (const polygon of BOUNDARY.polygons) {
    const outer = polygon[0];
    if (!outer) continue;
    if (pointInRing(lat, lng, outer)) {
      let inHole = false;
      for (let h = 1; h < polygon.length; h++) {
        if (pointInRing(lat, lng, polygon[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
    if (isNearRingEdge(lat, lng, outer)) {
      return true;
    }
  }
  return false;
}
