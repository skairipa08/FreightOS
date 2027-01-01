import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { routeCalculateRequestSchema } from '@freightos/contracts';
import type { VehicleProfileAssetInput } from '@freightos/routing';
import {
  buildDemoFinanceContext,
  demoQuota,
  findHealthyLoopbackGateway,
  getVerifiedDemoRoutingEngine,
  isHttpsRequest,
  withSessionCookie,
} from '../../_lib/demo-routing-core';
import { isInsideTurkeyPolygon } from '../../_lib/turkey-coverage';
import {
  SESSION_DAILY_BUDGET,
  hasVerifiedCalculateProvenance,
  insideBbox,
  resolveDemoSessionId,
  validateCalculateResponseCoverage,
  type Bbox,
} from '../../_lib/routing-demo-policy';
import {
  checkRateLimit,
  getClientKey,
  isAllowedOrigin,
  readJsonWithLimit,
} from '../../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 16 * 1024;
// Binding founder decision (TR-ONLY-01): FreightOS targets nationwide Türkiye (TR) only.
const MAX_SUPPORTED_BBOX = { minLng: 25.5, maxLng: 44.9, minLat: 35.8, maxLat: 42.3 };

function isValidCoordTuple(pt: unknown): pt is [number, number] {
  return (
    Array.isArray(pt)
    && pt.length >= 2
    && typeof pt[0] === 'number'
    && typeof pt[1] === 'number'
    && Number.isFinite(pt[0])
    && Number.isFinite(pt[1])
  );
}

function approxSeamGapMeters(a: [number, number], b: [number, number]): number {
  const meanLatRad = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  const dx = (a[0] - b[0]) * 111_320 * Math.cos(meanLatRad);
  const dy = (a[1] - b[1]) * 111_320;
  return Math.hypot(dx, dy);
}

const placeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .transform(v => v.toLowerCase().replace(/ı/g, 'i').replace(/İ/g, 'i'));

const DEMO_CORRIDOR_PLACES: Record<string, { city: string; country: 'TR'; lat: number; lng: number }> = {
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
};

