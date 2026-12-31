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
  /** Optional ISO departure timestamp forwarded to Valhalla. */
  departureAtIso?: string;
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
}

const detourCache = new Map<string, { value: RouteMetric; expiresAt: number }>();
const MAX_CACHE_ENTRIES = 256;
const CACHE_TTL_MS = 30 * 60_000;

function cacheKey(origin: [number, number], dest: [number, number], profileKey: string): string {
  return `${origin[0].toFixed(4)},${origin[1].toFixed(4)}->${dest[0].toFixed(4)},${dest[1].toFixed(4)}|${profileKey}`;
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
  return { km: rawKm, minutes: rawMin };
}

/**
 * Validates that a gateway URL uses HTTPS or explicit loopback HTTP (prevents SSRF).
 */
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
  return {
    actualTotalCombinationKg: gross,
    technicalMaxCombinationKg: Math.max(gross, 40000),
    totalHeightMm: vehicle?.heightMm ?? 3950,
    totalWidthMm: vehicle?.widthMm ?? 2550,
    totalLengthMm: vehicle?.lengthMm ?? 16500,
    totalAxleCount: 5,
    adrTunnelCode: 'NONE',
  };
}

/**
 * Creates a bounded, cached, fail-closed road detour measurer backed by the
 * self-hosted Valhalla gateway (`/truck-routes`).
 *
 * Computes exact road detour via `(route(start -> fac) + route(fac -> end)) - route(start -> end)`.
 * Returns `UNAVAILABLE` whenever the gateway is unconfigured, unreachable, returns non-2xx,
 * or omits road metrics. Never substitutes straight-line or Haversine distance.
 */
export function createValhallaDetourMeasurer(
  opts: ValhallaDetourMeasurerOptions,
): SmartRestRoadDetourMeasurer {
  const baseUrl = opts.gatewayBaseUrl.replace(/\/+$/, '');
  const maxPerStop = Math.max(1, Math.min(8, opts.maxCandidatesPerStop ?? 4));
  const timeoutMs = Math.max(500, Math.min(10_000, opts.timeoutMs ?? 3500));
  const doFetch = opts.fetchFn ?? fetch;
  const profile = buildTruckProfile(opts.vehicle);
  const profileKey = `${profile.actualTotalCombinationKg}:${profile.totalHeightMm}:${profile.totalLengthMm}:${opts.vehicle?.adrClass ?? ''}`;
  const departureAtIso = opts.departureAtIso ?? new Date().toISOString();

  async function measureLeg(origin: [number, number], dest: [number, number]): Promise<RouteMetric | null> {
    const key = cacheKey(origin, dest, profileKey);
    const hit = getCached(key);
    if (hit) return hit;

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
          objectives: ['FASTEST'],
          avoidTolls: false,
          avoidFerry: false,
          avoidCountries: [],
          currency: 'TRY',
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as unknown;
      const metric = parseGatewayMetric(json);
      if (metric) setCached(key, metric);
      return metric;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return async ({ legStartCoord, legEndCoord, candidates }) => {
    const detours: DetourLookupResult = {};
    if (!baseUrl || !isAllowedGatewayUrl(baseUrl) || candidates.length === 0) {
      return { detours, gatewayStatus: 'UNAVAILABLE' };
    }

    const baseMetric = await measureLeg(legStartCoord, legEndCoord);
    if (!baseMetric) {
      for (const c of candidates) {
        detours[c.facilityId] = {
          detourKm: null,
          detourMinutes: null,
          source: 'UNAVAILABLE',
          reason: 'VALHALLA_BASELINE_UNAVAILABLE',
        };
      }
      return { detours, gatewayStatus: 'UNAVAILABLE' };
    }

    let anyUsed = false;
    const bounded = candidates.slice(0, maxPerStop);
    for (const fac of bounded) {
      const facCoord: [number, number] = [fac.lng, fac.lat];
      const [via1, via2] = await Promise.all([
        measureLeg(legStartCoord, facCoord),
        measureLeg(facCoord, legEndCoord),
      ]);
      if (!via1 || !via2) {
        detours[fac.facilityId] = {
          detourKm: null,
          detourMinutes: null,
          source: 'UNAVAILABLE',
          reason: 'VALHALLA_VIA_ROUTE_UNAVAILABLE',
        };
        continue;
      }
      anyUsed = true;
      const deltaKm = Math.max(0, Math.round((via1.km + via2.km - baseMetric.km) * 10) / 10);
      const deltaMin = Math.max(0, Math.round((via1.minutes + via2.minutes - baseMetric.minutes) * 10) / 10);
      const entry: SmartRestFacilityDetour = {
        detourKm: deltaKm,
        detourMinutes: deltaMin,
        source: 'VALHALLA_ROAD',
      };
      detours[fac.facilityId] = entry;
    }

    for (const fac of candidates.slice(maxPerStop)) {
      detours[fac.facilityId] = {
        detourKm: null,
        detourMinutes: null,
        source: 'UNAVAILABLE',
        reason: 'DETOUR_BUDGET_CAPPED',
      };
    }

    return { detours, gatewayStatus: anyUsed ? 'USED' : 'UNAVAILABLE' };
  };
}

export function clearValhallaDetourCache(): void {
  detourCache.clear();
}

export type { TrRestFacilityRecord };
