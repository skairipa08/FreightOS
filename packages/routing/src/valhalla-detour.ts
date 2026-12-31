import type {
  SmartRestFacilityDetour,
  SmartRestVehicleRestrictions,
  TrRestFacilityRecord,
} from '@freightos/contracts';
import type { DetourLookupResult, SmartRestRoadDetourMeasurer } from './smart-rest-planner';

export interface ValhallaDetourMeasurerOptions {
  /** Verified loopback or configured custom gateway base URL (e.g. http://127.0.0.1:8077). */
  gatewayBaseUrl: string;
  /** Optional API key header if gateway requires authentication. */
  apiKey?: string;
  /** Optional truck profile forwarded to Valhalla costing options. */
  vehicle?: SmartRestVehicleRestrictions;
  /** Exact route objectives of the selected route so detour preserves costing intent. */
  objectives?: ReadonlyArray<'FASTEST' | 'SHORTEST' | 'CHEAPEST' | 'LOWEST_ECONOMIC_COST' | 'NO_TOLL'>;
  /** Exact avoidTolls flag of the selected route. */
  avoidTolls?: boolean;
  /** Exact avoidFerry flag of the selected route. */
  avoidFerry?: boolean;
  /** Optional ISO departure timestamp forwarded to Valhalla. */
  departureAtIso?: string;
  /** Expected dataset identity from verified gateway /health for dataset-scoped cache & provenance. */
  datasetId?: string | null;
  datasetVersion?: string | null;
  artifactSha256?: string | null;
  /** Optional atomic quota hook invoked BEFORE every upstream gateway attempt. Returns false to block. */
  beforeAttempt?: (operation: 'DETOUR_BASE' | 'DETOUR_VIA') => boolean;
  /** Max candidates measured per stop anchor (bounds latency & gateway load). */
  maxCandidatesPerStop?: number;
  /** Per-request timeout in ms. */
  timeoutMs?: number;
  /** Custom fetch override for tests. */
  fetchFn?: typeof fetch;
}

interface RouteMetric {
  km: number;
  minutes: number;
  datasetId: string | null;
  datasetVersion: string | null;
  artifactSha256: string | null;
}

const detourCache = new Map<string, { value: RouteMetric; expiresAt: number }>();
const MAX_CACHE_ENTRIES = 512;
const CACHE_TTL_MS = 30 * 60_000;

function cacheKey(
  datasetScope: string,
  origin: [number, number],
  dest: [number, number],
  profileKey: string,
  modeKey: string,
): string {
  return `${datasetScope}|${origin[0].toFixed(4)},${origin[1].toFixed(4)}->${dest[0].toFixed(4)},${dest[1].toFixed(4)}|${profileKey}|${modeKey}`;
}

function getCached(key: string): RouteMetric | null {
  const hit = detourCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    detourCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCached(key: string, value: RouteMetric): void {
  if (detourCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = detourCache.keys().next().value;
    if (oldest) detourCache.delete(oldest);
  }
  detourCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function parseGatewayMetric(payload: unknown): RouteMetric | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const alts = Array.isArray(obj.alternatives) ? obj.alternatives : [];
  const first = (alts[0] ?? obj) as Record<string, unknown>;
  const rawKm = typeof first.distanceKm === 'number'
    ? first.distanceKm
    : typeof first.totalDistanceKm === 'number'
      ? first.totalDistanceKm
      : typeof first.distanceMeters === 'number'
        ? first.distanceMeters / 1000
        : null;
  const rawMin = typeof first.drivingMinutes === 'number'
    ? first.drivingMinutes
    : typeof first.durationMinutes === 'number'
      ? first.durationMinutes
      : typeof first.durationSeconds === 'number'
        ? first.durationSeconds / 60
        : null;

  if (rawKm === null || rawMin === null || !Number.isFinite(rawKm) || !Number.isFinite(rawMin) || rawKm < 0 || rawMin < 0) {
    return null;
  }
  const datasetId = typeof obj.datasetId === 'string'
    ? obj.datasetId
    : typeof first.datasetId === 'string'
      ? first.datasetId
      : null;
  const datasetVersion = typeof obj.datasetVersion === 'string'
    ? obj.datasetVersion
    : typeof first.datasetVersion === 'string'
      ? first.datasetVersion
      : null;
  const artifactSha256 = typeof obj.artifactSha256 === 'string'
    ? obj.artifactSha256.toLowerCase()
    : typeof first.artifactSha256 === 'string'
      ? first.artifactSha256.toLowerCase()
      : null;
  return { km: rawKm, minutes: rawMin, datasetId, datasetVersion, artifactSha256 };
}

function isAllowedGatewayUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1';
    }
    return false;
  } catch {
    return false;
  }
}

