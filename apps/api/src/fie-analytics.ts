import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import {
  classifyCommodity,
  normalizeTr,
  TAXONOMY_VERSION,
  type DictionaryOverride,
} from './fie-taxonomy';

export interface RollupFilter {
  period: 'day' | 'week' | 'month' | 'year';
  city?: string;
  direction?: 'both' | 'outbound' | 'inbound';
  district?: string;
  osb?: string;
  category?: string;
  product?: string;
  vehicle?: string;
  mode?: string;
  stage?: 'ADVERTISED' | 'MATCHED' | 'PICKED_UP' | 'PARTIAL_DELIVERY' | 'DELIVERED' | 'CANCELLED' | '';
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  page: number;
  limit: number;
}

export interface FlowRow {
  bucket: string;
  oc: string;
  dc: string;
  originGeoId: string;
  destinationGeoId: string;
  origin: string;
  destination: string;
  originDistrict: string;
  destinationDistrict: string;
  originOsb: string;
  destinationOsb: string;
  categoryCode: string;
  productCode: string;
  product: string;
  vehicle: string | null;
  mode: string;
  currency: string;
  n: number;
  known: number;
  kg: number | null; // Declared listing kg (NOT measured pickup/delivery kg!)
  declaredKg: number | null;
  measuredKg: number | null;
  offers: number;
  matched: number;
  matchedKg: number | null;
  started: number;
  pickedUpKg: number | null;
  partialDelivered: number;
  partialDeliveredKg: number | null;
  delivered: number;
  deliveredKg: number | null;
  cancelled: number;
  cancelledKg: number | null;
  rate: string | null;
  minutes: number | null;
  distinctOrgs?: number;
}

export interface StageSummary {
  stage: string;
  eventBucketCount: number;
  count: number;
  declaredWeightCount: number;
  declaredKg: number | null;
  measuredWeightCount: number;
  measuredKg: number | null;
  knownWeightCount: number;
  knownKg: number | null;
  tonnes: number | null;
}

export interface ProfileEntry {
  geoId?: string;
  name: string;
  outboundCount: number;
  outboundKg: number;
  inboundCount: number;
  inboundKg: number;
  totalCount: number;
  totalKg: number;
  sharePct: number;
}

export interface CoverageMetadata {
  windowStart: string;
  windowEnd: string;
  period: string;
  page: number;
  limit: number;
  totalMatchingCells: number;
  returnedCells: number;
  truncated: boolean;
  suppressedCells: number | null; // null on platform scope to prevent exact-count disclosure
  suppressedListings: number | null;
  hasSuppressedData: boolean;
  knownWeightCount: number;
  unknownWeightCount: number;
  weightCoveragePct: number | null;
  distinctDistrictCount: number;
  distinctOsbCount: number;
  differencingProtected?: boolean;
  privacyModel?: string;
  minOrgThreshold?: number;
  minListingThreshold: number;
  dataStatus: 'LIVE' | 'PARTIAL' | 'UNAVAILABLE';
  notes: string[];
}

export interface PipelineStatus {
  freshnessState: 'FRESH' | 'LAGGING' | 'STALE' | 'DEGRADED';
  pendingOutboxBuckets: number;
  failedOutboxBuckets: number;
  pendingClassificationEvents: number;
  oldestPendingAt: Date | null;
  oldestPendingAgeMinutes: number | null;
  lastSuccessAt: Date | null;
  heartbeatAgeMinutes: number | null;
  lastError: string | null;
}

/**
 * Strip raw free-text PII patterns (emails, phones, IBANs, TCKN-like 11-digit numbers)
 * before storing or processing; full raw title is NEVER retained after classification.
 */
function redactPiiTokens(raw: string): string {
  return raw
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '')
    .replace(/\bTR\d{2}[0-9A-Z]{22}\b/gi, '')
    .replace(/\b\d{10,13}\b/g, '')
    .trim();
}

/**
 * Outbox & classification background processor (bounded batches, retries, PII minimization).
 * Called explicitly by worker/job endpoint — NEVER inside GET read paths (A02-04)!
 */
