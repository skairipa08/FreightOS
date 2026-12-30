import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { resolveMapTilesDataDir } from '../../_lib/map-paths';
import {
  checkRateLimit,
  getClientKey,
  isAllowedOrigin,
  readJsonWithLimit,
} from '../../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_BODY_BYTES = 16 * 1024;
// Max outer bounding box for TR + BG cross-border graph; requests are also intersected with active PMTiles & Valhalla coverageBbox.
const MAX_SUPPORTED_BBOX = { minLng: 22.3, maxLng: 44.9, minLat: 35.8, maxLat: 44.3 };

interface CachedDemoRoute {
  expiresAt: number;
  body: Record<string, unknown>;
}
const ROUTE_CACHE_TTL_MS = 60_000;
const ROUTE_CACHE_MAX = 64;
const demoRouteCache = new Map<string, CachedDemoRoute>();

type Bbox = [number, number, number, number];

function parseValidBbox(raw: unknown): Bbox | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const [minLng, minLat, maxLng, maxLat] = raw;
  if (
    typeof minLng !== 'number' || typeof minLat !== 'number'
    || typeof maxLng !== 'number' || typeof maxLat !== 'number'
    || !Number.isFinite(minLng) || !Number.isFinite(minLat)
    || !Number.isFinite(maxLng) || !Number.isFinite(maxLat)
    || minLng < -180 || maxLng > 180 || minLat < -90 || maxLat > 90
    || minLng >= maxLng || minLat >= maxLat
  ) {
    return null;
  }
  return [minLng, minLat, maxLng, maxLat];
}

function intersectBbox(a: Bbox, b: Bbox): Bbox | null {
  const minLng = Math.max(a[0], b[0]);
  const minLat = Math.max(a[1], b[1]);
  const maxLng = Math.min(a[2], b[2]);
  const maxLat = Math.min(a[3], b[3]);
  if (minLng >= maxLng || minLat >= maxLat) return null;
  return [minLng, minLat, maxLng, maxLat];
}

function readActiveBasemapBbox(): Bbox | null {
  try {
    const activePath = join(/*turbopackIgnore: true*/ resolveMapTilesDataDir(), 'active.json');
    if (!existsSync(/*turbopackIgnore: true*/ activePath)) return null;
    const active = JSON.parse(readFileSync(/*turbopackIgnore: true*/ activePath, 'utf-8')) as {
      coverageBbox?: unknown;
    };
    return parseValidBbox(active.coverageBbox);
  } catch {
    return null;
  }
}

function insideBbox(lat: number, lng: number, bbox: Bbox): boolean {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat;
}

function geometryWithinBbox(geometry: unknown, bbox: Bbox): boolean {
  if (!Array.isArray(geometry) || geometry.length < 2) return false;
  for (const pt of geometry) {
    if (!isValidCoordTuple(pt)) return false;
    // Geometry tuples are canonical [lng, lat]
    if (!insideBbox(pt[1], pt[0], bbox)) return false;
  }
  return true;
}

function cachedResponseWithinBbox(body: Record<string, unknown>, bbox: Bbox): boolean {
  const alts = body.alternatives;
  if (!Array.isArray(alts) || alts.length === 0) return false;
  return alts.every(alt => {
    if (!alt || typeof alt !== 'object') return false;
    return geometryWithinBbox((alt as { geometry?: unknown }).geometry, bbox);
  });
}

const placeKeySchema = z.string().trim().min(1).max(60).transform(v => v.toLowerCase());

