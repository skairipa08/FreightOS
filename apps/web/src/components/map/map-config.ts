export type LngLat = [number, number];

export type MapTheme = 'dark' | 'light';
export type MapCameraMode = '2d' | '3d';

export interface MapViewportPreset {
  id: string;
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
}

export interface MapHealthInfo {
  status: 'ok' | 'unavailable';
  pmtilesReady: boolean;
  tilesUrl?: string;
  datasetId?: string;
  region?: string;
  regionLabel?: string;
  schema?: string;
  coverageBbox?: [number, number, number, number];
  minzoom?: number;
  maxzoom?: number;
  sizeBytes?: number;
  sha256?: string;
  osmMd5?: string;
  osmMd5Verified?: boolean;
  attribution?: string;
  license?: string;
  terrainConfigured?: boolean;
  terrainUrl?: string | null;
  buildingHeightsNote?: string;
}

export const MAP_CONFIG = {
  /** Served via Next.js HTTP Range Request endpoint locally; swap to CDN/Caddy via NEXT_PUBLIC_PMTILES_URL in production. */
  defaultPmtilesUrl: process.env.NEXT_PUBLIC_PMTILES_URL || '/api/map-tiles/active.pmtiles',
  healthUrl: '/api/map-tiles/health',
  /** Self-hosted SIL OFL Noto Sans PBF glyphs supporting Turkish characters (İ, ı, Ş, ş, Ğ, ğ, Ü, ü, Ö, ö, Ç, ç). */
  glyphsUrl: '/map-fonts/{fontstack}/{range}.pbf',
  /** Optional licensed DEM terrain endpoint (Terrarium RGB format). Null by default — never silently calls public servers. */
  terrainTilesUrl: process.env.NEXT_PUBLIC_TERRAIN_TILES_URL || null,
  osmAttribution: '© OpenMapTiles © OpenStreetMap contributors · ODbL',
  extendedAttribution: '© OpenMapTiles (CC-BY) · © OpenStreetMap contributors (ODbL) · Valhalla (MIT) · MapLibre GL',
  demoCorridorBounds: [
    [30.15, 40.55],
    [31.50, 41.15],
  ] as [LngLat, LngLat],
  turkeyBounds: [
    [25.5, 35.8],
    [44.9, 42.2],
  ] as [LngLat, LngLat],
  trBgBounds: [
    [22.3, 35.8],
    [44.9, 44.3],
  ] as [LngLat, LngLat],
  defaultCenter: [30.78, 40.80] as LngLat,
  defaultZoom: 9.8,
  pitch3D: 58,
  pitch2D: 0,
  minZoom: 4,
  maxZoom: 18.5,
  fallbackBuildingHeightM: 9,
} as const;

export const TURKEY_CITY_PRESETS: Record<string, MapViewportPreset> = {
  turkey: { id: 'turkey', center: [35.15, 39.05], zoom: 5.7, pitch: 0, bearing: 0 },
  trbg: { id: 'trbg', center: [33.5, 39.8], zoom: 5.1, pitch: 0, bearing: 0 },
  sofia: { id: 'sofia', center: [23.321868, 42.697708], zoom: 12.6, pitch: 45, bearing: 0 },
  plovdiv: { id: 'plovdiv', center: [24.74529, 42.135408], zoom: 12.6, pitch: 45, bearing: 0 },
  istanbul: { id: 'istanbul', center: [28.975872, 41.006381], zoom: 12.6, pitch: 45, bearing: -12 },
  ankara: { id: 'ankara', center: [32.85411, 39.92077], zoom: 12.6, pitch: 45, bearing: 0 },
  izmir: { id: 'izmir', center: [27.142826, 38.423734], zoom: 12.6, pitch: 45, bearing: 10 },
  bursa: { id: 'bursa', center: [29.060964, 40.188528], zoom: 12.6, pitch: 45, bearing: -8 },
  antalya: { id: 'antalya', center: [30.713323, 36.896891], zoom: 12.6, pitch: 45, bearing: 0 },
  samsun: { id: 'samsun', center: [36.33, 41.28667], zoom: 12.6, pitch: 45, bearing: 0 },
  trabzon: { id: 'trabzon', center: [39.716763, 41.002697], zoom: 12.6, pitch: 45, bearing: 0 },
  erzurum: { id: 'erzurum', center: [41.267885, 39.904319], zoom: 12.6, pitch: 45, bearing: 0 },
  van: { id: 'van', center: [43.372979, 38.501208], zoom: 12.6, pitch: 45, bearing: 0 },
  gaziantep: { id: 'gaziantep', center: [37.38332, 37.06622], zoom: 12.6, pitch: 45, bearing: 0 },
  diyarbakir: { id: 'diyarbakir', center: [40.236354, 37.916222], zoom: 12.6, pitch: 45, bearing: 0 },
  mardin: { id: 'mardin', center: [40.724477, 37.321163], zoom: 12.6, pitch: 45, bearing: 0 },
};

