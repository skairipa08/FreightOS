import type { NextRequest } from 'next/server';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const DEMO_CORRIDOR_PLACES: Record<string, { city: string; country: 'TR'; lat: number; lng: number }> = {
  duzce: { city: 'Düzce', country: 'TR', lat: 40.839153, lng: 31.159536 },
  sakarya: { city: 'Sakarya', country: 'TR', lat: 40.772629, lng: 30.403858 },
  adapazari: { city: 'Adapazarı', country: 'TR', lat: 40.775521, lng: 30.40203 },
  arifiye: { city: 'Arifiye', country: 'TR', lat: 40.714465, lng: 30.362118 },
  hendek: { city: 'Hendek', country: 'TR', lat: 40.795503, lng: 30.745273 },
  akyazi: { city: 'Akyazı', country: 'TR', lat: 40.681419, lng: 30.624611 },
  golyaka: { city: 'Gölyaka', country: 'TR', lat: 40.776719, lng: 30.996441 },
  kaynasli: { city: 'Kaynaşlı', country: 'TR', lat: 40.772098, lng: 31.319201 },
  gumusova: { city: 'Gümüşova', country: 'TR', lat: 40.846577, lng: 30.938601 },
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

const demoRouteRequestSchema = z.object({
  originKey: z.enum(['duzce', 'sakarya', 'adapazari', 'arifiye', 'hendek', 'akyazi', 'golyaka', 'kaynasli', 'gumusova']).default('duzce'),
  destinationKey: z.enum(['duzce', 'sakarya', 'adapazari', 'arifiye', 'hendek', 'akyazi', 'golyaka', 'kaynasli', 'gumusova']).default('sakarya'),
  vehicleClass: z.enum(['ARTIC_40T', 'RIGID_18T', 'VAN_3_5T']).default('ARTIC_40T'),
  avoidTolls: z.boolean().default(false),
  avoidFerry: z.boolean().default(true),
});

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

export async function GET(): Promise<Response> {
  const gw = await findHealthyGateway();
  if (!gw) {
    return Response.json(
      {
        status: 'unavailable',
        valhallaReady: false,
        error: 'VALHALLA_GATEWAY_UNAVAILABLE',
        message: 'Self-hosted loopback Valhalla gateway is not reachable. Straight-line fallback is disabled.',
        places: DEMO_CORRIDOR_PLACES,
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return Response.json(
    {
      status: 'ok',
      valhallaReady: true,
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
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  const parsed = demoRouteRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { error: 'INVALID_REQUEST', issues: parsed.error.issues.map(i => i.path.join('.')) },
      { status: 400 },
    );
  }

  const { originKey, destinationKey, vehicleClass, avoidTolls, avoidFerry } = parsed.data;
  if (originKey === destinationKey) {
    return Response.json({ error: 'SAME_ORIGIN_DESTINATION' }, { status: 400 });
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

  const origin = DEMO_CORRIDOR_PLACES[originKey];
  const destination = DEMO_CORRIDOR_PLACES[destinationKey];
  const profile = VEHICLE_PROFILES[vehicleClass];

  try {
    const res = await fetch(`${gw.baseUrl}/truck-routes`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({
        origin,
        destination,
        profile: {
          vehicleType: profile.vehicleType,
          actualTotalCombinationKg: profile.actualTotalCombinationKg,
          totalHeightMm: profile.totalHeightMm,
          totalWidthMm: profile.totalWidthMm,
          totalLengthMm: profile.totalLengthMm,
          totalAxleCount: profile.totalAxleCount,
          axleLoadsKg: profile.axleLoadsKg,
          adrClasses: profile.adrClasses,
        },
        avoidTolls,
        avoidFerry,
        avoidCountries: [],
        objectives: ['FASTEST'],
        currency: 'TRY',
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return Response.json(
        { error: 'VALHALLA_ROUTE_ERROR', status: res.status, detail: errText.slice(0, 240) },
        { status: res.status === 422 ? 422 : 502 },
      );
    }

    const payload = (await res.json()) as {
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
    };

    const alternatives = (payload.alternatives ?? []).filter(
      alt => Array.isArray(alt.geometry) && alt.geometry.length >= 2 && alt.distanceKm > 0,
    );
    if (alternatives.length === 0) {
      return Response.json({ error: 'NO_VALID_ROUTE_ALTERNATIVES' }, { status: 422 });
    }

    return Response.json(
      {
        status: 'OK',
        sourceKind: 'SELF_HOSTED_VALHALLA_OSM',
        isSimulatedPlayback: true,
        notLiveNavigation: true,
        providerId: payload.providerId ?? 'CUSTOM',
        providerVersion: payload.providerVersion ?? `valhalla-${String(gw.health.engineVersion ?? '3.9.3')}`,
        origin,
        destination,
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
        ],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return Response.json(
      {
        error: 'VALHALLA_REQUEST_FAILED',
        detail: err instanceof Error ? err.message : 'Unknown error',
      },
      { status: 502 },
    );
  }
}
