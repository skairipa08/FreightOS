import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  geocodeRequestSchema,
  routeCalculateRequestSchema,
  routeReturnCompareRequestSchema,
  type CostInput,
  type ProviderCapability,
} from '@freightos/contracts';
import { syntheticP02 } from '@freightos/cpie';
import {
  CustomRoutingAdapter,
  QuotaTracker,
  RoutingProviderError,
  TruckRoutingEngine,
  type AdapterGeocodeResult,
  type AdapterRouteLegInput,
  type AdapterRouteLegResult,
  type RoutingFinanceContext,
  type RoutingProviderAdapter,
  type VehicleProfileAssetInput,
} from '@freightos/routing';
import {
  isSupportedRoutingCountry,
  resolveLocationFromOsmIndex,
} from '../../_lib/osm-geocoding-resolve';
import { isInsideTurkeyPolygon } from '../../_lib/turkey-coverage';
import {
  DatasetScopedRouteCache,
  GLOBAL_DAILY_BUDGET,
  GLOBAL_QUOTA_KEY,
  SESSION_DAILY_BUDGET,
  admitAtomicQuota,
  buildDemoSessionCookie,
  getServerQuotaState,
  hasVerifiedCalculateProvenance,
  hasVerifiedReturnCompareProvenance,
  normalizeValhallaAlternative,
  reconcileAtomicQuota,
  resolveDemoSessionId,
  validateCalculateResponseCoverage,
  validateReturnCompareCoverage,
  type Bbox,
} from '../../_lib/routing-demo-policy';
import { resolveMapTilesDataDir, resolveValhallaDataDir } from '../../_lib/map-paths';
import { checkRateLimit, getClientKey, isAllowedOrigin, readJsonWithLimit } from '../../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_BODY_BYTES = 64 * 1024;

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