const VEHICLE_PROFILES = {
  ARTIC_40T: {
    label: '40 t Articulated Semi-Truck',
    configuration: 'TRACTOR_TRAILER' as const,
    asset: {
      vehicleId: null,
      vehicleType: 'TRACTOR',
      trailerId: '00000000-0000-4000-8000-000000000001',
      tractorCurbKg: 7800,
      trailerCurbKg: 6700,
      tractorMaxGrossKg: 18000,
      technicalMaxCombinationKg: 40000,
      totalLengthMm: 16500,
      totalWidthMm: 2550,
      totalHeightMm: 3950,
      axleCount: 5,
      axleLoadsKg: [7500, 11500, 8000, 8000, 8000],
      euroClass: 'EURO_6',
      co2Class: 'CLASS_1',
      fuelEnergyType: 'DIESEL',
      payloadKg: 25500,
    } satisfies VehicleProfileAssetInput,
  },
  RIGID_18T: {
    label: '18 t Rigid Truck',
    configuration: 'RIGID' as const,
    asset: {
      vehicleId: null,
      vehicleType: 'RIGID',
      trailerId: null,
      tractorCurbKg: 8200,
      trailerCurbKg: null,
      tractorMaxGrossKg: 18000,
      technicalMaxCombinationKg: 18000,
      totalLengthMm: 10000,
      totalWidthMm: 2500,
      totalHeightMm: 3600,
      axleCount: 2,
      axleLoadsKg: [7000, 11000],
      euroClass: 'EURO_6',
      co2Class: 'CLASS_1',
      fuelEnergyType: 'DIESEL',
      payloadKg: 9800,
    } satisfies VehicleProfileAssetInput,
  },
  VAN_3_5T: {
    label: '3.5 t Light Commercial Van',
    configuration: 'VAN' as const,
    asset: {
      vehicleId: null,
      vehicleType: 'VAN',
      trailerId: null,
      tractorCurbKg: 2200,
      trailerCurbKg: null,
      tractorMaxGrossKg: 3500,
      technicalMaxCombinationKg: 3500,
      totalLengthMm: 6000,
      totalWidthMm: 2100,
      totalHeightMm: 2600,
      axleCount: 2,
      axleLoadsKg: [1700, 1800],
      euroClass: 'EURO_6',
      co2Class: 'CLASS_1',
      fuelEnergyType: 'DIESEL',
      payloadKg: 1300,
    } satisfies VehicleProfileAssetInput,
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
  /** Optional exact `[lng, lat]` overrides for street/door-level routing inside active Türkiye bounds. */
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

function stopInBboxOnly(lat: number, lng: number, bbox: Bbox): boolean {
  return lng >= bbox[0] && lng <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

export async function GET(req: NextRequest): Promise<Response> {
  const rl = checkRateLimit(getClientKey(req, 'routing-demo-health'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const isProbe = req.nextUrl.searchParams.get('probe') === '1';
  const [gw, engRes] = await Promise.all([
    findHealthyLoopbackGateway(),
    getVerifiedDemoRoutingEngine(),
  ]);
  const valhallaReady = Boolean(gw);
  const engineReady = Boolean(gw) && engRes.ok;
  const coverageReady = engineReady;
  if (!gw || !engRes.ok) {
    const errorCode = !gw
      ? 'VALHALLA_GATEWAY_UNAVAILABLE'
      : !engRes.ok
        ? engRes.code
        : 'VALHALLA_GATEWAY_UNAVAILABLE';
    const errorMessage = !gw
      ? 'Self-hosted loopback Valhalla gateway is not reachable. Straight-line fallback is disabled.'
      : !engRes.ok
        ? engRes.message
        : 'Self-hosted loopback Valhalla gateway is not reachable. Straight-line fallback is disabled.';
    return Response.json(
      {
        status: 'unavailable',
        valhallaReady,
        engineReady,
        coverageReady,
        demoIsolated: true,
        tenantDataIncluded: false,
        error: errorCode,
        message: errorMessage,
        places: DEMO_CORRIDOR_PLACES,
      },
      { status: isProbe ? 200 : 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
  return Response.json(
    {
      status: 'ok',
      valhallaReady: true,
      engineReady: true,
      coverageReady: true,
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
    ? { city: originCoord.label ?? `${originCoord.lat.toFixed(4)}, ${originCoord.lng.toFixed(4)}`, country: 'TR' as const, lat: originCoord.lat, lng: originCoord.lng }
    : DEMO_CORRIDOR_PLACES[originKey];

  const destination = destinationCoord
    ? { city: destinationCoord.label ?? `${destinationCoord.lat.toFixed(4)}, ${destinationCoord.lng.toFixed(4)}`, country: 'TR' as const, lat: destinationCoord.lat, lng: destinationCoord.lng }
    : DEMO_CORRIDOR_PLACES[destinationKey];

  if (!origin || !destination) {
    return Response.json(
      { error: 'UNKNOWN_PLACE_KEY', message: 'Select a valid Türkiye hub or pass exact [lng, lat] coordinates.' },
      { status: 400 },
    );
  }

  const resolvedWaypoints: Array<{ city: string; country: 'TR'; lat: number; lng: number }> = [];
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
        country: 'TR' as const,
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

  // Delegate strictly to the unified server-side routing core (TruckRoutingEngine + CustomRoutingAdapter + quota + provenance).
  const engRes = await getVerifiedDemoRoutingEngine();
  if (!engRes.ok) {
    return Response.json(
      {
        error: engRes.code,
        message: engRes.code === 'VALHALLA_GATEWAY_UNAVAILABLE'
          ? 'Self-hosted loopback Valhalla gateway is offline. No synthetic or straight-line geometry will be substituted.'
          : engRes.message,
      },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  const { engine, gatewayHealth, basemapBbox, valhallaBbox, coverageBbox } = engRes.bundle;

  // Enforce strict coverage on every stop against active PMTiles basemap, Valhalla graph, and authoritative OSM Türkiye boundary.
  for (const s of stops) {
    if (!isInsideTurkeyPolygon(s.lat, s.lng)) {
      return Response.json(
        {
          error: 'OUTSIDE_COVERAGE',
          message: `Stop "${s.city}" falls outside the national Türkiye (TR) boundary.`,
          supportedCountries: ['TR'],
        },
        { status: 422 },
      );
    }
    if (!stopInBboxOnly(s.lat, s.lng, basemapBbox) || !insideBbox(s.lat, s.lng, basemapBbox)) {
      return Response.json(
        {
          error: 'BASEMAP_COVERAGE_MISMATCH',
          message: `Stop "${s.city}" falls outside the active PMTiles basemap coverage.`,
          basemapCoverageBbox: basemapBbox,
        },
        { status: 422 },
      );
    }
    if (!stopInBboxOnly(s.lat, s.lng, valhallaBbox) || !insideBbox(s.lat, s.lng, valhallaBbox)) {
      return Response.json(
        {
          error: 'ROUTING_COVERAGE_MISMATCH',
          message: `Stop "${s.city}" falls outside the active Valhalla routing graph coverage.`,
          routingCoverageBbox: valhallaBbox,
        },
        { status: 422 },
      );
    }
  }

  const serverNowIso = new Date().toISOString();
  const serverDay = serverNowIso.slice(0, 10);
  const session = resolveDemoSessionId(req.headers.get('cookie'));
  const baseHeaders = withSessionCookie(
    { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    session,
    isHttpsRequest(req),
  );
  const profile = VEHICLE_PROFILES[vehicleClass];
  const finance = buildDemoFinanceContext({
    currency: 'TRY',
    day: serverDay,
    configuration: profile.configuration,
  });

  try {
    const calcInput = routeCalculateRequestSchema.parse({
      pickupLocation: {
        kind: 'PICKUP_POINT',
        city: origin.city,
        country: 'TR',
        lat: origin.lat,
        lng: origin.lng,
      },
      deliveryLocation: {
        kind: 'DELIVERY_POINT',
        city: destination.city,
        country: 'TR',
        lat: destination.lat,
        lng: destination.lng,
      },
      waypoints: resolvedWaypoints.map(wp => ({
        location: {
          kind: 'MAP_PIN',
          city: wp.city,
          country: 'TR',
          lat: wp.lat,
          lng: wp.lng,
        },
        dwellMinutes: 0,
        payloadDeltaKg: 0,
        stopKind: 'WAYPOINT',
      })),
      departureAt: serverNowIso,
      payloadKg: profile.asset.payloadKg,
      currency: 'TRY',
      objectives: avoidTolls ? ['AVOID_TOLLS', 'FASTEST'] : ['FASTEST', 'AVOID_TOLLS'],
      avoidTolls,
      avoidFerry,
      avoidCountries: [],
      includeWeather: false,
      includeTraffic: false,
      allowFallbackProvider: false,
    });
    const run = await demoQuota.runWithAdmission(session.tenantKey, serverDay, Math.max(1, stops.length - 1), () =>
      engine.calculateRoutes(
        calcInput,
        {
          tenantId: session.tenantKey,
          nowIso: serverNowIso,
          vehicleAsset: profile.asset,
          finance,
          dailyBudget: SESSION_DAILY_BUDGET,
        },
      ),
    );

    if (!run.ok) {
      return Response.json(
        {
          error: run.error,
          message: run.error === 'GLOBAL_DAILY_QUOTA_EXCEEDED'
            ? 'Daily demo routing host capacity reached.'
            : 'Daily demo routing session quota reached.',
        },
        { status: 429, headers: baseHeaders },
      );
    }

    const calcRes = run.value;
    if (calcRes.errorCode === 'QUOTA_EXCEEDED') {
      return Response.json(
        { error: 'SESSION_QUOTA_EXCEEDED', message: 'Daily demo routing session quota reached.' },
        { status: 429, headers: baseHeaders },
      );
    }
    if (calcRes.alternatives.length === 0) {
      return Response.json(
        { error: calcRes.errorCode ?? 'NO_VALID_ROUTE_ALTERNATIVES', warnings: calcRes.warnings },
        { status: 422, headers: baseHeaders },
      );
    }

    if (!validateCalculateResponseCoverage(calcRes, coverageBbox)) {
      return Response.json(
        {
          error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
          message: 'Returned road geometry leaves the verified intersection of active basemap and routing coverage.',
          coverageBbox,
        },
        { status: 422, headers: baseHeaders },
      );
    }

    if (!hasVerifiedCalculateProvenance(calcRes)) {
      return Response.json(
        {
          error: 'PROVENANCE_UNVERIFIED',
          message: 'Routing provider provenance could not be cryptographically verified for every alternative and leg.',
        },
        { status: 502, headers: baseHeaders },
      );
    }

    const provenance = {
      datasetId: gatewayHealth.datasetId,
      engineVersion: gatewayHealth.engineVersion,
      osmMd5: gatewayHealth.osmMd5,
      osmMd5Verified: gatewayHealth.osmMd5Verified,
      tollArchiveAttached: gatewayHealth.tollArchiveAttached,
      license: gatewayHealth.license ?? 'ODbL-1.0',
      attribution: gatewayHealth.odblAttribution ?? '© OpenStreetMap contributors',
    };
    const cacheHeader = calcRes.cacheHit ? 'HIT' : 'MISS';
    const providerVersion =
      calcRes.alternatives[0]?.legs[0]?.providerVersion
      ?? `valhalla-${String(gatewayHealth.engineVersion ?? '3.9.3')}`;

    const warnings = [
      'SIMULATED_PLAYBACK_NOT_LIVE_GPS',
      'NOT_CERTIFIED_TRUCK_NAVIGATION',
      'STATIC_OSM_SPEEDS_NO_LIVE_TRAFFIC',
      'DEMO_ISOLATED_NO_TENANT_DATA',
    ];

    if (stops.length === 2) {
      const alternatives = calcRes.alternatives
        .map(alt => {
          const leg = alt.legs[0];
          if (!leg || !Array.isArray(leg.geometry) || leg.geometry.length < 2 || !leg.geometry.every(isValidCoordTuple) || !(alt.totalDistanceKm > 0)) {
            return null;
          }
          return {
            providerRouteId: alt.alternativeId,
            label: alt.label,
            distanceKm: Number(alt.totalDistanceKm.toFixed(3)),
            drivingMinutes: Math.round(alt.totalDrivingMinutes),
            geometry: leg.geometry,
            segments: leg.segments,
            countryStats: alt.tollSummary.countryTotals,
            tollEvents: alt.tollSummary.events,
            warnings: alt.warnings,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (alternatives.length === 0) {
        return Response.json({ error: 'NO_VALID_ROUTE_ALTERNATIVES' }, { status: 422, headers: baseHeaders });
      }

      return Response.json(
        {
          status: 'OK',
          sourceKind: 'SELF_HOSTED_VALHALLA_OSM',
          demoIsolated: true,
          tenantDataIncluded: false,
          isSimulatedPlayback: true,
          notLiveNavigation: true,
          providerId: calcRes.providerUsed ?? 'CUSTOM',
          providerVersion,
          origin,
          destination,
          waypoints: [],
          vehicleClass,
          vehicleLabel: profile.label,
          avoidTolls,
          provenance,
          alternatives,
          warnings,
        },
        { headers: { ...baseHeaders, 'X-Demo-Route-Cache': cacheHeader } },
      );
    }

    // Multi-stop waypoint routing: stitch verified legs returned by TruckRoutingEngine.
    const primary = calcRes.alternatives[0];
    const combinedGeometry: Array<[number, number]> = [];
    const combinedSegments: Array<Record<string, unknown>> = [];
    let seq = 0;

    for (let i = 0; i < primary.legs.length; i += 1) {
      const leg = primary.legs[i];
      if (!Array.isArray(leg.geometry) || leg.geometry.length < 2 || !leg.geometry.every(isValidCoordTuple) || !(leg.distanceKm > 0)) {
        return Response.json({ error: 'NO_VALID_ROUTE_ALTERNATIVES', legIndex: i }, { status: 422, headers: baseHeaders });
      }
      if (combinedGeometry.length > 0) {
        const prevEnd = combinedGeometry[combinedGeometry.length - 1];
        const nextStart = leg.geometry[0];
        if (approxSeamGapMeters(prevEnd, nextStart) > 250) {
          return Response.json({ error: 'DISCONNECTED_MULTI_STOP_GEOMETRY', legIndex: i }, { status: 422, headers: baseHeaders });
        }
      }
      for (const pt of leg.geometry) {
        const prev = combinedGeometry[combinedGeometry.length - 1];
        if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
          combinedGeometry.push(pt);
        }
      }
      for (const seg of leg.segments) {
        combinedSegments.push({ ...seg, sequence: seq, segmentId: `leg${i}-${seq}` });
        seq += 1;
      }
    }

    const stopLabels = stops.map(s => s.city).join(' → ');
    return Response.json(
      {
        status: 'OK',
        sourceKind: 'SELF_HOSTED_VALHALLA_OSM',
        demoIsolated: true,
        tenantDataIncluded: false,
        isSimulatedPlayback: true,
        notLiveNavigation: true,
        providerId: calcRes.providerUsed ?? 'CUSTOM',
        providerVersion,
        origin,
        destination,
        waypoints: resolvedWaypoints,
        vehicleClass,
        vehicleLabel: profile.label,
        avoidTolls,
        provenance,
        alternatives: [
          {
            providerRouteId: `multistop-${primary.legs.length}legs-${vehicleClass}`,
            label: `${stopLabels} (${vehicleClass})`,
            distanceKm: Number(primary.totalDistanceKm.toFixed(3)),
            drivingMinutes: Math.round(primary.totalDrivingMinutes),
            geometry: combinedGeometry,
            segments: combinedSegments,
          },
        ],
        warnings,
      },
      { headers: { ...baseHeaders, 'X-Demo-Route-Cache': cacheHeader } },
    );
  } catch {
    return Response.json({ error: 'VALHALLA_REQUEST_FAILED' }, { status: 502, headers: baseHeaders });
  }
}