const DEMO_CORRIDOR_PLACES: Record<string, { city: string; country: 'TR' | 'BG'; lat: number; lng: number }> = {
  // Düzce–Sakarya baseline corridor
  duzce: { city: 'Düzce', country: 'TR', lat: 40.839153, lng: 31.159536 },
  sakarya: { city: 'Sakarya', country: 'TR', lat: 40.772629, lng: 30.403858 },
  adapazari: { city: 'Adapazarı', country: 'TR', lat: 40.775521, lng: 30.40203 },
  arifiye: { city: 'Arifiye', country: 'TR', lat: 40.714465, lng: 30.362118 },
  hendek: { city: 'Hendek', country: 'TR', lat: 40.795503, lng: 30.745273 },
  akyazi: { city: 'Akyazı', country: 'TR', lat: 40.681419, lng: 30.624611 },
  golyaka: { city: 'Gölyaka', country: 'TR', lat: 40.776719, lng: 30.996441 },
  kaynasli: { city: 'Kaynaşlı', country: 'TR', lat: 40.772098, lng: 31.319201 },
  gumusova: { city: 'Gümüşova', country: 'TR', lat: 40.846577, lng: 30.938601 },
  // Major nationwide hubs (all 81 provinces supported via originCoord/destinationCoord & /api/map-geocoding)
  istanbul: { city: 'İstanbul', country: 'TR', lat: 41.006381, lng: 28.975872 },
  ankara: { city: 'Ankara', country: 'TR', lat: 39.92077, lng: 32.85411 },
  izmir: { city: 'İzmir', country: 'TR', lat: 38.423734, lng: 27.142826 },
  bursa: { city: 'Bursa', country: 'TR', lat: 40.188528, lng: 29.060964 },
  antalya: { city: 'Antalya', country: 'TR', lat: 36.896891, lng: 30.713323 },
  konya: { city: 'Konya', country: 'TR', lat: 37.874643, lng: 32.493155 },
  samsun: { city: 'Samsun', country: 'TR', lat: 41.28667, lng: 36.33 },
  trabzon: { city: 'Trabzon', country: 'TR', lat: 41.002697, lng: 39.716763 },
  erzurum: { city: 'Erzurum', country: 'TR', lat: 39.904319, lng: 41.267885 },
  van: { city: 'Van', country: 'TR', lat: 38.501208, lng: 43.372979 },
  gaziantep: { city: 'Gaziantep', country: 'TR', lat: 37.06622, lng: 37.38332 },
  diyarbakir: { city: 'Diyarbakır', country: 'TR', lat: 37.916222, lng: 40.236354 },
  mardin: { city: 'Mardin', country: 'TR', lat: 37.321163, lng: 40.724477 },
  edirne: { city: 'Edirne', country: 'TR', lat: 41.677129, lng: 26.555715 },
  hakkari: { city: 'Hakkâri', country: 'TR', lat: 37.577428, lng: 43.736835 },
  adana: { city: 'Adana', country: 'TR', lat: 37.0, lng: 35.321333 },
  mersin: { city: 'Mersin', country: 'TR', lat: 36.812104, lng: 34.641481 },
  kayseri: { city: 'Kayseri', country: 'TR', lat: 38.73122, lng: 35.478729 },
  eskisehir: { city: 'Eskişehir', country: 'TR', lat: 39.766706, lng: 30.525631 },
  kocaeli: { city: 'Kocaeli', country: 'TR', lat: 40.7654, lng: 29.9408 },
  // Cross-border Bulgaria (TR + BG active corridor)
  sofia: { city: 'Sofia', country: 'BG', lat: 42.697708, lng: 23.321868 },
  plovdiv: { city: 'Plovdiv', country: 'BG', lat: 42.135408, lng: 24.74529 },
  svilengrad: { city: 'Svilengrad', country: 'BG', lat: 41.7667, lng: 26.2 },
};

const VEHICLE_PROFILES = {
  ARTIC_40T: {
    label: '40 t Articulated Semi-Truck',
    vehicleType: 'TRACTOR',
    actualTotalCombinationKg: 40000,
    totalHeightMm: 3950,
    totalWidthMm: 2550,
    totalLengthMm: 16500,
    totalAxleCount: 5,
    axleLoadsKg: [7500, 11500, 8000, 8000, 8000],
    adrClasses: [] as string[],
  },
  RIGID_18T: {
    label: '18 t Rigid Truck',
    vehicleType: 'RIGID',
    actualTotalCombinationKg: 18000,
    totalHeightMm: 3600,
    totalWidthMm: 2500,
    totalLengthMm: 10000,
    totalAxleCount: 2,
    axleLoadsKg: [7000, 11000],
    adrClasses: [] as string[],
  },
  VAN_3_5T: {
    label: '3.5 t Light Commercial Van',
    vehicleType: 'VAN',
    actualTotalCombinationKg: 3500,
    totalHeightMm: 2600,
    totalWidthMm: 2100,
    totalLengthMm: 6000,
    totalAxleCount: 2,
    axleLoadsKg: [1700, 1800],
    adrClasses: [] as string[],
  },
} as const;

