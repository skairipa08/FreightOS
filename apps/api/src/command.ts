import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Module,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { buildXlsxBuffer } from './data-portability-helpers';
import {
  processFieOutbox,
  queryPlatformAggregates,
  queryTenantRollups,
  type RollupFilter,
} from './fie-analytics';
import {
  adaptPublicBenchmarkPayload,
  benchmarkImportSchema,
} from './fie-public-adapters';
import {
  COMMODITY_CATEGORIES,
  COMMODITY_TAXONOMY,
  getCommodityByCode,
  getCommodityByLabel,
  normalizeTr,
  TAXONOMY_VERSION,
} from './fie-taxonomy';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { requireAdminPermission } from './admin-auth';
import { requireTrustAdmin } from './trust-security';

const overviewQuery = z.strictObject({
  period: z.enum(['day', 'week', 'month', 'year']).default('month'),
  purpose: z.enum(['monitor', 'export']).default('monitor'),
  city: z.string().max(120).optional(),
  direction: z.enum(['both', 'outbound', 'inbound']).default('both'),
  district: z.string().max(120).optional(),
  osb: z.string().max(120).optional(),
  category: z.string().max(40).optional(),
  product: z.string().max(160).optional(),
  vehicle: z.string().max(32).optional(),
  mode: z.enum(['', 'FTL', 'LTL']).optional(),
  stage: z
    .enum(['', 'ADVERTISED', 'MATCHED', 'PICKED_UP', 'PARTIAL_DELIVERY', 'DELIVERED', 'CANCELLED'])
    .optional(),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
  q: z.string().max(120).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(2000).default(2000),
});

const sheetFilter = z.strictObject({
  city: z.string().max(120).default(''),
  direction: z.enum(['both', 'outbound', 'inbound']).default('both'),
  district: z.string().max(120).default(''),
  osb: z.string().max(120).default(''),
  category: z.string().max(40).default(''),
  product: z.string().max(160).default(''),
  vehicle: z.string().max(32).default(''),
  mode: z.enum(['', 'FTL', 'LTL']).default(''),
  stage: z
    .enum(['', 'ADVERTISED', 'MATCHED', 'PICKED_UP', 'PARTIAL_DELIVERY', 'DELIVERED', 'CANCELLED'])
    .default(''),
  month: z.union([z.literal(''), z.iso.date()]).default(''),
  dateFrom: z.union([z.literal(''), z.iso.date()]).default(''),
  dateTo: z.union([z.literal(''), z.iso.date()]).default(''),
  q: z.string().max(120).default(''),
  page: z.number().int().min(1).max(500).default(1),
  limit: z.number().int().min(1).max(2000).default(2000),
});

const correctionSchema = z.strictObject({
  category: z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N} .,-]{2,50}$/u),
  product: z.string().trim().min(2).max(160).optional(),
  productCode: z.string().trim().min(2).max(48).optional(),
  reason: z.string().trim().max(240).optional(),
});

const gpsQuerySchema = z.strictObject({
  purpose: z.enum(['operations', 'incident_review']),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  maxAgeMinutes: z.coerce.number().int().min(5).max(10080).default(1440),
});

