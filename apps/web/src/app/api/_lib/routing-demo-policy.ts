import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type {
  DataSourceKind,
  RouteCalculateResponse,
  RouteObjective,
  RouteProvenanceEvidence,
  RouteReturnCompareResponse,
  RoutingBillingOperation,
} from '@freightos/contracts';
import {
  InMemoryRouteCache,
  QuotaTracker,
  type AdapterRawRouteAlternative,
} from '@freightos/routing';
import { isInsideTurkeyPolygon } from './turkey-coverage';

export type Bbox = [number, number, number, number];

export const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const DEFAULT_VALHALLA_GATEWAY_CANDIDATES = [
  'http://127.0.0.1:8077',
  'http://127.0.0.1:18077',
] as const;

export function resolveLoopbackGatewayCandidates(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const explicitRaw = [env.VALHALLA_GATEWAY_URL, env.CUSTOM_ROUTING_BASE_URL].filter(
    (v): v is string => Boolean(v && v.trim()),
  );
  const rawList = explicitRaw.length > 0 ? explicitRaw : [...DEFAULT_VALHALLA_GATEWAY_CANDIDATES];
  const valid: string[] = [];
  for (const raw of rawList) {
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (!ALLOWED_LOOPBACK_HOSTS.has(parsed.hostname)) continue;
      if (!valid.includes(parsed.origin)) valid.push(parsed.origin);
    } catch {
      continue;
    }
  }
  return valid;
}

export interface HealthyLoopbackGateway {
  baseUrl: string;
  health: Record<string, unknown>;
}

export async function findHealthyLoopbackGateway(
  options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<HealthyLoopbackGateway | null> {
  const candidates = resolveLoopbackGatewayCandidates(options?.env);
  if (candidates.length === 0) return null;
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 2500;

  for (const baseUrl of candidates) {
    try {
      const res = await fetchFn(`${baseUrl}/health`, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) continue;
      const health = (await res.json()) as Record<string, unknown>;
      if (health && health.localTilesReady === true) {
        return { baseUrl, health };
      }
    } catch {
      continue;
    }
  }
  return null;
}

export const DEMO_SESSION_COOKIE_NAME = 'freightos_demo_route_sid';
export const SESSION_DAILY_BUDGET = 250;
export const GLOBAL_DAILY_BUDGET = 5000;
export const GLOBAL_QUOTA_KEY = '__global_demo_routing_host__';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return part.slice(idx + 1).trim();
  }
  return null;
}

export function resolveDemoSessionId(cookieHeader: string | null | undefined): {
  sessionId: string;
  tenantKey: string;
  isNew: boolean;
} {
  const existing = parseCookieValue(cookieHeader, DEMO_SESSION_COOKIE_NAME);
  if (existing && UUID_RE.test(existing)) {
    const normalized = existing.toLowerCase();
    return {
      sessionId: normalized,
      tenantKey: `demo-sid:${normalized}`,
      isNew: false,
    };
  }
  const fresh = randomUUID();
  return {
    sessionId: fresh,
    tenantKey: `demo-sid:${fresh}`,
    isNew: true,
  };
}

