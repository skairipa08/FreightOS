import { Prisma } from '@prisma/client';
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
  kg: number | null;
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
  eventMonthCount: number;
  count: number;
  knownWeightCount: number;
  knownKg: number | null;
  tonnes: number | null;
}

export interface ProfileEntry {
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
  page: number;
  limit: number;
  totalMatchingCells: number;
  returnedCells: number;
  truncated: boolean;
  suppressedCells: number;
  suppressedListings: number;
  knownWeightCount: number;
  unknownWeightCount: number;
  weightCoveragePct: number | null;
  distinctDistrictCount: number;
  distinctOsbCount: number;
  differencingProtected?: boolean;
  minOrgThreshold?: number;
  minListingThreshold: number;
  dataStatus: 'LIVE' | 'PARTIAL' | 'UNAVAILABLE';
  notes: string[];
}

export async function ensureClassified(
  tx: Prisma.TransactionClient,
  tenant: string | null,
): Promise<number> {
  const pending = (await tx.$queryRaw`
    SELECT event_key, tenant, category_norm, title_norm
    FROM fie_lifecycle_events_v2
    WHERE classification_pending = true
      AND (${tenant}::uuid IS NULL OR tenant = ${tenant}::uuid)
    LIMIT 2000
  `) as Array<{
    event_key: string;
    tenant: string;
    category_norm: string;
    title_norm: string;
  }>;

  if (!pending.length) return 0;

  const tenantIds = Array.from(new Set(pending.map((p) => p.tenant)));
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

  const touchedTenants = new Set<string>();
  for (const row of pending) {
    const result = classifyCommodity(
      row.category_norm,
      row.title_norm,
      dictByTenant.get(row.tenant),
    );
    await tx.$executeRaw`
      UPDATE fie_lifecycle_events_v2
      SET product_code = ${result.code},
          category_code = ${result.categoryCode},
          product_label = ${result.label},
          taxonomy_version = ${TAXONOMY_VERSION},
          classification_pending = false
      WHERE event_key = ${row.event_key}
    `;
    touchedTenants.add(row.tenant);
  }

  for (const tid of touchedTenants) {
    await tx.$executeRaw`SELECT fie_refresh_rollup_v2(${tid}::uuid)`;
  }

  return pending.length;
}

