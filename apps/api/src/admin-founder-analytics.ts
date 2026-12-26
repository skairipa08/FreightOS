import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Module,
  Query,
  Req,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { financeCurrency, termSchema } from '@freightos/contracts';
import { z } from 'zod';
import { requireAdminPermission } from './admin-auth';
import { computeSaasMetrics, type SubscriptionInput } from './admin-saas-metrics';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';

const D = (v: string | number | Prisma.Decimal | bigint | null | undefined) =>
  new Prisma.Decimal(v === null || v === undefined ? 0 : typeof v === 'bigint' ? v.toString() : v);

const decStr = (d: Prisma.Decimal, dp = 2) => d.toDecimalPlaces(dp, Prisma.Decimal.ROUND_HALF_UP).toFixed(dp);

function deltaObj(current: Prisma.Decimal | null, previous: Prisma.Decimal | null, dp = 2) {
  if (current === null || previous === null) {
    return { deltaAbs: null as string | null, deltaPct: null as string | null };
  }
  const diff = current.minus(previous);
  const pct = previous.eq(0) ? null : diff.div(previous.abs()).mul(100);
  return {
    deltaAbs: decStr(diff, dp),
    deltaPct: pct === null ? null : decStr(pct, 2),
  };
}

function intDeltaObj(current: number | null, previous: number | null) {
  if (current === null || previous === null) {
    return { deltaAbs: null as number | null, deltaPct: null as string | null };
  }
  const diff = current - previous;
  const pct = previous === 0 ? null : decStr(D(diff).div(Math.abs(previous)).mul(100), 2);
  return { deltaAbs: diff, deltaPct: pct };
}

function getExplicitInternalAdminIds(): string[] {
  const envKeys = [
    'PLATFORM_ANALYTICS_ADMIN_USER_IDS',
    'ADMIN_FINANCE_READ_USER_IDS',
    'ADMIN_FINANCE_WRITE_USER_IDS',
    'ADMIN_FINANCE_APPROVE_USER_IDS',
    'ADMIN_DOMAIN_EVENTS_USER_IDS',
    'ADMIN_JOBS_USER_IDS',
    'ADMIN_MANAGEMENT_USER_IDS',
    'BILLING_ADMIN_USER_IDS',
    'FOUNDER_ANALYTICS_INTERNAL_USER_IDS',
  ];
  const ids = new Set<string>();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const key of envKeys) {
    const raw = process.env[key];
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (uuidRe.test(trimmed)) ids.add(trimmed.toLowerCase());
    }
  }
  return Array.from(ids);
}

const querySchema = z.strictObject({
  period: z.enum(['mtd', 'prev_month_equiv', 'prev_full_month', 'last_12m', 'custom']).default('last_12m'),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
  currency: financeCurrency.default('TRY'),
  granularity: z.enum(['monthly', 'yearly']).default('monthly'),
  segment: z.enum(['ALL', 'CARRIER', 'SHIPPER', 'FORWARDER', 'MULTI_ACTIVITY']).default('ALL'),
  revenueCategory: z.enum(['ALL', 'SAAS', 'USAGE', 'OTHER']).default('ALL'),
  expenseCategory: z.enum(['ALL', '5000', '5100', '5200', '5300', '5400']).default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function startOfUtcMonth(year: number, month0: number): Date {
  return new Date(Date.UTC(year, month0, 1));
}

function endOfUtcMonth(year: number, month0: number): Date {
  return new Date(Date.UTC(year, month0 + 1, 0));
}

function resolveDateWindows(q: z.infer<typeof querySchema>, now: Date): {
  dateFrom: string;
  dateTo: string;
  prevDateFrom: string;
  prevDateTo: string;
  isIncompleteCurrentMonth: boolean;
  explanation: string;
} {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const dom = now.getUTCDate();

  if (q.period === 'custom') {
    if (!q.dateFrom || !q.dateTo) {
      throw new BadRequestException({ code: 'CUSTOM_DATE_REQUIRED', message: 'Özel tarih aralığı için dateFrom ve dateTo zorunludur.' });
    }
    if (q.dateFrom > q.dateTo) {
      throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'Başlangıç tarihi bitiş tarihinden büyük olamaz.' });
    }
    const fromD = new Date(`${q.dateFrom}T00:00:00Z`);
    const toD = new Date(`${q.dateTo}T00:00:00Z`);
    const days = Math.max(1, Math.round((toD.getTime() - fromD.getTime()) / 86_400_000) + 1);
    const prevEnd = new Date(fromD.getTime() - 86_400_000);
    const prevStart = new Date(prevEnd.getTime() - (days - 1) * 86_400_000);
    const touchesToday = q.dateTo >= isoDate(now);
    return {
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
      prevDateFrom: isoDate(prevStart),
      prevDateTo: isoDate(prevEnd),
      isIncompleteCurrentMonth: touchesToday,
      explanation: `Özel aralık (${days} gün) ile hemen önceki eşit uzunluktaki ${days} günlük dönem karşılaştırılıyor.`,
    };
  }

  if (q.period === 'mtd') {
    const curStart = startOfUtcMonth(y, m);
    const curEnd = new Date(Date.UTC(y, m, dom));
    const prevMonthStart = startOfUtcMonth(y, m - 1);
    const prevMonthLastDay = endOfUtcMonth(y, m - 1).getUTCDate();
    const prevEnd = new Date(Date.UTC(prevMonthStart.getUTCFullYear(), prevMonthStart.getUTCMonth(), Math.min(dom, prevMonthLastDay)));
    return {
      dateFrom: isoDate(curStart),
      dateTo: isoDate(curEnd),
      prevDateFrom: isoDate(prevMonthStart),
      prevDateTo: isoDate(prevEnd),
      isIncompleteCurrentMonth: dom < endOfUtcMonth(y, m).getUTCDate(),
      explanation: `Tamamlanmamış ay başından bugüne (${dom}. gün) verisi, önceki ayın eşdeğer geçen gün sayısıyla (1–${prevEnd.getUTCDate()}. gün) karşılaştırılır; tam önceki ayla doğrudan kıyaslanmaz.`,
    };
  }

  if (q.period === 'prev_month_equiv') {
    const pmStart = startOfUtcMonth(y, m - 1);
    const pmLast = endOfUtcMonth(y, m - 1).getUTCDate();
    const pmEnd = new Date(Date.UTC(pmStart.getUTCFullYear(), pmStart.getUTCMonth(), Math.min(dom, pmLast)));
    const p2Start = startOfUtcMonth(y, m - 2);
    const p2Last = endOfUtcMonth(y, m - 2).getUTCDate();
    const p2End = new Date(Date.UTC(p2Start.getUTCFullYear(), p2Start.getUTCMonth(), Math.min(dom, p2Last)));
    return {
      dateFrom: isoDate(pmStart),
      dateTo: isoDate(pmEnd),
      prevDateFrom: isoDate(p2Start),
      prevDateTo: isoDate(p2End),
      isIncompleteCurrentMonth: false,
      explanation: `Önceki ayın ilk ${pmEnd.getUTCDate()} günü, iki ay öncesinin eşdeğer ilk ${p2End.getUTCDate()} günü ile karşılaştırılır.`,
    };
  }

  if (q.period === 'prev_full_month') {
    const pmStart = startOfUtcMonth(y, m - 1);
    const pmEnd = endOfUtcMonth(y, m - 1);
    const p2Start = startOfUtcMonth(y, m - 2);
    const p2End = endOfUtcMonth(y, m - 2);
    return {
      dateFrom: isoDate(pmStart),
      dateTo: isoDate(pmEnd),
      prevDateFrom: isoDate(p2Start),
      prevDateTo: isoDate(p2End),
      isIncompleteCurrentMonth: false,
      explanation: 'Önceki tam takvim ayı, ondan bir önceki tam takvim ayı ile karşılaştırılır.',
    };
  }

  // Default: last_12m (12 full trailing months ending on current day)
  const curStart = startOfUtcMonth(y, m - 11);
  const curEnd = new Date(Date.UTC(y, m, dom));
  const prevStart = startOfUtcMonth(y, m - 23);
  const prevEnd = endOfUtcMonth(y, m - 12);
  return {
    dateFrom: isoDate(curStart),
    dateTo: isoDate(curEnd),
    prevDateFrom: isoDate(prevStart),
    prevDateTo: isoDate(prevEnd),
    isIncompleteCurrentMonth: dom < endOfUtcMonth(y, m).getUTCDate(),
    explanation: 'Son 12 aylık pencere (içinde bulunulan tamamlanmamış ay dâhil), önceki 12 aylık pencere ile karşılaştırılır.',
  };
}

function buildMonthSeries(fromDateStr: string, toDateStr: string): string[] {
  const from = new Date(`${fromDateStr}T00:00:00Z`);
  const to = new Date(`${toDateStr}T00:00:00Z`);
  const out: string[] = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth();
  const endY = to.getUTCFullYear();
  const endM = to.getUTCMonth();
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 120) {
    out.push(`${y}-${String(m + 1).padStart(2, '0')}`);
    m += 1;
    if (m >= 12) {
      m = 0;
      y += 1;
    }
    guard += 1;
  }
  return out;
}

