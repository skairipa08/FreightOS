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

export function validateCalculateResponseCoverage(res: RouteCalculateResponse, bbox: Bbox): boolean {
  for (const alt of res.alternatives) {
    if (alt.legs.length === 0) return false;
    for (const leg of alt.legs) {
      if (!validateGeometryInBbox(leg.geometry, bbox)) return false;
    }
  }
  return true;
}

export function validateReturnCompareCoverage(res: RouteReturnCompareResponse, bbox: Bbox): boolean {
  const allLegs = [...res.scenarioA.legs, ...res.scenarioB.legs];
  for (const leg of allLegs) {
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
  const routedLegs = allLegs.filter(leg => !(leg.geometry.length === 0 && leg.distanceKm === 0));
  if (routedLegs.length === 0) return false;
  return routedLegs.every(leg =>
    hasVerifiedCustomProvenance(leg.dataSourceKind, leg.providerId, leg.provenanceEvidence),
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
 * Normalizes a Valhalla alternative strictly without fabricated splits or forced zero unknown-toll km:
 * - Maps Valhalla's `CHEAPEST` / `NO_TOLL` (avoid-tolls costing mode) strictly to `AVOID_TOLLS`
 *   (never `LOWEST_ECONOMIC_COST`, which is reserved exclusively for verified full-cost comparisons).
 * - Replaces `(CHEAPEST,` inside display labels with `(AVOID_TOLLS,`.
 * - Preserves gateway multi-country stats verbatim when real per-edge admins exist (checking reconciliation).
 * - When Valhalla tiles lack `admins.sqlite` on a cross-border leg, keeps ALL distance un-split with
 *   `unknownTollKm = distanceKm` and emits explicit missing-admin / missing-toll warnings.
 * - For `BG -> BG`, keeps ALL distance as `unknownTollKm` (`freeRoadKm = 0`, never claimed verified-free).
 */
export function normalizeValhallaAlternative(
  alt: AdapterRawRouteAlternative,
  originCountry: string,
  destinationCountry: string,
): AdapterRawRouteAlternative {
  const originCc = (originCountry || 'TR').toUpperCase();
  const destCc = (destinationCountry || originCc).toUpperCase();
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
  const distinctStatsCountries = new Set((alt.countryStats ?? []).map(cs => cs.countryCode.toUpperCase()));
  const totalKm = round2(alt.distanceKm);

  // Case 1: Gateway already emitted multi-country per-edge stats (e.g. admins.sqlite or commercial provider).
  if (distinctStatsCountries.size >= 2) {
    const sumStats = round2(alt.countryStats.reduce((s, cs) => s + cs.distanceKm, 0));
    if (Math.abs(sumStats - totalKm) > 0.05 && !warnings.includes('COUNTRY_DISTANCE_RECONCILIATION_MISMATCH')) {
      warnings.push('COUNTRY_DISTANCE_RECONCILIATION_MISMATCH');
    }
    return {
      ...alt,
      label,
      objectiveHint: mappedHint,
      warnings: Array.from(new Set(warnings)),
    };
  }

  // Case 2: Domestic TR -> TR — preserve gateway's edge-derived stats, never allowing unknownTollKm=0 when incomplete.
  if (originCc === 'TR' && destCc === 'TR') {
    const nextCountryStats = alt.countryStats.map(cs => {
      if (hasIncompleteTollWarning && cs.unknownTollKm <= 0) {
        return {
          ...cs,
          unknownTollKm: round2(Math.max(cs.distanceKm - cs.freeRoadKm, Math.min(cs.distanceKm, 0.01))),
        };
      }
      return cs;
    });
    return {
      ...alt,
      label,
      objectiveHint: mappedHint,
      countryStats: nextCountryStats,
      warnings: Array.from(new Set(warnings)),
    };
  }

  // Case 3: Domestic BG -> BG — no BG toll archive exists; all km remain strictly unknown (never verified-free).
  if (originCc === 'BG' && destCc === 'BG') {
    if (!warnings.includes('TOLL_COVERAGE_UNAVAILABLE_BG')) {
      warnings.push('TOLL_COVERAGE_UNAVAILABLE_BG');
    }
    return {
      ...alt,
      label,
      objectiveHint: mappedHint,
      countryStats: [
        {
          countryCode: 'BG',
          distanceKm: totalKm,
          tollRoadKm: 0,
          freeRoadKm: 0,
          unknownTollKm: totalKm,
        },
      ],
      segments: alt.segments.map(s => ({ ...s, countryCode: 'BG', isTollRoad: null })),
      warnings: Array.from(new Set(warnings)),
    };
  }

  // Case 4: Cross-border leg without per-edge admin codes from gateway — NEVER fabricate a 55/45 split
  // or force unknownTollKm=0. Keep full distance accounted under origin with unknown toll coverage.
  warnings.push('CROSS_BORDER_COUNTRY_SPLIT_UNAVAILABLE_MISSING_ADMINS');
  warnings.push(`CROSS_BORDER_TOLL_COVERAGE_UNAVAILABLE:${destCc}`);
  return {
    ...alt,
    label,
    objectiveHint: mappedHint,
    countryStats: [
      {
        countryCode: originCc,
        distanceKm: totalKm,
        tollRoadKm: 0,
        freeRoadKm: 0,
        unknownTollKm: totalKm,
      },
    ],
    warnings: Array.from(new Set(warnings)),
  };
}