function buildWhereConditions(
  tenant: string | null,
  filter: RollupFilter,
): { conditions: Prisma.Sql[]; windowStart: string; windowEnd: string } {
  const now = new Date();
  const winStartDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 35, 1),
  );
  const windowStart = filter.dateFrom || winStartDate.toISOString().slice(0, 10);
  const windowEnd = filter.dateTo || now.toISOString().slice(0, 10);

  const conditions: Prisma.Sql[] = [
    Prisma.sql`event_month >= date_trunc('month', ${windowStart}::date)::date`,
    Prisma.sql`event_month <= date_trunc('month', ${windowEnd}::date)::date`,
  ];

  if (tenant) {
    conditions.push(Prisma.sql`tenant = ${tenant}::uuid`);
  }

  if (filter.city) {
    const c = filter.city.trim();
    if (filter.direction === 'outbound') {
      conditions.push(Prisma.sql`origin = ${c}`);
    } else if (filter.direction === 'inbound') {
      conditions.push(Prisma.sql`destination = ${c}`);
    } else {
      conditions.push(Prisma.sql`(origin = ${c} OR destination = ${c})`);
    }
  }

  if (filter.district) {
    const d = filter.district.trim();
    conditions.push(
      Prisma.sql`(origin_district = ${d} OR destination_district = ${d})`,
    );
  }

  if (filter.osb) {
    const o = filter.osb.trim();
    conditions.push(Prisma.sql`(origin_osb = ${o} OR destination_osb = ${o})`);
  }

  if (filter.category) {
    const cat = filter.category.trim();
    conditions.push(Prisma.sql`category_code = ${cat}`);
  }

  if (filter.product) {
    const prod = filter.product.trim();
    conditions.push(
      Prisma.sql`(product_code = ${prod} OR product_label = ${prod})`,
    );
  }

  if (filter.vehicle) {
    conditions.push(Prisma.sql`vehicle = ${filter.vehicle.trim()}`);
  }

  if (filter.mode) {
    conditions.push(Prisma.sql`mode = ${filter.mode.trim()}`);
  }

  if (filter.q && filter.q.trim()) {
    const pat = `%${filter.q.trim().toLocaleLowerCase('tr')}%`;
    conditions.push(
      Prisma.sql`lower(concat_ws(' ', origin, destination, origin_district, destination_district, origin_osb, destination_osb, product_label, category_code, product_code, vehicle, mode, oc, dc)) LIKE ${pat}`,
    );
  }

  return { conditions, windowStart, windowEnd };
}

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
      knownKg: number | null;
      sharePct: number;
    }>;
  };
  coverage: CoverageMetadata;
}> {
  await ensureClassified(tx, tenant);
  const { conditions, windowStart, windowEnd } = buildWhereConditions(
    tenant,
    filter,
  );
  const whereSql = Prisma.join(conditions, ' AND ');
  const periodExpr =
    filter.period === 'year'
      ? Prisma.sql`to_char(date_trunc('year', event_month), 'YYYY-MM-DD')`
      : Prisma.sql`to_char(event_month, 'YYYY-MM-DD')`;

  const stageFilterSql = filter.stage
    ? Prisma.sql`AND event_type = ${filter.stage}`
    : Prisma.empty;

  const offset = (filter.page - 1) * filter.limit;

  // Separate lifecycle stage totals keyed by actual event_month (never summed together)
  const rawStages = (await tx.$queryRaw`
    SELECT
      event_type AS stage,
      count(DISTINCT event_month)::int AS "eventMonthCount",
      coalesce(sum(distinct_listings), 0)::int AS count,
      coalesce(sum(known_weight_count), 0)::int AS "knownWeightCount",
      sum(known_weight_kg)::double precision AS "knownKg"
    FROM fie_daily_rollup_v2
    WHERE ${whereSql}
    GROUP BY event_type
    ORDER BY event_type
  `) as Array<{
    stage: string;
    eventMonthCount: number;
    count: number;
    knownWeightCount: number;
    knownKg: number | null;
  }>;

  const stageTotals: StageSummary[] = rawStages.map((s) => ({
    stage: s.stage,
    eventMonthCount: s.eventMonthCount,
    count: s.count >= 5 ? s.count : 0,
    knownWeightCount: s.count >= 5 ? s.knownWeightCount : 0,
    knownKg: s.count >= 5 && s.knownKg !== null ? s.knownKg : null,
    tonnes:
      s.count >= 5 && s.knownKg !== null
        ? Math.round((s.knownKg / 1000) * 100) / 100
        : null,
  }));

  // Coverage & suppression accounting (before LIMIT)
  const coverageRow = (
    await tx.$queryRaw`
      WITH grouped AS (
        SELECT
          ${periodExpr} AS bucket,
          oc, dc, origin, destination,
          origin_district, destination_district,
          origin_osb, destination_osb,
          category_code, product_code, product_label,
          vehicle, mode, currency,
          coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS n,
          coalesce(sum(known_weight_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS known_cnt,
          coalesce(sum(distinct_listings) FILTER (WHERE ${filter.stage ? Prisma.sql`event_type = ${filter.stage}` : Prisma.sql`event_type = 'ADVERTISED'`}), 0)::int AS active_n
        FROM fie_daily_rollup_v2
        WHERE ${whereSql} ${stageFilterSql}
        GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15
      )
      SELECT
        count(*) FILTER (WHERE active_n >= 5)::int AS visible_cells,
        count(*) FILTER (WHERE active_n > 0 AND active_n < 5)::int AS suppressed_cells,
        coalesce(sum(active_n) FILTER (WHERE active_n > 0 AND active_n < 5), 0)::int AS suppressed_listings,
        coalesce(sum(known_cnt) FILTER (WHERE active_n >= 5), 0)::int AS known_cnt,
        coalesce(sum(greatest(n - known_cnt, 0)) FILTER (WHERE active_n >= 5), 0)::int AS unknown_cnt,
        count(DISTINCT nullif(origin_district, ''))::int AS d_orig,
        count(DISTINCT nullif(origin_osb, ''))::int AS o_orig
      FROM grouped
    `
  ) as Array<{
    visible_cells: number;
    suppressed_cells: number;
    suppressed_listings: number;
    known_cnt: number;
    unknown_cnt: number;
    d_orig: number;
    o_orig: number;
  }>;

  const cov = coverageRow[0] ?? {
    visible_cells: 0,
    suppressed_cells: 0,
    suppressed_listings: 0,
    known_cnt: 0,
    unknown_cnt: 0,
    d_orig: 0,
    o_orig: 0,
  };

  // Indexed filtered query with HAVING threshold & pagination applied AFTER filter, BEFORE LIMIT
  const rows = (await tx.$queryRaw`
    WITH grouped AS (
      SELECT
        ${periodExpr} AS bucket,
        oc, dc, origin, destination,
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
        coalesce(sum(known_weight_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS known,
        sum(known_weight_kg) FILTER (WHERE event_type = 'ADVERTISED')::double precision AS kg,
        coalesce(sum(offer_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS offers,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS matched,
        sum(known_weight_kg) FILTER (WHERE event_type = 'MATCHED')::double precision AS "matchedKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PICKED_UP'), 0)::int AS started,
        sum(known_weight_kg) FILTER (WHERE event_type = 'PICKED_UP')::double precision AS "pickedUpKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PARTIAL_DELIVERY'), 0)::int AS "partialDelivered",
        sum(known_weight_kg) FILTER (WHERE event_type = 'PARTIAL_DELIVERY')::double precision AS "partialDeliveredKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'DELIVERED'), 0)::int AS delivered,
        sum(known_weight_kg) FILTER (WHERE event_type = 'DELIVERED')::double precision AS "deliveredKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'CANCELLED'), 0)::int AS cancelled,
        sum(known_weight_kg) FILTER (WHERE event_type = 'CANCELLED')::double precision AS "cancelledKg",
        coalesce(sum(price_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS p_cnt,
        sum(price_sum) FILTER (WHERE event_type = 'ADVERTISED') AS p_sum,
        coalesce(sum(match_minutes_count) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS m_cnt,
        sum(match_minutes_sum) FILTER (WHERE event_type = 'MATCHED') AS m_sum,
        coalesce(sum(distinct_listings) FILTER (WHERE ${filter.stage ? Prisma.sql`event_type = ${filter.stage}` : Prisma.sql`event_type = 'ADVERTISED'`}), 0)::int AS active_n
      FROM fie_daily_rollup_v2
      WHERE ${whereSql} ${stageFilterSql}
      GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15
    )
    SELECT
      bucket, oc, dc, origin, destination,
      "originDistrict", "destinationDistrict", "originOsb", "destinationOsb",
      "categoryCode", "productCode", product, vehicle, mode, currency,
      n, known, kg, offers,
      matched, "matchedKg",
      started, "pickedUpKg",
      "partialDelivered", "partialDeliveredKg",
      delivered, "deliveredKg",
      cancelled, "cancelledKg",
      CASE WHEN p_cnt >= 5 THEN round(p_sum / p_cnt, 2)::text ELSE NULL END AS rate,
      CASE WHEN m_cnt >= 5 THEN round(m_sum::numeric / m_cnt)::int ELSE NULL END AS minutes
    FROM grouped
    WHERE active_n >= 5
    ORDER BY bucket DESC, active_n DESC, oc, dc, origin, destination, "productCode", vehicle NULLS LAST, mode, currency
    LIMIT ${filter.limit} OFFSET ${offset}
  `) as FlowRow[];

  const totalVisibleListings = rows.reduce((acc, r) => acc + r.n, 0);
  const cityMap = new Map<string, ProfileEntry>();
  const districtMap = new Map<string, ProfileEntry>();
  const osbMap = new Map<string, ProfileEntry>();
  const commMap = new Map<
    string,
    { categoryCode: string; productCode: string; label: string; count: number; knownKg: number; hasKg: boolean }
  >();

  const bump = (
    map: Map<string, ProfileEntry>,
    name: string,
    dir: 'out' | 'in',
    n: number,
    kg: number,
  ) => {
    if (!name) return;
    let entry = map.get(name);
    if (!entry) {
      entry = {
        name,
        outboundCount: 0,
        outboundKg: 0,
        inboundCount: 0,
        inboundKg: 0,
        totalCount: 0,
        totalKg: 0,
        sharePct: 0,
      };
      map.set(name, entry);
    }
    if (dir === 'out') {
      entry.outboundCount += n;
      entry.outboundKg += kg;
    } else {
      entry.inboundCount += n;
      entry.inboundKg += kg;
    }
    entry.totalCount += n;
    entry.totalKg += kg;
  };

  for (const r of rows) {
    const kg = r.kg ?? 0;
    bump(cityMap, r.origin, 'out', r.n, kg);
    bump(cityMap, r.destination, 'in', r.n, kg);
    if (r.originDistrict) bump(districtMap, r.originDistrict, 'out', r.n, kg);
    if (r.destinationDistrict) bump(districtMap, r.destinationDistrict, 'in', r.n, kg);
    if (r.originOsb) bump(osbMap, r.originOsb, 'out', r.n, kg);
    if (r.destinationOsb) bump(osbMap, r.destinationOsb, 'in', r.n, kg);

    const existing = commMap.get(r.productCode);
    if (existing) {
      existing.count += r.n;
      if (r.kg !== null) {
        existing.knownKg += r.kg;
        existing.hasKg = true;
      }
    } else {
      commMap.set(r.productCode, {
        categoryCode: r.categoryCode,
        productCode: r.productCode,
        label: r.product,
        count: r.n,
        knownKg: r.kg ?? 0,
        hasKg: r.kg !== null,
      });
    }
  }

  const finalizeProfiles = (map: Map<string, ProfileEntry>): ProfileEntry[] =>
    Array.from(map.values())
      .map((p) => ({
        ...p,
        sharePct: totalVisibleListings > 0 ? Math.round((p.totalCount / (totalVisibleListings * 2)) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.totalCount - a.totalCount)
      .slice(0, 50);

  const totalKnownUnknown = cov.known_cnt + cov.unknown_cnt;
  const notes: string[] = [];
  if (cov.suppressed_cells > 0) notes.push('SUPPRESSED_SMALL_CELLS');
  if (cov.unknown_cnt > 0) notes.push('PARTIAL_WEIGHT_COVERAGE');
  if (cov.visible_cells > filter.page * filter.limit) notes.push('PAGINATED_PARTIAL');
  if (!cov.d_orig) notes.push('DISTRICT_UNAVAILABLE');
  if (!cov.o_orig) notes.push('OSB_UNAVAILABLE');

  return {
    rows,
    stageTotals,
    profiles: {
      cities: finalizeProfiles(cityMap),
      districts: finalizeProfiles(districtMap),
      osbs: finalizeProfiles(osbMap),
      commodities: Array.from(commMap.values())
        .map((c) => ({
          categoryCode: c.categoryCode,
          productCode: c.productCode,
          label: c.label,
          count: c.count,
          knownKg: c.hasKg ? c.knownKg : null,
          sharePct: totalVisibleListings > 0 ? Math.round((c.count / totalVisibleListings) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.count - a.count),
    },
    coverage: {
      windowStart,
      windowEnd,
      page: filter.page,
      limit: filter.limit,
      totalMatchingCells: cov.visible_cells,
      returnedCells: rows.length,
      truncated: cov.visible_cells > offset + rows.length,
      suppressedCells: cov.suppressed_cells,
      suppressedListings: cov.suppressed_listings,
      knownWeightCount: cov.known_cnt,
      unknownWeightCount: cov.unknown_cnt,
      weightCoveragePct:
        totalKnownUnknown > 0 ? Math.round((cov.known_cnt / totalKnownUnknown) * 1000) / 10 : null,
      distinctDistrictCount: cov.d_orig,
      distinctOsbCount: cov.o_orig,
      minListingThreshold: 5,
      dataStatus: rows.length > 0 ? (notes.length ? 'PARTIAL' : 'LIVE') : 'UNAVAILABLE',
      notes,
    },
  };
}

/**
 * Separately authorized platform-wide aggregates with strict k-anonymity (distinct orgs >= 5,
 * distinct listings >= 5) and complementary differencing protection.
 * Never exposes organization IDs, titles, descriptions, plates or precise coordinates.
 */
export async function queryPlatformAggregates(
  tx: Prisma.TransactionClient,
  filter: RollupFilter,
): Promise<{
  rows: FlowRow[];
  stageTotals: StageSummary[];
  coverage: CoverageMetadata;
  differencingProtectedTotalListings: number | null;
}> {
  await ensureClassified(tx, null);
  const { conditions, windowStart, windowEnd } = buildWhereConditions(
    null,
    filter,
  );
  const whereSql = Prisma.join(conditions, ' AND ');
  const MIN_ORGS = 5;
  const MIN_LISTINGS = 5;
  const offset = (filter.page - 1) * filter.limit;

  const headline = (
    await tx.$queryRaw`
      SELECT
        count(DISTINCT tenant)::int AS total_orgs,
        coalesce(sum(distinct_listings), 0)::int AS total_listings
      FROM fie_daily_rollup_v2
      WHERE ${whereSql} AND event_type = 'ADVERTISED'
    `
  ) as Array<{ total_orgs: number; total_listings: number }>;

  const totalOrgs = headline[0]?.total_orgs ?? 0;
  const totalListings = headline[0]?.total_listings ?? 0;

  if (totalOrgs < MIN_ORGS || totalListings < MIN_LISTINGS) {
    return {
      rows: [],
      stageTotals: [],
      differencingProtectedTotalListings: null,
      coverage: {
        windowStart,
        windowEnd,
        page: filter.page,
        limit: filter.limit,
        totalMatchingCells: 0,
        returnedCells: 0,
        truncated: false,
        suppressedCells: totalListings > 0 ? 1 : 0,
        suppressedListings: totalListings,
        knownWeightCount: 0,
        unknownWeightCount: 0,
        weightCoveragePct: null,
        distinctDistrictCount: 0,
        distinctOsbCount: 0,
        differencingProtected: true,
        minOrgThreshold: MIN_ORGS,
        minListingThreshold: MIN_LISTINGS,
        dataStatus: 'UNAVAILABLE',
        notes: ['INSUFFICIENT_DISTINCT_ORGANIZATIONS', 'DIFFERENCING_PROTECTED'],
      },
    };
  }

  const periodExpr =
    filter.period === 'year'
      ? Prisma.sql`to_char(date_trunc('year', event_month), 'YYYY-MM-DD')`
      : Prisma.sql`to_char(event_month, 'YYYY-MM-DD')`;

  const rows = (await tx.$queryRaw`
    WITH grouped AS (
      SELECT
        ${periodExpr} AS bucket,
        oc, dc, origin, destination,
        ''::varchar(120) AS "originDistrict",
        ''::varchar(120) AS "destinationDistrict",
        ''::varchar(120) AS "originOsb",
        ''::varchar(120) AS "destinationOsb",
        category_code AS "categoryCode",
        product_code AS "productCode",
        product_label AS product,
        nullif(vehicle, '') AS vehicle,
        mode, currency,
        count(DISTINCT tenant)::int AS "distinctOrgs",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS n,
        coalesce(sum(known_weight_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS known,
        sum(known_weight_kg) FILTER (WHERE event_type = 'ADVERTISED')::double precision AS kg,
        coalesce(sum(offer_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS offers,
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS matched,
        sum(known_weight_kg) FILTER (WHERE event_type = 'MATCHED')::double precision AS "matchedKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PICKED_UP'), 0)::int AS started,
        sum(known_weight_kg) FILTER (WHERE event_type = 'PICKED_UP')::double precision AS "pickedUpKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'PARTIAL_DELIVERY'), 0)::int AS "partialDelivered",
        sum(known_weight_kg) FILTER (WHERE event_type = 'PARTIAL_DELIVERY')::double precision AS "partialDeliveredKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'DELIVERED'), 0)::int AS delivered,
        sum(known_weight_kg) FILTER (WHERE event_type = 'DELIVERED')::double precision AS "deliveredKg",
        coalesce(sum(distinct_listings) FILTER (WHERE event_type = 'CANCELLED'), 0)::int AS cancelled,
        sum(known_weight_kg) FILTER (WHERE event_type = 'CANCELLED')::double precision AS "cancelledKg",
        coalesce(sum(price_count) FILTER (WHERE event_type = 'ADVERTISED'), 0)::int AS p_cnt,
        sum(price_sum) FILTER (WHERE event_type = 'ADVERTISED') AS p_sum,
        coalesce(sum(match_minutes_count) FILTER (WHERE event_type = 'MATCHED'), 0)::int AS m_cnt,
        sum(match_minutes_sum) FILTER (WHERE event_type = 'MATCHED') AS m_sum
      FROM fie_daily_rollup_v2
      WHERE ${whereSql}
      GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15
    )
    SELECT
      bucket, oc, dc, origin, destination,
      "originDistrict", "destinationDistrict", "originOsb", "destinationOsb",
      "categoryCode", "productCode", product, vehicle, mode, currency,
      n, known, kg, offers,
      matched, "matchedKg",
      started, "pickedUpKg",
      "partialDelivered", "partialDeliveredKg",
      delivered, "deliveredKg",
      cancelled, "cancelledKg",
      CASE WHEN p_cnt >= 5 THEN round(p_sum / p_cnt, 2)::text ELSE NULL END AS rate,
      CASE WHEN m_cnt >= 5 THEN round(m_sum::numeric / m_cnt)::int ELSE NULL END AS minutes,
      "distinctOrgs"
    FROM grouped
    WHERE "distinctOrgs" >= ${MIN_ORGS} AND n >= ${MIN_LISTINGS}
    ORDER BY bucket DESC, n DESC, oc, dc, origin, destination, "productCode"
    LIMIT ${filter.limit} OFFSET ${offset}
  `) as FlowRow[];

  const visibleListings = rows.reduce((s, r) => s + r.n, 0);
  const remainderListings = totalListings - visibleListings;
  const differencingRisk =
    remainderListings > 0 && remainderListings < MIN_LISTINGS;

  // Suppress complementary headline total when differencing could expose hidden small cells
  const safeTotal = differencingRisk ? null : totalListings;

  const rawStages = (await tx.$queryRaw`
    SELECT
      event_type AS stage,
      count(DISTINCT tenant)::int AS orgs,
      count(DISTINCT event_month)::int AS "eventMonthCount",
      coalesce(sum(distinct_listings), 0)::int AS count,
      coalesce(sum(known_weight_count), 0)::int AS "knownWeightCount",
      sum(known_weight_kg)::double precision AS "knownKg"
    FROM fie_daily_rollup_v2
    WHERE ${whereSql}
    GROUP BY event_type
    ORDER BY event_type
  `) as Array<{
    stage: string;
    orgs: number;
    eventMonthCount: number;
    count: number;
    knownWeightCount: number;
    knownKg: number | null;
  }>;

  const stageTotals: StageSummary[] = rawStages
    .filter((s) => s.orgs >= MIN_ORGS && s.count >= MIN_LISTINGS)
    .map((s) => ({
      stage: s.stage,
      eventMonthCount: s.eventMonthCount,
      count: s.count,
      knownWeightCount: s.knownWeightCount,
      knownKg: s.knownKg,
      tonnes:
        s.knownKg !== null ? Math.round((s.knownKg / 1000) * 100) / 100 : null,
    }));

  const notes: string[] = ['PLATFORM_K_ANONYMITY_ENFORCED'];
  if (differencingRisk) notes.push('DIFFERENCING_PROTECTED_TOTAL_SUPPRESSED');
  if (remainderListings > 0) notes.push('SUPPRESSED_SMALL_ORG_CELLS');

  return {
    rows,
    stageTotals,
    differencingProtectedTotalListings: safeTotal,
    coverage: {
      windowStart,
      windowEnd,
      page: filter.page,
      limit: filter.limit,
      totalMatchingCells: rows.length,
      returnedCells: rows.length,
      truncated: false,
      suppressedCells: remainderListings > 0 ? 1 : 0,
      suppressedListings: differencingRisk ? 0 : remainderListings,
      knownWeightCount: rows.reduce((s, r) => s + r.known, 0),
      unknownWeightCount: rows.reduce((s, r) => s + Math.max(0, r.n - r.known), 0),
      weightCoveragePct:
        visibleListings > 0
          ? Math.round((rows.reduce((s, r) => s + r.known, 0) / visibleListings) * 1000) / 10
          : null,
      distinctDistrictCount: 0,
      distinctOsbCount: 0,
      differencingProtected: true,
      minOrgThreshold: MIN_ORGS,
      minListingThreshold: MIN_LISTINGS,
      dataStatus: rows.length > 0 ? 'PARTIAL' : 'UNAVAILABLE',
      notes,
    },
  };
}