function classifyActivities(activities: string[]): 'CARRIER' | 'SHIPPER' | 'FORWARDER' | 'MULTI_ACTIVITY' | 'UNCLASSIFIED' {
  const uniq = new Set(activities);
  if (uniq.size === 0) return 'UNCLASSIFIED';
  if (uniq.size > 1) return 'MULTI_ACTIVITY';
  if (uniq.has('CARRIER')) return 'CARRIER';
  if (uniq.has('SHIPPER')) return 'SHIPPER';
  if (uniq.has('FORWARDER')) return 'FORWARDER';
  return 'UNCLASSIFIED';
}

function matchesSegmentFilter(activities: string[], filter: z.infer<typeof querySchema>['segment']): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'MULTI_ACTIVITY') return new Set(activities).size > 1;
  return activities.includes(filter);
}

@Controller('admin')
export class AdminFounderAnalyticsController {
  constructor(private readonly store: OperationsStore) {}

  @Get('founder-analytics')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async founderAnalytics(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(querySchema)) q: z.infer<typeof querySchema>,
  ) {
    const now = new Date();
    const win = resolveDateWindows(q, now);
    const months = buildMonthSeries(
      q.period === 'last_12m' ? win.dateFrom : isoDate(startOfUtcMonth(now.getUTCFullYear(), now.getUTCMonth() - 11)),
      q.period === 'last_12m' ? win.dateTo : isoDate(now),
    );
    const internalAdminIds = getExplicitInternalAdminIds();
    const offset = (q.page - 1) * q.pageSize;

    return this.store.write(req, 'team', async (tx) => {
      // B1: STRICT DUAL LEAST-PRIVILEGE AUTHORIZATION (fresh MFA + verified active admin + BOTH allowlists!)
      await requireAdminPermission(tx, req, 'PLATFORM_ANALYTICS', 'FOUNDER_ANALYTICS_PLATFORM_READ');
      await requireAdminPermission(tx, req, 'FINANCE_READ', 'FOUNDER_ANALYTICS_FINANCE_READ');

      // ── B2: Membership & Customer Segments (EXACT unique counts, ZERO PII) ───────────────────
      const internalArr = internalAdminIds;
      const [userTotals] = (await tx.$queryRaw`
        SELECT
          count(*)::int AS total_registered,
          count(*) FILTER (WHERE "emailVerifiedAt" IS NOT NULL AND "disabledAt" IS NULL)::int AS active_verified,
          count(*) FILTER (WHERE "disabledAt" IS NOT NULL)::int AS disabled_accounts,
          count(*) FILTER (WHERE "emailVerifiedAt" IS NULL AND "disabledAt" IS NULL)::int AS unverified_accounts,
          count(*) FILTER (WHERE id::text = ANY(${internalArr}::text[]))::int AS internal_admins_excluded
        FROM "User"
      `) as Array<{
        total_registered: number;
        active_verified: number;
        disabled_accounts: number;
        unverified_accounts: number;
        internal_admins_excluded: number;
      }>;

      const [membershipTotals] = (await tx.$queryRaw`
        SELECT
          count(DISTINCT m."userId") FILTER (
            WHERE u."emailVerifiedAt" IS NOT NULL AND u."disabledAt" IS NULL
              AND NOT (u.id::text = ANY(${internalArr}::text[]))
          )::int AS active_unique_members,
          count(DISTINCT m."organizationId") FILTER (
            WHERE u."emailVerifiedAt" IS NOT NULL AND u."disabledAt" IS NULL
              AND NOT (u.id::text = ANY(${internalArr}::text[]))
          )::int AS unique_active_orgs,
          count(*) FILTER (
            WHERE u."emailVerifiedAt" IS NOT NULL AND u."disabledAt" IS NULL
              AND NOT (u.id::text = ANY(${internalArr}::text[]))
          )::int AS total_assignments,
          count(DISTINCT m."userId") FILTER (
            WHERE u."emailVerifiedAt" IS NOT NULL AND u."disabledAt" IS NULL
              AND NOT (u.id::text = ANY(${internalArr}::text[]))
              AND m.role::text IN ('OWNER','ADMIN','DISPATCHER')
              AND 'CARRIER' = ANY(o.activities::text[])
          )::int AS active_fleet_managers,
          count(DISTINCT m."userId") FILTER (
            WHERE u."emailVerifiedAt" IS NOT NULL AND u."disabledAt" IS NULL
              AND NOT (u.id::text = ANY(${internalArr}::text[]))
              AND m.role::text = 'DRIVER'
          )::int AS active_driver_accounts,
          count(DISTINCT m."userId") FILTER (
            WHERE u."emailVerifiedAt" IS NOT NULL AND u."disabledAt" IS NULL
              AND NOT (u.id::text = ANY(${internalArr}::text[]))
              AND m.role::text = 'ACCOUNTANT'
          )::int AS accountant_accounts,
          count(DISTINCT m."userId") FILTER (
            WHERE u."emailVerifiedAt" IS NOT NULL AND u."disabledAt" IS NULL
              AND NOT (u.id::text = ANY(${internalArr}::text[]))
              AND m.role::text = 'VIEWER'
          )::int AS viewer_accounts
        FROM "OrganizationMembership" m
        JOIN "User" u ON u.id = m."userId"
        JOIN "Organization" o ON o.id = m."organizationId"
      `) as Array<{
        active_unique_members: number;
        unique_active_orgs: number;
        total_assignments: number;
        active_fleet_managers: number;
        active_driver_accounts: number;
        accountant_accounts: number;
        viewer_accounts: number;
      }>;

      const roleRows = (await tx.$queryRaw`
        SELECT
          m.role::text AS role,
          count(DISTINCT m."userId")::int AS unique_users,
          count(*)::int AS assignments
        FROM "OrganizationMembership" m
        JOIN "User" u ON u.id = m."userId"
        WHERE u."emailVerifiedAt" IS NOT NULL
          AND u."disabledAt" IS NULL
          AND NOT (u.id::text = ANY(${internalArr}::text[]))
        GROUP BY m.role::text
        ORDER BY m.role::text
      `) as Array<{ role: string; unique_users: number; assignments: number }>;

      const [orgSegTotals] = (await tx.$queryRaw`
        SELECT
          count(*)::int AS total_orgs,
          count(*) FILTER (WHERE 'CARRIER' = ANY(activities::text[]))::int AS carrier_orgs,
          count(*) FILTER (WHERE 'SHIPPER' = ANY(activities::text[]))::int AS shipper_orgs,
          count(*) FILTER (WHERE 'FORWARDER' = ANY(activities::text[]))::int AS forwarder_orgs,
          count(*) FILTER (WHERE cardinality(activities) > 1)::int AS multi_activity_orgs,
          count(*) FILTER (WHERE cardinality(activities) = 0)::int AS unclassified_orgs
        FROM "Organization"
      `) as Array<{
        total_orgs: number;
        carrier_orgs: number;
        shipper_orgs: number;
        forwarder_orgs: number;
        multi_activity_orgs: number;
        unclassified_orgs: number;
      }>;

      const [driverProfileRow] = (await tx.$queryRaw`
        SELECT count(*)::int AS active_driver_profiles
        FROM "Driver"
        WHERE "archivedAt" IS NULL
      `) as Array<{ active_driver_profiles: number }>;

      // ── B3: Historical Membership, Growth, MAU / WAU ─────────────────────────────────────────
      const [historyMeta] = (await tx.$queryRaw`
        SELECT
          min(occurred_at)::text AS history_available_from,
          count(*)::int AS total_events,
          count(*) FILTER (WHERE event_type = 'JOINED')::int AS joined_events,
          count(*) FILTER (WHERE event_type = 'ROLE_CHANGED')::int AS role_changed_events,
          count(*) FILTER (WHERE event_type = 'LEFT')::int AS left_events,
          count(*) FILTER (WHERE event_type = 'BASELINE_SNAPSHOT')::int AS baseline_events
        FROM admin_membership_history_v1
        WHERE is_demo = false AND is_test = false
      `) as Array<{
        history_available_from: string | null;
        total_events: number;
        joined_events: number;
        role_changed_events: number;
        left_events: number;
        baseline_events: number;
      }>;

      const regByMonth = (await tx.$queryRaw`
        SELECT
          to_char(date_trunc('month', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
          count(*)::int AS registered,
          count(*) FILTER (WHERE "emailVerifiedAt" IS NOT NULL AND "disabledAt" IS NULL)::int AS verified
        FROM "User"
        WHERE NOT (id::text = ANY(${internalArr}::text[]))
          AND "createdAt" >= ${months[0] + '-01'}::date
        GROUP BY 1
        ORDER BY 1
      `) as Array<{ month: string; registered: number; verified: number }>;

      const orgsByMonth = (await tx.$queryRaw`
        SELECT
          to_char(date_trunc('month', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
          count(*)::int AS total,
          count(*) FILTER (WHERE 'CARRIER' = ANY(activities::text[]))::int AS carrier,
          count(*) FILTER (WHERE 'SHIPPER' = ANY(activities::text[]))::int AS shipper,
          count(*) FILTER (WHERE 'FORWARDER' = ANY(activities::text[]))::int AS forwarder
        FROM "Organization"
        WHERE "createdAt" >= ${months[0] + '-01'}::date
        GROUP BY 1
        ORDER BY 1
      `) as Array<{ month: string; total: number; carrier: number; shipper: number; forwarder: number }>;

      const mauByMonth = (await tx.$queryRaw`
        SELECT
          to_char(date_trunc('month', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
          count(DISTINCT "actorId")::int AS mau
        FROM "AuditLog"
        WHERE action::text = 'LOGIN_SUCCEEDED'
          AND "actorId" IS NOT NULL
          AND NOT ("actorId"::text = ANY(${internalArr}::text[]))
          AND "createdAt" >= ${months[0] + '-01'}::date
        GROUP BY 1
        ORDER BY 1
      `) as Array<{ month: string; mau: number }>;

      const [activeLoginStats] = (await tx.$queryRaw`
        SELECT
          count(DISTINCT "actorId") FILTER (WHERE "createdAt" >= ${new Date(now.getTime() - 30 * 86_400_000)})::int AS mau_30d,
          count(DISTINCT "actorId") FILTER (WHERE "createdAt" >= ${new Date(now.getTime() - 7 * 86_400_000)})::int AS wau_7d,
          count(DISTINCT "actorId") FILTER (
            WHERE "createdAt" >= ${new Date(now.getTime() - 60 * 86_400_000)}
              AND "createdAt" < ${new Date(now.getTime() - 30 * 86_400_000)}
          )::int AS mau_prev_30d
        FROM "AuditLog"
        WHERE action::text = 'LOGIN_SUCCEEDED'
          AND "actorId" IS NOT NULL
          AND NOT ("actorId"::text = ANY(${internalArr}::text[]))
      `) as Array<{ mau_30d: number; wau_7d: number; mau_prev_30d: number }>;

      const [periodGrowth] = (await tx.$queryRaw`
        SELECT
          (SELECT count(*)::int FROM "User" WHERE NOT (id::text = ANY(${internalArr}::text[])) AND "createdAt" >= ${win.dateFrom}::date AND "createdAt" < (${win.dateTo}::date + 1)) AS cur_regs,
          (SELECT count(*)::int FROM "User" WHERE NOT (id::text = ANY(${internalArr}::text[])) AND "createdAt" >= ${win.prevDateFrom}::date AND "createdAt" < (${win.prevDateTo}::date + 1)) AS prev_regs,
          (SELECT count(*)::int FROM "Organization" WHERE "createdAt" >= ${win.dateFrom}::date AND "createdAt" < (${win.dateTo}::date + 1)) AS cur_orgs,
          (SELECT count(*)::int FROM "Organization" WHERE "createdAt" >= ${win.prevDateFrom}::date AND "createdAt" < (${win.prevDateTo}::date + 1)) AS prev_orgs
      `) as Array<{ cur_regs: number; prev_regs: number; cur_orgs: number; prev_orgs: number }>;

      // ── C1 & C4 & C5: Official Corporate Ledger (Revenue & Expenses, strict currency) ────────
      const queryPeriodLedger = async (dFrom: string, dTo: string) => {
        const revByAcct = (await tx.$queryRaw`
          SELECT
            a.code, a.name,
            coalesce(sum(CASE WHEN e.id IS NOT NULL THEN l.credit - l.debit ELSE 0 END), 0)::text AS amount
          FROM corp_ledger_accounts_v1 a
          LEFT JOIN corp_journal_lines_v1 l ON l.account_code = a.code
          LEFT JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
            AND e.currency = ${q.currency}
            AND e.is_founder_funded = false
            AND e.entry_date >= ${dFrom}::date
            AND e.entry_date <= ${dTo}::date
          WHERE a.account_type = 'REVENUE'
          GROUP BY a.code, a.name
          ORDER BY a.code
        `) as Array<{ code: string; name: string; amount: string }>;

        const expByAcct = (await tx.$queryRaw`
          SELECT
            a.code, a.name,
            coalesce(sum(CASE WHEN e.id IS NOT NULL THEN l.debit - l.credit ELSE 0 END), 0)::text AS amount
          FROM corp_ledger_accounts_v1 a
          LEFT JOIN corp_journal_lines_v1 l ON l.account_code = a.code
          LEFT JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
            AND e.currency = ${q.currency}
            AND e.entry_date >= ${dFrom}::date
            AND e.entry_date <= ${dTo}::date
          WHERE a.account_type = 'EXPENSE'
          GROUP BY a.code, a.name
          ORDER BY a.code
        `) as Array<{ code: string; name: string; amount: string }>;

        const [refundRow] = (await tx.$queryRaw`
          SELECT
            coalesce(sum(CASE WHEN a.account_type = 'REVENUE' THEN l.debit - l.credit ELSE 0 END), 0)::text AS revenue_refunds,
            coalesce(sum(CASE WHEN l.account_code = '1000' THEN l.credit ELSE 0 END), 0)::text AS cash_refunds
          FROM corp_journal_lines_v1 l
          JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
          JOIN corp_ledger_accounts_v1 a ON a.code = l.account_code
          WHERE e.currency = ${q.currency}
            AND e.is_refund = true
            AND e.entry_date >= ${dFrom}::date
            AND e.entry_date <= ${dTo}::date
        `) as Array<{ revenue_refunds: string; cash_refunds: string }>;

        const [cashRow] = (await tx.$queryRaw`
          SELECT
            coalesce(sum(CASE WHEN l.account_code = '1000' THEN l.debit ELSE 0 END), 0)::text AS cash_in,
            coalesce(sum(CASE WHEN l.account_code = '1000' THEN l.credit ELSE 0 END), 0)::text AS cash_out,
            coalesce(sum(CASE WHEN l.account_code IN ('2800','3000') THEN l.credit - l.debit ELSE 0 END), 0)::text AS founder_financing
          FROM corp_journal_lines_v1 l
          JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
          WHERE e.currency = ${q.currency}
            AND e.cash_date IS NOT NULL
            AND e.cash_date >= ${dFrom}::date
            AND e.cash_date <= ${dTo}::date
        `) as Array<{ cash_in: string; cash_out: string; founder_financing: string }>;

        const [openingCashRow] = (await tx.$queryRaw`
          SELECT coalesce(sum(l.debit - l.credit), 0)::text AS opening_cash
          FROM corp_journal_lines_v1 l
          JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
          WHERE l.account_code = '1000'
            AND e.currency = ${q.currency}
            AND e.cash_date IS NOT NULL
            AND e.cash_date < ${dFrom}::date
        `) as Array<{ opening_cash: string }>;

        return { revByAcct, expByAcct, refundRow, cashRow, openingCashRow };
      };

      const curLedger = await queryPeriodLedger(win.dateFrom, win.dateTo);
      const prevLedger = await queryPeriodLedger(win.prevDateFrom, win.prevDateTo);

      const filterRevSum = (rows: Array<{ code: string; amount: string }>) =>
        rows
          .filter((r) =>
            q.revenueCategory === 'ALL'
              ? true
              : q.revenueCategory === 'SAAS'
                ? r.code === '4000'
                : q.revenueCategory === 'USAGE'
                  ? r.code === '4100'
                  : r.code !== '4000' && r.code !== '4100',
          )
          .reduce((acc, r) => acc.plus(D(r.amount)), D(0));

      const filterExpSum = (rows: Array<{ code: string; amount: string }>) =>
        rows
          .filter((r) => (q.expenseCategory === 'ALL' ? true : r.code === q.expenseCategory))
          .reduce((acc, r) => acc.plus(D(r.amount)), D(0));

      const curRevTotal = filterRevSum(curLedger.revByAcct);
      const prevRevTotal = filterRevSum(prevLedger.revByAcct);
      const curExpTotal = filterExpSum(curLedger.expByAcct);
      const prevExpTotal = filterExpSum(prevLedger.expByAcct);
      const curNetOp = curRevTotal.minus(curExpTotal);
      const prevNetOp = prevRevTotal.minus(prevExpTotal);

      const saasRev = D(curLedger.revByAcct.find((r) => r.code === '4000')?.amount ?? '0');
      const usageRev = D(curLedger.revByAcct.find((r) => r.code === '4100')?.amount ?? '0');
      const otherRev = curRevTotal.minus(q.revenueCategory === 'ALL' ? saasRev.plus(usageRev) : D(0));

      const openCash = D(curLedger.openingCashRow?.opening_cash ?? '0');
      const cashIn = D(curLedger.cashRow?.cash_in ?? '0');
      const cashOut = D(curLedger.cashRow?.cash_out ?? '0');
      const netCash = cashIn.minus(cashOut);
      const closingCash = openCash.plus(netCash);

      const prevCashIn = D(prevLedger.cashRow?.cash_in ?? '0');
      const prevCashOut = D(prevLedger.cashRow?.cash_out ?? '0');
      const prevNetCash = prevCashIn.minus(prevCashOut);

      // Deferred revenue (account 2400) & founder funding (2800/3000)
      const [deferredTotals] = (await tx.$queryRaw`
        SELECT
          coalesce((SELECT sum(l.credit - l.debit) FROM corp_journal_lines_v1 l JOIN corp_journal_entries_v1 e ON e.id = l.entry_id WHERE l.account_code = '2400' AND e.currency = ${q.currency} AND e.entry_date <= ${win.dateTo}::date), 0)::text AS liability_balance,
          coalesce((SELECT sum(amount) FROM corp_deferred_schedules_v1 WHERE currency = ${q.currency} AND recognized = false), 0)::text AS scheduled_unrecognized,
          coalesce((SELECT sum(amount) FROM corp_deferred_schedules_v1 WHERE currency = ${q.currency} AND recognized = true AND recognition_month >= ${win.dateFrom}::date AND recognition_month <= ${win.dateTo}::date), 0)::text AS recognized_in_period
      `) as Array<{ liability_balance: string; scheduled_unrecognized: string; recognized_in_period: string }>;

      const revTaxRows = (await tx.$queryRaw`
        SELECT e.tax_basis AS "taxBasis", coalesce(sum(l.credit - l.debit), 0)::text AS amount
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        JOIN corp_ledger_accounts_v1 a ON a.code = l.account_code
        WHERE a.account_type = 'REVENUE'
          AND e.currency = ${q.currency}
          AND e.is_founder_funded = false
          AND e.entry_date >= ${win.dateFrom}::date
          AND e.entry_date <= ${win.dateTo}::date
        GROUP BY e.tax_basis
        ORDER BY e.tax_basis
      `) as Array<{ taxBasis: string; amount: string }>;

      // C4: Revenue attribution by customer segment (using corp_journal_lines_v1.organization_id!)
      const revByOrgRows = (await tx.$queryRaw`
        SELECT
          l.organization_id::text AS "organizationId",
          o.activities::text[] AS activities,
          coalesce(sum(l.credit - l.debit), 0)::text AS amount
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        JOIN corp_ledger_accounts_v1 a ON a.code = l.account_code
        LEFT JOIN "Organization" o ON o.id = l.organization_id
        WHERE a.account_type = 'REVENUE'
          AND e.currency = ${q.currency}
          AND e.is_founder_funded = false
          AND e.entry_date >= ${win.dateFrom}::date
          AND e.entry_date <= ${win.dateTo}::date
        GROUP BY l.organization_id, o.activities
      `) as Array<{ organizationId: string | null; activities: string[] | null; amount: string }>;

      const segTotals: Record<string, Prisma.Decimal> = {
        CARRIER: D(0),
        SHIPPER: D(0),
        FORWARDER: D(0),
        MULTI_ACTIVITY: D(0),
        OTHER_SERVICES: D(0),
        UNALLOCATED: D(0),
      };
      let allocatedTotal = D(0);
      for (const row of revByOrgRows) {
        const amt = D(row.amount);
        if (!row.organizationId || !row.activities) {
          segTotals.UNALLOCATED = segTotals.UNALLOCATED.plus(amt);
          continue;
        }
        const cls = classifyActivities(row.activities);
        if (cls === 'UNCLASSIFIED') {
          segTotals.OTHER_SERVICES = segTotals.OTHER_SERVICES.plus(amt);
        } else {
          segTotals[cls] = segTotals[cls].plus(amt);
        }
        allocatedTotal = allocatedTotal.plus(amt);
      }
      const attributionCoveragePct = curRevTotal.gt(0)
        ? decStr(allocatedTotal.div(curRevTotal).mul(100), 2)
        : null;

      // ── C2: Receivables & Payables Aging (corp_invoices_v1) ──────────────────────────────────
      const agingRows = (await tx.$queryRaw`
        SELECT
          direction,
          CASE
            WHEN due_date >= ${isoDate(now)}::date THEN 'current'
            WHEN (${isoDate(now)}::date - due_date) <= 30 THEN '1-30d'
            WHEN (${isoDate(now)}::date - due_date) <= 60 THEN '31-60d'
            WHEN (${isoDate(now)}::date - due_date) <= 90 THEN '61-90d'
            ELSE '90+d'
          END AS bucket,
          count(*)::int AS count,
          coalesce(sum(greatest(0, gross_amount - collected_amount - refunded_amount)), 0)::text AS outstanding
        FROM corp_invoices_v1
        WHERE currency = ${q.currency}
          AND status IN ('OPEN','PARTIAL')
        GROUP BY direction, bucket
      `) as Array<{ direction: string; bucket: string; count: number; outstanding: string }>;

      const buildAging = (dir: 'RECEIVABLE' | 'PAYABLE') => {
        const buckets = ['current', '1-30d', '31-60d', '61-90d', '90+d'];
        let total = D(0);
        const list = buckets.map((b) => {
          const hit = agingRows.find((r) => r.direction === dir && r.bucket === b);
          const amt = D(hit?.outstanding ?? '0');
          total = total.plus(amt);
          return { bucket: b, count: hit?.count ?? 0, amount: decStr(amt) };
        });
        return { total: decStr(total), buckets: list };
      };
      const receivablesAging = buildAging('RECEIVABLE');
      const payablesAging = buildAging('PAYABLE');

      // ── C5: DB-level ServiceMeterEvent & SupplierBill Aggregations (NO 2,000 / 50 caps!) ─────
      const meterBasisRows = (await tx.$queryRaw`
        SELECT
          upper(basis) AS basis,
          count(*)::int AS event_count,
          count(*) FILTER (WHERE "costMinor" IS NULL OR currency IS NULL)::int AS unknown_cost_count,
          count(*) FILTER (WHERE "billReference" IS NOT NULL)::int AS linked_to_bill_count,
          coalesce(sum("costMinor") FILTER (WHERE currency = ${q.currency} AND "billReference" IS NULL), 0)::text AS unlinked_cost_minor,
          coalesce(sum("costMinor") FILTER (WHERE currency = ${q.currency}), 0)::text AS total_cost_minor
        FROM "ServiceMeterEvent"
        WHERE "sourceDate" >= ${win.dateFrom}::date
          AND "sourceDate" < (${win.dateTo}::date + 1)
        GROUP BY upper(basis)
        ORDER BY upper(basis)
      `) as Array<{
        basis: string;
        event_count: number;
        unknown_cost_count: number;
        linked_to_bill_count: number;
        unlinked_cost_minor: string;
        total_cost_minor: string;
      }>;

      const meterByCategoryRows = (await tx.$queryRaw`
        SELECT
          category,
          upper(basis) AS basis,
          count(*)::int AS event_count,
          count(*) FILTER (WHERE "costMinor" IS NULL OR currency IS NULL)::int AS unknown_cost_count,
          coalesce(sum("costMinor") FILTER (WHERE currency = ${q.currency} AND "billReference" IS NULL), 0)::text AS unlinked_cost_minor
        FROM "ServiceMeterEvent"
        WHERE "sourceDate" >= ${win.dateFrom}::date
          AND "sourceDate" < (${win.dateTo}::date + 1)
        GROUP BY category, upper(basis)
        ORDER BY category, upper(basis)
      `) as Array<{
        category: string;
        basis: string;
        event_count: number;
        unknown_cost_count: number;
        unlinked_cost_minor: string;
      }>;

      const [billSummaryRow] = (await tx.$queryRaw`
        SELECT
          count(*)::int AS total_bills,
          count(*) FILTER (WHERE status <> 'RECONCILED')::int AS unreconciled_count,
          coalesce(sum("billedMinor") FILTER (WHERE currency = ${q.currency}), 0)::text AS billed_minor,
          coalesce(sum("matchedMinor") FILTER (WHERE currency = ${q.currency}), 0)::text AS matched_minor,
          coalesce(sum("varianceMinor") FILTER (WHERE currency = ${q.currency}), 0)::text AS variance_minor
        FROM "SupplierBill"
        WHERE "billDate" >= ${win.dateFrom}::date
          AND "billDate" < (${win.dateTo}::date + 1)
      `) as Array<{
        total_bills: number;
        unreconciled_count: number;
        billed_minor: string;
        matched_minor: string;
        variance_minor: string;
      }>;

      const billRows = (await tx.$queryRaw`
        SELECT
          id, reference, provider, category, period, currency, status,
          "billDate"::text AS "billDate",
          "billedMinor"::text AS "billedMinor",
          "matchedMinor"::text AS "matchedMinor",
          "varianceMinor"::text AS "varianceMinor"
        FROM "SupplierBill"
        WHERE "billDate" >= ${win.dateFrom}::date
          AND "billDate" < (${win.dateTo}::date + 1)
        ORDER BY "billDate" DESC
        LIMIT ${q.pageSize} OFFSET ${offset}
      `) as Array<{
        id: string;
        reference: string;
        provider: string;
        category: string;
        period: string;
        currency: string;
        status: string;
        billDate: string;
        billedMinor: string;
        matchedMinor: string;
        varianceMinor: string;
      }>;

      const allocRows = (await tx.$queryRaw`
        SELECT
          category, cost_basis AS "costBasis",
          count(*)::int AS count,
          coalesce(sum(amount_numeric) FILTER (WHERE currency = ${q.currency}), 0)::text AS amount
        FROM admin_cost_allocations_v1
        WHERE period_month >= ${win.dateFrom}::date
          AND period_month <= ${win.dateTo}::date
        GROUP BY category, cost_basis
        ORDER BY category, cost_basis
      `) as Array<{ category: string; costBasis: string; count: number; amount: string }>;

      // ── C3: Subscriptions & Recurring Revenue (latest active BillingEntry per org+lane) ──────
      const latestTermRows = (await tx.$queryRaw`
        SELECT DISTINCT ON (b."organizationId", b.kind)
          b."organizationId"::text AS "organizationId",
          b.kind AS lane,
          b.payload,
          b."createdAt",
          b."endsAt",
          o.activities::text[] AS activities
        FROM "BillingEntry" b
        JOIN "Organization" o ON o.id = b."organizationId"
        WHERE b.kind IN ('carrier','shipper')
        ORDER BY b."organizationId", b.kind, b."createdAt" DESC
      `) as Array<{
        organizationId: string;
        lane: string;
        payload: unknown;
        createdAt: Date;
        endsAt: Date | null;
        activities: string[];
      }>;

      let activeSoloPrograms = 0;
      let activePilotPrograms = 0;
      let activeTrialPrograms = 0;
      let expiredSubscriptions = 0;
      let cancelledSubscriptions = 0;
      let newPayingCustomers = 0;
      const freeOrgsSet = new Set<string>();
      const paidOrgsSet = new Set<string>();
      const mrrBySeg: Record<string, Prisma.Decimal> = {
        CARRIER: D(0),
        SHIPPER: D(0),
        FORWARDER: D(0),
        MULTI_ACTIVITY: D(0),
      };
      const saasSubInputs: SubscriptionInput[] = [];
      const subDisplayRows: Array<{
        organizationRef: string;
        segment: string;
        lane: string;
        program: string;
        status: string;
        currency: string;
        interval: string;
        monthlyEquivalent: string | null;
        endsAt: string | null;
      }> = [];

      const fromMs = new Date(`${win.dateFrom}T00:00:00Z`).getTime();
      const toMs = new Date(`${win.dateTo}T23:59:59.999Z`).getTime();

      for (const row of latestTermRows) {
        if (!matchesSegmentFilter(row.activities, q.segment)) continue;
        const parsed = termSchema.safeParse(row.payload);
        if (!parsed.success) continue;
        const term = parsed.data;
        const isExpired = Boolean(row.endsAt && row.endsAt <= now);
        const isCancelled = term.program === 'cancelled';
        const isFreeProgram =
          term.program === 'solo' || term.program === 'pilot' || term.program === 'trial' || term.total <= 0;
        const seg = classifyActivities(row.activities);
        const monthlyEq = term.yearly ? D(term.total).div(12) : D(term.total);

        if (isCancelled) {
          cancelledSubscriptions += 1;
        } else if (isExpired) {
          expiredSubscriptions += 1;
        } else if (term.program === 'solo') {
          activeSoloPrograms += 1;
          freeOrgsSet.add(row.organizationId);
        } else if (term.program === 'pilot') {
          activePilotPrograms += 1;
          freeOrgsSet.add(row.organizationId);
        } else if (term.program === 'trial') {
          activeTrialPrograms += 1;
          freeOrgsSet.add(row.organizationId);
        } else if (term.total <= 0) {
          freeOrgsSet.add(row.organizationId);
        } else if (term.currency === q.currency) {
          paidOrgsSet.add(row.organizationId);
          if (row.createdAt.getTime() >= fromMs && row.createdAt.getTime() <= toMs) {
            newPayingCustomers += 1;
          }
          if (seg in mrrBySeg) {
            mrrBySeg[seg] = mrrBySeg[seg].plus(monthlyEq);
          }
        }

        saasSubInputs.push({
          organizationId: row.organizationId,
          status: isCancelled ? 'CANCELLED' : isExpired ? 'PAST_DUE' : term.program === 'trial' ? 'TRIAL' : 'ACTIVE',
          billingInterval: term.yearly ? 'ANNUAL' : 'MONTHLY',
          contractedAmountNet: D(term.total).toFixed(2),
          currency: term.currency,
          isFreeSoloPilot: isFreeProgram,
        });

        subDisplayRows.push({
          organizationRef: `org-${row.organizationId.slice(0, 8)}`,
          segment: seg,
          lane: row.lane,
          program: term.program,
          status: isCancelled ? 'CANCELLED' : isExpired ? 'EXPIRED' : isFreeProgram ? 'FREE_ACTIVE' : 'PAID_ACTIVE',
          currency: term.currency,
          interval: term.yearly ? 'ANNUAL' : 'MONTHLY',
          monthlyEquivalent: !isCancelled && !isExpired && term.total > 0 ? decStr(monthlyEq) : null,
          endsAt: row.endsAt ? row.endsAt.toISOString() : null,
        });
      }

      const activePaidOrgs = paidOrgsSet.size;
      const freeOrgs = Array.from(freeOrgsSet).filter((id) => !paidOrgsSet.has(id)).length;

      const smSpend = D(curLedger.expByAcct.find((r) => r.code === '5200')?.amount ?? '0');
      const directCogs = D(curLedger.expByAcct.find((r) => r.code === '5000')?.amount ?? '0')
        .plus(D(curLedger.expByAcct.find((r) => r.code === '5100')?.amount ?? '0'));
      const otherOpex = curExpTotal.minus(directCogs);

      const saasReport = computeSaasMetrics({
        currency: q.currency,
        asOfDate: win.dateTo,
        subscriptions: saasSubInputs,
        distinctPayingUsers: null, // Never fabricate paying-user count or substitute ARPA!
        recognizedRevenuePeriod: decStr(curRevTotal),
        cashCollectedPeriod: decStr(cashIn),
        priorPeriodMrr: null, // No historical BillingEntry MRR snapshot ledger exists yet
        priorPeriodCustomerCount: null,
        churnedCustomers: null,
        newPayingCustomers,
        salesAndMarketingSpend: smSpend.gt(0) ? decStr(smSpend) : null,
        directCogs: directCogs.gt(0) ? decStr(directCogs) : null,
        operatingExpenses: otherOpex.gt(0) ? decStr(otherOpex) : null,
        cashBalance: decStr(closingCash),
        netCashFlow: decStr(netCash),
      });

      // ── Monthly Trends (12-month / yearly series) ────────────────────────────────────────────
      const revMonthly = (await tx.$queryRaw`
        SELECT
          to_char(date_trunc('month', e.entry_date), 'YYYY-MM') AS month,
          coalesce(sum(CASE WHEN a.account_type = 'REVENUE' AND e.is_founder_funded = false THEN l.credit - l.debit ELSE 0 END), 0)::text AS revenue,
          coalesce(sum(CASE WHEN a.account_type = 'EXPENSE' THEN l.debit - l.credit ELSE 0 END), 0)::text AS expenses
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        JOIN corp_ledger_accounts_v1 a ON a.code = l.account_code
        WHERE e.currency = ${q.currency}
          AND e.entry_date >= ${months[0] + '-01'}::date
          AND e.entry_date <= ${win.dateTo}::date
        GROUP BY 1
      `) as Array<{ month: string; revenue: string; expenses: string }>;

      const cashMonthly = (await tx.$queryRaw`
        SELECT
          to_char(date_trunc('month', e.cash_date), 'YYYY-MM') AS month,
          coalesce(sum(l.debit), 0)::text AS cash_in,
          coalesce(sum(l.credit), 0)::text AS cash_out
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        WHERE l.account_code = '1000'
          AND e.currency = ${q.currency}
          AND e.cash_date IS NOT NULL
          AND e.cash_date >= ${months[0] + '-01'}::date
          AND e.cash_date <= ${win.dateTo}::date
        GROUP BY 1
      `) as Array<{ month: string; cash_in: string; cash_out: string }>;

      const rawMonthlyTrends = months.map((m) => {
        const revRow = revMonthly.find((r) => r.month === m);
        const cRow = cashMonthly.find((r) => r.month === m);
        const rRow = regByMonth.find((r) => r.month === m);
        const oRow = orgsByMonth.find((r) => r.month === m);
        const mRow = mauByMonth.find((r) => r.month === m);
        const rev = D(revRow?.revenue ?? '0');
        const exp = D(revRow?.expenses ?? '0');
        const ci = D(cRow?.cash_in ?? '0');
        const co = D(cRow?.cash_out ?? '0');
        return {
          period: m,
          revenue: decStr(rev),
          expenses: decStr(exp),
          netOperatingResult: decStr(rev.minus(exp)),
          cashInflow: decStr(ci),
          cashOutflow: decStr(co),
          netCashFlow: decStr(ci.minus(co)),
          newRegistrations: rRow?.registered ?? 0,
          newVerifiedMembers: rRow?.verified ?? 0,
          mau: mRow?.mau ?? 0,
          newOrgs: oRow?.total ?? 0,
          newCarrierOrgs: oRow?.carrier ?? 0,
          newShipperOrgs: oRow?.shipper ?? 0,
          newForwarderOrgs: oRow?.forwarder ?? 0,
        };
      });

      const monthlyTrends =
        q.granularity === 'yearly'
          ? Array.from(
              rawMonthlyTrends.reduce((map, pt) => {
                const yr = pt.period.slice(0, 4);
                const cur = map.get(yr) ?? {
                  period: yr,
                  rev: D(0),
                  exp: D(0),
                  ci: D(0),
                  co: D(0),
                  newRegistrations: 0,
                  newVerifiedMembers: 0,
                  mau: 0,
                  newOrgs: 0,
                  newCarrierOrgs: 0,
                  newShipperOrgs: 0,
                  newForwarderOrgs: 0,
                };
                cur.rev = cur.rev.plus(D(pt.revenue));
                cur.exp = cur.exp.plus(D(pt.expenses));
                cur.ci = cur.ci.plus(D(pt.cashInflow));
                cur.co = cur.co.plus(D(pt.cashOutflow));
                cur.newRegistrations += pt.newRegistrations;
                cur.newVerifiedMembers += pt.newVerifiedMembers;
                cur.mau = Math.max(cur.mau, pt.mau);
                cur.newOrgs += pt.newOrgs;
                cur.newCarrierOrgs += pt.newCarrierOrgs;
                cur.newShipperOrgs += pt.newShipperOrgs;
                cur.newForwarderOrgs += pt.newForwarderOrgs;
                map.set(yr, cur);
                return map;
              }, new Map<string, {
                period: string; rev: Prisma.Decimal; exp: Prisma.Decimal; ci: Prisma.Decimal; co: Prisma.Decimal;
                newRegistrations: number; newVerifiedMembers: number; mau: number; newOrgs: number;
                newCarrierOrgs: number; newShipperOrgs: number; newForwarderOrgs: number;
              }>()).values(),
            ).map((g) => ({
              period: g.period,
              revenue: decStr(g.rev),
              expenses: decStr(g.exp),
              netOperatingResult: decStr(g.rev.minus(g.exp)),
              cashInflow: decStr(g.ci),
              cashOutflow: decStr(g.co),
              netCashFlow: decStr(g.ci.minus(g.co)),
              newRegistrations: g.newRegistrations,
              newVerifiedMembers: g.newVerifiedMembers,
              mau: g.mau,
              newOrgs: g.newOrgs,
              newCarrierOrgs: g.newCarrierOrgs,
              newShipperOrgs: g.newShipperOrgs,
              newForwarderOrgs: g.newForwarderOrgs,
            }))
          : rawMonthlyTrends;

      // ── Data Quality & Coverage Diagnostics (F) ──────────────────────────────────────────────
      const [coverageRow] = (await tx.$queryRaw`
        SELECT
          (SELECT count(*)::int FROM corp_journal_entries_v1) AS journals,
          (SELECT count(*)::int FROM corp_journal_lines_v1 l JOIN corp_ledger_accounts_v1 a ON a.code = l.account_code WHERE a.account_type = 'REVENUE') AS rev_lines,
          (SELECT count(*)::int FROM corp_journal_lines_v1 l JOIN corp_ledger_accounts_v1 a ON a.code = l.account_code WHERE a.account_type = 'EXPENSE') AS exp_lines,
          (SELECT count(*)::int FROM "BillingEntry" WHERE kind IN ('carrier','shipper')) AS billing_terms,
          (SELECT count(*)::int FROM "ServiceMeterEvent") AS meter_events,
          (SELECT count(*)::int FROM "SupplierBill") AS supplier_bills,
          (SELECT count(*)::int FROM corp_invoices_v1) AS invoices,
          (SELECT count(DISTINCT currency)::int FROM corp_journal_entries_v1) AS distinct_currencies
      `) as Array<{
        journals: number;
        rev_lines: number;
        exp_lines: number;
        billing_terms: number;
        meter_events: number;
        supplier_bills: number;
        invoices: number;
        distinct_currencies: number;
      }>;

      const otherCurrenciesRows = (await tx.$queryRaw`
        SELECT DISTINCT currency::text AS currency FROM corp_journal_entries_v1 WHERE currency <> ${q.currency}
        UNION
        SELECT DISTINCT currency::text AS currency FROM "SupplierBill" WHERE currency <> ${q.currency}
        ORDER BY currency
      `) as Array<{ currency: string }>;

      const fxRows = (await tx.$queryRaw`
        SELECT DISTINCT currency::text AS currency, fx_rate::text AS "fxRate", fx_source AS "fxSource", fx_date::text AS "fxDate"
        FROM corp_journal_entries_v1
        WHERE fx_rate IS NOT NULL
        ORDER BY "fxDate" DESC NULLS LAST
        LIMIT 20
      `) as Array<{ currency: string; fxRate: string; fxSource: string | null; fxDate: string | null }>;

      const unknownMeterCount = meterBasisRows.reduce((s, r) => s + r.unknown_cost_count, 0);
      const linkedMeterCount = meterBasisRows.reduce((s, r) => s + r.linked_to_bill_count, 0);
      const activeUniqueMembers = membershipTotals?.active_unique_members ?? 0;
      const uniqueActiveOrgs = membershipTotals?.unique_active_orgs ?? 0;
      const costPerActiveOrg = uniqueActiveOrgs > 0 && coverageRow.exp_lines > 0
        ? decStr(curExpTotal.div(uniqueActiveOrgs))
        : null;
      const costPerActiveMember = activeUniqueMembers > 0 && coverageRow.exp_lines > 0
        ? decStr(curExpTotal.div(activeUniqueMembers))
        : null;

      const curMrrVal = saasReport.contractedMrr.value;
      const hasLedger = coverageRow.journals > 0;
      const dataStatus: 'COMPUTED' | 'PARTIAL' | 'UNAVAILABLE' =
        !hasLedger && (userTotals?.total_registered ?? 0) === 0
          ? 'UNAVAILABLE'
          : !hasLedger || unknownMeterCount > 0 || (billSummaryRow?.unreconciled_count ?? 0) > 0 || otherCurrenciesRows.length > 0
            ? 'PARTIAL'
            : 'COMPUTED';

      const kpis = [
        {
          key: 'totalActiveMembers',
          label: 'Aktif Tekil Üye',
          current: String(activeUniqueMembers),
          previous: null,
          deltaAbs: null,
          deltaPct: null,
          unit: 'users',
          currency: null,
          status: historyMeta?.history_available_from ? 'COMPUTED' : 'PARTIAL',
          source: 'User + OrganizationMembership',
        },
        {
          key: 'activeCompanies',
          label: 'Aktif Kurum',
          current: String(orgSegTotals?.total_orgs ?? 0),
          previous: null,
          ...intDeltaObj(periodGrowth?.cur_orgs ?? 0, periodGrowth?.prev_orgs ?? 0),
          unit: 'orgs',
          currency: null,
          status: 'COMPUTED',
          source: 'Organization',
        },
        {
          key: 'fleetManagers',
          label: 'Filo Yöneticileri',
          current: String(membershipTotals?.active_fleet_managers ?? 0),
          previous: null,
          deltaAbs: null,
          deltaPct: null,
          unit: 'users',
          currency: null,
          status: 'COMPUTED',
          source: 'OWNER/ADMIN/DISPATCHER ∈ CARRIER',
        },
        {
          key: 'driverAccounts',
          label: 'Aktif Sürücü Hesabı',
          current: String(membershipTotals?.active_driver_accounts ?? 0),
          previous: null,
          deltaAbs: null,
          deltaPct: null,
          unit: 'users',
          currency: null,
          status: 'COMPUTED',
          source: 'DRIVER membership (User)',
        },
        {
          key: 'mau',
          label: 'Aylık Aktif (MAU)',
          current: String(activeLoginStats?.mau_30d ?? 0),
          previous: String(activeLoginStats?.mau_prev_30d ?? 0),
          ...intDeltaObj(activeLoginStats?.mau_30d ?? 0, activeLoginStats?.mau_prev_30d ?? 0),
          unit: 'users',
          currency: null,
          status: 'COMPUTED',
          source: 'AuditLog.LOGIN_SUCCEEDED (30g)',
        },
        {
          key: 'activePaidOrgs',
          label: 'Ücretli Kurum',
          current: String(activePaidOrgs),
          previous: null,
          deltaAbs: null,
          deltaPct: null,
          unit: 'orgs',
          currency: null,
          status: 'COMPUTED',
          source: 'BillingEntry (sözleşmeli)',
        },
        {
          key: 'mrr',
          label: 'Sözleşmeli MRR',
          current: curMrrVal,
          previous: null,
          deltaAbs: null,
          deltaPct: null,
          unit: q.currency,
          currency: q.currency,
          status: curMrrVal !== null ? 'COMPUTED' : 'UNAVAILABLE',
          source: 'BillingEntry (tahsilat değildir)',
        },
        {
          key: 'monthlyRecognizedRevenue',
          label: 'Tahakkuk Eden Gelir',
          current: hasLedger ? decStr(curRevTotal) : null,
          previous: hasLedger ? decStr(prevRevTotal) : null,
          ...(hasLedger ? deltaObj(curRevTotal, prevRevTotal) : { deltaAbs: null, deltaPct: null }),
          unit: q.currency,
          currency: q.currency,
          status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE',
          source: 'corp_journal_entries_v1 (4000/4100)',
        },
        {
          key: 'monthlyCashReceived',
          label: 'Nakit Tahsilat',
          current: hasLedger ? decStr(cashIn) : null,
          previous: hasLedger ? decStr(prevCashIn) : null,
          ...(hasLedger ? deltaObj(cashIn, prevCashIn) : { deltaAbs: null, deltaPct: null }),
          unit: q.currency,
          currency: q.currency,
          status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE',
          source: 'Hesap 1000 (cash_date)',
        },
        {
          key: 'monthlyExpenses',
          label: 'Kayıtlı Giderler',
          current: hasLedger ? decStr(curExpTotal) : null,
          previous: hasLedger ? decStr(prevExpTotal) : null,
          ...(hasLedger ? deltaObj(curExpTotal, prevExpTotal) : { deltaAbs: null, deltaPct: null }),
          unit: q.currency,
          currency: q.currency,
          status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE',
          source: 'corp_journal_entries_v1 (5000–5400)',
        },
        {
          key: 'netOperatingResult',
          label: 'Net Faaliyet Sonucu',
          current: hasLedger ? decStr(curNetOp) : null,
          previous: hasLedger ? decStr(prevNetOp) : null,
          ...(hasLedger ? deltaObj(curNetOp, prevNetOp) : { deltaAbs: null, deltaPct: null }),
          unit: q.currency,
          currency: q.currency,
          status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE',
          source: 'Gelir − Gider (GMV hariç)',
        },
        {
          key: 'closingCashBalance',
          label: 'Kapanış Nakit',
          current: hasLedger ? decStr(closingCash) : null,
          previous: hasLedger ? decStr(openCash) : null,
          ...(hasLedger ? deltaObj(closingCash, openCash) : { deltaAbs: null, deltaPct: null }),
          unit: q.currency,
          currency: q.currency,
          status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE',
          source: 'Hesap 1000 (açılış + net akış)',
        },
      ];

      return {
        schemaVersion: 'founder-analytics-v1',
        asOf: now.toISOString(),
        dataStatus,
        currency: q.currency,
        filters: q,
        comparisonBasis: {
          period: q.period,
          dateFrom: win.dateFrom,
          dateTo: win.dateTo,
          prevDateFrom: win.prevDateFrom,
          prevDateTo: win.prevDateTo,
          isIncompleteCurrentMonth: win.isIncompleteCurrentMonth,
          explanation: win.explanation,
        },
        coverage: {
          journalEntriesCount: coverageRow.journals,
          revenueLinesCount: coverageRow.rev_lines,
          expenseLinesCount: coverageRow.exp_lines,
          billingTermsCount: coverageRow.billing_terms,
          serviceMeterEventsCount: coverageRow.meter_events,
          supplierBillsCount: coverageRow.supplier_bills,
          invoicesCount: coverageRow.invoices,
          membershipHistoryEventsCount: historyMeta?.total_events ?? 0,
          otherCurrenciesPresent: otherCurrenciesRows.map((r) => r.currency),
          fxRatesSeen: fxRows,
        },
        kpis,
        membership: {
          totalRegisteredUsers: userTotals?.total_registered ?? 0,
          activeVerifiedUsers: userTotals?.active_verified ?? 0,
          activeUniqueMembers,
          disabledAccounts: userTotals?.disabled_accounts ?? 0,
          unverifiedAccounts: userTotals?.unverified_accounts ?? 0,
          uniqueActiveOrganizations: uniqueActiveOrgs,
          totalMembershipAssignments: membershipTotals?.total_assignments ?? 0,
          internalAdminUsersExcluded: userTotals?.internal_admins_excluded ?? 0,
          roleDistribution: roleRows.map((r) => ({
            role: r.role,
            uniqueUsers: r.unique_users,
            assignments: r.assignments,
          })),
        },
        growth: {
          newRegistrationsInPeriod: periodGrowth?.cur_regs ?? 0,
          prevRegistrationsInPeriod: periodGrowth?.prev_regs ?? 0,
          registrationsDelta: intDeltaObj(periodGrowth?.cur_regs ?? 0, periodGrowth?.prev_regs ?? 0),
          newOrgsInPeriod: periodGrowth?.cur_orgs ?? 0,
          prevOrgsInPeriod: periodGrowth?.prev_orgs ?? 0,
          orgsDelta: intDeltaObj(periodGrowth?.cur_orgs ?? 0, periodGrowth?.prev_orgs ?? 0),
          mau: activeLoginStats?.mau_30d ?? 0,
          wau: activeLoginStats?.wau_7d ?? 0,
          mauPrevious: activeLoginStats?.mau_prev_30d ?? 0,
          newRegistrationsByMonth: regByMonth,
          orgAcquisitionByMonth: orgsByMonth,
          historyAvailableFrom: historyMeta?.history_available_from ?? null,
          historyStatus: historyMeta?.history_available_from ? 'COMPUTED' : 'UNAVAILABLE',
          membershipHistoryEvents: {
            total: historyMeta?.total_events ?? 0,
            joined: historyMeta?.joined_events ?? 0,
            roleChanged: historyMeta?.role_changed_events ?? 0,
            left: historyMeta?.left_events ?? 0,
            baselineSnapshot: historyMeta?.baseline_events ?? 0,
          },
        },
        subscriptions: {
          activePaidOrgs,
          freeOrgs,
          activeSoloPrograms,
          activePilotPrograms,
          activeTrialPrograms,
          contractedMrr: saasReport.contractedMrr,
          arr: saasReport.arr,
          recognizedRevenue: saasReport.recognizedRevenue,
          cashCollected: saasReport.cashCollected,
          forecastRevenue: { value: null, status: 'UNAVAILABLE', unit: q.currency, currency: q.currency, reason: 'NO_CALIBRATED_FORECAST_MODEL' },
          mrrBySegment: Object.entries(mrrBySeg).map(([segment, val]) => ({ segment, mrr: decStr(val), arr: decStr(val.mul(12)) })),
          newPayingCustomers,
          expiredSubscriptions,
          cancelledSubscriptions,
          conversionRate:
            activePaidOrgs + freeOrgs > 0
              ? { value: decStr(D(activePaidOrgs).div(activePaidOrgs + freeOrgs).mul(100)), status: 'COMPUTED', unit: '%' }
              : { value: null, status: 'UNAVAILABLE', unit: '%', reason: 'NO_ACTIVE_ORGS' },
          churn: saasReport.logoChurnPct,
          arpa: saasReport.arpa,
          arpu: saasReport.arpu,
          paymentProviderStatus: 'UNCONFIGURED_NO_LIVE_COLLECTOR',
          catalogPolicyNote: 'BillingCatalog yalnızca fiyat politikasıdır; tahsil edilmiş gelir değildir.',
          rows: subDisplayRows.slice(offset, offset + q.pageSize),
          totalRows: subDisplayRows.length,
        },
        revenue: {
          operatingRevenueTotal: hasLedger ? decStr(curRevTotal) : null,
          prevOperatingRevenueTotal: hasLedger ? decStr(prevRevTotal) : null,
          revenueDelta: hasLedger ? deltaObj(curRevTotal, prevRevTotal) : { deltaAbs: null, deltaPct: null },
          saasRevenue: hasLedger ? decStr(saasRev) : null,
          usageRevenue: hasLedger ? decStr(usageRev) : null,
          otherRevenue: hasLedger ? decStr(otherRev) : null,
          refundsTotal: decStr(D(curLedger.refundRow?.revenue_refunds ?? '0')),
          deferredLiabilityBalance: decStr(D(deferredTotals?.liability_balance ?? '0')),
          deferredScheduledTotal: decStr(D(deferredTotals?.scheduled_unrecognized ?? '0')),
          deferredRecognizedTotal: decStr(D(deferredTotals?.recognized_in_period ?? '0')),
          founderFundingExcluded: true,
          tenantGmvExcluded: true,
          attributionCoveragePct,
          unallocatedRevenue: decStr(segTotals.UNALLOCATED),
          byAccount: curLedger.revByAcct.map((r) => ({ code: r.code, name: r.name, amount: decStr(D(r.amount)) })),
          bySegment: [
            { segment: 'CARRIER', label: 'Taşıyıcı / Filo Kurumları', amount: decStr(segTotals.CARRIER), status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE' },
            { segment: 'SHIPPER', label: 'Yük Veren Kurumlar', amount: decStr(segTotals.SHIPPER), status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE' },
            { segment: 'FORWARDER', label: 'Forwarder Kurumları', amount: decStr(segTotals.FORWARDER), status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE' },
            { segment: 'MULTI_ACTIVITY', label: 'Çok Faaliyetli Kurumlar', amount: decStr(segTotals.MULTI_ACTIVITY), status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE' },
            { segment: 'DIRECT_DRIVER', label: 'Doğrudan Sürücü Faturalama', amount: null, status: 'UNAVAILABLE', reason: 'NO_DRIVER_LEVEL_REVENUE_LEDGER' },
            { segment: 'OTHER_SERVICES', label: 'Diğer Hizmetler', amount: decStr(segTotals.OTHER_SERVICES), status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE' },
            { segment: 'UNALLOCATED', label: 'Atanmamış Platform Geliri', amount: decStr(segTotals.UNALLOCATED), status: hasLedger ? 'COMPUTED' : 'UNAVAILABLE' },
          ],
          byTaxBasis: revTaxRows.map((r) => ({ taxBasis: r.taxBasis, amount: decStr(D(r.amount)) })),
        },
        expenses: {
          bookedExpensesTotal: hasLedger ? decStr(curExpTotal) : null,
          prevBookedExpensesTotal: hasLedger ? decStr(prevExpTotal) : null,
          expenseDelta: hasLedger ? deltaObj(curExpTotal, prevExpTotal) : { deltaAbs: null, deltaPct: null },
          byAccount: curLedger.expByAcct.map((r) => ({ code: r.code, name: r.name, amount: decStr(D(r.amount)) })),
          serviceMeterCosts: meterBasisRows.map((r) => ({
            basis: r.basis,
            eventCount: r.event_count,
            unknownCostCount: r.unknown_cost_count,
            linkedToBillCount: r.linked_to_bill_count,
            unlinkedCostMajor:
              r.basis === 'UNKNOWN' || (r.unknown_cost_count === r.event_count && r.event_count > 0)
                ? null
                : decStr(D(r.unlinked_cost_minor).div(100)),
            totalCostMajor:
              r.basis === 'UNKNOWN' || (r.unknown_cost_count === r.event_count && r.event_count > 0)
                ? null
                : decStr(D(r.total_cost_minor).div(100)),
          })),
          serviceMeterByCategory: meterByCategoryRows.map((r) => ({
            category: r.category,
            basis: r.basis,
            eventCount: r.event_count,
            unknownCostCount: r.unknown_cost_count,
            unlinkedCostMajor:
              r.basis === 'UNKNOWN' || (r.unknown_cost_count === r.event_count && r.event_count > 0)
                ? null
                : decStr(D(r.unlinked_cost_minor).div(100)),
          })),
          linkedMeterEventsExcludedFromCombinedTotal: linkedMeterCount,
          supplierBills: {
            totalBills: billSummaryRow?.total_bills ?? 0,
            unreconciledCount: billSummaryRow?.unreconciled_count ?? 0,
            billedTotal: decStr(D(billSummaryRow?.billed_minor ?? '0').div(100)),
            matchedTotal: decStr(D(billSummaryRow?.matched_minor ?? '0').div(100)),
            varianceTotal: decStr(D(billSummaryRow?.variance_minor ?? '0').div(100)),
            rows: billRows.map((b) => ({
              id: b.id,
              reference: b.reference,
              provider: b.provider,
              category: b.category,
              period: b.period,
              currency: b.currency,
              status: b.status,
              billDate: b.billDate,
              billedAmount: decStr(D(b.billedMinor).div(100)),
              matchedAmount: decStr(D(b.matchedMinor).div(100)),
              varianceAmount: decStr(D(b.varianceMinor).div(100)),
            })),
          },
          allocations: allocRows.map((a) => ({
            category: a.category,
            costBasis: a.costBasis,
            count: a.count,
            amount: a.costBasis === 'UNKNOWN' ? null : decStr(D(a.amount)),
          })),
        },
        cashFlow: {
          openingBalance: hasLedger ? decStr(openCash) : null,
          cashReceived: hasLedger ? decStr(cashIn) : null,
          cashPaid: hasLedger ? decStr(cashOut) : null,
          netCashFlow: hasLedger ? decStr(netCash) : null,
          prevNetCashFlow: hasLedger ? decStr(prevNetCash) : null,
          netCashDelta: hasLedger ? deltaObj(netCash, prevNetCash) : { deltaAbs: null, deltaPct: null },
          closingBalance: hasLedger ? decStr(closingCash) : null,
          refunds: decStr(D(curLedger.refundRow?.cash_refunds ?? '0')),
          founderFinancing: decStr(D(curLedger.cashRow?.founder_financing ?? '0')),
          receivables: receivablesAging,
          payables: payablesAging,
        },
        unitEconomics: {
          netOperatingResult: hasLedger ? decStr(curNetOp) : null,
          netOperatingDelta: hasLedger ? deltaObj(curNetOp, prevNetOp) : { deltaAbs: null, deltaPct: null },
          costPerActiveOrg,
          costPerActiveMember,
          grossMarginPct: saasReport.grossMarginPct,
          operatingMarginPct: saasReport.operatingMarginPct,
          netBurnRate: saasReport.netBurnRate,
          runwayMonths: saasReport.runwayMonths,
        },
        segments: {
          carrierOrgs: orgSegTotals?.carrier_orgs ?? 0,
          shipperOrgs: orgSegTotals?.shipper_orgs ?? 0,
          forwarderOrgs: orgSegTotals?.forwarder_orgs ?? 0,
          multiActivityOrgs: orgSegTotals?.multi_activity_orgs ?? 0,
          unclassifiedOrgs: orgSegTotals?.unclassified_orgs ?? 0,
          overlapExplained: true,
          overlapNote: 'Bir kurum birden fazla faaliyete (ör. CARRIER + FORWARDER) sahip olabilir; segment sayıları kurum toplamına zorla eşitlenmez.',
          activeFleetManagers: membershipTotals?.active_fleet_managers ?? 0,
          activeDriverAccounts: membershipTotals?.active_driver_accounts ?? 0,
          activeDriverProfiles: driverProfileRow?.active_driver_profiles ?? 0,
          accountantAccounts: membershipTotals?.accountant_accounts ?? 0,
          viewerAccounts: membershipTotals?.viewer_accounts ?? 0,
          table: [
            { segment: 'CARRIER', label: 'Taşıyıcı (CARRIER)', orgCount: orgSegTotals?.carrier_orgs ?? 0, activeUsersNote: `${membershipTotals?.active_fleet_managers ?? 0} filo yöneticisi`, revenue: decStr(segTotals.CARRIER), mrr: decStr(mrrBySeg.CARRIER) },
            { segment: 'SHIPPER', label: 'Yük Veren (SHIPPER)', orgCount: orgSegTotals?.shipper_orgs ?? 0, activeUsersNote: 'Kurum bazlı', revenue: decStr(segTotals.SHIPPER), mrr: decStr(mrrBySeg.SHIPPER) },
            { segment: 'FORWARDER', label: 'Forwarder', orgCount: orgSegTotals?.forwarder_orgs ?? 0, activeUsersNote: 'Kurum bazlı', revenue: decStr(segTotals.FORWARDER), mrr: decStr(mrrBySeg.FORWARDER) },
            { segment: 'MULTI_ACTIVITY', label: 'Çok Faaliyetli', orgCount: orgSegTotals?.multi_activity_orgs ?? 0, activeUsersNote: 'Örtüşen alt küme', revenue: decStr(segTotals.MULTI_ACTIVITY), mrr: decStr(mrrBySeg.MULTI_ACTIVITY) },
          ],
        },
        monthlyTrends,
        dataQuality: {
          lastUpdatedAt: now.toISOString(),
          missingFinancialRecords: !hasLedger,
          unknownServiceCostEvents: unknownMeterCount,
          unallocatedRevenue: decStr(segTotals.UNALLOCATED),
          unreconciledSupplierBills: billSummaryRow?.unreconciled_count ?? 0,
          missingMembershipHistoryCoverage: !historyMeta?.history_available_from,
          currencyConversionLimitations:
            otherCurrenciesRows.length > 0
              ? `Diğer para birimleri tespit edildi (${otherCurrenciesRows.map((r) => r.currency).join(', ')}); doğrulanmış FX kuru olmadan ${q.currency} toplamlarına sessizce karıştırılmadı.`
              : null,
          paymentProviderLimitation: 'Canlı ödeme sağlayıcısı kayıtlı değildir (LIVE_DATA_PRODUCTION_GATE=false). Sözleşmeli MRR tahsil edilmiş gelir anlamına gelmez.',
          fxRatesCount: fxRows.length,
        },
        methodology: [
          { metric: 'Aktif Tekil Üye', formula: 'COUNT(DISTINCT userId) — emailVerifiedAt dolu, disabledAt boş, dahili admin hariç' },
          { metric: 'Filo Yöneticileri', formula: 'CARRIER kurumlarda OWNER/ADMIN/DISPATCHER rolündeki tekil aktif doğrulanmış kullanıcılar' },
          { metric: 'Resmî Gelir / Gider', formula: 'corp_journal_lines_v1: Gelir = credit − debit (4000/4100), Gider = debit − credit (5000–5400); GMV ve kurucu fonlaması hariç' },
          { metric: 'Nakit Akışı', formula: 'Hesap 1000 ve cash_date bazlı gerçek nakit giriş/çıkış; tahakkuktan ayrıdır' },
          { metric: 'Sözleşmeli MRR / ARR', formula: 'En güncel aktif BillingEntry (yıllık / 12); Solo/Pilot/Trial/0 TRY hariç; ARR = MRR × 12' },
          { metric: 'Çift Sayım Engeli', formula: 'billReference bağlı ServiceMeterEvent kayıtları tedarikçi faturalarıyla toplanmaz' },
        ],
        pagination: {
          page: q.page,
          pageSize: q.pageSize,
          supplierBillsTotal: billSummaryRow?.total_bills ?? 0,
          subscriptionsTotal: subDisplayRows.length,
        },
      };
    });
  }
}

@Module({
  imports: [AuthorizationModule, DatabaseModule, OperationsStoreModule],
  controllers: [AdminFounderAnalyticsController],
})
export class AdminFounderAnalyticsModule {}