function buildTruckProfile(vehicle?: SmartRestVehicleRestrictions) {
  const gross = vehicle?.grossKg ?? 40000;
  const profile: Record<string, unknown> = {
    actualTotalCombinationKg: gross,
    technicalMaxCombinationKg: Math.max(gross, 40000),
    totalHeightMm: vehicle?.heightMm ?? 3950,
    totalWidthMm: vehicle?.widthMm ?? 2550,
    totalLengthMm: vehicle?.lengthMm ?? 16500,
    totalAxleCount: vehicle?.totalAxleCount ?? 5,
    adrTunnelCode: vehicle?.adrTunnelCode ?? 'NONE',
  };
  if (vehicle?.axleLoadsKg && vehicle.axleLoadsKg.length > 0) {
    profile.axleLoadsKg = vehicle.axleLoadsKg;
  }
  if (vehicle?.adrClass) {
    profile.adrClass = vehicle.adrClass;
  }
  return profile;
}

/**
 * Creates a bounded, dataset-scoped cached, quota-aware, provenance-checked road detour
 * measurer backed by the self-hosted Valhalla gateway (`/truck-routes`).
 *
 * Preserves the selected route's objectives, avoidTolls/avoidFerry flags, and actual
 * vehicle restrictions. Fails closed (`UNAVAILABLE`) when ADR tunnel rules are requested
 * (gateway cannot verify them), provenance mismatches, quota denies, or upstream fails.
 */