function readJsonSafe(path: string): Record<string, unknown> | null {
  try {
    if (!existsSync(/*turbopackIgnore: true*/ path)) return null;
    const raw = JSON.parse(readFileSync(/*turbopackIgnore: true*/ path, 'utf-8')) as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function resolveLoopbackGatewayUrl(): string | null {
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

const demoQuota = new QuotaTracker(SESSION_DAILY_BUDGET);
const demoCacheManager = new DatasetScopedRouteCache();

interface EngineBundle {
  engine: TruckRoutingEngine;
  gatewayUrl: string;
  datasetId: string;
  artifactSha256: string;
  coverageBbox: Bbox;
}

let cachedBundle: { key: string; bundle: EngineBundle; expiresAt: number } | null = null;

async function getVerifiedEngine(): Promise<
  | { ok: true; bundle: EngineBundle }
  | { ok: false; code: 'VALHALLA_GATEWAY_UNAVAILABLE' | 'COVERAGE_METADATA_UNAVAILABLE'; message: string }
> {
  const gatewayUrl = resolveLoopbackGatewayUrl();
  if (!gatewayUrl) {
    return {
      ok: false,
      code: 'VALHALLA_GATEWAY_UNAVAILABLE',
      message: 'Self-hosted loopback routing gateway is not configured.',
    };
  }

  const mapActive = readJsonSafe(join(/*turbopackIgnore: true*/ resolveMapTilesDataDir(), 'active.json'));
  const basemapBbox = parseValidBbox(mapActive?.coverageBbox);
  if (!basemapBbox) {
    return {
      ok: false,
      code: 'COVERAGE_METADATA_UNAVAILABLE',
      message: 'Active PMTiles basemap coverage metadata is missing or invalid.',
    };
  }

  const vhActive = readJsonSafe(join(/*turbopackIgnore: true*/ resolveValhallaDataDir(), 'active.json'));
  let healthJson: Record<string, unknown> | null = null;
  try {
    const res = await fetch(`${gatewayUrl}/health`, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    healthJson = (await res.json()) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      code: 'VALHALLA_GATEWAY_UNAVAILABLE',
      message: 'Self-hosted Valhalla routing gateway is offline or unreachable.',
    };
  }

  if (healthJson.localTilesReady !== true) {
    return {
      ok: false,
      code: 'VALHALLA_GATEWAY_UNAVAILABLE',
      message: 'Valhalla routing graph tiles are not ready.',
    };
  }

  const vhBbox = parseValidBbox(healthJson.coverageBbox);
  if (!vhBbox) {
    return {
      ok: false,
      code: 'COVERAGE_METADATA_UNAVAILABLE',
      message: 'Active Valhalla routing graph coverage metadata is missing or invalid.',
    };
  }

  const coverageBbox = intersectBbox(basemapBbox, vhBbox);
  if (!coverageBbox) {
    return {
      ok: false,
      code: 'COVERAGE_METADATA_UNAVAILABLE',
      message: 'Active PMTiles basemap and Valhalla routing coverages do not overlap.',
    };
  }

  const engineName = typeof healthJson.engine === 'string' ? healthJson.engine.trim() : 'valhalla';
  const engineVersion = typeof healthJson.engineVersion === 'string' ? healthJson.engineVersion.trim() : '3.9.3';
  const datasetId =
    process.env.CUSTOM_ROUTING_EXPECTED_DATASET_ID?.trim()
    || (typeof vhActive?.datasetId === 'string' ? vhActive.datasetId.trim() : '')
    || (typeof healthJson.datasetId === 'string' ? healthJson.datasetId.trim() : '');
  const artifactSha256 =
    process.env.CUSTOM_ROUTING_EXPECTED_CHECKSUM?.trim()
    || (typeof vhActive?.artifactSha256 === 'string' ? vhActive.artifactSha256.trim() : '')
    || (typeof healthJson.artifactSha256 === 'string' ? healthJson.artifactSha256.trim() : '');
  const expectedGatewayIdentity =
    process.env.CUSTOM_ROUTING_EXPECTED_GATEWAY_IDENTITY?.trim()
    || `${engineName}:${engineVersion}`;

  const cacheKey = `${gatewayUrl}|${datasetId}|${artifactSha256}|${coverageBbox.join(',')}`;
  if (cachedBundle && cachedBundle.key === cacheKey && cachedBundle.expiresAt > Date.now()) {
    return { ok: true, bundle: cachedBundle.bundle };
  }

  const customAdapter = new CustomRoutingAdapter({
    baseUrl: gatewayUrl,
    apiKey: process.env.CUSTOM_ROUTING_API_KEY,
    expectedGatewayIdentity,
    expectedDatasetId: datasetId || undefined,
    expectedDatasetChecksum: artifactSha256 || undefined,
    allowInsecureLoopback: true,
  });

  // Wrap CustomRoutingAdapter so geocoding uses the self-hosted 471k-entry TR+BG FTS5 SQLite index
  // (supporting streets, addresses, POIs, and BG Latin/Cyrillic aliases), while truck routing,
  // health, provenance, and cryptographic trust-anchor verification run directly against Valhalla.
  const unifiedAdapter: RoutingProviderAdapter = {
    providerId: 'CUSTOM',
    providerVersion: customAdapter.providerVersion,
    getCapability(): ProviderCapability {
      return customAdapter.getCapability();
    },
    async geocode(location): Promise<AdapterGeocodeResult> {
      const geo = resolveLocationFromOsmIndex(location, coverageBbox);
      if (geo.status === 'UNAVAILABLE') {
        throw new RoutingProviderError(
          'DATA_COVERAGE_UNAVAILABLE',
          'CUSTOM',
          geo.warnings[0] ?? 'LOCATION_OUTSIDE_COVERAGE',
          false,
          422,
        );
      }
      return geo;
    },
    async calculateTruckLeg(input: AdapterRouteLegInput, signal: AbortSignal): Promise<AdapterRouteLegResult> {
      const expandedObjectives = new Set<string>(input.objectives ?? ['FASTEST']);
      if (expandedObjectives.has('LOWEST_ECONOMIC_COST') || input.avoidTolls) {
        expandedObjectives.add('CHEAPEST');
      }
      if (!input.avoidTolls) {
        expandedObjectives.add('FASTEST');
      }
      const res = await customAdapter.calculateTruckLeg(
        {
          ...input,
          objectives: Array.from(expandedObjectives) as AdapterRouteLegInput['objectives'],
        },
        signal,
      );
      return {
        ...res,
        alternatives: res.alternatives.map(alt =>
          normalizeValhallaAlternative(alt),
        ),
      };
    },
  };

  const { cache: scopedCache } = demoCacheManager.getCacheForDataset(cacheKey);

  const engine = new TruckRoutingEngine({
    adapters: [unifiedAdapter],
    primaryProvider: 'CUSTOM',
    fallbackProvider: null,
    quota: demoQuota,
    cache: scopedCache,
  });

  const bundle: EngineBundle = { engine, gatewayUrl, datasetId, artifactSha256, coverageBbox };
  cachedBundle = { key: cacheKey, bundle, expiresAt: Date.now() + 30_000 };
  return { ok: true, bundle };
}

const vehicleAssetSchema = z.object({
  vehicleId: z.string().nullable().default(null),
  vehicleType: z.enum(['TRACTOR', 'RIGID', 'VAN', 'TRAILER']).default('TRACTOR'),
  trailerId: z.string().nullable().default(null),
  tractorCurbKg: z.number().finite().positive().default(7800),
  trailerCurbKg: z.number().finite().positive().nullable().default(6700),
  tractorMaxGrossKg: z.number().finite().positive().default(18000),
  technicalMaxCombinationKg: z.number().finite().positive().default(40000),
  totalLengthMm: z.number().finite().positive().default(16500),
  totalWidthMm: z.number().finite().positive().default(2550),
  totalHeightMm: z.number().finite().positive().default(3950),
  axleCount: z.number().int().min(2).max(9).default(5),
  axleLoadsKg: z.array(z.number().finite().positive()).min(2).max(9).default([7500, 11500, 8000, 8000, 8000]),
  euroClass: z.string().default('EURO_6'),
  co2Class: z.string().default('CLASS_1'),
  fuelEnergyType: z.enum(['DIESEL', 'LNG', 'CNG', 'ELECTRIC', 'HVO', 'B100', 'HYDROGEN']).nullable().default('DIESEL'),
  payloadKg: z.number().finite().nonnegative().default(0),
});

function buildDemoFinanceContext(params: {
  currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  day: string;
  fuelPrice?: string;
  fuelPriceCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
  exchange?: RoutingFinanceContext['exchange'];
  variableOnly?: boolean;
  configuration: RoutingFinanceContext['configuration'];
}): RoutingFinanceContext {
  const source = { label: 'Demo Operasyon Varsayımı', evidence: 'C' as const };
  const lines: CostInput[] = [
    { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '155.00', currency: 'EUR', source },
    { category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.09', currency: 'EUR', source },
    { category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.04', currency: 'EUR', source },
    { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '85.00', currency: 'EUR', source },
    { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '95.00', currency: 'EUR', source },
  ];
  return {
    currency: params.currency,
    date: params.day,
    configuration: params.configuration,
    curve: syntheticP02,
    fuelPrice: params.fuelPrice ?? '1.50',
    fuelPriceCurrency: params.fuelPriceCurrency ?? 'EUR',
    fuelSource: source,
    adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR', source },
    commission: '0.05',
    commissionSource: source,
    targetMargin: '0.15',
    lines,
    exchange: params.exchange ?? [],
    variableOnly: params.variableOnly,
  };
}

function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return proto === 'https' || req.nextUrl.protocol === 'https:';
}

function withSessionCookie(headers: Record<string, string>, session: { sessionId: string; isNew: boolean }, secure: boolean): Record<string, string> {
  if (!session.isNew) return headers;
  return {
    ...headers,
    'Set-Cookie': buildDemoSessionCookie(session.sessionId, secure),
  };
}

const requestEnvelopeSchema = z.object({
  action: z.enum(['geocode', 'calculate', 'return-compare']),
  // Accepted for backwards payload compatibility but NEVER used for quotas or cache expiry.
  nowIso: z.string().optional(),
  vehicleAsset: vehicleAssetSchema.optional(),
  payload: z.unknown(),
});

export async function GET(req: NextRequest): Promise<Response> {
  const rl = checkRateLimit(getClientKey(req, 'routing-demo-providers'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json({ error: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } });
  }

  // Strictly server-controlled clock & isolated session identity cookie.
  const serverNowIso = new Date().toISOString();
  const serverDay = serverNowIso.slice(0, 10);
  const session = resolveDemoSessionId(req.headers.get('cookie'));
  const baseHeaders = withSessionCookie(
    { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    session,
    isHttpsRequest(req),
  );
  const res = await getVerifiedEngine();
  if (!res.ok) {
    return Response.json(
      {
        primaryProvider: 'CUSTOM',
        fallbackProvider: null,
        allowFixtureInEnv: false,
        singleflightScope: 'PROCESS_LOCAL_SINGLEFLIGHT',
        trafficProviderConfigured: false,
        weatherProviderConfigured: false,
        providers: [],
        countryTollMatrix: [],
        coverageStatus: 'UNAVAILABLE',
        error: res.code,
        message: res.message,
        tenantQuota: getServerQuotaState(demoQuota, session.tenantKey, serverDay),
      },
      { status: 200, headers: baseHeaders },
    );
  }

  const { engine, datasetId, artifactSha256, coverageBbox } = res.bundle;
  const status = engine.getStatus();
  return Response.json(
    {
      primaryProvider: status.primaryProvider,
      fallbackProvider: status.fallbackProvider,
      allowFixtureInEnv: false,
      singleflightScope: status.singleflightScope,
      trafficProviderConfigured: status.trafficProviderConfigured,
      weatherProviderConfigured: status.weatherProviderConfigured,
      providers: status.providers,
      countryTollMatrix: status.countryTollMatrix,
      activeDatasetId: datasetId,
      activeArtifactSha256: artifactSha256,
      activeCoverageBbox: coverageBbox,
      supportedCountries: ['TR'],
      tenantQuota: getServerQuotaState(demoQuota, session.tenantKey, serverDay),
    },
    { headers: baseHeaders },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  if (!isAllowedOrigin(req)) {
    return Response.json({ error: 'FORBIDDEN_ORIGIN' }, { status: 403 });
  }
  const rl = checkRateLimit(getClientKey(req, 'routing-demo-unified'), 90, 60_000);
  if (!rl.allowed) {
    return Response.json({ error: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } });
  }

  const bodyRes = await readJsonWithLimit(req, MAX_BODY_BYTES);
  if (!bodyRes.ok) {
    return Response.json({ error: bodyRes.error }, { status: bodyRes.status });
  }

  const envParsed = requestEnvelopeSchema.safeParse(bodyRes.data);
  if (!envParsed.success) {
    return Response.json({ error: 'INVALID_REQUEST' }, { status: 400 });
  }

  const engRes = await getVerifiedEngine();
  if (!engRes.ok) {
    return Response.json(
      { error: engRes.code, message: engRes.message },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  const { engine, coverageBbox } = engRes.bundle;
  // Server-controlled clock ALWAYS governs quotas and cache expiry — never trust client nowIso.
  const serverNowIso = new Date().toISOString();
  const serverDay = serverNowIso.slice(0, 10);
  const session = resolveDemoSessionId(req.headers.get('cookie'));
  const baseHeaders = withSessionCookie(
    { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    session,
    isHttpsRequest(req),
  );
  const tenantId = session.tenantKey;

  try {
    if (envParsed.data.action === 'geocode') {
      const input = geocodeRequestSchema.parse(envParsed.data.payload);
      if (!isSupportedRoutingCountry(input.location.country)) {
        return Response.json(
          {
            error: 'OUTSIDE_COVERAGE',
            message: `Country '${input.location.country}' is outside FreightOS Türkiye (TR) coverage.`,
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      const geo = resolveLocationFromOsmIndex(input.location, coverageBbox);
      if (geo.status === 'UNAVAILABLE') {
        return Response.json(
          {
            error: geo.warnings[0] ?? 'PLACE_NOT_FOUND',
            message: 'Location could not be resolved inside active Türkiye (TR) coverage.',
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      return Response.json(
        {
          status: geo.status,
          providerUsed: 'CUSTOM',
          dataSourceKind: 'LIVE_PROVIDER',
          location: { ...geo.location, updatedAt: geo.location.updatedAt ?? serverNowIso },
          referenceId: null,
          warnings: geo.warnings,
        },
        { headers: baseHeaders },
      );
    }

    if (envParsed.data.action === 'calculate') {
      const input = routeCalculateRequestSchema.parse(envParsed.data.payload);
      const allStopsToCheck = [
        input.vehicleStartLocation,
        input.pickupLocation,
        input.deliveryLocation,
        ...input.waypoints.map(w => w.location),
      ].filter((loc): loc is NonNullable<typeof loc> => Boolean(loc));
      const unsupportedCountry = allStopsToCheck
        .map(l => l.country)
        .find((c): c is string => Boolean(c) && !isSupportedRoutingCountry(c));
      if (unsupportedCountry) {
        return Response.json(
          {
            error: 'OUTSIDE_COVERAGE',
            message: `Country '${unsupportedCountry.toUpperCase()}' is outside FreightOS Türkiye (TR) coverage.`,
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      const outsidePin = allStopsToCheck.find(l => {
        const lat = l.gateLat ?? l.lat ?? null;
        const lng = l.gateLng ?? l.lng ?? null;
        return lat !== null && lng !== null && !isInsideTurkeyPolygon(lat, lng);
      });
      if (outsidePin) {
        return Response.json(
          {
            error: 'OUTSIDE_COVERAGE',
            message: 'Provided coordinates fall outside the national Türkiye (TR) boundary.',
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      const vehicleAsset: VehicleProfileAssetInput = envParsed.data.vehicleAsset ?? {
        vehicleId: input.vehicleId ?? null,
        vehicleType: 'TRACTOR',
        trailerId: input.trailerId !== undefined ? input.trailerId : '00000000-0000-4000-8000-000000000001',
        tractorCurbKg: 7800,
        trailerCurbKg: input.trailerId === null ? null : 6700,
        tractorMaxGrossKg: 18000,
        technicalMaxCombinationKg: input.trailerId === null ? 18000 : 40000,
        totalLengthMm: input.trailerId === null ? 8500 : 16500,
        totalWidthMm: 2550,
        totalHeightMm: 3950,
        axleCount: input.trailerId === null ? 2 : 5,
        axleLoadsKg: input.trailerId === null ? [7500, 10500] : [7500, 11500, 8000, 8000, 8000],
        euroClass: 'EURO_6',
        co2Class: 'CLASS_1',
        fuelEnergyType: 'DIESEL',
        payloadKg: input.payloadKg,
      };
      const configType =
        vehicleAsset.vehicleType === 'TRACTOR'
          ? (vehicleAsset.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO')
          : vehicleAsset.vehicleType === 'RIGID'
            ? 'RIGID'
            : 'VAN';
      const finance = buildDemoFinanceContext({
        currency: input.currency,
        day: serverDay,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
        variableOnly: input.variableOnly,
        configuration: configType,
      });

      // Atomic synchronous quota admission BEFORE calling the routing engine/provider.
      const globalBefore = demoQuota.getUsed(GLOBAL_QUOTA_KEY, serverDay);
      const sessionBefore = demoQuota.getUsed(tenantId, serverDay);
      const admission = admitAtomicQuota(demoQuota, tenantId, serverDay, 1, GLOBAL_DAILY_BUDGET, SESSION_DAILY_BUDGET);
      if (!admission.ok) {
        return Response.json(
          {
            error: admission.error,
            message: admission.error === 'GLOBAL_DAILY_QUOTA_EXCEEDED'
              ? 'Daily demo routing host capacity reached.'
              : 'Daily demo routing session quota reached.',
          },
          { status: 429, headers: baseHeaders },
        );
      }

      let res;
      try {
        res = await engine.calculateRoutes(input, {
          tenantId,
          nowIso: serverNowIso,
          vehicleAsset,
          finance,
          dailyBudget: SESSION_DAILY_BUDGET,
        });
      } finally {
        const actualDelta = Math.max(0, demoQuota.getUsed(tenantId, serverDay) - sessionBefore);
        reconcileAtomicQuota(demoQuota, globalBefore, admission.reservedUnits, actualDelta, serverDay);
      }

      if (res.errorCode === 'QUOTA_EXCEEDED') {
        return Response.json(
          { error: 'SESSION_QUOTA_EXCEEDED', message: 'Daily demo routing session quota reached.' },
          { status: 429, headers: baseHeaders },
        );
      }

      if (res.alternatives.length > 0 && !validateCalculateResponseCoverage(res, coverageBbox)) {
        return Response.json(
          {
            error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
            message: 'Returned route geometry leaves verified Türkiye (TR) national coverage or contains invalid geometry.',
            coverageBbox,
          },
          { status: 422, headers: baseHeaders },
        );
      }

      if (res.alternatives.length > 0 && !hasVerifiedCalculateProvenance(res)) {
        return Response.json(
          {
            error: 'PROVENANCE_UNVERIFIED',
            message: 'Routing provider provenance could not be cryptographically verified for every alternative and leg.',
          },
          { status: 502, headers: baseHeaders },
        );
      }

      return Response.json(res, { headers: baseHeaders });
    }

    // action === 'return-compare'
    const input = routeReturnCompareRequestSchema.parse(envParsed.data.payload);
    const retStops = [
      input.outboundStartLocation,
      input.outboundPickupLocation,
      input.outboundDeliveryLocation,
      input.returnPickupLocation,
      input.returnDeliveryLocation,
      input.finalTargetLocation,
    ];
    const retUnsupported = retStops
      .map(l => l.country)
      .find((c): c is string => Boolean(c) && !isSupportedRoutingCountry(c));
    if (retUnsupported) {
      return Response.json(
        {
          error: 'OUTSIDE_COVERAGE',
          message: `Country '${retUnsupported.toUpperCase()}' is outside FreightOS Türkiye (TR) coverage.`,
          supportedCountries: ['TR'],
        },
        { status: 422, headers: baseHeaders },
      );
    }
    const retOutsidePin = retStops.find(l => {
      const lat = l.gateLat ?? l.lat ?? null;
      const lng = l.gateLng ?? l.lng ?? null;
      return lat !== null && lng !== null && !isInsideTurkeyPolygon(lat, lng);
    });
    if (retOutsidePin) {
      return Response.json(
        {
          error: 'OUTSIDE_COVERAGE',
          message: 'Provided return-load coordinates fall outside the national Türkiye (TR) boundary.',
          supportedCountries: ['TR'],
        },
        { status: 422, headers: baseHeaders },
      );
    }
    const vehicleAsset: VehicleProfileAssetInput = envParsed.data.vehicleAsset ?? {
      vehicleId: input.vehicleId ?? null,
      vehicleType: 'TRACTOR',
      trailerId: input.trailerId !== undefined ? input.trailerId : '00000000-0000-4000-8000-000000000001',
      tractorCurbKg: 7800,
      trailerCurbKg: input.trailerId === null ? null : 6700,
      tractorMaxGrossKg: 18000,
      technicalMaxCombinationKg: input.trailerId === null ? 18000 : 40000,
      totalLengthMm: input.trailerId === null ? 8500 : 16500,
      totalWidthMm: 2550,
      totalHeightMm: 3950,
      axleCount: input.trailerId === null ? 2 : 5,
      axleLoadsKg: input.trailerId === null ? [7500, 10500] : [7500, 11500, 8000, 8000, 8000],
      euroClass: 'EURO_6',
      co2Class: 'CLASS_1',
      fuelEnergyType: 'DIESEL',
      payloadKg: input.outboundPayloadKg,
    };
    const configType = vehicleAsset.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO';
    const finance = buildDemoFinanceContext({
      currency: input.currency,
      day: serverDay,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
      configuration: configType,
    });

    // Atomic synchronous quota admission BEFORE calling the routing engine/provider.
    const globalRetBefore = demoQuota.getUsed(GLOBAL_QUOTA_KEY, serverDay);
    const sessionRetBefore = demoQuota.getUsed(tenantId, serverDay);
    const retAdmission = admitAtomicQuota(demoQuota, tenantId, serverDay, 1, GLOBAL_DAILY_BUDGET, SESSION_DAILY_BUDGET);
    if (!retAdmission.ok) {
      return Response.json(
        {
          error: retAdmission.error,
          message: retAdmission.error === 'GLOBAL_DAILY_QUOTA_EXCEEDED'
            ? 'Daily demo routing host capacity reached.'
            : 'Daily demo routing session quota reached.',
        },
        { status: 429, headers: baseHeaders },
      );
    }

    let cmp;
    try {
      cmp = await engine.compareReturnLoads(input, {
        tenantId,
        nowIso: serverNowIso,
        vehicleAsset,
        finance,
        dailyBudget: SESSION_DAILY_BUDGET,
      });
    } finally {
      const actualRetDelta = Math.max(0, demoQuota.getUsed(tenantId, serverDay) - sessionRetBefore);
      reconcileAtomicQuota(demoQuota, globalRetBefore, retAdmission.reservedUnits, actualRetDelta, serverDay);
    }

    if (!validateReturnCompareCoverage(cmp, coverageBbox)) {
      return Response.json(
        {
          error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
          message: 'Return-load comparison geometry leaves verified Türkiye (TR) coverage or is missing for a positive-distance leg.',
          coverageBbox,
        },
        { status: 422, headers: baseHeaders },
      );
    }

    if (
      (cmp.scenarioA.legs.length > 0 || cmp.scenarioB.legs.length > 0)
      && !hasVerifiedReturnCompareProvenance(cmp)
    ) {
      return Response.json(
        {
          error: 'PROVENANCE_UNVERIFIED',
          message: 'Return-load routing provenance could not be cryptographically verified.',
        },
        { status: 502, headers: baseHeaders },
      );
    }

    return Response.json(cmp, { headers: baseHeaders });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return Response.json({ error: 'INVALID_REQUEST', issues: err.issues.map(i => i.path.join('.')) }, { status: 400 });
    }
    if (err instanceof RoutingProviderError && err.code === 'DATA_COVERAGE_UNAVAILABLE') {
      return Response.json(
        { error: 'OUTSIDE_COVERAGE', message: err.message, supportedCountries: ['TR'] },
        { status: 422, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }
    return Response.json(
      { error: 'ROUTING_CALCULATION_FAILED', message: err instanceof Error ? err.message : 'Routing error' },
      { status: 502, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
}