export async function processFieOutbox(
  tx: Prisma.TransactionClient,
  batchSize = 200,
): Promise<{ classified: number; bucketsRefreshed: number; purged: number; failed: number; purgeError?: string | null }> {
  const safeBatch = Math.min(Math.max(1, batchSize), 500);

  // 0. F09: Bounded, indexed, lock-safe retention purge inside SAVEPOINT (enqueues affected buckets BEFORE delete)
  let purged = 0;
  let purgeError: string | null = null;
  await tx.$executeRawUnsafe('SAVEPOINT sp_retention_purge');
  try {
    const [res] = (await tx.$queryRaw`SELECT fie_purge_expired_retention_v2(${safeBatch}::int) AS cnt`) as Array<{ cnt: number }>;
    purged = res?.cnt ?? 0;
    await tx.$executeRawUnsafe('RELEASE SAVEPOINT sp_retention_purge');
  } catch (err) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_retention_purge');
    await tx.$executeRawUnsafe('RELEASE SAVEPOINT sp_retention_purge');
    purgeError = err instanceof Error ? err.message.slice(0, 480) : 'RETENTION_PURGE_FAILED';
  }

  let classified = 0;
  const touchedBuckets = new Map<string, { tenant: string; day: string }>();

  // A04-03: Fair FIFO multi-batch bounded drain (prevents both starvation AND unbounded scans)
  for (let pass = 0; pass < 10; pass++) {
    const pendingCls = (await tx.$queryRaw`
      SELECT event_key, tenant, category_norm, title_norm, (event_at AT TIME ZONE 'UTC')::date AS event_day
      FROM fie_lifecycle_events_v2
      WHERE classification_pending = true
      ORDER BY observed_at ASC, event_key ASC
      LIMIT ${safeBatch}
      FOR UPDATE SKIP LOCKED
    `) as Array<{
      event_key: string;
      tenant: string;
      category_norm: string;
      title_norm: string;
      event_day: Date;
    }>;

    if (pendingCls.length === 0) break;

    const tenantIds = Array.from(new Set(pendingCls.map((p) => p.tenant)));
    const dictRows = (await tx.$queryRaw`
      SELECT tenant, term, product, product_code, revision
      FROM fie_dictionary_v1
      WHERE tenant = ANY(${tenantIds}::uuid[])
    `) as Array<{
      tenant: string;
      term: string;
      product: string;
      product_code: string | null;
      revision: number;
    }>;

    const dictByTenant = new Map<string, Map<string, DictionaryOverride>>();
    for (const d of dictRows) {
      if (!dictByTenant.has(d.tenant)) dictByTenant.set(d.tenant, new Map());
      dictByTenant.get(d.tenant)!.set(normalizeTr(d.term), {
        term: d.term,
        product: d.product,
        productCode: d.product_code,
        revision: d.revision,
      });
    }

    for (const row of pendingCls) {
      const sanitizedTitle = redactPiiTokens(row.title_norm ?? '');
      const result = classifyCommodity(
        row.category_norm,
        sanitizedTitle,
        dictByTenant.get(row.tenant),
      );
      await tx.$executeRaw`
        UPDATE fie_lifecycle_events_v2
        SET product_code = ${result.code},
            category_code = ${result.categoryCode},
            product_label = ${result.label},
            taxonomy_version = ${TAXONOMY_VERSION},
            title_norm = '',
            classification_pending = false
        WHERE event_key = ${row.event_key}
      `;
      const dayStr = row.event_day.toISOString().slice(0, 10);
      touchedBuckets.set(`${row.tenant}|${dayStr}`, { tenant: row.tenant, day: dayStr });
      classified += 1;
    }

    if (pendingCls.length < safeBatch) break;
  }

  for (const b of touchedBuckets.values()) {
    await tx.$executeRaw`SELECT fie_enqueue_bucket_v3(${b.tenant}::uuid, ${b.day}::date, 'CLASSIFIED')`;
  }

  // 2. Drain durable rollup outbox with SAVEPOINT per job (A05-06: one failure NEVER aborts transaction!)
  const jobs = (await tx.$queryRaw`
    SELECT id, tenant, to_char(event_day, 'YYYY-MM-DD') AS day_str
    FROM fie_rollup_outbox_v2
    WHERE status IN ('PENDING', 'FAILED')
      AND attempts < 5
      AND next_attempt_at <= now()
    ORDER BY created_at ASC
    LIMIT ${safeBatch}
    FOR UPDATE SKIP LOCKED
  `) as Array<{ id: string; tenant: string; day_str: string }>;

  let bucketsRefreshed = 0;
  let failed = 0;
  let lastJobError: string | null = null;

  for (const job of jobs) {
    await tx.$executeRawUnsafe('SAVEPOINT sp_outbox_job');
    try {
      await tx.$executeRaw`SELECT fie_refresh_bucket_v3(${job.tenant}::uuid, ${job.day_str}::date)`;
      await tx.$executeRaw`
        UPDATE fie_rollup_outbox_v2
        SET status = 'DONE', processed_at = now(), attempts = attempts + 1
        WHERE id = ${job.id}::uuid
      `;
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT sp_outbox_job');
      bucketsRefreshed += 1;
    } catch (err) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_outbox_job');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT sp_outbox_job');
      failed += 1;
      const msg = err instanceof Error ? err.message.slice(0, 480) : 'UNKNOWN_ERROR';
      lastJobError = msg;
      await tx.$executeRaw`
        UPDATE fie_rollup_outbox_v2
        SET status = 'FAILED', attempts = attempts + 1, last_error = ${msg},
            next_attempt_at = now() + interval '30 seconds'
        WHERE id = ${job.id}::uuid
      `;
    }
  }

  // F10/F14: Clear stale last_error ONLY when BOTH current tick AND all outstanding FAILED outbox rows
  // (including exhausted attempts >= 5 and delayed next_attempt_at > now()) are completely clean!
  const [outstanding] = (await tx.$queryRaw`
    SELECT
      count(*)::int AS failed_cnt,
      (array_agg(last_error ORDER BY next_attempt_at DESC, created_at DESC) FILTER (WHERE last_error IS NOT NULL))[1] AS latest_error
    FROM fie_rollup_outbox_v2
    WHERE status = 'FAILED'
  `) as Array<{ failed_cnt: number; latest_error: string | null }>;

  const hasActiveFailure = failed > 0 || purgeError !== null || (outstanding?.failed_cnt ?? 0) > 0;
  const tickError =
    purgeError ??
    lastJobError ??
    (hasActiveFailure ? (outstanding?.latest_error ?? 'OUTSTANDING_FAILED_OUTBOX_ROWS') : null);

  await tx.$executeRaw`
    INSERT INTO fie_pipeline_status_v2 (worker_name, last_run_at, last_success_at, last_processed_count, last_error, updated_at)
    VALUES (
      'fie_outbox_v3',
      now(),
      CASE WHEN ${!hasActiveFailure} THEN now() ELSE NULL END,
      ${bucketsRefreshed},
      ${tickError},
      now()
    )
    ON CONFLICT (worker_name) DO UPDATE SET
      last_run_at = now(),
      last_success_at = CASE WHEN ${!hasActiveFailure} THEN now() ELSE fie_pipeline_status_v2.last_success_at END,
      last_processed_count = ${bucketsRefreshed},
      last_error = CASE WHEN ${!hasActiveFailure} THEN NULL ELSE ${tickError} END,
      updated_at = now()
  `;

  return { classified, bucketsRefreshed, purged, failed, ...(purgeError ? { purgeError } : {}) };
}

export async function getPipelineStatus(
  tx: Prisma.TransactionClient,
): Promise<PipelineStatus> {
  const [outbox] = (await tx.$queryRaw`
    SELECT
      count(*) FILTER (WHERE status = 'PENDING')::int AS pending,
      count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
      min(created_at) FILTER (WHERE status = 'PENDING') AS "oldestPendingAt"
    FROM fie_rollup_outbox_v2
  `) as Array<{ pending: number; failed: number; oldestPendingAt: Date | null }>;

  const [cls] = (await tx.$queryRaw`
    SELECT count(*)::int AS cnt FROM fie_lifecycle_events_v2 WHERE classification_pending = true
  `) as Array<{ cnt: number }>;

  const [pipe] = (await tx.$queryRaw`
    SELECT last_success_at AS "lastSuccessAt", last_error AS "lastError"
    FROM fie_pipeline_status_v2 WHERE worker_name = 'fie_outbox_v3'
  `) as Array<{ lastSuccessAt: Date | null; lastError: string | null }>;

  const nowMs = Date.now();
  const oldestPendingAgeMinutes = outbox.oldestPendingAt
    ? Math.max(0, Math.round((nowMs - outbox.oldestPendingAt.getTime()) / 60_000))
    : null;
  const heartbeatAgeMinutes = pipe?.lastSuccessAt
    ? Math.max(0, Math.round((nowMs - pipe.lastSuccessAt.getTime()) / 60_000))
    : null;

  // F04: Age- and heartbeat-aware freshness (not queue counts alone!)
  const freshnessState: PipelineStatus['freshnessState'] =
    outbox.failed > 0 || pipe?.lastError
      ? 'DEGRADED'
      : heartbeatAgeMinutes === null ||
          (outbox.pending > 0 && (oldestPendingAgeMinutes ?? 0) > 15) ||
          heartbeatAgeMinutes > 60
        ? 'STALE'
        : outbox.pending > 20 || cls.cnt > 100
          ? 'LAGGING'
          : 'FRESH';

  return {
    freshnessState,
    pendingOutboxBuckets: outbox.pending,
    failedOutboxBuckets: outbox.failed,
    pendingClassificationEvents: cls.cnt,
    oldestPendingAt: outbox.oldestPendingAt,
    oldestPendingAgeMinutes,
    lastSuccessAt: pipe?.lastSuccessAt ?? null,
    heartbeatAgeMinutes,
    lastError: pipe?.lastError ?? null,
  };
}

