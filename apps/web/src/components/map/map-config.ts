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
  defaultCenter: [30.78, 40.80] as LngLat,
  defaultZoom: 9.8,
  pitch3D: 58,
  pitch2D: 0,
  minZoom: 4,
  maxZoom: 18.5,
  fallbackBuildingHeightM: 9,
} as const;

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
 * Filters a polyline strictly to valid `[lng, lat]` coordinates without altering order.
 */
export function sanitizeLineCoords(coords: ReadonlyArray<readonly [number, number]> | undefined | null): LngLat[] {
  if (!coords || !Array.isArray(coords)) return [];
  const out: LngLat[] = [];
  for (const pt of coords) {
    if (isValidLngLat(pt)) {
      out.push([pt[0], pt[1]]);
    }
  }
  return out;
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
