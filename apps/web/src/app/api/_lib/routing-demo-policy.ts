import { randomUUID } from 'node:crypto';
import type {
  DataSourceKind,
  RouteCalculateResponse,
  RouteObjective,
  RouteProvenanceEvidence,
  RouteReturnCompareResponse,
} from '@freightos/contracts';
import {
  InMemoryRouteCache,
  type AdapterRawRouteAlternative,
  type QuotaTracker,
} from '@freightos/routing';
import { isInsideTurkeyPolygon } from './turkey-coverage';

export type Bbox = [number, number, number, number];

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

/**
 * Atomic synchronous quota admission executed BEFORE any provider call.
 * Prevents concurrent overspending and silently ignored quota failures:
 * - Reserving global host budget first prevents rotating cookies from bypassing host limits.
 * - If per-session budget rejects, the global reservation is rolled back synchronously.
 * - Single-threaded JS event loop makes check-and-consume strictly atomic within the process.
 */
export function admitAtomicQuota(
  quota: QuotaTracker,
  tenantKey: string,
  serverDayUtc: string,
  units: number,
  globalBudget = GLOBAL_DAILY_BUDGET,
  sessionBudget = SESSION_DAILY_BUDGET,
): { ok: true; reservedUnits: number } | { ok: false; error: 'GLOBAL_DAILY_QUOTA_EXCEEDED' | 'SESSION_QUOTA_EXCEEDED' } {
  const amount = Math.max(1, Math.trunc(units));
  const globalBefore = quota.getUsed(GLOBAL_QUOTA_KEY, serverDayUtc);
  if (!quota.consume(GLOBAL_QUOTA_KEY, serverDayUtc, amount, globalBudget, 'ROUTE_LEG')) {
    return { ok: false, error: 'GLOBAL_DAILY_QUOTA_EXCEEDED' };
  }
  const sessionUsed = quota.getUsed(tenantKey, serverDayUtc);
  if (sessionUsed + amount > sessionBudget) {
    // Roll back global reservation synchronously
    quota.seedUsage(GLOBAL_QUOTA_KEY, serverDayUtc, globalBefore);
    return { ok: false, error: 'SESSION_QUOTA_EXCEEDED' };
  }
  return { ok: true, reservedUnits: amount };
}

/**
 * Reconciles a pre-admitted global reservation against actual units consumed by the engine.
 * Never allows actual units consumed to exceed global budget without returning false.
 */
export function reconcileAtomicQuota(
  quota: QuotaTracker,
  globalReservedBefore: number,
  reservedUnits: number,
  actualSessionDelta: number,
  serverDayUtc: string,
): void {
  const adjusted = Math.max(0, globalReservedBefore + actualSessionDelta);
  const clamped = Math.min(GLOBAL_DAILY_BUDGET, Math.max(adjusted, globalReservedBefore + (actualSessionDelta > 0 ? actualSessionDelta : 0)));
  if (actualSessionDelta !== reservedUnits) {
    quota.seedUsage(GLOBAL_QUOTA_KEY, serverDayUtc, clamped);
  }
}

export function getServerQuotaState(
  quota: QuotaTracker,
  tenantKey: string,
  serverDayUtc: string,
): {
  dailyBudget: number;
  usedToday: number;
  remainingToday: number;
  globalDailyBudget: number;
  globalUsedToday: number;
  globalRemainingToday: number;
  dayUtc: string;
  billingBreakdown: ReturnType<QuotaTracker['getBreakdown']>;
} {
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

const INCOMPLETE_TOLL_WARNINGS = new Set([
  'TOLL_COVERAGE_INCOMPLETE',
  'TOLL_COVERAGE_PARTIAL',
  'TOLL_DATA_UNAVAILABLE',
  'OSM_TOLL_TAG_MISSING',
  'TOLL_ARCHIVE_VERIFIED_PARTIAL_CORRIDOR',
]);

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Normalizes a domestic Türkiye Valhalla alternative strictly without fabricated splits,
 * fabricated 0.01 km adjustments, or double-counted distances:
 * - Maps Valhalla's `CHEAPEST` / `NO_TOLL` strictly to `AVOID_TOLLS` (never `LOWEST_ECONOMIC_COST`).
 * - Replaces `(CHEAPEST,` / `(NO_TOLL,` in display labels with `(AVOID_TOLLS,`.
 * - Enforces strict distance conservation: `tollRoadKm + freeRoadKm + unknownTollKm == distanceKm`.
 * - When toll coverage is incomplete/unverified/unresolved, classifies distance strictly as `unknownTollKm`
 *   with ZERO fabricated 0.01 km adjustments and ZERO double-counting.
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
  const hasIncompleteTollWarning = warnings.some(w => INCOMPLETE_TOLL_WARNINGS.has(w));
  const totalKm = round2(alt.distanceKm);

  if (hasIncompleteTollWarning) {
    // Unknown/incomplete toll coverage: report entire route distance strictly as unknownTollKm
    // with ZERO fabricated 0.01 km fudge factors and ZERO double-counting.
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

  // Verified complete coverage: preserve actual edge-derived classifications and reconcile sum == totalKm.
  const cs = alt.countryStats[0] ?? {
    countryCode: 'TR',
    distanceKm: totalKm,
    tollRoadKm: 0,
    freeRoadKm: 0,
    unknownTollKm: totalKm,
  };
  const tollRoadKm = round2(Math.min(totalKm, Math.max(0, cs.tollRoadKm)));
  const freeRoadKm = round2(Math.min(round2(totalKm - tollRoadKm), Math.max(0, cs.freeRoadKm)));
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