/**
 * Validate retention bounds & date ordering (A02-05).
 */
export function validateDateBounds(filter: RollupFilter): { windowStart: string; windowEnd: string } {
  const now = new Date();
  const minAllowed = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 35, 1))
    .toISOString()
    .slice(0, 10);
  const maxAllowed = now.toISOString().slice(0, 10);

  if (filter.dateFrom && filter.dateTo && filter.dateFrom > filter.dateTo) {
    throw new BadRequestException({
      code: 'INVALID_DATE_RANGE',
      message: 'Başlangıç tarihi bitiş tarihinden büyük olamaz.',
    });
  }
  const windowStart = filter.dateFrom ? (filter.dateFrom < minAllowed ? minAllowed : filter.dateFrom) : minAllowed;
  const windowEnd = filter.dateTo ? (filter.dateTo > maxAllowed ? maxAllowed : filter.dateTo) : maxAllowed;
  return { windowStart, windowEnd };
}

function buildWhereConditions(
  tenant: string | null,
  filter: RollupFilter,
): { conditions: Prisma.Sql[]; windowStart: string; windowEnd: string } {
  const { windowStart, windowEnd } = validateDateBounds(filter);

  const conditions: Prisma.Sql[] = [
    Prisma.sql`event_day >= ${windowStart}::date`,
    Prisma.sql`event_day <= ${windowEnd}::date`,
  ];

  if (tenant) conditions.push(Prisma.sql`tenant = ${tenant}::uuid`);

  if (filter.city) {
    const c = filter.city.trim();
    if (filter.direction === 'outbound') {
      conditions.push(Prisma.sql`(origin = ${c} OR origin_geo_id = ${c})`);
    } else if (filter.direction === 'inbound') {
      conditions.push(Prisma.sql`(destination = ${c} OR destination_geo_id = ${c})`);
    } else {
      conditions.push(
        Prisma.sql`(origin = ${c} OR destination = ${c} OR origin_geo_id = ${c} OR destination_geo_id = ${c})`,
      );
    }
  }

  if (filter.district) {
    const d = filter.district.trim();
    conditions.push(Prisma.sql`(origin_district = ${d} OR destination_district = ${d})`);
  }

  if (filter.osb) {
    const o = filter.osb.trim();
    conditions.push(Prisma.sql`(origin_osb = ${o} OR destination_osb = ${o})`);
  }

  if (filter.category) conditions.push(Prisma.sql`category_code = ${filter.category.trim()}`);
  if (filter.product) {
    const p = filter.product.trim();
    conditions.push(Prisma.sql`(product_code = ${p} OR product_label = ${p})`);
  }
  if (filter.vehicle) conditions.push(Prisma.sql`vehicle = ${filter.vehicle.trim()}`);
  if (filter.mode) conditions.push(Prisma.sql`mode = ${filter.mode.trim()}`);

  if (filter.q && filter.q.trim()) {
    const pat = `%${filter.q.trim().toLocaleLowerCase('tr')}%`;
    conditions.push(
      Prisma.sql`lower(concat_ws(' ', origin, destination, origin_geo_id, destination_geo_id, origin_district, destination_district, origin_osb, destination_osb, product_label, category_code, product_code, vehicle, mode, oc, dc)) LIKE ${pat}`,
    );
  }

  return { conditions, windowStart, windowEnd };
}

function periodSqlExpr(period: RollupFilter['period']): Prisma.Sql {
  if (period === 'day') return Prisma.sql`to_char(event_day, 'YYYY-MM-DD')`;
  if (period === 'week') return Prisma.sql`to_char(date_trunc('week', event_day::timestamp), 'YYYY-MM-DD')`;
  if (period === 'year') return Prisma.sql`to_char(date_trunc('year', event_day::timestamp), 'YYYY-MM-DD')`;
  return Prisma.sql`to_char(date_trunc('month', event_day::timestamp), 'YYYY-MM-DD')`;
}

/**
 * Tenant-isolated query over true daily grain fie_bucket_rollup_v3 (A02-04 & A02-05).
 * NEVER runs classification inside GET; computes profiles/seasonality BEFORE pagination!
 */