export function createValhallaDetourMeasurer(
  opts: ValhallaDetourMeasurerOptions,
): SmartRestRoadDetourMeasurer {
  const baseUrl = opts.gatewayBaseUrl.replace(/\/+$/, '');
  const maxPerStop = Math.max(1, Math.min(8, opts.maxCandidatesPerStop ?? 4));
  const timeoutMs = Math.max(500, Math.min(10_000, opts.timeoutMs ?? 3500));
  const doFetch = opts.fetchFn ?? fetch;
  const profile = buildTruckProfile(opts.vehicle);
  const avoidTolls = Boolean(opts.avoidTolls);
  const avoidFerry = Boolean(opts.avoidFerry);
  const objectives = opts.objectives && opts.objectives.length > 0 ? [...opts.objectives] : ['FASTEST'];
  const profileKey = JSON.stringify([
    profile.actualTotalCombinationKg,
    profile.totalHeightMm,
    profile.totalWidthMm,
    profile.totalLengthMm,
    profile.totalAxleCount,
    profile.axleLoadsKg ?? null,
    profile.adrClass ?? null,
    profile.adrTunnelCode ?? 'NONE',
  ]);
  const modeKey = `${avoidTolls ? 1 : 0}:${avoidFerry ? 1 : 0}:${objectives.join(',')}`;
  const datasetScope = `${opts.datasetId ?? 'unpinned'}|${opts.datasetVersion ?? ''}|${opts.artifactSha256 ?? ''}`;
  const departureAtIso = opts.departureAtIso ?? new Date().toISOString();

  async function measureLeg(
    origin: [number, number],
    dest: [number, number],
    operation: 'DETOUR_BASE' | 'DETOUR_VIA',
  ): Promise<{ metric: RouteMetric | null; cacheHit: boolean; quotaBlocked: boolean; provenanceMismatch: boolean }> {
    const key = cacheKey(datasetScope, origin, dest, profileKey, modeKey);
    const hit = getCached(key);
    if (hit) {
      return { metric: hit, cacheHit: true, quotaBlocked: false, provenanceMismatch: false };
    }

    if (opts.beforeAttempt && !opts.beforeAttempt(operation)) {
      return { metric: null, cacheHit: false, quotaBlocked: true, provenanceMismatch: false };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (opts.apiKey) headers.Authorization = `Bearer ${opts.apiKey}`;
      const res = await doFetch(`${baseUrl}/truck-routes`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          origin: { lng: origin[0], lat: origin[1] },
          destination: { lng: dest[0], lat: dest[1] },
          profile,
          departureAtIso,
          objectives,
          avoidTolls,
          avoidFerry,
          avoidCountries: [],
          currency: 'TRY',
        }),
        signal: controller.signal,
      });
      if (!res.ok) return { metric: null, cacheHit: false, quotaBlocked: false, provenanceMismatch: false };
      const json = (await res.json()) as unknown;
      const metric = parseGatewayMetric(json);
      if (!metric) return { metric: null, cacheHit: false, quotaBlocked: false, provenanceMismatch: false };

      // Strict provenance binding when caller pinned dataset identity from verified /health.
      if (opts.datasetId && metric.datasetId && metric.datasetId !== opts.datasetId) {
        return { metric: null, cacheHit: false, quotaBlocked: false, provenanceMismatch: true };
      }
      if (opts.artifactSha256 && metric.artifactSha256 && metric.artifactSha256 !== opts.artifactSha256.toLowerCase()) {
        return { metric: null, cacheHit: false, quotaBlocked: false, provenanceMismatch: true };
      }

      setCached(key, metric);
      return { metric, cacheHit: false, quotaBlocked: false, provenanceMismatch: false };
    } catch {
      return { metric: null, cacheHit: false, quotaBlocked: false, provenanceMismatch: false };
    } finally {
      clearTimeout(timer);
    }
  }

  return async ({ anchorCoord, legStartCoord, legEndCoord, candidates }) => {
    const detours: DetourLookupResult = {};
    let cacheHits = 0;
    let quotaBlocked = false;
    let provenanceMismatch = false;

    if (!baseUrl || !isAllowedGatewayUrl(baseUrl) || candidates.length === 0) {
      return {
        detours,
        gatewayStatus: 'UNAVAILABLE',
        provenance: {
          datasetId: opts.datasetId ?? null,
          datasetVersion: opts.datasetVersion ?? null,
          artifactSha256: opts.artifactSha256 ?? null,
          cacheHits: 0,
          quotaBlocked: false,
          verified: false,
        },
      };
    }

    // Never silently drop ADR/tunnel restrictions — fail closed if gateway cannot verify them.
    if (opts.vehicle?.adrClass || (opts.vehicle?.adrTunnelCode && opts.vehicle.adrTunnelCode !== 'NONE')) {
      for (const c of candidates) {
        detours[c.facilityId] = {
          detourKm: null,
          detourMinutes: null,
          approachKm: null,
          approachMinutes: null,
          source: 'UNAVAILABLE',
          reason: 'ADR_RESTRICTIONS_UNVERIFIED_IN_GATEWAY',
        };
      }
      return {
        detours,
        gatewayStatus: 'UNAVAILABLE',
        provenance: {
          datasetId: opts.datasetId ?? null,
          datasetVersion: opts.datasetVersion ?? null,
          artifactSha256: opts.artifactSha256 ?? null,
          cacheHits: 0,
          quotaBlocked: false,
          verified: false,
        },
      };
    }

    const baseRes = await measureLeg(legStartCoord, legEndCoord, 'DETOUR_BASE');
    if (baseRes.cacheHit) cacheHits += 1;
    if (baseRes.quotaBlocked) quotaBlocked = true;
    if (baseRes.provenanceMismatch) provenanceMismatch = true;

    if (!baseRes.metric) {
      for (const c of candidates) {
        detours[c.facilityId] = {
          detourKm: null,
          detourMinutes: null,
          approachKm: null,
          approachMinutes: null,
          source: 'UNAVAILABLE',
          reason: baseRes.quotaBlocked
            ? 'QUOTA_EXCEEDED'
            : baseRes.provenanceMismatch
              ? 'PROVENANCE_MISMATCH'
              : 'VALHALLA_BASELINE_UNAVAILABLE',
        };
      }
      return {
        detours,
        gatewayStatus: 'UNAVAILABLE',
        provenance: {
          datasetId: opts.datasetId ?? null,
          datasetVersion: opts.datasetVersion ?? null,
          artifactSha256: opts.artifactSha256 ?? null,
          cacheHits,
          quotaBlocked,
          verified: false,
        },
      };
    }

    let anyUsed = false;
    const bounded = candidates.slice(0, maxPerStop);
    for (const fac of bounded) {
      const facCoord: [number, number] = [fac.lng, fac.lat];
      const [via1, via2, approach] = await Promise.all([
        measureLeg(legStartCoord, facCoord, 'DETOUR_VIA'),
        measureLeg(facCoord, legEndCoord, 'DETOUR_VIA'),
        measureLeg(anchorCoord, facCoord, 'DETOUR_VIA'),
      ]);
      if (via1.cacheHit) cacheHits += 1;
      if (via2.cacheHit) cacheHits += 1;
      if (approach.cacheHit) cacheHits += 1;
      if (via1.quotaBlocked || via2.quotaBlocked || approach.quotaBlocked) quotaBlocked = true;
      if (via1.provenanceMismatch || via2.provenanceMismatch || approach.provenanceMismatch) provenanceMismatch = true;

      if (!via1.metric || !via2.metric) {
        detours[fac.facilityId] = {
          detourKm: null,
          detourMinutes: null,
          approachKm: null,
          approachMinutes: null,
          source: 'UNAVAILABLE',
          reason: via1.quotaBlocked || via2.quotaBlocked
            ? 'QUOTA_EXCEEDED'
            : via1.provenanceMismatch || via2.provenanceMismatch
              ? 'PROVENANCE_MISMATCH'
              : 'VALHALLA_VIA_ROUTE_UNAVAILABLE',
        };
        continue;
      }
      anyUsed = true;
      const deltaKm = Math.max(0, Math.round((via1.metric.km + via2.metric.km - baseRes.metric.km) * 10) / 10);
      const deltaMin = Math.max(0, Math.round((via1.metric.minutes + via2.metric.minutes - baseRes.metric.minutes) * 10) / 10);
      const entry: SmartRestFacilityDetour = {
        detourKm: deltaKm,
        detourMinutes: deltaMin,
        approachKm: approach.metric ? Math.round(approach.metric.km * 10) / 10 : null,
        approachMinutes: approach.metric ? Math.round(approach.metric.minutes * 10) / 10 : null,
        source: 'VALHALLA_ROAD',
      };
      detours[fac.facilityId] = entry;
    }

    for (const fac of candidates.slice(maxPerStop)) {
      detours[fac.facilityId] = {
        detourKm: null,
        detourMinutes: null,
        approachKm: null,
        approachMinutes: null,
        source: 'UNAVAILABLE',
        reason: 'DETOUR_BUDGET_CAPPED',
      };
    }

    const verified =
      anyUsed
      && !provenanceMismatch
      && (!opts.datasetId || baseRes.metric.datasetId === opts.datasetId)
      && (!opts.artifactSha256 || baseRes.metric.artifactSha256 === opts.artifactSha256.toLowerCase());

    return {
      detours,
      gatewayStatus: anyUsed ? 'USED' : 'UNAVAILABLE',
      provenance: {
        datasetId: baseRes.metric.datasetId ?? opts.datasetId ?? null,
        datasetVersion: baseRes.metric.datasetVersion ?? opts.datasetVersion ?? null,
        artifactSha256: baseRes.metric.artifactSha256 ?? opts.artifactSha256 ?? null,
        cacheHits,
        quotaBlocked,
        verified,
      },
    };
  };
}

export function clearValhallaDetourCache(): void {
  detourCache.clear();
}

export type { TrRestFacilityRecord };