const benchmarkQuerySchema = z.strictObject({
  sourceId: z.enum(['', 'TUIK_ROAD_FREIGHT', 'EUROSTAT_ROAD_GO_TA', 'KGM_TRAFFIC_SUMMARY']).default(''),
  regionCode: z.string().max(20).default(''),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

function isPlatformAnalyticsAllowed(userId: string): boolean {
  const list = process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS;
  if (!list) return false;
  return list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(userId);
}

async function authorize(
  tx: Prisma.TransactionClient,
  req: ApiRequest,
  kind: string,
  reference?: string,
) {
  await requireTrustAdmin(tx, req);
  const { userId, organizationId } = req.scope!;
  await tx.securityEvent.create({
    data: { actorId: userId, userId, organizationId, kind, reference },
  });
}

async function authorizePlatformAnalytics(
  tx: Prisma.TransactionClient,
  req: ApiRequest,
  kind: string,
  reference: string,
) {
  await requireTrustAdmin(tx, req);
  const { userId, organizationId } = req.scope!;
  if (!isPlatformAnalyticsAllowed(userId)) {
    throw new ForbiddenException({
      code: 'PLATFORM_SCOPE_REQUIRED',
      message:
        'Platform geneli anonimleştirilmiş analitik için ayrı yetki listesi gerekli.',
    });
  }
  await tx.securityEvent.create({
    data: { actorId: userId, userId, organizationId, kind, reference },
  });
}

function toFilter(input: z.infer<typeof overviewQuery>): RollupFilter {
  return {
    period: input.period,
    city: input.city || undefined,
    direction: input.direction,
    district: input.district || undefined,
    osb: input.osb || undefined,
    category: input.category || undefined,
    product: input.product || undefined,
    vehicle: input.vehicle || undefined,
    mode: input.mode || undefined,
    stage: input.stage || undefined,
    dateFrom: input.dateFrom || undefined,
    dateTo: input.dateTo || undefined,
    q: input.q || undefined,
    page: input.page,
    limit: input.limit,
  };
}

function filterDigest(obj: unknown): string {
  return createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 16);
}

@Controller('admin')
export class CommandController {
  constructor(private readonly store: OperationsStore) {}

  @Post('workbook')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async workbook(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(sheetFilter)) filter: z.infer<typeof sheetFilter>,
  ) {
    const { rows } = await this.store.write(req, 'team', async (tx, id) => {
      await authorize(tx, req, 'ADMIN_WORKBOOK', filterDigest(filter));
      return queryTenantRollups(tx, id, {
        period: 'month',
        city: filter.city || undefined,
        direction: filter.direction,
        district: filter.district || undefined,
        osb: filter.osb || undefined,
        category: filter.category || undefined,
        product: filter.product || undefined,
        vehicle: filter.vehicle || undefined,
        mode: filter.mode || undefined,
        stage: filter.stage || undefined,
        dateFrom: filter.month || filter.dateFrom || undefined,
        dateTo: filter.month || filter.dateTo || undefined,
        q: filter.q || undefined,
        page: filter.page,
        limit: filter.limit,
      });
    });

    const headers = [
      'bucket',
      'oc',
      'dc',
      'origin',
      'destination',
      'originDistrict',
      'destinationDistrict',
      'originOsb',
      'destinationOsb',
      'categoryCode',
      'productCode',
      'product',
      'vehicle',
      'mode',
      'currency',
      'n',
      'known',
      'kg',
      'offers',
      'matched',
      'matchedKg',
      'started',
      'pickedUpKg',
      'partialDelivered',
      'partialDeliveredKg',
      'delivered',
      'deliveredKg',
      'cancelled',
      'cancelledKg',
      'rate',
      'minutes',
    ];
    const buffer = await buildXlsxBuffer(
      'FreightOS FIE v2',
      headers.map((key) => ({ key, header: key })),
      rows as unknown as Array<Record<string, unknown>>,
    );
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="freightos-fie-v2.xlsx"',
    });
  }

  @Post('jobs/process-outbox')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  processOutbox(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'JOBS', 'ADMIN_OUTBOX_PROCESS');
      return processFieOutbox(tx, 200);
    });
  }

  @Get('dictionary')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  getDictionary(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, id) => {
      await authorize(tx, req, 'ADMIN_DICTIONARY_READ');
      const entries = await tx.$queryRaw`
        SELECT term, product, product_code AS "productCode", revision, reason, updated_at AS "updatedAt"
        FROM fie_dictionary_v1
        WHERE tenant = ${id}::uuid
        ORDER BY updated_at DESC, term ASC
        LIMIT 200
      `;
      const history = await tx.$queryRaw`
        SELECT term, previous_product AS "previousProduct", previous_code AS "previousCode",
               new_product AS "newProduct", new_code AS "newCode", revision, reason, effective_at AS "effectiveAt"
        FROM fie_dictionary_history_v2
        WHERE tenant = ${id}::uuid
        ORDER BY effective_at DESC, revision DESC
        LIMIT 100
      `;
      return {
        taxonomyVersion: TAXONOMY_VERSION,
        categoryCount: COMMODITY_CATEGORIES.length,
        subcategoryCount: COMMODITY_TAXONOMY.filter((c) => c.code !== 'BILINMEYEN').length,
        categories: COMMODITY_CATEGORIES,
        entries,
        history,
      };
    });
  }

  @Post('dictionary')
  @OrganizationAccess('team')
  review(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(correctionSchema)) input: z.infer<typeof correctionSchema>,
  ) {
    const resolved =
      getCommodityByCode(input.productCode) ??
      getCommodityByLabel(input.product);
    if (!resolved) {
      throw new BadRequestException({
        code: 'INVALID_COMMODITY',
        message: 'Geçerli bir ürün kodu veya kategori adı belirtin.',
      });
    }
    const termNorm = normalizeTr(input.category);
    if (!termNorm) {
      throw new BadRequestException({
        code: 'INVALID_CATEGORY',
        message: 'Geçerli bir kaynak kategori metni belirtin.',
      });
    }

    return this.store.write(req, 'team', async (tx, id) => {
      const actorId = req.scope!.userId;
      await authorize(tx, req, 'ADMIN_DICTIONARY_REVIEW', resolved.code);

      const existing = (await tx.$queryRaw`
        SELECT product, product_code, revision
        FROM fie_dictionary_v1
        WHERE tenant = ${id}::uuid AND term = ${termNorm}
      `) as Array<{ product: string; product_code: string | null; revision: number }>;

      const prev = existing[0];
      const nextRev = prev ? prev.revision + 1 : 1;
      const changed = !prev || prev.product !== resolved.label || prev.product_code !== resolved.code;

      if (changed) {
        await tx.$executeRaw`
          INSERT INTO fie_dictionary_v1(tenant, term, product, product_code, revision, updated_by, reason, updated_at)
          VALUES (${id}::uuid, ${termNorm}, ${resolved.label}, ${resolved.code}, ${nextRev}, ${actorId}::uuid, ${input.reason ?? null}, now())
          ON CONFLICT(tenant, term) DO UPDATE SET
            product = EXCLUDED.product,
            product_code = EXCLUDED.product_code,
            revision = ${nextRev},
            updated_by = EXCLUDED.updated_by,
            reason = EXCLUDED.reason,
            updated_at = now()
        `;
        await tx.$executeRaw`
          INSERT INTO fie_dictionary_history_v2(
            tenant, term, previous_product, previous_code, new_product, new_code, revision, actor_id, reason
          ) VALUES (
            ${id}::uuid, ${termNorm}, ${prev?.product ?? null}, ${prev?.product_code ?? null},
            ${resolved.label}, ${resolved.code}, ${nextRev}, ${actorId}::uuid, ${input.reason ?? null}
          )
        `;
        await tx.$executeRaw`
          UPDATE fie_lifecycle_events_v2
          SET classification_pending = true
          WHERE tenant = ${id}::uuid AND category_norm = ${termNorm}
        `;
        await processFieOutbox(tx, 200);
      }

      return {
        ok: true,
        term: termNorm,
        product: resolved.label,
        productCode: resolved.code,
        revision: changed ? nextRev : prev.revision,
        changed,
      };
    });
  }

  @Get('platform-overview')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  platformOverview(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(overviewQuery)) input: z.infer<typeof overviewQuery>,
  ) {
    const filter = toFilter(input);
    return this.store.write(req, 'team', async (tx) => {
      await authorizePlatformAnalytics(
        tx,
        req,
        input.purpose === 'export' ? 'PLATFORM_ANALYTICS_EXPORT' : 'PLATFORM_ANALYTICS_READ',
        filterDigest({ purpose: input.purpose, ...filter }),
      );
      const agg = await queryPlatformAggregates(
        tx,
        req.scope!.userId,
        input.purpose,
        filter,
      );
      return {
        version: 2,
        scope: 'PLATFORM_AGGREGATED',
        asOf: new Date(),
        status: agg.rows.length > 0 ? 'LIVE' : 'UNAVAILABLE',
        truncated: agg.coverage.truncated,
        rows: agg.rows,
        stageTotals: agg.stageTotals,
        coverage: agg.coverage,
        totalListings: agg.differencingProtectedTotalListings,
        taxonomy: {
          version: TAXONOMY_VERSION,
          categoryCount: COMMODITY_CATEGORIES.length,
          subcategoryCount: COMMODITY_TAXONOMY.filter((c) => c.code !== 'BILINMEYEN').length,
        },
      };
    });
  }

  @Get('gps-observations')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  gpsObservations(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(gpsQuerySchema)) input: z.infer<typeof gpsQuerySchema>,
  ) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await authorize(tx, req, 'ADMIN_GPS_READ', input.purpose);
      const since = new Date(Date.now() - input.maxAgeMinutes * 60_000);
      const points = await tx.driverTripEvent.findMany({
        where: {
          organizationId,
          geoConsentGiven: true,
          geoLat: { not: null },
          geoLng: { not: null },
          occurredAtUtc: { gte: since },
        },
        select: {
          id: true,
          tripId: true,
          eventType: true,
          occurredAtUtc: true,
          geoLat: true,
          geoLng: true,
          geoAccuracyM: true,
        },
        orderBy: { occurredAtUtc: 'desc' },
        take: input.limit,
      });

      const now = Date.now();
      return {
        status: points.length > 0 ? 'CONSENTED_OBSERVED' : 'UNAVAILABLE',
        purpose: input.purpose,
        asOf: new Date(),
        observations: points.map((p) => {
          const ageMinutes = Math.max(0, Math.round((now - p.occurredAtUtc.getTime()) / 60_000));
          return {
            id: p.id,
            tripId: p.tripId,
            eventType: p.eventType,
            occurredAt: p.occurredAtUtc,
            // Coarsened precision (3 decimals ~110m) for admin monitoring; raw precision not exposed here
            lat: Number(p.geoLat!.toFixed(3)),
            lng: Number(p.geoLng!.toFixed(3)),
            accuracyM: p.geoAccuracyM,
            ageMinutes,
            freshness: ageMinutes <= 15 ? 'FRESH' : 'STALE',
          };
        }),
        unavailableReason: points.length === 0 ? 'NO_CONSENTED_GPS_EVENTS' : null,
      };
    });
  }

  @Get('benchmarks')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  getBenchmarks(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(benchmarkQuerySchema)) input: z.infer<typeof benchmarkQuerySchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await authorize(tx, req, 'ADMIN_BENCHMARK_READ');
      const rows = (await tx.$queryRaw`
        SELECT
          source_id AS "sourceId",
          dataset_version AS "datasetVersion",
          to_char(period_month, 'YYYY-MM-DD') AS "periodMonth",
          region_code AS "regionCode",
          commodity_code AS "commodityCode",
          metric_name AS "metricName",
          metric_value::text AS "metricValue",
          unit,
          license,
          source_url AS "sourceUrl",
          imported_at AS "importedAt"
        FROM fie_external_benchmarks_v1
        WHERE (${input.sourceId} = '' OR source_id = ${input.sourceId})
          AND (${input.regionCode} = '' OR region_code = upper(${input.regionCode}))
        ORDER BY period_month DESC, source_id ASC, region_code ASC
        LIMIT ${input.limit}
      `) as Array<Record<string, unknown>>;
      return {
        dataKind: 'EXTERNAL_BENCHMARK',
        separatedFromPlatform: true,
        rows,
      };
    });
  }

  @Post('benchmarks/import')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  importBenchmarks(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(benchmarkImportSchema))
    payload: z.infer<typeof benchmarkImportSchema>,
  ) {
    const records = adaptPublicBenchmarkPayload(payload);
    return this.store.write(req, 'team', async (tx) => {
      await authorize(tx, req, 'ADMIN_BENCHMARK_IMPORT', payload.sourceId);
      const actorId = req.scope!.userId;
      let persisted = 0;
      for (const r of records) {
        const res = await tx.$executeRaw`
          INSERT INTO fie_external_benchmarks_v1 (
            fingerprint, source_id, dataset_version, period_month, region_code,
            commodity_code, metric_name, metric_value, unit, license, source_url, imported_by
          ) VALUES (
            ${r.fingerprint}, ${r.sourceId}, ${r.datasetVersion}, ${r.periodMonth}::date, ${r.regionCode},
            ${r.commodityCode}, ${r.metricName}, ${r.metricValue}::numeric, ${r.unit}, ${r.license}, ${r.sourceUrl}, ${actorId}::uuid
          )
          ON CONFLICT (fingerprint) DO UPDATE SET
            metric_value = EXCLUDED.metric_value,
            license = EXCLUDED.license,
            source_url = EXCLUDED.source_url,
            imported_at = now()
        `;
        if (res > 0) persisted += 1;
      }
      return {
        ok: true,
        dataKind: 'EXTERNAL_BENCHMARK',
        sourceId: payload.sourceId,
        datasetVersion: payload.datasetVersion,
        received: payload.rows.length,
        deduplicated: records.length,
        persisted,
      };
    });
  }

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  overview(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(overviewQuery)) input: z.infer<typeof overviewQuery>,
  ) {
    const filter = toFilter(input);
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await authorize(
        tx,
        req,
        input.purpose === 'export' ? 'ADMIN_EXPORT' : 'ADMIN_MONITOR',
        filterDigest(filter),
      );
      const rollup = await queryTenantRollups(tx, organizationId, filter);
      const dataset = {
        version: 3,
        scope: 'TENANT_ISOLATED',
        asOf: new Date(),
        status: 'LIVE' as const,
        truncated: rollup.coverage.truncated,
        rows: rollup.rows,
        stageTotals: rollup.stageTotals,
        profiles: rollup.profiles,
        seasonality: rollup.seasonality,
        coverage: rollup.coverage,
        pipeline: rollup.pipeline,
        taxonomy: {
          version: TAXONOMY_VERSION,
          categoryCount: COMMODITY_CATEGORIES.length,
          subcategoryCount: COMMODITY_TAXONOMY.filter((c) => c.code !== 'BILINMEYEN').length,
          categories: COMMODITY_CATEGORIES,
        },
      };
      if (input.purpose === 'export') return dataset;

      const where = { organizationId };
      const listingWhere = { listing: where };

      const finance = await tx.financeEntry.groupBy({
        by: ['kind', 'currency'],
        where: { ...where, reversedAt: null },
        _sum: { amount: true },
      });

      const receivables = await tx.receivableInvoice.groupBy({
        by: ['status', 'currency'],
        where,
        _sum: { amount: true },
        _count: true,
      });

      const payments = await tx.receivablePayment.groupBy({
        by: ['currency'],
        where,
        _sum: { amount: true },
        _count: true,
      });

      const supplierBills = await tx.supplierBill.groupBy({
        by: ['status', 'currency'],
        _sum: { billedMinor: true, varianceMinor: true },
        _count: true,
      });

      const providers = await tx.routingProviderLog.groupBy({
        by: ['providerId', 'status'],
        where,
        _avg: { latencyMs: true },
        _count: true,
      });

      const syncRuns = await tx.liveDataSyncRun.findMany({
        orderBy: { finishedAt: 'desc' },
        take: 10,
        select: {
          providerId: true,
          status: true,
          freshnessStatus: true,
          finishedAt: true,
          durationMs: true,
          recordsPersisted: true,
          recordsRejected: true,
        },
      });

      const events = await tx.securityEvent.findMany({
        where,
        select: { kind: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 12,
      });

      const approvals = await tx.securityApproval.groupBy({
        by: ['state'],
        where: { ...where, expiresAt: { gt: new Date() } },
        _count: true,
      });

      const totals = {
        Üyeler: await tx.organizationMembership.count({ where }),
        Sürücüler: await tx.driver.count({ where }),
        Araçlar: await tx.vehicle.count({ where }),
        İlanlar: await tx.marketplaceListing.count({ where }),
        Teklifler: await tx.freightBid.count({ where: listingWhere }),
        Seferler: await tx.trip.count({ where }),
        Teslimler: await tx.trip.count({
          where: { ...where, deliveredAt: { not: null } },
        }),
        İptaller: await tx.marketplaceListing.count({
          where: { ...where, status: 'CANCELLED' },
        }),
        'Açık talepler': await tx.trustRequest.count({
          where: { ...where, status: 'OPEN' },
        }),
        'Doğrulama incelemeleri': await tx.verificationReview.count({ where }),
        Mutabakatlar: await tx.financeReconciliation.count({ where }),
        'Eşleştirme istekleri': await tx.matchingRequest.count({ where }),
      };

      const fleet = await tx.vehicle.groupBy({
        by: ['type', 'status'],
        where: { ...where, archivedAt: null },
        _count: true,
      });

      const cases = await tx.trustRequest.groupBy({
        by: ['status'],
        where,
        _count: true,
      });

      const verifications = await tx.verificationReview.groupBy({
        by: ['status'],
        where,
        _count: true,
      });

      const disputes = await tx.waitDisputeCase.groupBy({
        by: ['status'],
        where,
        _count: true,
      });

      const costs = await tx.serviceMeterEvent.groupBy({
        by: ['category', 'currency', 'basis'],
        where,
        _sum: { costMinor: true },
        _count: { _all: true, costMinor: true },
      });

      // Strict reconciliation verification: latest approved snapshot per trip,
      // separated by tax basis & currency, excluding missing cost/FX mismatches.
      const reconciled = (await tx.$queryRaw`
        WITH latest AS (
          SELECT DISTINCT ON ("tripId") "tripId", "estimateId", details
          FROM "FinanceReconciliation"
          WHERE "organizationId" = ${organizationId}::uuid
          ORDER BY "tripId", "createdAt" DESC, id DESC
        )
        SELECT
          e.currency,
          coalesce(l.details->>'basis', 'UNSPECIFIED') AS basis,
          count(*)::int AS n,
          count(*) FILTER (
            WHERE e."totalCost" IS NOT NULL
              AND l.details->>'cost' IS NOT NULL
              AND l.details->>'revenue' IS NOT NULL
          )::int AS "completeCount",
          count(*) FILTER (
            WHERE e."totalCost" IS NULL
               OR l.details->>'cost' IS NULL
               OR l.details->>'revenue' IS NULL
          )::int AS "incompleteCount",
          count(*) FILTER (
            WHERE jsonb_array_length(coalesce(l.details->'waiting', '[]'::jsonb)) > 0
          )::int AS "waitingCount",
          count(*) FILTER (
            WHERE jsonb_array_length(coalesce(l.details->'input'->'exchange', '[]'::jsonb)) > 0
          )::int AS "fxAdjustedCount",
          sum(e."totalCost") FILTER (WHERE e."totalCost" IS NOT NULL)::text AS estimated,
          sum((l.details->>'cost')::numeric) FILTER (WHERE l.details->>'cost' IS NOT NULL)::text AS actual,
          sum((l.details->>'revenue')::numeric - (l.details->>'cost')::numeric)
            FILTER (WHERE l.details->>'cost' IS NOT NULL AND l.details->>'revenue' IS NOT NULL)::text AS profit,
          round(avg(abs(e."totalCost" - (l.details->>'cost')::numeric))
            FILTER (WHERE e."totalCost" IS NOT NULL AND l.details->>'cost' IS NOT NULL), 2)::text AS mae
        FROM latest l
        JOIN "FinancialEstimate" e ON e.id = l."estimateId"
        WHERE e."organizationId" = ${organizationId}::uuid
        GROUP BY 1, 2
        HAVING count(*) >= 5
      `) as Array<Record<string, unknown>>;

      const gates = {
        liveData: process.env.LIVE_DATA_PRODUCTION_GATE === 'true',
        environment: process.env.NODE_ENV ?? 'development',
        taxonomyVersion: TAXONOMY_VERSION,
        platformScopeConfigured: Boolean(process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS?.trim()),
      };

      return {
        ...dataset,
        totals,
        events,
        finance,
        platformFinance: {
          receivables: receivables.map((r) => ({
            status: r.status,
            currency: r.currency,
            amount: r._sum.amount?.toString() ?? null,
            count: r._count,
          })),
          payments: payments.map((p) => ({
            currency: p.currency,
            amount: p._sum.amount?.toString() ?? null,
            count: p._count,
          })),
          supplierBills: supplierBills.map((b) => ({
            status: b.status,
            currency: b.currency,
            billedMinor: b._sum.billedMinor?.toString() ?? null,
            varianceMinor: b._sum.varianceMinor?.toString() ?? null,
            count: b._count,
          })),
          saasMetrics: {
            mrr: null,
            arr: null,
            cac: null,
            ltv: null,
            status: 'UNAVAILABLE',
          },
        },
        providers,
        syncRuns,
        fleet,
        cases,
        verifications,
        disputes,
        approvals,
        reconciled,
        gates,
        costs: costs.map((c) => ({
          category: c.category,
          currency: c.currency,
          basis: c.basis,
          amount:
            c._count.costMinor === c._count._all
              ? c._sum.costMinor?.toString() ?? null
              : null,
        })),
      };
    });
  }
}

@Module({
  imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [CommandController],
})
export class CommandModule {}
