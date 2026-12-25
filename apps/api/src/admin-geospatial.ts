import { Controller, Get, Header, Module, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { requireAdminPermission } from './admin-auth';
import { AuthorizationModule, OrganizationAccess } from './authorization';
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
          WHERE tenant = ${organizationId}::uuid
            AND currency = ${q.currency}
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
   * A05-01/02: Returns stored RouteSnapshot planned route entries separately from
   * consented observed GPS points. Never equates planned freight density with real traffic.
   */
  @Get('segments')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  segments(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_SEGMENTS_READ');
      const plannedRows = (await tx.$queryRaw`
        SELECT
          id::text AS "routeSnapshotId",
          "providerId",
          "dataSourceKind",
          "routeStatus",
          "cpieEngineVersion",
          currency,
          "totalDistanceKm"::text AS "totalDistanceKm",
          "tollAmount"::text AS "tollAmount",
          'PLANNED_ROUTE_SNAPSHOT' AS "passageKind"
        FROM "RouteSnapshot"
        WHERE "organizationId" = ${organizationId}::uuid
          AND "totalDistanceKm" IS NOT NULL
          AND "totalDistanceKm" > 0
        ORDER BY "createdAt" DESC
        LIMIT 100
      `) as Array<Record<string, unknown>>;

      const [observed] = (await tx.$queryRaw`
        SELECT count(*)::int AS cnt FROM "DriverTripEvent"
        WHERE "organizationId" = ${organizationId}::uuid AND "geoConsentGiven" = true AND "geoLat" IS NOT NULL
      `) as Array<{ cnt: number }>;

      return {
        plannedRouteSnapshots: plannedRows.length,
        observedConsentedGpsPoints: observed?.cnt ?? 0,
        roadTrafficDensityStatus: 'UNAVAILABLE_NO_LICENSED_LIVE_FEED',
        segments: plannedRows,
        notes: [
          'PLANNED_SNAPSHOTS_SEPARATED_FROM_OBSERVED_GPS',
          'NO_SCHEMATIC_ARCS_COUNTED_AS_ROAD_SEGMENTS',
        ],
      };
    });
  }

  /**
   * A05-04: Strict regex-validated reconciliation calibration matching estimate & actual basis.
   * Excludes malformed/incomplete rows cleanly and reports excludedMalformedCount.
   */
  @Get('cpie-calibration')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  cpieCalibration(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_CPIE_READ');
      const [malformed] = (await tx.$queryRaw`
        WITH latest AS (
          SELECT DISTINCT ON ("tripId") "estimateId", details
          FROM "FinanceReconciliation"
          WHERE "organizationId" = ${organizationId}::uuid
          ORDER BY "tripId", "createdAt" DESC, id DESC
        )
        SELECT count(*)::int AS cnt
        FROM latest l
        JOIN "FinancialEstimate" e ON e.id = l."estimateId"
        WHERE e."organizationId" = ${organizationId}::uuid
          AND (
            l.details->>'cost' IS NULL
            OR NOT (l.details->>'cost' ~ '^-?\d+(?:\.\d+)?$')
            OR e."totalCost" IS NULL
            OR (e.snapshot->>'taxBasis' IS NOT NULL AND l.details->>'basis' IS DISTINCT FROM e.snapshot->>'taxBasis')
          )
      `) as Array<{ cnt: number }>;

      const rows = (await tx.$queryRaw`
        WITH latest AS (
          SELECT DISTINCT ON ("tripId") "estimateId", details
          FROM "FinanceReconciliation"
          WHERE "organizationId" = ${organizationId}::uuid
          ORDER BY "tripId", "createdAt" DESC, id DESC
        )
        SELECT
          e.currency,
          coalesce(l.details->>'basis', 'UNSPECIFIED') AS basis,
          e."engineVersion",
          count(*)::int AS n,
          round(avg(abs(e."totalCost" - (l.details->>'cost')::numeric)), 2)::text AS mae,
          round(avg(e."totalCost" - (l.details->>'cost')::numeric), 2)::text AS bias
        FROM latest l
        JOIN "FinancialEstimate" e ON e.id = l."estimateId"
        WHERE e."organizationId" = ${organizationId}::uuid
          AND e."totalCost" IS NOT NULL
          AND (l.details->>'cost') ~ '^-?\d+(?:\.\d+)?$'
          AND (e.snapshot->>'taxBasis' IS NULL OR l.details->>'basis' = e.snapshot->>'taxBasis')
        GROUP BY 1, 2, 3
        HAVING count(*) >= 5
      `) as Array<Record<string, unknown>>;

      return {
        status: rows.length > 0 ? 'COMPUTED' : 'UNAVAILABLE',
        minSampleThreshold: 5,
        excludedMalformedCount: malformed?.cnt ?? 0,
        rows,
      };
    });
  }

  /**
   * A05-03: Strict consecutive closed-month continuity verification + chronological backtesting.
   */
  @Get('signals')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  signals(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_SIGNALS_READ');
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

      // Extract longest trailing consecutive closed-month run
      let trailing: typeof monthly = [];
      for (const m of monthly) {
        if (trailing.length === 0 || isConsecutiveMonth(trailing[trailing.length - 1].month, m.month)) {
          trailing.push(m);
        } else {
          trailing = [m];
        }
      }

      if (trailing.length < 12) {
        return {
          status: 'INSUFFICIENT_DATA',
          consecutiveClosedMonths: trailing.length,
          requiredClosedMonths: 12,
          forecast: null,
          anomalies: [],
          disclaimer: 'Tahmin ve anomali sinyalleri için en az 12 ARDIŞIK kapalı ve n≥5 ay gereklidir.',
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
