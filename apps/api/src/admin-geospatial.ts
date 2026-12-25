import { Controller, Get, Header, Module, Query, Req } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { requireAdminPermission } from './admin-auth';
import { queryValidatedReconciliation } from './admin-reconciliation';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { getPipelineStatus } from './fie-analytics';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';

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
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Extract validated GeoJSON LineString coordinates from a stored RouteSnapshot.responseSnapshot.
 * Excludes empty, < 2-point, or straight 2-point centroid-like fallback lines.
 */
function extractStoredPolyline(snapshot: unknown): Array<[number, number]> | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const obj = snapshot as Record<string, unknown>;
  const candidates: unknown[] = [];

  if (Array.isArray(obj.geometry)) candidates.push(obj.geometry);
  if (obj.geometry && typeof obj.geometry === 'object') {
    const g = obj.geometry as Record<string, unknown>;
    if (Array.isArray(g.coordinates)) candidates.push(g.coordinates);
  }
  if (Array.isArray(obj.alternatives) && obj.alternatives.length > 0) {
    const alt = obj.alternatives[0] as Record<string, unknown>;
    if (alt?.geometry && typeof alt.geometry === 'object') {
      const g = alt.geometry as Record<string, unknown>;
      if (Array.isArray(g.coordinates)) candidates.push(g.coordinates);
    }
    if (Array.isArray(alt?.polyline)) candidates.push(alt.polyline);
  }

  for (const c of candidates) {
    if (!Array.isArray(c) || c.length < 3) continue; // Require non-straight (>=3 points) real geometry
    const pts: Array<[number, number]> = [];
    let valid = true;
    for (const p of c) {
      if (
        Array.isArray(p) &&
        p.length >= 2 &&
        typeof p[0] === 'number' &&
        typeof p[1] === 'number' &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]) &&
        Math.abs(p[0]) <= 180 &&
        Math.abs(p[1]) <= 90
      ) {
        pts.push([p[0], p[1]]);
      } else {
        valid = false;
        break;
      }
    }
    if (valid && pts.length >= 3) return pts;
  }
  return null;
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
   * F01: Extracts real validated (>= 3-point non-straight) route geometries from latest RouteSnapshot revisions,
   * excluding demo/synthetic/fallback/failed routes, deduplicating by canonical directional segment hash.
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
          AND upper(coalesce("dataSourceKind", '')) NOT IN ('DEMO','SYNTHETIC','FALLBACK','FIXTURE')
          AND upper(coalesce("routeStatus", '')) NOT IN ('UNAVAILABLE','FAILED')
        ORDER BY coalesce("tripId", "freightId", "listingId", id), "revisionNumber" DESC, "createdAt" DESC
        LIMIT 100
      `) as Array<{
        routeSnapshotId: string;
        providerId: string | null;
        dataSourceKind: string;
        routeStatus: string;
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
          providerId: string | null;
          dataSourceKind: string;
          passageKind: 'PLANNED_ROUTE_GEOMETRY';
          routeCount: number;
          totalDistanceKm: string;
          coordinates: Array<[number, number]>;
        }
      >();
      let excludedNonRoadCount = 0;

      for (const s of snaps) {
        const coords = extractStoredPolyline(s.responseSnapshot);
        if (!coords) {
          excludedNonRoadCount += 1;
          continue;
        }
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
            dataSourceKind: s.dataSourceKind,
            passageKind: 'PLANNED_ROUTE_GEOMETRY',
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
        plannedRouteSnapshots: snaps.length,
        validGeometrySegments: segments.length,
        excludedNonRoadCount,
        observedConsentedGpsPoints: observed?.cnt ?? 0,
        roadTrafficDensityStatus: 'UNAVAILABLE_NO_LICENSED_LIVE_FEED',
        segments,
        geojsonFeatures,
        notes: [
          'NON_STRAIGHT_STORED_GEOMETRY_ONLY',
          'DEMO_FALLBACK_UNVERIFIED_EXCLUDED',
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
        targetMonth: new Date().toISOString().slice(0, 7),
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