export const DUZCE_SAKARYA_PRESETS: Record<string, MapViewportPreset> = {
  corridor: {
    id: 'corridor',
    center: [30.78, 40.805],
    zoom: 9.8,
    pitch: 24,
    bearing: 0,
  },
  duzce3d: {
    id: 'duzce3d',
    center: [31.159536, 40.839153],
    zoom: 15.6,
    pitch: 60,
    bearing: -22,
  },
  sakarya3d: {
    id: 'sakarya3d',
    center: [30.403858, 40.772629],
    zoom: 15.3,
    pitch: 58,
    bearing: 28,
  },
  hendekJunction: {
    id: 'hendekJunction',
    center: [30.745273, 40.795503],
    zoom: 13.8,
    pitch: 52,
    bearing: -10,
  },
};

/**
 * Strictly validates canonical `[longitude, latitude]` coordinate ordering and finite ranges.
 */
export function isValidLngLat(coord: unknown): coord is LngLat {
  if (!Array.isArray(coord) || coord.length < 2) return false;
  const lng = coord[0];
  const lat = coord[1];
  return (
    typeof lng === 'number'
    && typeof lat === 'number'
    && Number.isFinite(lng)
    && Number.isFinite(lat)
    && lng >= -180
    && lng <= 180
    && lat >= -90
    && lat <= 90
  );
}

/**
 * Strictly validates an entire polyline without dropping intermediate vertices.
 * Returns `null` if ANY vertex is invalid `[lng, lat]` or fewer than 2 vertices remain.
 * Never bridges over missing/corrupt middle points with a fabricated straight line.
 */
export function validateContinuousLineCoords(
  coords: ReadonlyArray<readonly [number, number]> | undefined | null,
): LngLat[] | null {
  if (!coords || !Array.isArray(coords) || coords.length < 2) return null;
  const out: LngLat[] = [];
  for (const pt of coords) {
    if (!isValidLngLat(pt)) return null;
    out.push([pt[0], pt[1]]);
  }
  return out;
}

/**
 * Splits a coordinate sequence at invalid vertices, preserving disconnected valid
 * sub-segments separately (each with >= 2 vertices) instead of connecting across gaps.
 */
export function splitValidLineSegments(
  coords: ReadonlyArray<readonly [number, number]> | undefined | null,
): LngLat[][] {
  if (!coords || !Array.isArray(coords)) return [];
  const segments: LngLat[][] = [];
  let current: LngLat[] = [];
  for (const pt of coords) {
    if (isValidLngLat(pt)) {
      current.push([pt[0], pt[1]]);
    } else {
      if (current.length >= 2) segments.push(current);
      current = [];
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

/**
 * Strict wrapper preserved for existing imports: rejects malformed polylines entirely
 * instead of stripping intermediate vertices and fabricating straight-line bridges.
 */
export function sanitizeLineCoords(coords: ReadonlyArray<readonly [number, number]> | undefined | null): LngLat[] {
  return validateContinuousLineCoords(coords) ?? [];
}

/**
 * Evaluates live GPS freshness strictly requiring `0 <= ageMs <= maxAgeMs` (rejects future
 * timestamps and stale records). Prefers server-authoritative `receivedAt` over client `recordedAt`.
 */
export function isGpsFixFresh(
  fix: { recordedAt: string; receivedAt?: string } | null | undefined,
  nowMs: number,
  maxAgeMs = 90_000,
): boolean {
  if (!fix || !Number.isFinite(nowMs) || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) return false;
  const rawTimestamp = fix.receivedAt ?? fix.recordedAt;
  const tsMs = Date.parse(rawTimestamp);
  if (!Number.isFinite(tsMs)) return false;
  const ageMs = nowMs - tsMs;
  return ageMs >= 0 && ageMs <= maxAgeMs;
}

/**
 * Checks whether a `[lng, lat]` point falls inside the active PMTiles coverage bounding box.
 */
export function isInsideBbox(coord: LngLat, bbox: readonly [number, number, number, number]): boolean {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return coord[0] >= minLng && coord[0] <= maxLng && coord[1] >= minLat && coord[1] <= maxLat;
}

/**
 * Builds an absolute URL for the PMTiles protocol plugin (`pmtiles://https://...`).
 */
export function buildPmtilesProtocolUrl(relativeOrAbsoluteUrl: string): string {
  if (relativeOrAbsoluteUrl.startsWith('pmtiles://')) return relativeOrAbsoluteUrl;
  if (/^https?:\/\//.test(relativeOrAbsoluteUrl)) return `pmtiles://${relativeOrAbsoluteUrl}`;
  if (typeof window !== 'undefined') {
    const abs = new URL(relativeOrAbsoluteUrl, window.location.origin).toString();
    return `pmtiles://${abs}`;
  }
  return `pmtiles://${relativeOrAbsoluteUrl}`;
}