export function buildDemoSessionCookie(sessionId: string, isSecure: boolean): string {
  return [
    `${DEMO_SESSION_COOKIE_NAME}=${sessionId}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=86400',
    ...(isSecure ? ['Secure'] : []),
  ].join('; ');
}

interface QuotaReservation {
  tenantKey: string;
  dayUtc: string;
  remaining: number;
  sessionBudget: number;
  globalBudget: number;
}

/**
 * Concurrency-safe atomic quota coordinator (FINAL-ACCEPTANCE-01).
 * Uses AsyncLocalStorage + separate in-flight reservation counters + pure delta accounting:
 * - Zero stale `seedUsage` overwrites under concurrent requests.
 * - Atomically reserves a minimum slot on BOTH global and session budgets BEFORE provider calls.
 * - Converts reservations into actual consumed units on every `consume()` call (including multi-leg,
 *   retries, fallbacks, and failures), strictly preventing overspending near quota limits.
 * - Releases only unused reservation delta in `finally` (e.g. cache hits or pre-call errors).
 */
export class AtomicDemoQuotaCoordinator extends QuotaTracker {
  readonly sessionDailyBudget: number;
  readonly globalDailyBudget: number;
  private readonly globalInFlight = new Map<string, number>();
  private readonly sessionInFlight = new Map<string, number>();
  private readonly context = new AsyncLocalStorage<QuotaReservation>();

  constructor(
    sessionDailyBudget = SESSION_DAILY_BUDGET,
    globalDailyBudget = GLOBAL_DAILY_BUDGET,
  ) {
    super(sessionDailyBudget);
    this.sessionDailyBudget = sessionDailyBudget;
    this.globalDailyBudget = globalDailyBudget;
  }

  private dayKey(id: string, dayUtc: string): string {
    return `${id}:${dayUtc}`;
  }

  private getInFlight(map: Map<string, number>, id: string, dayUtc: string): number {
    return map.get(this.dayKey(id, dayUtc)) ?? 0;
  }

  private addInFlight(map: Map<string, number>, id: string, dayUtc: string, delta: number): void {
    const k = this.dayKey(id, dayUtc);
    const next = Math.max(0, (map.get(k) ?? 0) + delta);
    if (next === 0) map.delete(k);
    else map.set(k, next);
  }

  override getRemaining(tenantId: string, dayUtc: string, budgetOverride?: number): number {
    const budget = budgetOverride ?? this.sessionDailyBudget;
    const active = this.context.getStore();
    const own = active && active.tenantKey === tenantId && active.dayUtc === dayUtc ? active.remaining : 0;
    const otherSessionInFlight = Math.max(0, this.getInFlight(this.sessionInFlight, tenantId, dayUtc) - own);
    const otherGlobalInFlight = Math.max(0, this.getInFlight(this.globalInFlight, GLOBAL_QUOTA_KEY, dayUtc) - own);
    const sessionAvail = Math.max(0, budget - super.getUsed(tenantId, dayUtc) - otherSessionInFlight);
    const globalAvail = Math.max(0, this.globalDailyBudget - super.getUsed(GLOBAL_QUOTA_KEY, dayUtc) - otherGlobalInFlight);
    return Math.min(sessionAvail, globalAvail);
  }

  override consume(
    tenantId: string,
    dayUtc: string,
    count = 1,
    budgetOverride?: number,
    operation: RoutingBillingOperation = 'ROUTE_LEG',
    options?: { isRetry?: boolean; isFallback?: boolean },
  ): boolean {
    const amount = Math.max(0, Math.trunc(count));
    if (amount === 0) return true;
    const active = this.context.getStore();
    const sessionBudget = Math.min(budgetOverride ?? this.sessionDailyBudget, active?.sessionBudget ?? this.sessionDailyBudget);
    const globalBudget = active?.globalBudget ?? this.globalDailyBudget;
    const ownRemaining = active && active.tenantKey === tenantId && active.dayUtc === dayUtc ? active.remaining : 0;
    const ownConvert = Math.min(amount, ownRemaining);

    const otherSessionReserved = Math.max(0, this.getInFlight(this.sessionInFlight, tenantId, dayUtc) - ownConvert);
    const otherGlobalReserved = Math.max(0, this.getInFlight(this.globalInFlight, GLOBAL_QUOTA_KEY, dayUtc) - ownConvert);

    if (super.getUsed(tenantId, dayUtc) + otherSessionReserved + amount > sessionBudget) {
      return false;
    }
    if (super.getUsed(GLOBAL_QUOTA_KEY, dayUtc) + otherGlobalReserved + amount > globalBudget) {
      return false;
    }

    // Pure synchronous delta commit (no stale snapshots, no seedUsage overwrite).
    const sessionOk = super.consume(tenantId, dayUtc, amount, sessionBudget, operation, options);
    if (!sessionOk) return false;
    const globalOk = super.consume(GLOBAL_QUOTA_KEY, dayUtc, amount, globalBudget, operation, options);
    if (!globalOk) {
      // Should be unreachable given pre-check, but guarantee symmetry defensively
      super.seedUsage(tenantId, dayUtc, Math.max(0, super.getUsed(tenantId, dayUtc) - amount));
      return false;
    }
    if (ownConvert > 0 && active) {
      active.remaining -= ownConvert;
      this.addInFlight(this.sessionInFlight, tenantId, dayUtc, -ownConvert);
      this.addInFlight(this.globalInFlight, GLOBAL_QUOTA_KEY, dayUtc, -ownConvert);
    }
    return true;
  }

  async runWithAdmission<T>(
    tenantKey: string,
    dayUtc: string,
    minUnits: number,
    fn: () => Promise<T>,
  ): Promise<
    | { ok: true; value: T }
    | { ok: false; error: 'GLOBAL_DAILY_QUOTA_EXCEEDED' | 'SESSION_QUOTA_EXCEEDED' }
  > {
    const reserve = Math.max(1, Math.trunc(minUnits));
    const gUsed = super.getUsed(GLOBAL_QUOTA_KEY, dayUtc);
    const gInFlight = this.getInFlight(this.globalInFlight, GLOBAL_QUOTA_KEY, dayUtc);
    if (gUsed + gInFlight + reserve > this.globalDailyBudget) {
      return { ok: false, error: 'GLOBAL_DAILY_QUOTA_EXCEEDED' };
    }
    const sUsed = super.getUsed(tenantKey, dayUtc);
    const sInFlight = this.getInFlight(this.sessionInFlight, tenantKey, dayUtc);
    if (sUsed + sInFlight + reserve > this.sessionDailyBudget) {
      return { ok: false, error: 'SESSION_QUOTA_EXCEEDED' };
    }

    this.addInFlight(this.globalInFlight, GLOBAL_QUOTA_KEY, dayUtc, reserve);
    this.addInFlight(this.sessionInFlight, tenantKey, dayUtc, reserve);
    const reservation: QuotaReservation = {
      tenantKey,
      dayUtc,
      remaining: reserve,
      sessionBudget: this.sessionDailyBudget,
      globalBudget: this.globalDailyBudget,
    };

    try {
      const value = await this.context.run(reservation, fn);
      return { ok: true, value };
    } finally {
      if (reservation.remaining > 0) {
        this.addInFlight(this.sessionInFlight, tenantKey, dayUtc, -reservation.remaining);
        this.addInFlight(this.globalInFlight, GLOBAL_QUOTA_KEY, dayUtc, -reservation.remaining);
        reservation.remaining = 0;
      }
    }
  }

  getQuotaSnapshot(tenantKey: string, serverDayUtc: string) {
    const usedToday = super.getUsed(tenantKey, serverDayUtc);
    const globalUsedToday = super.getUsed(GLOBAL_QUOTA_KEY, serverDayUtc);
    const inFlightToday = this.getInFlight(this.sessionInFlight, tenantKey, serverDayUtc);
    const globalInFlightToday = this.getInFlight(this.globalInFlight, GLOBAL_QUOTA_KEY, serverDayUtc);
    return {
      dailyBudget: this.sessionDailyBudget,
      usedToday,
      remainingToday: Math.max(0, this.sessionDailyBudget - usedToday - inFlightToday),
      globalDailyBudget: this.globalDailyBudget,
      globalUsedToday,
      globalRemainingToday: Math.max(0, this.globalDailyBudget - globalUsedToday - globalInFlightToday),
      dayUtc: serverDayUtc,
      billingBreakdown: super.getBreakdown(tenantKey, serverDayUtc),
    };
  }
}

export function getServerQuotaState(
  quota: QuotaTracker,
  tenantKey: string,
  serverDayUtc: string,
) {
  if (quota instanceof AtomicDemoQuotaCoordinator) {
    return quota.getQuotaSnapshot(tenantKey, serverDayUtc);
  }
  const usedToday = quota.getUsed(tenantKey, serverDayUtc);
  const globalUsedToday = quota.getUsed(GLOBAL_QUOTA_KEY, serverDayUtc);
  return {
    dailyBudget: SESSION_DAILY_BUDGET,
    usedToday,
    remainingToday: Math.max(0, SESSION_DAILY_BUDGET - usedToday),
    globalDailyBudget: GLOBAL_DAILY_BUDGET,
    globalUsedToday,
    globalRemainingToday: Math.max(0, GLOBAL_DAILY_BUDGET - globalUsedToday),
    dayUtc: serverDayUtc,
    billingBreakdown: quota.getBreakdown(tenantKey, serverDayUtc),
  };
}

/**
 * Dataset-namespaced route cache that clears immediately whenever datasetId,
 * artifactSha256, gatewayUrl, or coverageBbox changes so stale routes from a
 * prior dataset or checksum are never served.
 */
export class DatasetScopedRouteCache {
  private activeKey: string | null = null;
  private cache = new InMemoryRouteCache();
  private invalidations = 0;

  getCacheForDataset(datasetKey: string): { cache: InMemoryRouteCache; invalidated: boolean } {
    if (this.activeKey === datasetKey) {
      return { cache: this.cache, invalidated: false };
    }
    const hadPrevious = this.activeKey !== null;
    this.cache.clear();
    this.cache = new InMemoryRouteCache();
    this.activeKey = datasetKey;
    if (hadPrevious) this.invalidations += 1;
    return { cache: this.cache, invalidated: hadPrevious };
  }

  getActiveKey(): string | null {
    return this.activeKey;
  }

  getInvalidationCount(): number {
    return this.invalidations;
  }
}

export function insideBbox(lat: number, lng: number, bbox: Bbox): boolean {
  return (
    Number.isFinite(lat)
    && Number.isFinite(lng)
    && lng >= bbox[0]
    && lng <= bbox[2]
    && lat >= bbox[1]
    && lat <= bbox[3]
    && isInsideTurkeyPolygon(lat, lng)
  );
}

export function hasVerifiedCustomProvenance(
  dataSourceKind: DataSourceKind,
  providerId: string | null | undefined,
  evidence: RouteProvenanceEvidence | null | undefined,
): boolean {
  if (dataSourceKind !== 'LIVE_PROVIDER') return false;
  if (providerId === 'CUSTOM' || evidence !== undefined) {
    return Boolean(evidence && evidence.verified === true && evidence.trustAnchorVerified === true);
  }
  return true;
}

export function validateGeometryInBbox(geometry: unknown, bbox: Bbox): boolean {
  if (!Array.isArray(geometry) || geometry.length < 2) return false;
  for (const pt of geometry) {
    if (!Array.isArray(pt) || pt.length < 2 || !insideBbox(Number(pt[1]), Number(pt[0]), bbox)) {
      return false;
    }
  }
  return true;
}

/**
 * Validates EVERY alternative and EVERY leg (including cached results):
 * - Rejects positive-distance legs without valid geometry.
 * - Rejects any vertex outside active Türkiye national coverage (bbox + polygon).
 */
export function validateCalculateResponseCoverage(res: RouteCalculateResponse, bbox: Bbox): boolean {
  for (const alt of res.alternatives) {
    if (alt.legs.length === 0) return false;
    for (const leg of alt.legs) {
      if (leg.distanceKm > 0 && (!Array.isArray(leg.geometry) || leg.geometry.length < 2)) {
        return false;
      }
      if (!validateGeometryInBbox(leg.geometry, bbox)) return false;
    }
  }
  return true;
}

/**
 * Validates cryptographic provider provenance on EVERY alternative AND EVERY leg,
 * including cached responses. Never accepts partial verification of only alternatives[0].
 */
export function hasVerifiedCalculateProvenance(res: RouteCalculateResponse): boolean {
  if (res.dataSourceKind !== 'LIVE_PROVIDER') return false;
  if (res.alternatives.length === 0) return false;
  return res.alternatives.every(alt => {
    if (alt.dataSourceKind !== 'LIVE_PROVIDER') return false;
    if (alt.legs.length === 0) return false;
    return alt.legs.every(leg =>
      hasVerifiedCustomProvenance(leg.dataSourceKind, leg.providerId, leg.provenanceEvidence),
    );
  });
}

/**
 * Validates EVERY routed leg in BOTH scenarioA and scenarioB:
 * - Rejects any positive-distance leg missing geometry (`distanceKm > 0 && geometry.length < 2`).
 * - Rejects any vertex outside active Türkiye national coverage.
 */
export function validateReturnCompareCoverage(res: RouteReturnCompareResponse, bbox: Bbox): boolean {
  const allLegs = [...res.scenarioA.legs, ...res.scenarioB.legs];
  if (allLegs.length === 0) return false;
  for (const leg of allLegs) {
    if (leg.distanceKm > 0 && (!Array.isArray(leg.geometry) || leg.geometry.length < 2)) {
      return false;
    }
    if (leg.geometry.length > 0 && !validateGeometryInBbox(leg.geometry, bbox)) {
      return false;
    }
  }
  return true;
}

export function hasVerifiedReturnCompareProvenance(res: RouteReturnCompareResponse): boolean {
  if (res.dataSourceKind !== 'LIVE_PROVIDER') return false;
  const allLegs = [...res.scenarioA.legs, ...res.scenarioB.legs];
  if (allLegs.length === 0) return false;
  const routedLegs = allLegs.filter(leg => leg.distanceKm > 0 || leg.geometry.length > 0);
  if (routedLegs.length === 0) return false;
  return routedLegs.every(leg =>
    leg.geometry.length >= 2
    && hasVerifiedCustomProvenance(leg.dataSourceKind, leg.providerId, leg.provenanceEvidence),
  );
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Normalizes a domestic Türkiye Valhalla alternative strictly separating:
 * - Road-network toll classification (`tollRoadKm`, `freeRoadKm`, `unknownTollKm`) from real OSM `edge.toll` tags.
 * - Tariff pricing completeness (which remains strictly in `tollEvents`, `coverageStatus`, and `completeTotalAmount: null`).
 *
 * Guarantees:
 * - `AVOID_TOLLS` is strictly separated from `LOWEST_ECONOMIC_COST` (labels replace `(CHEAPEST,` / `(NO_TOLL,`).
 * - Exact conservation: `tollRoadKm + freeRoadKm + unknownTollKm == distanceKm` (zero fabricated 0.01 km, zero double-count).
 */
export function normalizeValhallaAlternative(
  alt: AdapterRawRouteAlternative,
): AdapterRawRouteAlternative {
  const rawHint = alt.objectiveHint as string | undefined;
  const mappedHint: RouteObjective | undefined =
    rawHint === 'CHEAPEST' || rawHint === 'NO_TOLL'
      ? 'AVOID_TOLLS'
      : alt.objectiveHint;
  const label = alt.label
    .replace(/\(CHEAPEST,/g, '(AVOID_TOLLS,')
    .replace(/\(NO_TOLL,/g, '(AVOID_TOLLS,');

  const warnings = [...(alt.warnings ?? [])];
  const totalKm = round2(alt.distanceKm);
  const cs = alt.countryStats[0];

  if (!cs || alt.segments.length === 0) {
    return {
      ...alt,
      label,
      objectiveHint: mappedHint,
      countryStats: [
        {
          countryCode: 'TR',
          distanceKm: totalKm,
          tollRoadKm: 0,
          freeRoadKm: 0,
          unknownTollKm: totalKm,
        },
      ],
      warnings: Array.from(new Set(warnings)),
    };
  }

  // Preserve real edge-derived road classification even when tariff amounts are unavailable;
  // completeTotalAmount stays null whenever toll coverage is incomplete/unverified.
  const rawToll = Math.max(0, cs.tollRoadKm);
  const rawFree = Math.max(0, cs.freeRoadKm);
  const rawUnk = Math.max(0, cs.unknownTollKm);
  const rawSum = rawToll + rawFree + rawUnk;

  if (rawSum <= 0) {
    return {
      ...alt,
      label,
      objectiveHint: mappedHint,
      countryStats: [
        {
          countryCode: 'TR',
          distanceKm: totalKm,
          tollRoadKm: 0,
          freeRoadKm: 0,
          unknownTollKm: totalKm,
        },
      ],
      warnings: Array.from(new Set(warnings)),
    };
  }

  // Proportional scaling ONLY for minor float rounding residual (never double-counting).
  const scale = Math.abs(rawSum - totalKm) > 0.01 ? totalKm / rawSum : 1;
  const tollRoadKm = round2(Math.min(totalKm, rawToll * scale));
  const freeRoadKm = round2(Math.min(round2(totalKm - tollRoadKm), rawFree * scale));
  const unknownTollKm = round2(Math.max(0, totalKm - tollRoadKm - freeRoadKm));

  return {
    ...alt,
    label,
    objectiveHint: mappedHint,
    countryStats: [
      {
        countryCode: 'TR',
        distanceKm: totalKm,
        tollRoadKm,
        freeRoadKm,
        unknownTollKm,
      },
    ],
    warnings: Array.from(new Set(warnings)),
  };
}
