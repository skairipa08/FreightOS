import { Controller, Get, Header, Module, Query, Req } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { routeCalculateResponseSchema } from '@freightos/contracts';
import { z } from 'zod';
import { routeEvidence } from '@freightos/routing';
import { requireAdminPermission } from './admin-auth';
import { queryValidatedReconciliation } from './admin-reconciliation';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { getPipelineStatus } from './fie-analytics';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { istanbulParts, istanbulPeriod } from './istanbul-time';

const corridorQuerySchema = z.strictObject({
  currency: z.string().trim().length(3).toUpperCase().default('TRY'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function isConsecutiveMonth(prev: string, cur: string): boolean {
  const [py, pm] = prev.split('-').map(Number);
  const [cy, cm] = cur.split('-').map(Number);
  return (cy - py) * 12 + (cm - pm) === 1;
}

function previousClosedMonthUtc(now = new Date()): string {
  const tr = istanbulParts(now);
  const d = new Date(Date.UTC(tr.year, tr.month - 2, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * F07/F12/F16/F17: Derived directly from packages/contracts/src/routing.ts.
 * FIXTURE, unknown providers, USER_PROVIDED, FIXTURE_SYNTHETIC and UNAVAILABLE are NEVER trusted.
 * CUSTOM is accepted ONLY when persisted responseSnapshot.provenanceEvidence proves
 * verified=true, checksumVerifiedByComparison=true, valid datasetId/checksum, and permitted license.
 */
const TRUSTED_ROUTING_PROVIDERS = new Set(['HERE', 'PTV_LOGISTICS', 'CUSTOM']);
const TRUSTED_DATA_SOURCE_KIND = 'LIVE_PROVIDER';
const TRUSTED_ROUTE_STATUSES = new Set(['OK', 'PARTIAL']);
// F20: Concrete open licenses only — generic COMMERCIAL_LICENSED/ENTERPRISE_LICENSED rejected!
const PERMITTED_LICENSES = new Set([
  'ODBL-1.0',
  'ODBL',
  'CC-BY-4.0',
  'CC-BY-SA-4.0',
]);

function isValidVerifiedEvidence(
  ev: unknown,
  match?: { gatewayIdentity: string; datasetId: string; datasetVersion: string | null; datasetChecksum: string; license: string },
): boolean {
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return false;
  const e = ev as Record<string, unknown>;
  const lic = typeof e.license === 'string' ? e.license.trim().toUpperCase() : '';
  // F26: SHA-256 (64 hex) strictly required for trustAnchorVerified & verified map geometry (MD5 rejected!)
  const ok =
    e.verified === true &&
    e.trustAnchorVerified === true &&
    e.checksumVerifiedByComparison === true &&
    e.checksumAlgorithm === 'SHA256' &&
    typeof e.gatewayIdentity === 'string' &&
    e.gatewayIdentity.trim().length > 0 &&
    typeof e.datasetId === 'string' &&
    e.datasetId.trim().length > 0 &&
    typeof e.datasetChecksum === 'string' &&
    /^[a-f0-9]{64}$/i.test(e.datasetChecksum.trim()) &&
    PERMITTED_LICENSES.has(lic) &&
    Array.isArray(e.reasons) &&
    e.reasons.length === 0;
  if (!ok) return false;
  if (!match) return true;
  return (
    e.gatewayIdentity === match.gatewayIdentity &&
    e.datasetId === match.datasetId &&
    (typeof e.datasetVersion === 'string' ? e.datasetVersion : null) === match.datasetVersion &&
    e.datasetChecksum === match.datasetChecksum &&
    lic === match.license
  );
}

function hasVerifiedCustomEvidence(
  resp: Record<string, unknown>,
  selectedLegs: Array<Record<string, unknown>>,
): boolean {
  if (!isValidVerifiedEvidence(resp.provenanceEvidence)) return false;
  const top = resp.provenanceEvidence as Record<string, unknown>;
  const match = {
    gatewayIdentity: String(top.gatewayIdentity),
    datasetId: String(top.datasetId),
    datasetVersion: typeof top.datasetVersion === 'string' ? top.datasetVersion : null,
    datasetChecksum: String(top.datasetChecksum),
    license: String(top.license).trim().toUpperCase(),
  };
  // F21/F25: Every leg MUST carry identical verified, SHA-256 trust-anchor-bound provenance evidence!
  return selectedLegs.every((leg) => isValidVerifiedEvidence(leg.provenanceEvidence, match));
}

function isValidLngLat(p: unknown): p is [number, number] {
  return (
    Array.isArray(p) &&
    p.length >= 2 &&
    typeof p[0] === 'number' &&
    typeof p[1] === 'number' &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90
  );
}

/**
 * Pure geometric sanity validator (NEVER used as operational/CPIE/user-facing distance!).
 * Rejects < 3 distinct points, collinear 3+ point lines, and degenerate coordinate envelopes
 * wildly inconsistent with the stored route totalDistanceKm.
 */
function isPlausibleRoadPolyline(pts: Array<[number, number]>, totalDistanceKm: number): boolean {
  if (!(totalDistanceKm >= 0.05) || !Number.isFinite(totalDistanceKm)) return false;

  // Deduplicate consecutive identical points
  const distinctPoints: Array<[number, number]> = [];
  for (const pt of pts) {
    const prev = distinctPoints[distinctPoints.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      distinctPoints.push(pt);
    }
  }
  if (distinctPoints.length < 3) return false;

  const first = distinctPoints[0];
  const last = distinctPoints[distinctPoints.length - 1];
  const meanLatRad = (((first[1] + last[1]) / 2) * Math.PI) / 180;
  const cosLat = Math.max(0.1, Math.cos(meanLatRad));
  const dx = (last[0] - first[0]) * cosLat;
  const dy = last[1] - first[1];
  const chordDeg = Math.hypot(dx, dy);

  // Sum coarse degree path steps & guard against impossible single-step teleport jumps
  let pathDeg = 0;
  for (let i = 1; i < distinctPoints.length; i++) {
    const sdx = (distinctPoints[i][0] - distinctPoints[i - 1][0]) * cosLat;
    const sdy = distinctPoints[i][1] - distinctPoints[i - 1][1];
    const stepDeg = Math.hypot(sdx, sdy);
    if (stepDeg > 35) return false;
    pathDeg += stepDeg;
  }
  if (pathDeg < 0.001) return false;

  // Reject collinear 3+ point lines (deviation from start->end chord negligible)
  let maxPerpDeg = 0;
  if (chordDeg > 1e-6) {
    for (let i = 1; i < distinctPoints.length - 1; i++) {
      const px = (distinctPoints[i][0] - first[0]) * cosLat;
      const py = distinctPoints[i][1] - first[1];
      const perp = Math.abs(dx * py - dy * px) / chordDeg;
      if (perp > maxPerpDeg) maxPerpDeg = perp;
    }
  } else {
    // Closed loop: ensure points actually spread out from origin
    for (let i = 1; i < distinctPoints.length - 1; i++) {
      const dist = Math.hypot((distinctPoints[i][0] - first[0]) * cosLat, distinctPoints[i][1] - first[1]);
      if (dist > maxPerpDeg) maxPerpDeg = dist;
    }
  }
  if (maxPerpDeg < 0.0005 || (chordDeg > 1e-6 && maxPerpDeg / chordDeg < 0.005)) {
    return false;
  }

  // Coarse degree-envelope sanity check (1° ≈ 111 km; sanity envelope ONLY, never operational distance)
  if (chordDeg * 111 > totalDistanceKm * 2.5) return false;
  if (totalDistanceKm > Math.max(50, pathDeg * 111 * 15)) return false;

  return true;
}

/**
 * F07/F12/F13: Strictly extract verified truck-route leg geometry from the real persisted
 * RouteCalculateResponse shape (packages/contracts/src/routing.ts), requiring exact consistency
 * between RouteSnapshot metadata, responseSnapshot metadata, and selected alternative/legs.
 * If selectedAlternativeId is present and missing from alternatives, REJECT — never silently fall back!
 */
function extractTrustedRoutePolyline(
  snapshot: unknown,
  rowMeta: {
    providerId: string;
    dataSourceKind: string;
    routeStatus: string;
    selectedAlternativeId: string | null;
  },
  totalDistanceKm: number,
): { coords: Array<[number, number]>; reason: null } | { coords: null; reason: 'UNTRUSTED' | 'NON_ROAD' } {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { coords: null, reason: 'NON_ROAD' };
  }
  const rawObj = snapshot as Record<string, unknown>;

  // F22: Reject missing, undefined, blank, or non-string/non-null selectedAlternativeId before schema parse
  if (!('selectedAlternativeId' in rawObj)) {
    return { coords: null, reason: 'UNTRUSTED' };
  }
  const rawSelAlt = rawObj.selectedAlternativeId;
  if (
    rawSelAlt !== null &&
    (typeof rawSelAlt !== 'string' || rawSelAlt.length === 0 || rawSelAlt.trim() !== rawSelAlt)
  ) {
    return { coords: null, reason: 'UNTRUSTED' };
  }

  // F22: Validate persisted snapshot strictly against authoritative routeCalculateResponseSchema
  const parsedSnap = routeCalculateResponseSchema.safeParse(snapshot);
  if (!parsedSnap.success) {
    return { coords: null, reason: 'UNTRUSTED' };
  }
  const resp = parsedSnap.data;

  if (
    !resp.providerUsed ||
    !TRUSTED_ROUTING_PROVIDERS.has(resp.providerUsed) ||
    resp.dataSourceKind !== TRUSTED_DATA_SOURCE_KIND ||
    !TRUSTED_ROUTE_STATUSES.has(resp.status) ||
    resp.alternatives.length === 0
  ) {
    return { coords: null, reason: 'UNTRUSTED' };
  }

  // F13: Exact DB row <-> responseSnapshot consistency
  if (
    resp.providerUsed !== rowMeta.providerId ||
    resp.dataSourceKind !== rowMeta.dataSourceKind ||
    resp.status !== rowMeta.routeStatus
  ) {
    return { coords: null, reason: 'UNTRUSTED' };
  }

  const respAltId = resp.selectedAlternativeId;
  const rowAltId = rowMeta.selectedAlternativeId;
  if (
    rowAltId !== null &&
    (typeof rowAltId !== 'string' || rowAltId.length === 0 || rowAltId.trim() !== rowAltId)
  ) {
    return { coords: null, reason: 'UNTRUSTED' };
  }

  // F18: Require EXACT selectedAlternativeId equality between DB snapshot and response, INCLUDING null!
  if (rowAltId !== respAltId) {
    return { coords: null, reason: 'UNTRUSTED' };
  }

  const alts = resp.alternatives;
  let selected: (typeof alts)[number] | undefined;
  if (rowAltId !== null) {
    const matches = alts.filter((a) => a.alternativeId === rowAltId);
    if (matches.length !== 1) return { coords: null, reason: 'UNTRUSTED' };
    selected = matches[0];
  } else if (alts.length === 1 && resp.status === 'PARTIAL' && !alts[0].isRecommended) {
    // A unique planned polyline can be verified without recommending its costs or clearance.
    // Reject known violations and closures before applying the same provenance and geometry checks.
    if (!routeEvidence(alts[0]).feasible) return { coords: null, reason: 'UNTRUSTED' };
    selected = alts[0];
  } else {
    const recommended = alts.filter((a) => a.isRecommended === true);
    if (recommended.length !== 1) return { coords: null, reason: 'UNTRUSTED' };
    selected = recommended[0];
  }

  // F16/F17/F20/F21: CUSTOM geometry requires persisted trust-anchor-verified provenanceEvidence on response AND every leg!
  if (
    resp.providerUsed === 'CUSTOM' &&
    !hasVerifiedCustomEvidence(
      rawObj,
      selected.legs as unknown as Array<Record<string, unknown>>,
    )
  ) {
    return { coords: null, reason: 'UNTRUSTED' };
  }

  if (
    !selected ||
    typeof selected.providerId !== 'string' ||
    !TRUSTED_ROUTING_PROVIDERS.has(selected.providerId) ||
    selected.providerId !== rowMeta.providerId ||
    selected.dataSourceKind !== TRUSTED_DATA_SOURCE_KIND ||
    selected.dataSourceKind !== rowMeta.dataSourceKind ||
    selected.routeConfidence !== 'VERIFIED_TRUCK_ROUTE' ||
    !Array.isArray(selected.legs) ||
    selected.legs.length === 0
  ) {
    return { coords: null, reason: 'UNTRUSTED' };
  }

  const combined: Array<[number, number]> = [];
  for (const rawLeg of selected.legs as Array<Record<string, unknown>>) {
    if (
      typeof rawLeg.providerId !== 'string' ||
      !TRUSTED_ROUTING_PROVIDERS.has(rawLeg.providerId) ||
      rawLeg.providerId !== rowMeta.providerId ||
      rawLeg.dataSourceKind !== TRUSTED_DATA_SOURCE_KIND ||
      rawLeg.dataSourceKind !== rowMeta.dataSourceKind
    ) {
      return { coords: null, reason: 'UNTRUSTED' };
    }
    if (!Array.isArray(rawLeg.geometry) || rawLeg.geometry.length < 2) {
      return { coords: null, reason: 'NON_ROAD' };
    }
    for (const p of rawLeg.geometry) {
      if (!isValidLngLat(p)) return { coords: null, reason: 'NON_ROAD' };
      const prev = combined[combined.length - 1];
      if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) {
        combined.push([p[0], p[1]]);
      }
    }
  }

  if (!isPlausibleRoadPolyline(combined, totalDistanceKm)) {
    return { coords: null, reason: 'NON_ROAD' };
  }

  return { coords: combined, reason: null };
}

@Controller('admin/geospatial')
export class AdminGeospatialController {
  constructor(private readonly store: OperationsStore) {}

  @Get('corridors')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  corridors(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(corridorQuerySchema)) q: z.infer<typeof corridorQuerySchema>,
  ) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_CORRIDORS_READ');
      const rows = (await tx.$queryRaw`
        WITH base AS (
          SELECT
            origin_geo_id AS "originGeoId",
            destination_geo_id AS "destinationGeoId",
            origin, destination, currency,
            coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS advertised,
            coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS matched,
            coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'DELIVERED'), 0)::int AS delivered,
            coalesce(sum(declared_weight_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS "knownWeightCount",
            sum(declared_weight_kg) FILTER (WHERE event_type = 'ADVERTISED')::double precision AS "declaredKg",
            coalesce(sum(price_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS p_cnt,
            sum(price_sum) FILTER (WHERE event_type = 'ADVERTISED') AS p_sum
          FROM fie_bucket_rollup_v3
          WHERE tenant = ${organizationId}::uuid AND currency = ${q.currency}
          GROUP BY 1,2,3,4,5
          HAVING coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0) >= 5
        )
        SELECT
          "originGeoId", "destinationGeoId", origin, destination, currency,
          advertised, matched, delivered,
          "knownWeightCount", "declaredKg",
          round(("knownWeightCount"::numeric / greatest(advertised, 1)) * 100, 1)::float8 AS "weightCoveragePct",
          CASE WHEN p_cnt >= 5 THEN round(p_sum / p_cnt, 2)::text ELSE NULL END AS "avgQuotedRate",
          'QUOTED_ONLY' AS "rateBasis"
        FROM base
        ORDER BY advertised DESC
        LIMIT ${q.limit}
      `) as Array<Record<string, unknown>>;

      return {
        provenance: 'TENANT_OBSERVED_SCHEMATIC_OD',
        notRoadNavigation: true,
        currency: q.currency,
        rows,
        returnLoadPotential: 'REQUIRES_VEHICLE_GPS_AND_CAPACITY',
      };
    });
  }

  /**
   * F01/F07: Extracts ONLY strictly trusted LIVE_PROVIDER (HERE/PTV_LOGISTICS/CUSTOM),
   * OK/PARTIAL, VERIFIED_TRUCK_ROUTE non-collinear leg geometries from latest RouteSnapshot revisions.
   */
  @Get('segments')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  segments(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_SEGMENTS_READ');
      const snaps = (await tx.$queryRaw`
        SELECT DISTINCT ON (coalesce("tripId", "freightId", "listingId", id))
          id::text AS "routeSnapshotId",
          "providerId",
          "dataSourceKind",
          "routeStatus",
          "selectedAlternativeId",
          "cpieEngineVersion",
          currency,
          "totalDistanceKm"::text AS "totalDistanceKm",
          "tollAmount"::text AS "tollAmount",
          "revisionNumber",
          "responseSnapshot"
        FROM "RouteSnapshot"
        WHERE "organizationId" = ${organizationId}::uuid
          AND "totalDistanceKm" IS NOT NULL
          AND "totalDistanceKm" > 0
        ORDER BY coalesce("tripId", "freightId", "listingId", id), "revisionNumber" DESC, "createdAt" DESC
        LIMIT 100
      `) as Array<{
        routeSnapshotId: string;
        providerId: string | null;
        dataSourceKind: string;
        routeStatus: string;
        selectedAlternativeId: string | null;
        cpieEngineVersion: string;
        currency: string;
        totalDistanceKm: string;
        tollAmount: string | null;
        revisionNumber: number;
        responseSnapshot: unknown;
      }>;

      const segmentAgg = new Map<
        string,
        {
          segmentId: string;
          providerId: string;
          dataSourceKind: 'LIVE_PROVIDER';
          passageKind: 'VERIFIED_PLANNED_ROUTE_GEOMETRY';
          routeCount: number;
          totalDistanceKm: string;
          coordinates: Array<[number, number]>;
        }
      >();
      let excludedNonRoadCount = 0;
      let excludedUntrustedCount = 0;

      for (const s of snaps) {
        if (
          !s.providerId ||
          !TRUSTED_ROUTING_PROVIDERS.has(s.providerId) ||
          s.dataSourceKind !== TRUSTED_DATA_SOURCE_KIND ||
          !TRUSTED_ROUTE_STATUSES.has(s.routeStatus)
        ) {
          excludedUntrustedCount += 1;
          continue;
        }
        const extracted = extractTrustedRoutePolyline(
          s.responseSnapshot,
          {
            providerId: s.providerId,
            dataSourceKind: s.dataSourceKind,
            routeStatus: s.routeStatus,
            selectedAlternativeId: s.selectedAlternativeId,
          },
          Number(s.totalDistanceKm),
        );
        if (!extracted.coords) {
          if (extracted.reason === 'UNTRUSTED') excludedUntrustedCount += 1;
          else excludedNonRoadCount += 1;
          continue;
        }
        const coords = extracted.coords;
        const segHash = createHash('sha256')
          .update(JSON.stringify(coords.map(([lng, lat]) => [Number(lng.toFixed(4)), Number(lat.toFixed(4))])))
          .digest('hex')
          .slice(0, 16);
        const existing = segmentAgg.get(segHash);
        if (existing) {
          existing.routeCount += 1;
        } else {
          segmentAgg.set(segHash, {
            segmentId: `seg-${segHash}`,
            providerId: s.providerId,
            dataSourceKind: 'LIVE_PROVIDER',
            passageKind: 'VERIFIED_PLANNED_ROUTE_GEOMETRY',
            routeCount: 1,
            totalDistanceKm: s.totalDistanceKm,
            coordinates: coords,
          });
        }
      }

      const segments = Array.from(segmentAgg.values());
      const geojsonFeatures = segments.map((seg) => ({
        type: 'Feature' as const,
        properties: {
          segmentId: seg.segmentId,
          providerId: seg.providerId,
          dataSourceKind: seg.dataSourceKind,
          passageKind: seg.passageKind,
          routeCount: seg.routeCount,
          totalDistanceKm: seg.totalDistanceKm,
        },
        geometry: { type: 'LineString' as const, coordinates: seg.coordinates },
      }));

      const [observed] = (await tx.$queryRaw`
        SELECT count(*)::int AS cnt FROM "DriverTripEvent"
        WHERE "organizationId" = ${organizationId}::uuid AND "geoConsentGiven" = true AND "geoLat" IS NOT NULL
      `) as Array<{ cnt: number }>;

      return {
        status: segments.length > 0 ? 'VERIFIED' : 'UNAVAILABLE',
        plannedRouteSnapshots: snaps.length,
        validGeometrySegments: segments.length,
        excludedUntrustedCount,
        excludedNonRoadCount,
        observedConsentedGpsPoints: observed?.cnt ?? 0,
        roadTrafficDensityStatus: 'UNAVAILABLE_NO_LICENSED_LIVE_FEED',
        segments,
        geojsonFeatures,
        notes: [
          'TRUSTED_LIVE_PROVIDERS_ONLY',
          'CUSTOM_REQUIRES_VERIFIED_PROVENANCE_EVIDENCE',
          'STRICT_SNAPSHOT_RESPONSE_ALTERNATIVE_EQUALITY',
          'VERIFIED_TRUCK_ROUTE_NON_COLLINEAR_ONLY',
          'FIXTURE_DEMO_UNVERIFIED_EXCLUDED',
          'NO_SCHEMATIC_ARCS_COUNTED_AS_ROAD_SEGMENTS',
        ],
      };
    });
  }

  /**
   * F02: Shared Decimal-accurate reconciliation calibration (single calculation path).
   */
  @Get('cpie-calibration')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  cpieCalibration(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_CPIE_READ');
      return queryValidatedReconciliation(tx, organizationId, 5);
    });
  }

  /**
   * F04: Requires consecutive closed-month run ENDING at latest closed calendar month
   * AND a FRESH pipeline state (otherwise INSUFFICIENT_DATA / STALE_PIPELINE).
   */
  @Get('signals')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  signals(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_SIGNALS_READ');
      const pipeline = await getPipelineStatus(tx);
      const latestClosed = previousClosedMonthUtc();

      if (pipeline.freshnessState !== 'FRESH') {
        return {
          status: 'STALE_PIPELINE',
          pipelineFreshness: pipeline.freshnessState,
          targetMonth: latestClosed,
          forecast: null,
          anomalies: [],
          disclaimer: 'Boru hattı FRESH değil; güvenilir tahmin ve anomali sinyali üretilmez.',
        };
      }

      const monthly = (await tx.$queryRaw`
        SELECT to_char(date_trunc('month', event_day::timestamp), 'YYYY-MM') AS month,
               coalesce(sum(distinct_listings), 0)::int AS n
        FROM fie_bucket_rollup_v3
        WHERE tenant = ${organizationId}::uuid
          AND event_type = 'ADVERTISED'
          AND event_day < date_trunc('month', now() AT TIME ZONE 'UTC')::date
        GROUP BY 1
        HAVING coalesce(sum(distinct_listings), 0) >= 5
        ORDER BY 1 ASC
      `) as Array<{ month: string; n: number }>;

      let trailing: typeof monthly = [];
      for (const m of monthly) {
        if (trailing.length === 0 || isConsecutiveMonth(trailing[trailing.length - 1].month, m.month)) {
          trailing.push(m);
        } else {
          trailing = [m];
        }
      }

      const endsAtLatestClosed = trailing.length > 0 && trailing[trailing.length - 1].month === latestClosed;
      if (trailing.length < 12 || !endsAtLatestClosed) {
        return {
          status: 'INSUFFICIENT_DATA',
          expectedLastClosedMonth: latestClosed,
          observedLastClosedMonth: trailing[trailing.length - 1]?.month ?? null,
          consecutiveClosedMonths: endsAtLatestClosed ? trailing.length : 0,
          requiredClosedMonths: 12,
          forecast: null,
          anomalies: [],
          disclaimer: 'Tahmin için son kapalı aya kadar kesintisiz 12 ardışık (n≥5) ay gereklidir.',
        };
      }

      const vals = trailing.map((m) => m.n);
      const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
      const errors = vals.slice(6).map((actual, i) => Math.abs(actual - mean(vals.slice(i, i + 6))));
      const backtestMae = Math.round(mean(errors) * 100) / 100;
      const overallMean = mean(vals);
      const std = Math.sqrt(vals.reduce((a, b) => a + (b - overallMean) ** 2, 0) / vals.length);

      return {
        status: 'ESTIMATED',
        modelVersion: 'mean-6m-v2',
        targetMonth: istanbulPeriod(),
        consecutiveClosedMonths: trailing.length,
        requiredClosedMonths: 12,
        forecast: {
          nextMonthCountEstimate: Math.round(mean(vals.slice(-6))),
          backtestTests: errors.length,
          backtestMae,
          uncertaintyNote: 'MODEL_BASELINE_NOT_CONFIDENCE_INTERVAL',
        },
        anomalies:
          std > 0
            ? trailing
                .filter((m) => Math.abs(m.n - overallMean) > 2 * std)
                .map((m) => ({ month: m.month, n: m.n, zScore: Math.round(((m.n - overallMean) / std) * 100) / 100 }))
            : [],
      };
    });
  }
}

@Module({
  imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [AdminGeospatialController],
})
export class AdminGeospatialModule {}
