import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextRequest } from 'next/server';
import type { CostInput, ProviderCapability } from '@freightos/contracts';
import { syntheticP02 } from '@freightos/cpie';
import {
  CustomRoutingAdapter,
  RoutingProviderError,
  TruckRoutingEngine,
  type AdapterGeocodeResult,
  type AdapterRouteLegInput,
  type AdapterRouteLegResult,
  type RoutingFinanceContext,
  type RoutingProviderAdapter,
} from '@freightos/routing';
import { resolveMapTilesDataDir, resolveValhallaDataDir } from './map-paths';
import { resolveLocationFromOsmIndex } from './osm-geocoding-resolve';
import {
  ALLOWED_LOOPBACK_HOSTS,
  AtomicDemoQuotaCoordinator,
  DEFAULT_VALHALLA_GATEWAY_CANDIDATES,
  DatasetScopedRouteCache,
  GLOBAL_DAILY_BUDGET,
  SESSION_DAILY_BUDGET,
  buildDemoSessionCookie,
  findHealthyLoopbackGateway,
  normalizeValhallaAlternative,
  resolveLoopbackGatewayCandidates,
  type Bbox,
  type HealthyLoopbackGateway,
} from './routing-demo-policy';

export {
  ALLOWED_LOOPBACK_HOSTS,
  DEFAULT_VALHALLA_GATEWAY_CANDIDATES,
  findHealthyLoopbackGateway,
  resolveLoopbackGatewayCandidates,
  type HealthyLoopbackGateway,
};

export function parseValidBbox(raw: unknown): Bbox | null {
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

export function intersectBbox(a: Bbox, b: Bbox): Bbox | null {
  const minLng = Math.max(a[0], b[0]);
  const minLat = Math.max(a[1], b[1]);
  const maxLng = Math.min(a[2], b[2]);
  const maxLat = Math.min(a[3], b[3]);
  if (minLng >= maxLng || minLat >= maxLat) return null;
  return [minLng, minLat, maxLng, maxLat];
}

export function readJsonSafe(path: string): Record<string, unknown> | null {
  try {
    if (!existsSync(/*turbopackIgnore: true*/ path)) return null;
    const raw = JSON.parse(readFileSync(/*turbopackIgnore: true*/ path, 'utf-8')) as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// Single process-shared atomic quota coordinator & dataset-scoped route cache for ALL demo routing endpoints.
export const demoQuota = new AtomicDemoQuotaCoordinator(SESSION_DAILY_BUDGET, GLOBAL_DAILY_BUDGET);
export const demoCacheManager = new DatasetScopedRouteCache();

export interface DemoEngineBundle {
  engine: TruckRoutingEngine;
  gatewayUrl: string;
  gatewayHealth: Record<string, unknown>;
  datasetId: string;
  artifactSha256: string;
  basemapBbox: Bbox;
  valhallaBbox: Bbox;
  coverageBbox: Bbox;
}

let cachedBundle: { key: string; bundle: DemoEngineBundle; expiresAt: number } | null = null;

export async function getVerifiedDemoRoutingEngine(): Promise<
  | { ok: true; bundle: DemoEngineBundle }
  | { ok: false; code: 'VALHALLA_GATEWAY_UNAVAILABLE' | 'COVERAGE_METADATA_UNAVAILABLE'; message: string }
> {
  const mapActive = readJsonSafe(join(/*turbopackIgnore: true*/ resolveMapTilesDataDir(), 'active.json'));
  const basemapBbox = parseValidBbox(mapActive?.coverageBbox);
  if (!basemapBbox) {
    return {
      ok: false,
      code: 'COVERAGE_METADATA_UNAVAILABLE',
      message: 'Active PMTiles basemap coverage metadata is missing or invalid.',
    };
  }

  const gw = await findHealthyLoopbackGateway();
  if (!gw) {
    return {
      ok: false,
      code: 'VALHALLA_GATEWAY_UNAVAILABLE',
      message: 'Self-hosted loopback Valhalla routing gateway is offline or unreachable.',
    };
  }

  const vhBbox = parseValidBbox(gw.health.coverageBbox);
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

  const vhActive = readJsonSafe(join(/*turbopackIgnore: true*/ resolveValhallaDataDir(), 'active.json'));
  const engineName = typeof gw.health.engine === 'string' ? gw.health.engine.trim() : 'valhalla';
  const engineVersion = typeof gw.health.engineVersion === 'string' ? gw.health.engineVersion.trim() : '3.9.3';
  const datasetId =
    process.env.CUSTOM_ROUTING_EXPECTED_DATASET_ID?.trim()
    || (typeof vhActive?.datasetId === 'string' ? vhActive.datasetId.trim() : '')
    || (typeof gw.health.datasetId === 'string' ? gw.health.datasetId.trim() : '');
  const artifactSha256 =
    process.env.CUSTOM_ROUTING_EXPECTED_CHECKSUM?.trim()
    || (typeof vhActive?.artifactSha256 === 'string' ? vhActive.artifactSha256.trim() : '')
    || (typeof gw.health.artifactSha256 === 'string' ? gw.health.artifactSha256.trim() : '');
  const expectedGatewayIdentity =
    process.env.CUSTOM_ROUTING_EXPECTED_GATEWAY_IDENTITY?.trim()
    || `${engineName}:${engineVersion}`;

  const cacheKey = `${gw.baseUrl}|${datasetId}|${artifactSha256}|${coverageBbox.join(',')}`;
  if (cachedBundle && cachedBundle.key === cacheKey && cachedBundle.expiresAt > Date.now()) {
    return { ok: true, bundle: { ...cachedBundle.bundle, gatewayHealth: gw.health } };
  }

  const customAdapter = new CustomRoutingAdapter({
    baseUrl: gw.baseUrl,
    apiKey: process.env.CUSTOM_ROUTING_API_KEY,
    expectedGatewayIdentity,
    expectedDatasetId: datasetId || undefined,
    expectedDatasetChecksum: artifactSha256 || undefined,
    allowInsecureLoopback: true,
  });

  // Wrap CustomRoutingAdapter so geocoding uses the self-hosted TR FTS5 SQLite index,
  // while truck routing, health, provenance, and cryptographic trust-anchor verification
  // run directly through CustomRoutingAdapter against Valhalla.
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
        alternatives: res.alternatives.map(alt => normalizeValhallaAlternative(alt)),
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

  const bundle: DemoEngineBundle = {
    engine,
    gatewayUrl: gw.baseUrl,
    gatewayHealth: gw.health,
    datasetId,
    artifactSha256,
    basemapBbox,
    valhallaBbox: vhBbox,
    coverageBbox,
  };
  cachedBundle = { key: cacheKey, bundle, expiresAt: Date.now() + 30_000 };
  return { ok: true, bundle };
}

export function buildDemoFinanceContext(params: {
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

export function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return proto === 'https' || req.nextUrl.protocol === 'https:';
}

export function withSessionCookie(
  headers: Record<string, string>,
  session: { sessionId: string; isNew: boolean },
  secure: boolean,
): Record<string, string> {
  if (!session.isNew) return headers;
  return {
    ...headers,
    'Set-Cookie': buildDemoSessionCookie(session.sessionId, secure),
  };
}