const supportedCoordSchema = z.object({
  lng: z.number().finite().min(MAX_SUPPORTED_BBOX.minLng).max(MAX_SUPPORTED_BBOX.maxLng),
  lat: z.number().finite().min(MAX_SUPPORTED_BBOX.minLat).max(MAX_SUPPORTED_BBOX.maxLat),
  label: z.string().trim().min(1).max(80).optional(),
});

const demoRouteRequestSchema = z.object({
  originKey: placeKeySchema.default('duzce'),
  destinationKey: placeKeySchema.default('sakarya'),
  /** Optional exact `[lng, lat]` overrides for street/door-level routing inside active TR+BG bounds. */
  originCoord: supportedCoordSchema.optional(),
  destinationCoord: supportedCoordSchema.optional(),
  /** Up to 3 intermediate stops (by place key or exact `[lng, lat]` coordinate). */
  waypoints: z.array(
    z.union([
      z.object({ placeKey: placeKeySchema }),
      supportedCoordSchema,
    ]),
  ).max(3).default([]),
  vehicleClass: z.enum(['ARTIC_40T', 'RIGID_18T', 'VAN_3_5T']).default('ARTIC_40T'),
  avoidTolls: z.boolean().default(false),
  avoidFerry: z.boolean().default(true),
});

interface ValhallaLegResponse {
  providerId?: string;
  providerVersion?: string;
  alternatives?: Array<{
    providerRouteId: string;
    label: string;
    distanceKm: number;
    drivingMinutes: number;
    geometry: Array<[number, number]>;
    segments: Array<{
      segmentId: string;
      sequence: number;
      countryCode: string;
      roadName: string | null;
      roadClass: string;
      isTollRoad: boolean | null;
      distanceKm: number;
      drivingMinutes: number;
    }>;
    countryStats?: Array<Record<string, unknown>>;
    tollEvents?: Array<Record<string, unknown>>;
    warnings?: string[];
  }>;
}

function resolveGatewayBaseUrl(): string | null {
  const candidates = [
    process.env.VALHALLA_GATEWAY_URL,
    process.env.CUSTOM_ROUTING_BASE_URL,
    'http://127.0.0.1:18077',
    'http://127.0.0.1:8077',
  ].filter((v): v is string => Boolean(v && v.trim()));

  for (const raw of candidates) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (!ALLOWED_LOOPBACK_HOSTS.has(parsed.hostname)) continue;
      return parsed.origin;
    } catch {
      continue;
    }
  }
  return null;
}

async function findHealthyGateway(): Promise<{ baseUrl: string; health: Record<string, unknown> } | null> {
  const explicit = process.env.VALHALLA_GATEWAY_URL || process.env.CUSTOM_ROUTING_BASE_URL;
  const candidates = explicit
    ? [resolveGatewayBaseUrl()].filter((v): v is string => Boolean(v))
    : ['http://127.0.0.1:18077', 'http://127.0.0.1:8077'];

  for (const baseUrl of candidates) {
    try {
      const url = new URL(baseUrl);
      if (!ALLOWED_LOOPBACK_HOSTS.has(url.hostname)) continue;
      const res = await fetch(`${url.origin}/health`, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) continue;
      const health = (await res.json()) as Record<string, unknown>;
      if (health.localTilesReady === true) {
        return { baseUrl: url.origin, health };
      }
    } catch {
      continue;
    }
  }
  return null;
}

function authHeaders(): Record<string, string> {
  const key = process.env.CUSTOM_ROUTING_API_KEY;
  return key ? { Authorization: `Bearer ${key}` } : {};
}