export async function queryTenantRollups(
  tx: Prisma.TransactionClient,
  tenant: string,
  filter: RollupFilter,
): Promise<{
  rows: FlowRow[];
  stageTotals: StageSummary[];
  profiles: {
    cities: ProfileEntry[];
    districts: ProfileEntry[];
    osbs: ProfileEntry[];
    commodities: Array<{
      categoryCode: string;
      productCode: string;
      label: string;
      count: number;
      declaredKg: number | null;
      measuredKg: number | null;
      sharePct: number;
    }>;
  };
  seasonality: Array<{ bucket: string; count: number; declaredKg: number | null; measuredKg: number | null }>;
  coverage: CoverageMetadata;
  pipeline: PipelineStatus;
}> {
  const { conditions, windowStart, windowEnd } = buildWhereConditions(tenant, filter);
  const whereSql = Prisma.join(conditions, ' AND ');
  const periodExpr = periodSqlExpr(filter.period);
  const offset = (filter.page - 1) * filter.limit;
  const pipeline = await getPipelineStatus(tx);

  // Separate lifecycle stage totals (never summed together; declared vs measured kept separate!)
  const rawStages = (await tx.$queryRaw`
    SELECT
      event_type AS stage,
      count(DISTINCT ${periodExpr})::int AS "eventBucketCount",
      coalesce(sum(distinct_listings), 0)::int AS count,
      coalesce(sum(declared_weight_count), 0)::int AS "declaredWeightCount",
      sum(declared_weight_kg)::double precision AS "declaredKg",
      coalesce(sum(measured_weight_count), 0)::int AS "measuredWeightCount",
      sum(measured_weight_kg)::double precision AS "measuredKg"
    FROM fie_bucket_rollup_v3
    WHERE ${whereSql}
    GROUP BY event_type
    ORDER BY event_type
  `) as Array<{
    stage: string;
    eventBucketCount: number;
    count: number;
    declaredWeightCount: number;
    declaredKg: number | null;
    measuredWeightCount: number;
    measuredKg: number | null;
  }>;

  const stageTotals: StageSummary[] = rawStages.map((s) => {
    const visible = s.count >= 5;
    const isActualStage = s.stage === 'PICKED_UP' || s.stage === 'DELIVERED' || s.stage === 'PARTIAL_DELIVERY';
    const dispKg = visible ? (isActualStage ? s.measuredKg : s.declaredKg) : null;
    return {
      stage: s.stage,
      eventBucketCount: s.eventBucketCount,
      count: visible ? s.count : 0,
      declaredWeightCount: visible ? s.declaredWeightCount : 0,
      declaredKg: visible ? s.declaredKg : null,
      measuredWeightCount: visible ? s.measuredWeightCount : 0,
      measuredKg: visible ? s.measuredKg : null,
      knownWeightCount: visible ? (isActualStage ? s.measuredWeightCount : s.declaredWeightCount) : 0,
      knownKg: dispKg,
      tonnes: dispKg !== null ? Math.round((dispKg / 1000) * 100) / 100 : null,
    };
  });

  // Visibility expression: independent per stage when stage filter is selected (A02-05)
  const activeStageSql = filter.stage
    ? Prisma.sql`coalesce(sum(distinct_listings) FILTER (WHERE event_type = ${filter.stage}), 0)::int`
    : Prisma.sql`greatest(
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0),
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'MATCHED'), 0),
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PICKED_UP'), 0),
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PARTIAL_DELIVERY'), 0),
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'DELIVERED'), 0),
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'CANCELLED'), 0)
      )::int`;

  const stageFilterSql = filter.stage
    ? Prisma.sql`AND event_type = ${filter.stage}`
    : Prisma.empty;

  // Coverage & pre-pagination totals (before LIMIT!)
  const [cov] = (await tx.$queryRaw`
    WITH grouped AS (
      SELECT
        ${periodExpr} AS bucket,
        oc, dc, origin_geo_id, destination_geo_id, origin, destination,
        origin_district, destination_district, origin_osb, destination_osb,
        category_code, product_code, product_label, vehicle, mode, currency,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS n,
        coalesce(sum(declared_weight_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS decl_cnt,
        ${activeStageSql} AS active_n
      FROM fie_bucket_rollup_v3
      WHERE ${whereSql} ${stageFilterSql}
      GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17
    )
    SELECT
      count(*) FILTER (WHERE active_n >= 5)::int AS visible_cells,
      count(*) FILTER (WHERE active_n > 0 AND active_n < 5)::int AS suppressed_cells,
      coalesce(sum(active_n) FILTER (WHERE active_n > 0 AND active_n < 5), 0)::int AS suppressed_listings,
      coalesce(sum(decl_cnt) FILTER (WHERE active_n >= 5), 0)::int AS known_cnt,
      coalesce(sum(greatest(n - decl_cnt, 0)) FILTER (WHERE active_n >= 5), 0)::int AS unknown_cnt,
      count(DISTINCT nullif(origin_district, ''))::int AS d_orig,
      count(DISTINCT nullif(origin_osb, ''))::int AS o_orig
    FROM grouped
  `) as Array<{
    visible_cells: number;
    suppressed_cells: number;
    suppressed_listings: number;
    known_cnt: number;
    unknown_cnt: number;
    d_orig: number;
    o_orig: number;
  }>;

  // Paginated visible cells
  const rows = (await tx.$queryRaw`
    WITH grouped AS (
      SELECT
        ${periodExpr} AS bucket,
        oc, dc,
        origin_geo_id AS "originGeoId",
        destination_geo_id AS "destinationGeoId",
        origin, destination,
        origin_district AS "originDistrict",
        destination_district AS "destinationDistrict",
        origin_osb AS "originOsb",
        destination_osb AS "destinationOsb",
        category_code AS "categoryCode",
        product_code AS "productCode",
        product_label AS product,
        nullif(vehicle, '') AS vehicle,
        mode, currency,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS n,
        coalesce(sum(declared_weight_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS known,
        sum(declared_weight_kg) FILTER (WHERE event_type = 'ADVERTISED')::double precision AS kg,
        sum(declared_weight_kg) FILTER (WHERE event_type = 'ADVERTISED')::double precision AS "declaredKg",
        sum(measured_weight_kg) FILTER (WHERE event_type = 'DELIVERED')::double precision AS "measuredKg",
        coalesce(sum(offer_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS offers,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS matched,
        sum(declared_weight_kg) FILTER (WHERE event_type = 'MATCHED')::double precision AS "matchedKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PICKED_UP'), 0)::int AS started,
        sum(measured_weight_kg) FILTER (WHERE event_type = 'PICKED_UP')::double precision AS "pickedUpKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PARTIAL_DELIVERY'), 0)::int AS "partialDelivered",
        sum(measured_weight_kg) FILTER (WHERE event_type = 'PARTIAL_DELIVERY')::double precision AS "partialDeliveredKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'DELIVERED'), 0)::int AS delivered,
        sum(measured_weight_kg) FILTER (WHERE event_type = 'DELIVERED')::double precision AS "deliveredKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'CANCELLED'), 0)::int AS cancelled,
        sum(declared_weight_kg) FILTER (WHERE event_type = 'CANCELLED')::double precision AS "cancelledKg",
        coalesce(sum(price_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS p_cnt,
        sum(price_sum) FILTER (WHERE event_type = 'ADVERTISED') AS p_sum,
        coalesce(sum(match_minutes_count) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS m_cnt,
        sum(match_minutes_sum) FILTER (WHERE event_type = 'MATCHED') AS m_sum,
        ${activeStageSql} AS active_n
      FROM fie_bucket_rollup_v3
      WHERE ${whereSql} ${stageFilterSql}
      GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17
    )
    SELECT
      bucket, oc, dc, "originGeoId", "destinationGeoId", origin, destination,
      "originDistrict", "destinationDistrict", "originOsb", "destinationOsb",
      "categoryCode", "productCode", product, vehicle, mode, currency,
      n, known, kg, "declaredKg", "measuredKg", offers,
      matched, "matchedKg",
      started, "pickedUpKg",
      "partialDelivered", "partialDeliveredKg",
      delivered, "deliveredKg",
      cancelled, "cancelledKg",
      CASE WHEN p_cnt >= 5 THEN round(p_sum / p_cnt, 2)::text ELSE NULL END AS rate,
      CASE WHEN m_cnt >= 5 THEN round(m_sum::numeric / m_cnt)::int ELSE NULL END AS minutes
    FROM grouped
    WHERE active_n >= 5
    ORDER BY bucket DESC, active_n DESC, "originGeoId", "destinationGeoId", "productCode", vehicle NULLS LAST, mode, currency
    LIMIT ${filter.limit} OFFSET ${offset}
  `) as FlowRow[];

  // Profiles & seasonality computed in SQL BEFORE pagination across entire filtered set (A02-05)!
  const activeStageType = filter.stage || 'ADVERTISED';
  const cityProfRaw = (await tx.$queryRaw`
    WITH out_c AS (
      SELECT origin_geo_id AS geo, origin AS name,
        coalesce(sum(distinct_listings), 0)::int AS cnt,
        coalesce(sum(declared_weight_kg), 0)::double precision AS kg
      FROM fie_bucket_rollup_v3 WHERE ${whereSql} AND event_type = ${activeStageType}
      GROUP BY 1,2
    ),
    in_c AS (
      SELECT destination_geo_id AS geo, destination AS name,
        coalesce(sum(distinct_listings), 0)::int AS cnt,
        coalesce(sum(declared_weight_kg), 0)::double precision AS kg
      FROM fie_bucket_rollup_v3 WHERE ${whereSql} AND event_type = ${activeStageType}
      GROUP BY 1,2
    )
    SELECT
      coalesce(o.geo, i.geo) AS "geoId",
      coalesce(o.name, i.name) AS name,
      coalesce(o.cnt, 0)::int AS "outboundCount",
      coalesce(o.kg, 0)::double precision AS "outboundKg",
      coalesce(i.cnt, 0)::int AS "inboundCount",
      coalesce(i.kg, 0)::double precision AS "inboundKg",
      (coalesce(o.cnt, 0) + coalesce(i.cnt, 0))::int AS "totalCount",
      (coalesce(o.kg, 0) + coalesce(i.kg, 0))::double precision AS "totalKg"
    FROM out_c o FULL OUTER JOIN in_c i ON o.geo = i.geo
    WHERE (coalesce(o.cnt, 0) + coalesce(i.cnt, 0)) >= 5
    ORDER BY "totalCount" DESC LIMIT 50
  `) as Array<Omit<ProfileEntry, 'sharePct'>>;

  const districtProfRaw = (await tx.$queryRaw`
    WITH d AS (
      SELECT origin_district AS name, sum(distinct_listings)::int AS out_n, coalesce(sum(declared_weight_kg),0)::double precision AS out_kg, 0::int AS in_n, 0::double precision AS in_kg
      FROM fie_bucket_rollup_v3 WHERE ${whereSql} AND event_type = ${activeStageType} AND origin_district <> '' GROUP BY 1
      UNION ALL
      SELECT destination_district AS name, 0::int, 0::double precision, sum(distinct_listings)::int, coalesce(sum(declared_weight_kg),0)::double precision
      FROM fie_bucket_rollup_v3 WHERE ${whereSql} AND event_type = ${activeStageType} AND destination_district <> '' GROUP BY 1
    )
    SELECT name, sum(out_n)::int AS "outboundCount", sum(out_kg)::double precision AS "outboundKg",
           sum(in_n)::int AS "inboundCount", sum(in_kg)::double precision AS "inboundKg",
           (sum(out_n)+sum(in_n))::int AS "totalCount", (sum(out_kg)+sum(in_kg))::double precision AS "totalKg"
    FROM d GROUP BY name HAVING (sum(out_n)+sum(in_n)) >= 5 ORDER BY "totalCount" DESC LIMIT 50
  `) as Array<Omit<ProfileEntry, 'sharePct'>>;

  const osbProfRaw = (await tx.$queryRaw`
    WITH d AS (
      SELECT origin_osb AS name, sum(distinct_listings)::int AS out_n, coalesce(sum(declared_weight_kg),0)::double precision AS out_kg, 0::int AS in_n, 0::double precision AS in_kg
      FROM fie_bucket_rollup_v3 WHERE ${whereSql} AND event_type = ${activeStageType} AND origin_osb <> '' GROUP BY 1
      UNION ALL
      SELECT destination_osb AS name, 0::int, 0::double precision, sum(distinct_listings)::int, coalesce(sum(declared_weight_kg),0)::double precision
      FROM fie_bucket_rollup_v3 WHERE ${whereSql} AND event_type = ${activeStageType} AND destination_osb <> '' GROUP BY 1
    )
    SELECT name, sum(out_n)::int AS "outboundCount", sum(out_kg)::double precision AS "outboundKg",
           sum(in_n)::int AS "inboundCount", sum(in_kg)::double precision AS "inboundKg",
           (sum(out_n)+sum(in_n))::int AS "totalCount", (sum(out_kg)+sum(in_kg))::double precision AS "totalKg"
    FROM d GROUP BY name HAVING (sum(out_n)+sum(in_n)) >= 5 ORDER BY "totalCount" DESC LIMIT 50
  `) as Array<Omit<ProfileEntry, 'sharePct'>>;

  const commRaw = (await tx.$queryRaw`
    SELECT
      category_code AS "categoryCode",
      product_code AS "productCode",
      product_label AS label,
      coalesce(sum(distinct_listings), 0)::int AS count,
      sum(declared_weight_kg)::double precision AS "declaredKg",
      sum(measured_weight_kg)::double precision AS "measuredKg"
    FROM fie_bucket_rollup_v3
    WHERE ${whereSql} AND event_type = ${activeStageType}
    GROUP BY 1,2,3
    HAVING coalesce(sum(distinct_listings), 0) >= 5
    ORDER BY count DESC
    LIMIT 100
  `) as Array<{
    categoryCode: string;
    productCode: string;
    label: string;
    count: number;
    declaredKg: number | null;
    measuredKg: number | null;
  }>;

  const seasonality = (await tx.$queryRaw`
    SELECT
      ${periodExpr} AS bucket,
      coalesce(sum(distinct_listings), 0)::int AS count,
      sum(declared_weight_kg)::double precision AS "declaredKg",
      sum(measured_weight_kg)::double precision AS "measuredKg"
    FROM fie_bucket_rollup_v3
    WHERE ${whereSql} AND event_type = ${activeStageType}
    GROUP BY 1
    HAVING coalesce(sum(distinct_listings), 0) >= 5
    ORDER BY 1 ASC
  `) as Array<{ bucket: string; count: number; declaredKg: number | null; measuredKg: number | null }>;

  const totalCitySum = Math.max(1, cityProfRaw.reduce((s, c) => s + c.totalCount, 0));
  const totalCommSum = Math.max(1, commRaw.reduce((s, c) => s + c.count, 0));

  const totalKnownUnknown = (cov?.known_cnt ?? 0) + (cov?.unknown_cnt ?? 0);
  const notes: string[] = [];
  if ((cov?.suppressed_cells ?? 0) > 0) notes.push('SUPPRESSED_SMALL_CELLS');
  if ((cov?.unknown_cnt ?? 0) > 0) notes.push('PARTIAL_WEIGHT_COVERAGE');
  if ((cov?.visible_cells ?? 0) > offset + rows.length) notes.push('PAGINATED_PARTIAL');
  if (pipeline.pendingOutboxBuckets > 0 || pipeline.pendingClassificationEvents > 0) {
    notes.push('PIPELINE_PENDING_REFRESH');
  }
  if (!cov?.d_orig) notes.push('DISTRICT_UNAVAILABLE');
  if (!cov?.o_orig) notes.push('OSB_UNAVAILABLE');

  return {
    rows,
    stageTotals,
    profiles: {
      cities: cityProfRaw.map((c) => ({ ...c, sharePct: Math.round((c.totalCount / totalCitySum) * 1000) / 10 })),
      districts: districtProfRaw.map((d) => ({ ...d, sharePct: Math.round((d.totalCount / totalCitySum) * 1000) / 10 })),
      osbs: osbProfRaw.map((o) => ({ ...o, sharePct: Math.round((o.totalCount / totalCitySum) * 1000) / 10 })),
      commodities: commRaw.map((c) => ({
        ...c,
        sharePct: Math.round((c.count / totalCommSum) * 1000) / 10,
      })),
    },
    seasonality,
    pipeline,
    coverage: {
      windowStart,
      windowEnd,
      period: filter.period,
      page: filter.page,
      limit: filter.limit,
      totalMatchingCells: cov?.visible_cells ?? 0,
      returnedCells: rows.length,
      truncated: (cov?.visible_cells ?? 0) > offset + rows.length,
      suppressedCells: cov?.suppressed_cells ?? 0,
      suppressedListings: cov?.suppressed_listings ?? 0,
      hasSuppressedData: (cov?.suppressed_cells ?? 0) > 0,
      knownWeightCount: cov?.known_cnt ?? 0,
      unknownWeightCount: cov?.unknown_cnt ?? 0,
      weightCoveragePct:
        totalKnownUnknown > 0 ? Math.round(((cov?.known_cnt ?? 0) / totalKnownUnknown) * 1000) / 10 : null,
      distinctDistrictCount: cov?.d_orig ?? 0,
      distinctOsbCount: cov?.o_orig ?? 0,
      minListingThreshold: 5,
      dataStatus: rows.length > 0 ? (notes.length ? 'PARTIAL' : 'LIVE') : 'UNAVAILABLE',
      notes,
    },
  };
}

