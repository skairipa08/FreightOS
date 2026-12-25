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

@Controller('admin/geospatial')
export class AdminGeospatialController {
  constructor(private readonly store: OperationsStore) {}

  /**
   * Directional OD corridor matrix, weight coverage, return-load balance,
   * and comparable quoted rate index (strictly single-currency, n >= 5).
   */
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
   * Directional road-segment analytics distinguishing PLANNED, ESTIMATED, and OBSERVED.
   * Never fabricates road traffic density.
   */
  @Get('segments')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  segments(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_SEGMENTS_READ');
      const [planned] = (await tx.$queryRaw`
        SELECT count(*)::int AS cnt FROM "RouteSnapshot" WHERE "organizationId" = ${organizationId}::uuid
      `) as Array<{ cnt: number }>;
      const [observed] = (await tx.$queryRaw`
        SELECT count(*)::int AS cnt FROM "DriverTripEvent"
        WHERE "organizationId" = ${organizationId}::uuid AND "geoConsentGiven" = true AND "geoLat" IS NOT NULL
      `) as Array<{ cnt: number }>;
      return {
        plannedRouteSnapshots: planned?.cnt ?? 0,
        observedConsentedGpsPoints: observed?.cnt ?? 0,
        roadTrafficDensityStatus: 'UNAVAILABLE_NO_LICENSED_LIVE_FEED',
        segments: [],
        notes: ['NO_SCHEMATIC_ARCS_COUNTED_AS_ROAD_SEGMENTS'],
      };
    });
  }

  /**
   * CPIE estimate vs actual calibration summary (separated by currency & tax basis, n >= 5).
   */
  @Get('cpie-calibration')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  cpieCalibration(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GEO_CPIE_READ');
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
          AND l.details->>'cost' IS NOT NULL
        GROUP BY 1, 2, 3
        HAVING count(*) >= 5
      `) as Array<Record<string, unknown>>;
      return {
        status: rows.length > 0 ? 'COMPUTED' : 'UNAVAILABLE',
        minSampleThreshold: 5,
        rows,
      };
    });
  }

  /**
   * Free deterministic anomaly/forecast signals with explicit insufficient-data states.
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
        ORDER BY 1 ASC
      `) as Array<{ month: string; n: number }>;

      const eligible = monthly.filter((m) => m.n >= 5);
      if (eligible.length < 12) {
        return {
          status: 'INSUFFICIENT_DATA',
          closedMonthsObserved: eligible.length,
          requiredClosedMonths: 12,
          forecast: null,
          anomalies: [],
          disclaimer: 'Tahmin ve anomali sinyalleri için en az 12 ardışık kapalı ve n≥5 ay gereklidir.',
        };
      }

      const vals = eligible.map((m) => m.n);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
      const anomalies =
        std > 0
          ? eligible
              .filter((m) => Math.abs(m.n - mean) > 2 * std)
              .map((m) => ({ month: m.month, n: m.n, zScore: Math.round(((m.n - mean) / std) * 100) / 100 }))
          : [];

      const recent6 = vals.slice(-6);
      return {
        status: 'ESTIMATED',
        modelVersion: 'mean-6m-v1',
        closedMonthsObserved: eligible.length,
        requiredClosedMonths: 12,
        forecast: {
          nextMonthCountEstimate: Math.round(recent6.reduce((a, b) => a + b, 0) / recent6.length),
          uncertaintyNote: 'MODEL_BASELINE_NOT_CONFIDENCE_INTERVAL',
        },
        anomalies,
      };
    });
  }
}

@Module({
  imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [AdminGeospatialController],
})
export class AdminGeospatialModule {}