async function callValhallaLeg(params: {
  baseUrl: string;
  origin: { city: string; country: 'TR' | 'BG'; lat: number; lng: number };
  destination: { city: string; country: 'TR' | 'BG'; lat: number; lng: number };
  profile: (typeof VEHICLE_PROFILES)[keyof typeof VEHICLE_PROFILES];
  avoidTolls: boolean;
  avoidFerry: boolean;
}): Promise<{ ok: true; payload: ValhallaLegResponse } | { ok: false; status: number }> {
  const res = await fetch(`${params.baseUrl}/truck-routes`, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify({
      origin: params.origin,
      destination: params.destination,
      profile: {
        vehicleType: params.profile.vehicleType,
        actualTotalCombinationKg: params.profile.actualTotalCombinationKg,
        totalHeightMm: params.profile.totalHeightMm,
        totalWidthMm: params.profile.totalWidthMm,
        totalLengthMm: params.profile.totalLengthMm,
        totalAxleCount: params.profile.totalAxleCount,
        axleLoadsKg: params.profile.axleLoadsKg,
        adrClasses: params.profile.adrClasses,
      },
      avoidTolls: params.avoidTolls,
      avoidFerry: params.avoidFerry,
      avoidCountries: [],
      objectives: ['FASTEST'],
      currency: 'TRY',
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    return { ok: false, status: res.status === 422 ? 422 : 502 };
  }
  const payload = (await res.json()) as ValhallaLegResponse;
  return { ok: true, payload };
}

function isValidCoordTuple(pt: unknown): pt is [number, number] {
  return (
    Array.isArray(pt)
    && pt.length >= 2
    && typeof pt[0] === 'number'
    && typeof pt[1] === 'number'
    && Number.isFinite(pt[0])
    && Number.isFinite(pt[1])
    && pt[0] >= -180
    && pt[0] <= 180
    && pt[1] >= -90
    && pt[1] <= 90
  );
}

function approxSeamGapMeters(a: [number, number], b: [number, number]): number {
  const meanLatRad = ((a[1] + b[1]) * 0.5) * (Math.PI / 180);
  const dx = (b[0] - a[0]) * (Math.PI / 180) * Math.cos(meanLatRad) * 6371008.8;
  const dy = (b[1] - a[1]) * (Math.PI / 180) * 6371008.8;
  return Math.hypot(dx, dy);
}

export async function GET(req: NextRequest): Promise<Response> {
  const rl = checkRateLimit(getClientKey(req, 'routing-demo-health'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { status: 'rate_limited', valhallaReady: false, error: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const isProbe = req.nextUrl.searchParams.get('probe') === '1';
  const gw = await findHealthyGateway();
  if (!gw) {
    return Response.json(
      {
        status: 'unavailable',
        valhallaReady: false,
        demoIsolated: true,
        tenantDataIncluded: false,
        error: 'VALHALLA_GATEWAY_UNAVAILABLE',
        message: 'Self-hosted loopback Valhalla gateway is not reachable. Straight-line fallback is disabled.',
        places: DEMO_CORRIDOR_PLACES,
      },
      { status: isProbe ? 200 : 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
  return Response.json(
    {
      status: 'ok',
      valhallaReady: true,
      demoIsolated: true,
      tenantDataIncluded: false,
      gateway: {
        engine: gw.health.engine,
        engineVersion: gw.health.engineVersion,
        datasetId: gw.health.datasetId,
        region: gw.health.region,
        tileCount: gw.health.tileCount,
        osmMd5: gw.health.osmMd5,
        osmMd5Verified: gw.health.osmMd5Verified,
        tollArchiveAttached: gw.health.tollArchiveAttached,
        tollStats: gw.health.tollStats,
        license: gw.health.license,
        odblAttribution: gw.health.odblAttribution,
      },
      places: DEMO_CORRIDOR_PLACES,
    },
    { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  if (!isAllowedOrigin(req)) {
    return Response.json({ error: 'FORBIDDEN_ORIGIN' }, { status: 403 });
  }

  const rl = checkRateLimit(getClientKey(req, 'routing-demo-calc'), 60, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const bodyRes = await readJsonWithLimit(req, MAX_BODY_BYTES);
  if (!bodyRes.ok) {
    return Response.json({ error: bodyRes.error }, { status: bodyRes.status });
  }

  const parsed = demoRouteRequestSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return Response.json(
      { error: 'INVALID_REQUEST', issues: parsed.error.issues.map(i => i.path.join('.')) },
      { status: 400 },
    );
  }

  const {
    originKey,
    destinationKey,
    originCoord,
    destinationCoord,
    waypoints,
    vehicleClass,
    avoidTolls,
    avoidFerry,
  } = parsed.data;

  const origin = originCoord
    ? { city: originCoord.label ?? `${originCoord.lat.toFixed(4)}, ${originCoord.lng.toFixed(4)}`, country: (originCoord.lng < 26.35 && originCoord.lat > 41.2 ? 'BG' : 'TR') as 'TR' | 'BG', lat: originCoord.lat, lng: originCoord.lng }
    : DEMO_CORRIDOR_PLACES[originKey];

  const destination = destinationCoord
    ? { city: destinationCoord.label ?? `${destinationCoord.lat.toFixed(4)}, ${destinationCoord.lng.toFixed(4)}`, country: (destinationCoord.lng < 26.35 && destinationCoord.lat > 41.2 ? 'BG' : 'TR') as 'TR' | 'BG', lat: destinationCoord.lat, lng: destinationCoord.lng }
    : DEMO_CORRIDOR_PLACES[destinationKey];

  if (!origin || !destination) {
    return Response.json(
      { error: 'UNKNOWN_PLACE_KEY', message: 'Select a valid TR/BG hub or pass exact [lng, lat] coordinates.' },
      { status: 400 },
    );
  }

  const resolvedWaypoints: Array<{ city: string; country: 'TR' | 'BG'; lat: number; lng: number }> = [];
  for (const wp of waypoints) {
    if ('placeKey' in wp) {
      const found = DEMO_CORRIDOR_PLACES[wp.placeKey];
      if (!found) {
        return Response.json({ error: 'UNKNOWN_WAYPOINT_KEY' }, { status: 400 });
      }
      resolvedWaypoints.push(found);
    } else {
      resolvedWaypoints.push({
        city: wp.label ?? `${wp.lat.toFixed(4)}, ${wp.lng.toFixed(4)}`,
        country: (wp.lng < 26.35 && wp.lat > 41.2 ? 'BG' : 'TR') as 'TR' | 'BG',
        lat: wp.lat,
        lng: wp.lng,
      });
    }
  }

  const stops = [origin, ...resolvedWaypoints, destination];
  for (let i = 1; i < stops.length; i += 1) {
    if (
      Math.abs(stops[i].lat - stops[i - 1].lat) < 0.0001
      && Math.abs(stops[i].lng - stops[i - 1].lng) < 0.0001
    ) {
      return Response.json({ error: 'DUPLICATE_CONSECUTIVE_STOP' }, { status: 400 });
    }
  }

  const gw = await findHealthyGateway();
  if (!gw) {
    return Response.json(
      {
        error: 'VALHALLA_GATEWAY_UNAVAILABLE',
        message: 'Self-hosted loopback Valhalla gateway is offline. No synthetic or straight-line geometry will be substituted.',
      },
      { status: 503 },
    );
  }

  // Fail closed when either active PMTiles or Valhalla coverage metadata is missing or invalid,
  // and enforce the strict intersection of both coverages.
  const basemapBbox = readActiveBasemapBbox();
  const vhBbox = parseValidBbox(gw.health.coverageBbox);
  if (!basemapBbox || !vhBbox) {
    return Response.json(
      {
        error: 'COVERAGE_METADATA_UNAVAILABLE',
        message: 'Active basemap or routing coverage metadata is missing or invalid. Refusing to compute routes without verified coverage.',
      },
      { status: 503 },
    );
  }
  const activeCoverageBbox = intersectBbox(basemapBbox, vhBbox);
  if (!activeCoverageBbox) {
    return Response.json(
      {
        error: 'COVERAGE_METADATA_UNAVAILABLE',
        message: 'Active PMTiles basemap and Valhalla routing graph coverages do not overlap.',
      },
      { status: 503 },
    );
  }

  for (const s of stops) {
    if (!insideBbox(s.lat, s.lng, basemapBbox)) {
      return Response.json(
        {
          error: 'BASEMAP_COVERAGE_MISMATCH',
          message: `Stop "${s.city}" falls outside the active PMTiles basemap coverage.`,
          basemapCoverageBbox: basemapBbox,
        },
        { status: 422 },
      );
    }
    if (!insideBbox(s.lat, s.lng, vhBbox)) {
      return Response.json(
        {
          error: 'ROUTING_COVERAGE_MISMATCH',
          message: `Stop "${s.city}" falls outside the active Valhalla routing graph coverage.`,
          routingCoverageBbox: vhBbox,
        },
        { status: 422 },
      );
    }
  }

  const cacheKey = JSON.stringify({
    d: gw.health.datasetId ?? 'unknown',
    c: activeCoverageBbox,
    s: stops.map(x => [x.lat.toFixed(5), x.lng.toFixed(5)]),
    v: vehicleClass,
    t: avoidTolls,
    f: avoidFerry,
  });
  const cached = demoRouteCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && cachedResponseWithinBbox(cached.body, activeCoverageBbox)) {
    return Response.json(cached.body, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Demo-Route-Cache': 'HIT' } });
  }
  if (cached) {
    demoRouteCache.delete(cacheKey);
  }

  const profile = VEHICLE_PROFILES[vehicleClass];

  try {
    // Single-leg request returns full Valhalla alternatives directly
    if (stops.length === 2) {
      const legRes = await callValhallaLeg({
        baseUrl: gw.baseUrl,
        origin: stops[0],
        destination: stops[1],
        profile,
        avoidTolls,
        avoidFerry,
      });
      if (!legRes.ok) {
        return Response.json({ error: 'VALHALLA_ROUTE_ERROR' }, { status: legRes.status });
      }
      const validShapeAlts = (legRes.payload.alternatives ?? []).filter(
        alt =>
          Array.isArray(alt.geometry)
          && alt.geometry.length >= 2
          && alt.geometry.every(isValidCoordTuple)
          && alt.distanceKm > 0,
      );
      if (validShapeAlts.length === 0) {
        return Response.json({ error: 'NO_VALID_ROUTE_ALTERNATIVES' }, { status: 422 });
      }
      const alternatives = validShapeAlts.filter(alt => geometryWithinBbox(alt.geometry, activeCoverageBbox));
      if (alternatives.length === 0) {
        return Response.json(
          {
            error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
            message: 'Returned road geometry leaves the verified intersection of active basemap and routing coverage.',
            coverageBbox: activeCoverageBbox,
          },
          { status: 422 },
        );
      }

      const responseBody: Record<string, unknown> = {
          status: 'OK',
          sourceKind: 'SELF_HOSTED_VALHALLA_OSM',
          demoIsolated: true,
          tenantDataIncluded: false,
          isSimulatedPlayback: true,
          notLiveNavigation: true,
          providerId: legRes.payload.providerId ?? 'CUSTOM',
          providerVersion: legRes.payload.providerVersion ?? `valhalla-${String(gw.health.engineVersion ?? '3.9.3')}`,
          origin,
          destination,
          waypoints: [],
          vehicleClass,
          vehicleLabel: profile.label,
          avoidTolls,
          provenance: {
            datasetId: gw.health.datasetId,
            engineVersion: gw.health.engineVersion,
            osmMd5: gw.health.osmMd5,
            osmMd5Verified: gw.health.osmMd5Verified,
            tollArchiveAttached: gw.health.tollArchiveAttached,
            license: gw.health.license ?? 'ODbL-1.0',
            attribution: gw.health.odblAttribution ?? '© OpenStreetMap contributors',
          },
          alternatives,
          warnings: [
            'SIMULATED_PLAYBACK_NOT_LIVE_GPS',
            'NOT_CERTIFIED_TRUCK_NAVIGATION',
            'STATIC_OSM_SPEEDS_NO_LIVE_TRAFFIC',
            'DEMO_ISOLATED_NO_TENANT_DATA',
          ],
      };
      if (demoRouteCache.size >= ROUTE_CACHE_MAX) {
        const oldestKey = demoRouteCache.keys().next().value;
        if (typeof oldestKey === 'string') demoRouteCache.delete(oldestKey);
      }
      demoRouteCache.set(cacheKey, { expiresAt: Date.now() + ROUTE_CACHE_TTL_MS, body: responseBody });
      return Response.json(
        responseBody,
        { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Demo-Route-Cache': 'MISS' } },
      );
    }

    // Multi-stop waypoint routing: chain real Valhalla legs in order
    const combinedGeometry: Array<[number, number]> = [];
    const combinedSegments: NonNullable<ValhallaLegResponse['alternatives']>[number]['segments'] = [];
    let totalDistanceKm = 0;
    let totalDrivingMinutes = 0;
    let providerVersion = `valhalla-${String(gw.health.engineVersion ?? '3.9.3')}`;
    let seq = 0;

    for (let i = 0; i < stops.length - 1; i += 1) {
      const legRes = await callValhallaLeg({
        baseUrl: gw.baseUrl,
        origin: stops[i],
        destination: stops[i + 1],
        profile,
        avoidTolls,
        avoidFerry,
      });
      if (!legRes.ok) {
        return Response.json({ error: 'VALHALLA_ROUTE_ERROR', legIndex: i }, { status: legRes.status });
      }
      if (legRes.payload.providerVersion) providerVersion = legRes.payload.providerVersion;
      const best = (legRes.payload.alternatives ?? []).find(
        alt =>
          Array.isArray(alt.geometry)
          && alt.geometry.length >= 2
          && alt.geometry.every(isValidCoordTuple)
          && alt.distanceKm > 0,
      );
      if (!best) {
        return Response.json({ error: 'NO_VALID_ROUTE_ALTERNATIVES', legIndex: i }, { status: 422 });
      }
      if (!geometryWithinBbox(best.geometry, activeCoverageBbox)) {
        return Response.json(
          {
            error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
            legIndex: i,
            message: 'Multi-stop leg geometry leaves the verified intersection of active basemap and routing coverage.',
            coverageBbox: activeCoverageBbox,
          },
          { status: 422 },
        );
      }
      if (combinedGeometry.length > 0) {
        const prevEnd = combinedGeometry[combinedGeometry.length - 1];
        const nextStart = best.geometry[0];
        if (approxSeamGapMeters(prevEnd, nextStart) > 250) {
          return Response.json({ error: 'DISCONNECTED_MULTI_STOP_GEOMETRY', legIndex: i }, { status: 422 });
        }
      }
      totalDistanceKm += best.distanceKm;
      totalDrivingMinutes += best.drivingMinutes;
      for (const pt of best.geometry) {
        const prev = combinedGeometry[combinedGeometry.length - 1];
        if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
          combinedGeometry.push(pt);
        }
      }
      for (const seg of best.segments) {
        combinedSegments.push({ ...seg, sequence: seq, segmentId: `leg${i}-${seq}` });
        seq += 1;
      }
    }

    if (!geometryWithinBbox(combinedGeometry, activeCoverageBbox)) {
      return Response.json(
        {
          error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
          message: 'Combined multi-stop route geometry leaves verified active coverage.',
          coverageBbox: activeCoverageBbox,
        },
        { status: 422 },
      );
    }

    const stopLabels = stops.map(s => s.city).join(' → ');
    const multiStopBody: Record<string, unknown> = {
        status: 'OK',
        sourceKind: 'SELF_HOSTED_VALHALLA_OSM',
        demoIsolated: true,
        tenantDataIncluded: false,
        isSimulatedPlayback: true,
        notLiveNavigation: true,
        providerId: 'CUSTOM',
        providerVersion,
        origin,
        destination,
        waypoints: resolvedWaypoints,
        vehicleClass,
        vehicleLabel: profile.label,
        avoidTolls,
        provenance: {
          datasetId: gw.health.datasetId,
          engineVersion: gw.health.engineVersion,
          osmMd5: gw.health.osmMd5,
          osmMd5Verified: gw.health.osmMd5Verified,
          tollArchiveAttached: gw.health.tollArchiveAttached,
          license: gw.health.license ?? 'ODbL-1.0',
          attribution: gw.health.odblAttribution ?? '© OpenStreetMap contributors',
        },
        alternatives: [
          {
            providerRouteId: `multistop-${stops.length - 1}legs-${vehicleClass}`,
            label: `${stopLabels} (${vehicleClass})`,
            distanceKm: Number(totalDistanceKm.toFixed(3)),
            drivingMinutes: Math.round(totalDrivingMinutes),
            geometry: combinedGeometry,
            segments: combinedSegments,
          },
        ],
        warnings: [
          'SIMULATED_PLAYBACK_NOT_LIVE_GPS',
          'NOT_CERTIFIED_TRUCK_NAVIGATION',
          'STATIC_OSM_SPEEDS_NO_LIVE_TRAFFIC',
          'DEMO_ISOLATED_NO_TENANT_DATA',
        ],
    };
    if (demoRouteCache.size >= ROUTE_CACHE_MAX) {
      const oldestKey = demoRouteCache.keys().next().value;
      if (typeof oldestKey === 'string') demoRouteCache.delete(oldestKey);
    }
    demoRouteCache.set(cacheKey, { expiresAt: Date.now() + ROUTE_CACHE_TTL_MS, body: multiStopBody });
    return Response.json(
      multiStopBody,
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Demo-Route-Cache': 'MISS' } },
    );
  } catch {
    return Response.json({ error: 'VALHALLA_REQUEST_FAILED' }, { status: 502 });
  }
}