/**
 * Privacy-guarded platform aggregates (A02-03):
 * - Enforces coarse grain (month/year only; NO day/week/district/osb slicing)
 * - Enforces distinct-org >= 5 AND listing >= 5 SEPARATELY per stage AND per metric (rate/kg/minutes)
 * - Never returns exact suppressed counts or complementary totals
 * - Tracks query-release budget against overlapping filter differencing probes
 */
export async function queryPlatformAggregates(
  tx: Prisma.TransactionClient,
  actorId: string,
  purpose: string,
  filter: RollupFilter,
): Promise<{
  rows: FlowRow[];
  stageTotals: StageSummary[];
  coverage: CoverageMetadata;
  differencingProtectedTotalListings: number | null;
}> {
  if (filter.period === 'day' || filter.period === 'week') {
    throw new BadRequestException({
      code: 'COARSE_GRAIN_REQUIRED',
      message: 'Platform geneli analitikte yalnızca ay veya yıl kırılımı kullanılabilir.',
    });
  }
  if (filter.district || filter.osb) {
    throw new BadRequestException({
      code: 'FINE_GEO_BLOCKED',
      message: 'Platform geneli analitikte ilçe veya OSB kırılımı gizlilik nedeniyle kapalıdır.',
    });
  }
  if (filter.q && filter.q.trim()) {
    throw new BadRequestException({
      code: 'FREE_TEXT_PROBE_BLOCKED',
      message: 'Platform geneli analitikte serbest metin arama gizlilik nedeniyle kapalıdır.',
    });
  }

  if (filter.page > 1) {
    throw new BadRequestException({
      code: 'PLATFORM_PAGINATION_DISABLED',
      message: 'Platform geneli analitikte sayfa arası fark (differencing) riski nedeniyle yalnızca 1. sayfa desteklenir.',
    });
  }

  // F05: Canonicalize ALL effective filters in the privacy budget hash
  const filterHash = createHash('sha256')
    .update(
      JSON.stringify({
        period: filter.period,
        city: filter.city ?? '',
        direction: filter.direction ?? 'both',
        stage: filter.stage ?? '',
        category: filter.category ?? '',
        product: filter.product ?? '',
        mode: filter.mode ?? '',
        vehicle: filter.vehicle ?? '',
        dateFrom: filter.dateFrom ?? '',
        dateTo: filter.dateTo ?? '',
        page: 1,
      }),
    )
    .digest('hex');

  // Overlapping filter probing budget (max 25 distinct filter shapes per 5 min window per user)
  const [recent] = (await tx.$queryRaw`
    SELECT count(DISTINCT filter_hash)::int AS cnt
    FROM platform_privacy_audit_v2
    WHERE actor_id = ${actorId}::uuid
      AND queried_at >= now() - interval '5 minutes'
      AND filter_hash <> ${filterHash}
  `) as Array<{ cnt: number }>;

  if ((recent?.cnt ?? 0) >= 25) {
    throw new HttpException(
      {
        code: 'PRIVACY_BUDGET_EXCEEDED',
        message: 'Kısa sürede çok fazla farklı filtre sorgusu yapıldı; lütfen 5 dakika sonra tekrar deneyin.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  const { conditions, windowStart, windowEnd } = buildWhereConditions(null, filter);
  const whereSql = Prisma.join(conditions, ' AND ');
  const MIN_ORGS = 5;
  const MIN_LISTINGS = 5;
  const periodExpr = periodSqlExpr(filter.period);

  const stageFilterSql = filter.stage
    ? Prisma.sql`AND event_type = ${filter.stage}`
    : Prisma.empty;
  const headlineEventType = filter.stage || 'ADVERTISED';

  const [headline] = (await tx.$queryRaw`
    SELECT
      count(DISTINCT tenant)::int AS total_orgs,
      coalesce(sum(distinct_listings), 0)::int AS total_listings
    FROM fie_bucket_rollup_v3
    WHERE ${whereSql} AND event_type = ${headlineEventType}
  `) as Array<{ total_orgs: number; total_listings: number }>;

  if ((headline?.total_orgs ?? 0) < MIN_ORGS || (headline?.total_listings ?? 0) < MIN_LISTINGS) {
    await tx.$executeRaw`
      INSERT INTO platform_privacy_audit_v2 (actor_id, purpose, filter_hash, period_grain, row_count, has_suppressed)
      VALUES (${actorId}::uuid, ${purpose}, ${filterHash}, ${filter.period}, 0, true)
    `;
    return {
      rows: [],
      stageTotals: [],
      differencingProtectedTotalListings: null,
      coverage: {
        windowStart,
        windowEnd,
        period: filter.period,
        page: 1,
        limit: filter.limit,
        totalMatchingCells: 0,
        returnedCells: 0,
        truncated: false,
        suppressedCells: null,
        suppressedListings: null,
        hasSuppressedData: (headline?.total_listings ?? 0) > 0,
        knownWeightCount: 0,
        unknownWeightCount: 0,
        weightCoveragePct: null,
        distinctDistrictCount: 0,
        distinctOsbCount: 0,
        differencingProtected: true,
        privacyModel: 'AGGREGATED_PRIVACY_GUARDED_K5_PER_METRIC',
        minOrgThreshold: MIN_ORGS,
        minListingThreshold: MIN_LISTINGS,
        dataStatus: 'UNAVAILABLE',
        notes: ['INSUFFICIENT_DISTINCT_ORGANIZATIONS', 'DIFFERENCING_PROTECTED'],
      },
    };
  }

  const platformCap = Math.min(filter.limit, 200);
  const rawRowsWithProbe = (await tx.$queryRaw`
    WITH grouped AS (
      SELECT
        ${periodExpr} AS bucket,
        oc, dc,
        origin_geo_id AS "originGeoId",
        destination_geo_id AS "destinationGeoId",
        origin, destination,
        ''::varchar(120) AS "originDistrict",
        ''::varchar(120) AS "destinationDistrict",
        ''::varchar(120) AS "originOsb",
        ''::varchar(120) AS "destinationOsb",
        category_code AS "categoryCode",
        product_code AS "productCode",
        product_label AS product,
        nullif(vehicle, '') AS vehicle,
        mode, currency,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'ADVERTISED')::int AS adv_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'ADVERTISED' AND declared_weight_count > 0)::int AS dw_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'ADVERTISED' AND price_count > 0)::int AS pr_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'MATCHED')::int AS ma_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'MATCHED' AND match_minutes_count > 0)::int AS mm_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'PICKED_UP')::int AS pu_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'DELIVERED')::int AS dl_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'DELIVERED' AND measured_weight_count > 0)::int AS mw_orgs,
        count(DISTINCT tenant) FILTER (WHERE event_type = 'CANCELLED')::int AS ca_orgs,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS n,
        coalesce(sum(declared_weight_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS known,
        sum(declared_weight_kg) FILTER (WHERE event_type = 'ADVERTISED')::double precision AS kg,
        sum(measured_weight_kg) FILTER (WHERE event_type = 'DELIVERED')::double precision AS mw_kg,
        coalesce(sum(offer_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS offers,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS matched,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PICKED_UP'), 0)::int AS started,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'DELIVERED'), 0)::int AS delivered,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'CANCELLED'), 0)::int AS cancelled,
        coalesce(sum(price_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS p_cnt,
        sum(price_sum) FILTER (WHERE event_type = 'ADVERTISED') AS p_sum,
        coalesce(sum(match_minutes_count) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS m_cnt,
        sum(match_minutes_sum) FILTER (WHERE event_type = 'MATCHED') AS m_sum
      FROM fie_bucket_rollup_v3
      WHERE ${whereSql} ${stageFilterSql}
      GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17
    )
    SELECT
      bucket, oc, dc, "originGeoId", "destinationGeoId", origin, destination,
      "originDistrict", "destinationDistrict", "originOsb", "destinationOsb",
      "categoryCode", "productCode", product, vehicle, mode, currency,
      n,
      CASE WHEN dw_orgs >= ${MIN_ORGS} AND known >= ${MIN_LISTINGS} THEN known ELSE 0 END AS known,
      CASE WHEN dw_orgs >= ${MIN_ORGS} AND known >= ${MIN_LISTINGS} THEN kg ELSE NULL END AS kg,
      CASE WHEN dw_orgs >= ${MIN_ORGS} AND known >= ${MIN_LISTINGS} THEN kg ELSE NULL END AS "declaredKg",
      CASE WHEN mw_orgs >= ${MIN_ORGS} THEN mw_kg ELSE NULL END AS "measuredKg",
      offers,
      CASE WHEN ma_orgs >= ${MIN_ORGS} AND matched >= ${MIN_LISTINGS} THEN matched ELSE 0 END AS matched,
      NULL::double precision AS "matchedKg",
      CASE WHEN pu_orgs >= ${MIN_ORGS} AND started >= ${MIN_LISTINGS} THEN started ELSE 0 END AS started,
      NULL::double precision AS "pickedUpKg",
      0::int AS "partialDelivered",
      NULL::double precision AS "partialDeliveredKg",
      CASE WHEN dl_orgs >= ${MIN_ORGS} AND delivered >= ${MIN_LISTINGS} THEN delivered ELSE 0 END AS delivered,
      CASE WHEN mw_orgs >= ${MIN_ORGS} THEN mw_kg ELSE NULL END AS "deliveredKg",
      CASE WHEN ca_orgs >= ${MIN_ORGS} AND cancelled >= ${MIN_LISTINGS} THEN cancelled ELSE 0 END AS cancelled,
      NULL::double precision AS "cancelledKg",
      CASE WHEN pr_orgs >= ${MIN_ORGS} AND p_cnt >= ${MIN_LISTINGS} THEN round(p_sum / p_cnt, 2)::text ELSE NULL END AS rate,
      CASE WHEN mm_orgs >= ${MIN_ORGS} AND m_cnt >= ${MIN_LISTINGS} THEN round(m_sum::numeric / m_cnt)::int ELSE NULL END AS minutes,
      adv_orgs AS "distinctOrgs"
    FROM grouped
    WHERE (
      ${filter.stage === 'MATCHED'
        ? Prisma.sql`ma_orgs >= ${MIN_ORGS} AND matched >= ${MIN_LISTINGS}`
        : filter.stage === 'PICKED_UP'
          ? Prisma.sql`pu_orgs >= ${MIN_ORGS} AND started >= ${MIN_LISTINGS}`
          : filter.stage === 'DELIVERED'
            ? Prisma.sql`dl_orgs >= ${MIN_ORGS} AND delivered >= ${MIN_LISTINGS}`
            : filter.stage === 'CANCELLED'
              ? Prisma.sql`ca_orgs >= ${MIN_ORGS} AND cancelled >= ${MIN_LISTINGS}`
              : filter.stage === 'PARTIAL_DELIVERY'
                ? Prisma.sql`false`
                : Prisma.sql`adv_orgs >= ${MIN_ORGS} AND n >= ${MIN_LISTINGS}`}
    )
    ORDER BY bucket DESC, n DESC, "originGeoId", "destinationGeoId", "productCode"
    LIMIT ${platformCap + 1}
  `) as FlowRow[];
  const platformTruncated = rawRowsWithProbe.length > platformCap;
  const rawRows = rawRowsWithProbe.slice(0, platformCap);

  // Separate truncation from suppression accurately using pre-LIMIT eligible counts
  const [elig] = (await tx.$queryRaw`
    WITH g AS (
      SELECT
        ${periodExpr} AS bucket,
        oc, dc, origin_geo_id, destination_geo_id, origin, destination,
        category_code, product_code, product_label, nullif(vehicle, '') AS vehicle, mode, currency,
        count(DISTINCT tenant) FILTER (WHERE event_type = ${headlineEventType})::int AS orgs,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = ${headlineEventType}), 0)::int AS cnt
      FROM fie_bucket_rollup_v3
      WHERE ${whereSql} ${stageFilterSql}
      GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13
    )
    SELECT
      count(*) FILTER (WHERE orgs >= ${MIN_ORGS} AND cnt >= ${MIN_LISTINGS})::int AS eligible_cells,
      coalesce(sum(cnt) FILTER (WHERE orgs >= ${MIN_ORGS} AND cnt >= ${MIN_LISTINGS}), 0)::int AS eligible_listings
    FROM g
  `) as Array<{ eligible_cells: number; eligible_listings: number }>;

  const visibleListings = rawRows.reduce((s, r) => s + r.n, 0);
  const hasSuppressedData = (elig?.eligible_listings ?? 0) < (headline?.total_listings ?? 0);
  // NEVER expose complementary total when ANY suppression occurs (eliminates differencing!)
  const safeTotal = hasSuppressedData ? null : headline.total_listings;

  const rawStages = (await tx.$queryRaw`
    SELECT
      event_type AS stage,
      count(DISTINCT tenant)::int AS orgs,
      count(DISTINCT ${periodExpr})::int AS "eventBucketCount",
      coalesce(sum(distinct_listings), 0)::int AS count,
      count(DISTINCT tenant) FILTER (WHERE declared_weight_count > 0)::int AS dw_orgs,
      coalesce(sum(declared_weight_count), 0)::int AS "declaredWeightCount",
      sum(declared_weight_kg)::double precision AS "declaredKg",
      count(DISTINCT tenant) FILTER (WHERE measured_weight_count > 0)::int AS mw_orgs,
      coalesce(sum(measured_weight_count), 0)::int AS "measuredWeightCount",
      sum(measured_weight_kg)::double precision AS "measuredKg"
    FROM fie_bucket_rollup_v3
    WHERE ${whereSql}
    GROUP BY event_type
    ORDER BY event_type
  `) as Array<{
    stage: string;
    orgs: number;
    eventBucketCount: number;
    count: number;
    dw_orgs: number;
    declaredWeightCount: number;
    declaredKg: number | null;
    mw_orgs: number;
    measuredWeightCount: number;
    measuredKg: number | null;
  }>;

  const stageTotals: StageSummary[] = rawStages
    .filter((s) => s.orgs >= MIN_ORGS && s.count >= MIN_LISTINGS)
    .map((s) => {
      const okDecl = s.dw_orgs >= MIN_ORGS && s.declaredWeightCount >= MIN_LISTINGS;
      const okMeas = s.mw_orgs >= MIN_ORGS && s.measuredWeightCount >= MIN_LISTINGS;
      const isActual = s.stage === 'PICKED_UP' || s.stage === 'DELIVERED' || s.stage === 'PARTIAL_DELIVERY';
      const dispKg = isActual ? (okMeas ? s.measuredKg : null) : (okDecl ? s.declaredKg : null);
      return {
        stage: s.stage,
        eventBucketCount: s.eventBucketCount,
        count: s.count,
        declaredWeightCount: okDecl ? s.declaredWeightCount : 0,
        declaredKg: okDecl ? s.declaredKg : null,
        measuredWeightCount: okMeas ? s.measuredWeightCount : 0,
        measuredKg: okMeas ? s.measuredKg : null,
        knownWeightCount: isActual ? (okMeas ? s.measuredWeightCount : 0) : (okDecl ? s.declaredWeightCount : 0),
        knownKg: dispKg,
        tonnes: dispKg !== null ? Math.round((dispKg / 1000) * 100) / 100 : null,
      };
    });

  await tx.$executeRaw`
    INSERT INTO platform_privacy_audit_v2 (actor_id, purpose, filter_hash, period_grain, row_count, has_suppressed)
    VALUES (${actorId}::uuid, ${purpose}, ${filterHash}, ${filter.period}, ${rawRows.length}, ${hasSuppressedData})
  `;

  const notes: string[] = ['AGGREGATED_PRIVACY_GUARDED_K5_PER_METRIC'];
  if (hasSuppressedData) notes.push('SUPPRESSED_DATA_AND_TOTAL_WITHHELD');
  if (platformTruncated) notes.push('TRUNCATED_FIRST_PAGE_ONLY');

  return {
    rows: rawRows,
    stageTotals,
    differencingProtectedTotalListings: safeTotal,
    coverage: {
      windowStart,
      windowEnd,
      period: filter.period,
      page: 1,
      limit: Math.min(filter.limit, 200),
      totalMatchingCells: hasSuppressedData ? rawRows.length : (elig?.eligible_cells ?? rawRows.length),
      returnedCells: rawRows.length,
      truncated: platformTruncated,
      suppressedCells: null, // Explicitly withheld (A02-03)
      suppressedListings: null, // Explicitly withheld (A02-03)
      hasSuppressedData,
      knownWeightCount: rawRows.reduce((s, r) => s + r.known, 0),
      unknownWeightCount: rawRows.reduce((s, r) => s + Math.max(0, r.n - r.known), 0),
      weightCoveragePct:
        visibleListings > 0
          ? Math.round((rawRows.reduce((s, r) => s + r.known, 0) / visibleListings) * 1000) / 10
          : null,
      distinctDistrictCount: 0,
      distinctOsbCount: 0,
      differencingProtected: true,
      privacyModel: 'AGGREGATED_PRIVACY_GUARDED_K5_PER_METRIC',
      minOrgThreshold: MIN_ORGS,
      minListingThreshold: MIN_LISTINGS,
      dataStatus: rawRows.length > 0 ? 'PARTIAL' : 'UNAVAILABLE',
      notes,
    },
  };
}
