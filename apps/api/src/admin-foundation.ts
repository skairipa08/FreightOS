import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Module,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireAdminPermission } from './admin-auth';
import { METRIC_DEFINITIONS } from './admin-saas-metrics';
import { HANDLING_CONSTRAINTS, VEHICLE_TRAILER_TAXONOMY } from './admin-vehicle-taxonomy';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { DatabaseModule } from './database';
import { getPipelineStatus } from './fie-analytics';
import { FieOutboxWorker } from './fie-outbox-worker';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { requireDualApproval } from './trust-security';

const domainEventSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(4).max(160),
  domain: z.enum([
    'USER',
    'ORGANIZATION',
    'VEHICLE',
    'FREIGHT',
    'SUBSCRIPTION',
    'PAYMENT',
    'EXPENSE',
    'PRODUCT_USAGE',
    'SERVICE_COST',
    'PILOT_OUTCOME',
  ]),
  eventType: z.string().trim().min(2).max(64),
  organizationId: z.uuid().nullable().optional(),
  entityId: z.string().trim().max(120).optional(),
  occurredAt: z.iso.datetime(),
  provenance: z
    .enum(['BACKFILL', 'MANUAL_WITH_EVIDENCE', 'CORRECTION', 'REVERSAL'])
    .default('MANUAL_WITH_EVIDENCE'),
  reversesEventId: z.uuid().nullable().optional(),
  currency: z.string().trim().length(3).toUpperCase().nullable().optional(),
  amountNumeric: z.string().regex(/^-?\d+(?:\.\d{1,4})?$/).nullable().optional(),
  taxBasis: z.enum(['NET', 'GROSS', 'EXEMPT', 'UNSPECIFIED']).default('UNSPECIFIED'),
  fxRate: z.string().regex(/^\d+(?:\.\d{1,8})?$/).nullable().optional(),
  fxSource: z.string().trim().max(80).nullable().optional(),
  fxDate: z.iso.date().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
});

const journalEntrySchema = z.strictObject({
  idempotencyKey: z.string().trim().min(4).max(160),
  entryDate: z.iso.date(),
  cashDate: z.iso.date().nullable().optional(),
  description: z.string().trim().min(3).max(300),
  reason: z.string().trim().min(3).max(240).optional(),
  currency: z.string().trim().length(3).toUpperCase(),
  taxBasis: z.enum(['NET', 'GROSS', 'EXEMPT']),
  fxRate: z.string().regex(/^\d+(?:\.\d{1,8})?$/).nullable().optional(),
  fxSource: z.string().trim().max(80).nullable().optional(),
  fxDate: z.iso.date().nullable().optional(),
  isFounderFunded: z.boolean().default(false),
  isRefund: z.boolean().default(false),
  isAnnualPrepayment: z.boolean().default(false),
  deferredMonths: z.number().int().min(1).max(60).nullable().optional(),
  evidenceRef: z.string().trim().max(160).nullable().optional(),
  reversesEntryId: z.uuid().nullable().optional(),
  lines: z
    .array(
      z.strictObject({
        accountCode: z.string().trim().min(2).max(24),
        debit: z.string().regex(/^\d+(?:\.\d{1,4})?$/).default('0'),
        credit: z.string().regex(/^\d+(?:\.\d{1,4})?$/).default('0'),
        organizationId: z.uuid().nullable().optional(),
        featureKey: z.string().trim().max(48).nullable().optional(),
        memo: z.string().trim().max(200).nullable().optional(),
      }),
    )
    .min(2)
    .max(20),
});

const budgetSchema = z.strictObject({
  periodMonth: z.iso.date(),
  accountCode: z.string().trim().min(2).max(24),
  currency: z.string().trim().length(3).toUpperCase(),
  budgetAmount: z.string().regex(/^\d+(?:\.\d{1,4})?$/),
  note: z.string().trim().max(200).optional(),
});

const reconciliationSchema = z.strictObject({
  periodMonth: z.iso.date(),
  currency: z.string().trim().length(3).toUpperCase(),
  statementBalance: z.string().regex(/^-?\d+(?:\.\d{1,4})?$/),
  evidenceRef: z.string().trim().max(160).optional(),
});

const periodLockSchema = z.strictObject({
  periodMonth: z.iso.date(),
  currency: z.string().trim().length(3).toUpperCase(),
  reason: z.string().trim().min(5).max(240),
});

const invoiceSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(4).max(160),
  direction: z.enum(['RECEIVABLE', 'PAYABLE']),
  invoiceNo: z.string().trim().min(2).max(64),
  counterpartyName: z.string().trim().min(2).max(160),
  organizationId: z.uuid().nullable().optional(),
  issueDate: z.iso.date(),
  dueDate: z.iso.date(),
  currency: z.string().trim().length(3).toUpperCase(),
  netAmount: z.string().regex(/^\d+(?:\.\d{1,4})?$/),
  vatAmount: z.string().regex(/^\d+(?:\.\d{1,4})?$/).default('0'),
  isAnnualPrepayment: z.boolean().default(false),
  deferredMonths: z.number().int().min(1).max(60).nullable().optional(),
  evidenceRef: z.string().trim().max(160).nullable().optional(),
});

const costAllocationSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(4).max(160),
  periodMonth: z.iso.date(),
  targetLevel: z.enum(['USER', 'ORGANIZATION', 'VEHICLE', 'FEATURE']),
  targetId: z.string().trim().min(1).max(120),
  category: z.string().trim().min(2).max(32),
  costBasis: z.enum(['MEASURED', 'ALLOCATED', 'UNKNOWN']),
  allocationRuleVersion: z.string().trim().max(32).nullable().optional(),
  currency: z.string().trim().length(3).toUpperCase().nullable().optional(),
  amountNumeric: z.string().regex(/^\d+(?:\.\d{1,4})?$/).nullable().optional(),
  sourceRef: z.string().trim().max(160).nullable().optional(),
});

const periodQuerySchema = z.strictObject({
  currency: z.string().trim().length(3).toUpperCase().default('TRY'),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
});

function sha256(obj: unknown): string {
  return createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

@Controller('admin')
export class AdminFoundationController {
  constructor(private readonly store: OperationsStore) {}

  @Get('metric-definitions')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async definitions(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_METRIC_DEFINITIONS_READ');
      return {
        metrics: METRIC_DEFINITIONS,
        vehicleTrailerTaxonomy: VEHICLE_TRAILER_TAXONOMY,
        handlingConstraints: HANDLING_CONSTRAINTS,
      };
    });
  }

  @Post('domain-events')
  @OrganizationAccess('team')
  async recordDomainEvent(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(domainEventSchema)) input: z.infer<typeof domainEventSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      // A03-03: dedicated DOMAIN_EVENTS permission; caller CANNOT self-label isDemo/isTest/LIVE_TRANSACTIONAL
      await requireAdminPermission(tx, req, 'DOMAIN_EVENTS', 'ADMIN_DOMAIN_EVENT_WRITE', input.domain);
      const actorId = req.scope!.userId;
      const inserted = (await tx.$queryRaw`
        INSERT INTO admin_domain_events_v1 (
          idempotency_key, domain, event_type, actor_id, organization_id, entity_id,
          occurred_at, provenance, reverses_event_id, is_demo, is_test, is_admin,
          currency, amount_numeric, tax_basis, fx_rate, fx_source, fx_date, payload
        ) VALUES (
          ${input.idempotencyKey}, ${input.domain}, ${input.eventType}, ${actorId}::uuid,
          ${input.organizationId ?? null}::uuid, ${input.entityId ?? null},
          ${input.occurredAt}::timestamptz, ${input.provenance}, ${input.reversesEventId ?? null}::uuid,
          false, ade_env_is_test_v1(), false,
          ${input.currency ?? null}, ${input.amountNumeric ?? null}::numeric,
          ${input.taxBasis}, ${input.fxRate ?? null}::numeric, ${input.fxSource ?? null},
          ${input.fxDate ?? null}::date, ${JSON.stringify(input.payload)}::jsonb
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING event_id AS "eventId"
      `) as Array<{ eventId: string }>;

      return { ok: true, deduplicated: inserted.length === 0, eventId: inserted[0]?.eventId ?? null };
    });
  }

  @Get('pilot-outcomes')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async pilotOutcomes(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_READ', 'ADMIN_PILOT_OUTCOMES_READ');
      const rows = await tx.$queryRaw`
        SELECT event_id AS "eventId", event_type AS "eventType", organization_id AS "organizationId",
               entity_id AS "entityId", occurred_at AS "occurredAt", provenance,
               currency, amount_numeric::text AS amount, payload
        FROM admin_domain_events_v1
        WHERE domain = 'PILOT_OUTCOME'
          AND is_demo = false AND is_test = false AND is_admin = false
        ORDER BY occurred_at DESC
        LIMIT 200
      `;
      return { rows, excludedDemoTestAdmin: true };
    });
  }

  @Get('corporate-finance/accounts')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async accounts(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_READ', 'CORP_FINANCE_ACCOUNTS_READ');
      return {
        separatedFromTenantGmv: true,
        accounts: await tx.$queryRaw`
          SELECT code, name, account_type AS "accountType", normal_side AS "normalSide", active
          FROM corp_ledger_accounts_v1 ORDER BY code ASC
        `,
        locks: await tx.$queryRaw`
          SELECT period_month AS "periodMonth", currency, reason, locked_at AS "lockedAt"
          FROM corp_period_locks_v1 ORDER BY period_month DESC LIMIT 36
        `,
      };
    });
  }

  @Post('corporate-finance/journal')
  @OrganizationAccess('team')
  async createJournal(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(journalEntrySchema)) input: z.infer<typeof journalEntrySchema>,
  ) {
    if (input.fxRate && (!input.fxSource || !input.fxDate || new Prisma.Decimal(input.fxRate).lte(0))) {
      throw new BadRequestException({
        code: 'INVALID_FX_PROVENANCE',
        message: 'Pozitif döviz kuru ile fxSource ve fxDate zorunludur.',
      });
    }

    let debitSum = new Prisma.Decimal(0);
    let creditSum = new Prisma.Decimal(0);
    for (const line of input.lines) {
      const d = new Prisma.Decimal(line.debit);
      const c = new Prisma.Decimal(line.credit);
      if ((d.gt(0) && c.gt(0)) || (d.eq(0) && c.eq(0))) {
        throw new BadRequestException({
          code: 'INVALID_JOURNAL_LINE',
          message: 'Her yevmiye satırında yalnızca borç veya yalnızca alacak sıfırdan büyük olmalıdır.',
        });
      }
      debitSum = debitSum.plus(d);
      creditSum = creditSum.plus(c);
    }
    if (!debitSum.eq(creditSum) || debitSum.eq(0)) {
      throw new BadRequestException({
        code: 'UNBALANCED_JOURNAL_ENTRY',
        message: 'Borç ve alacak toplamları eşit ve sıfırdan büyük olmalıdır.',
      });
    }

    const payloadHash = sha256({
      entryDate: input.entryDate,
      currency: input.currency,
      taxBasis: input.taxBasis,
      lines: input.lines,
    });

    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_WRITE', 'CORP_FINANCE_JOURNAL_CREATE', input.idempotencyKey);
      if (input.reversesEntryId) {
        await requireDualApproval(tx, req, 'billing', { action: 'reverse-journal', reversesEntryId: input.reversesEntryId });
      }
      const actorId = req.scope!.userId;

      const existing = (await tx.$queryRaw`
        SELECT id, payload_hash AS "payloadHash" FROM corp_journal_entries_v1
        WHERE idempotency_key = ${input.idempotencyKey}
      `) as Array<{ id: string; payloadHash: string | null }>;

      if (existing.length > 0) {
        if (existing[0].payloadHash && existing[0].payloadHash !== payloadHash) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Aynı idempotencyKey farklı bir yevmiye içeriği ile yeniden kullanılamaz.',
          });
        }
        return { ok: true, deduplicated: true, entryId: existing[0].id };
      }

      const [created] = (await tx.$queryRaw`
        INSERT INTO corp_journal_entries_v1 (
          idempotency_key, payload_hash, entry_date, cash_date, description, reason, currency, tax_basis,
          fx_rate, fx_source, fx_date, is_founder_funded, is_refund,
          is_annual_prepayment, deferred_months, evidence_ref, reverses_entry_id, created_by
        ) VALUES (
          ${input.idempotencyKey}, ${payloadHash}, ${input.entryDate}::date, ${input.cashDate ?? null}::date,
          ${input.description}, ${input.reason ?? null}, ${input.currency}, ${input.taxBasis},
          ${input.fxRate ?? null}::numeric, ${input.fxSource ?? null}, ${input.fxDate ?? null}::date,
          ${input.isFounderFunded}, ${input.isRefund},
          ${input.isAnnualPrepayment}, ${input.deferredMonths ?? null},
          ${input.evidenceRef ?? null}, ${input.reversesEntryId ?? null}::uuid, ${actorId}::uuid
        )
        RETURNING id
      `) as Array<{ id: string }>;

      for (const l of input.lines) {
        await tx.$executeRaw`
          INSERT INTO corp_journal_lines_v1 (
            entry_id, account_code, debit, credit, organization_id, feature_key, memo
          ) VALUES (
            ${created.id}::uuid, ${l.accountCode}, ${l.debit}::numeric, ${l.credit}::numeric,
            ${l.organizationId ?? null}::uuid, ${l.featureKey ?? null}, ${l.memo ?? null}
          )
        `;
      }

      // A04-04: Generate monthly deferred revenue schedule STRICTLY from deferred liability (2400) credit sum!
      if (input.isAnnualPrepayment && input.deferredMonths && input.deferredMonths > 0) {
        const deferredCreditSum = input.lines
          .filter((l) => l.accountCode === '2400')
          .reduce((acc, l) => acc.plus(new Prisma.Decimal(l.credit)), new Prisma.Decimal(0));
        if (deferredCreditSum.lte(0)) {
          throw new BadRequestException({
            code: 'DEFERRED_LIABILITY_LINE_REQUIRED',
            message: 'Yıllık peşin ödemelerde 2400 (Ertelenmiş Gelirler) alacak satırı zorunludur.',
          });
        }
        const start = new Date(`${input.entryDate}T00:00:00Z`);
        const perMonth = deferredCreditSum.div(input.deferredMonths);
        let remaining = deferredCreditSum;
        for (let i = 0; i < input.deferredMonths; i++) {
          const recMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1))
            .toISOString()
            .slice(0, 10);
          const amt = i === input.deferredMonths - 1 ? remaining : perMonth.toDecimalPlaces(4);
          remaining = remaining.minus(amt);
          await tx.$executeRaw`
            INSERT INTO corp_deferred_schedules_v1 (entry_id, recognition_month, currency, amount)
            VALUES (${created.id}::uuid, ${recMonth}::date, ${input.currency}, ${amt.toFixed(4)}::numeric)
          `;
        }
      }

      return { ok: true, deduplicated: false, entryId: created.id, totalBalanced: debitSum.toFixed(4) };
    });
  }

  /**
   * A03-02: Separate openingBalance, periodMovements (accrual & cash), and closingBalance!
   */
  @Get('corporate-finance/summary')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async corporateSummary(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(periodQuerySchema)) q: z.infer<typeof periodQuerySchema>,
  ) {
    if (q.dateFrom && q.dateTo && q.dateFrom > q.dateTo) {
      throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'Başlangıç tarihi bitiş tarihinden büyük olamaz.' });
    }
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_READ', 'CORP_FINANCE_SUMMARY_READ');

      // A04-04: Opening CASH uses cash_date < dateFrom (NOT entry_date < dateFrom)!
      const [openingCashRow] = (await tx.$queryRaw`
        SELECT coalesce(sum(l.debit - l.credit), 0)::text AS cash
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        WHERE l.account_code = '1000'
          AND e.currency = ${q.currency}
          AND e.cash_date IS NOT NULL
          AND ${q.dateFrom ?? null}::date IS NOT NULL
          AND e.cash_date < ${q.dateFrom ?? null}::date
      `) as Array<{ cash: string }>;

      const [openingAccrualRow] = (await tx.$queryRaw`
        SELECT
          coalesce(sum(CASE WHEN l.account_code = '2400' THEN l.credit - l.debit ELSE 0 END), 0)::text AS deferred,
          coalesce(sum(CASE WHEN l.account_code = '2800' THEN l.credit - l.debit ELSE 0 END), 0)::text AS founder
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        WHERE e.currency = ${q.currency}
          AND ${q.dateFrom ?? null}::date IS NOT NULL
          AND e.entry_date < ${q.dateFrom ?? null}::date
      `) as Array<{ deferred: string; founder: string }>;
      const opening = {
        cash: openingCashRow?.cash ?? '0',
        deferred: openingAccrualRow?.deferred ?? '0',
        founder: openingAccrualRow?.founder ?? '0',
      };

      const accrual = (await tx.$queryRaw`
        SELECT
          a.account_type AS "accountType",
          a.code, a.name,
          coalesce(sum(CASE WHEN a.normal_side = 'CREDIT' THEN l.credit - l.debit ELSE l.debit - l.credit END), 0)::text AS balance
        FROM corp_ledger_accounts_v1 a
        LEFT JOIN corp_journal_lines_v1 l ON l.account_code = a.code
        LEFT JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
          AND e.currency = ${q.currency}
          AND (${q.dateFrom ?? null}::date IS NULL OR e.entry_date >= ${q.dateFrom ?? null}::date)
          AND (${q.dateTo ?? null}::date IS NULL OR e.entry_date <= ${q.dateTo ?? null}::date)
        WHERE e.id IS NOT NULL OR l.id IS NULL
        GROUP BY a.account_type, a.code, a.name
        ORDER BY a.code
      `) as Array<{ accountType: string; code: string; name: string; balance: string }>;

      let periodRevenue = new Prisma.Decimal(0);
      let periodExpenses = new Prisma.Decimal(0);
      let periodDeferredMove = new Prisma.Decimal(0);
      let periodFounderMove = new Prisma.Decimal(0);
      for (const r of accrual) {
        const b = new Prisma.Decimal(r.balance);
        if (r.accountType === 'REVENUE') periodRevenue = periodRevenue.plus(b);
        if (r.accountType === 'EXPENSE') periodExpenses = periodExpenses.plus(b);
        if (r.code === '2400') periodDeferredMove = periodDeferredMove.plus(b);
        if (r.code === '2800') periodFounderMove = periodFounderMove.plus(b);
      }

      const [cashMoveRow] = (await tx.$queryRaw`
        SELECT coalesce(sum(l.debit - l.credit), 0)::text AS net_cash
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        WHERE l.account_code = '1000'
          AND e.currency = ${q.currency}
          AND e.cash_date IS NOT NULL
          AND (${q.dateFrom ?? null}::date IS NULL OR e.cash_date >= ${q.dateFrom ?? null}::date)
          AND (${q.dateTo ?? null}::date IS NULL OR e.cash_date <= ${q.dateTo ?? null}::date)
      `) as Array<{ net_cash: string }>;

      const openCash = new Prisma.Decimal(opening?.cash ?? '0');
      const openDeferred = new Prisma.Decimal(opening?.deferred ?? '0');
      const openFounder = new Prisma.Decimal(opening?.founder ?? '0');
      const moveCash = new Prisma.Decimal(cashMoveRow?.net_cash ?? '0');

      return {
        separatedFromTenantGmv: true,
        currency: q.currency,
        openingBalances: {
          cashBalance: openCash.toFixed(2),
          deferredAnnualPrepayments: openDeferred.toFixed(2),
          founderFundedLiabilities: openFounder.toFixed(2),
        },
        periodMovements: {
          revenue: periodRevenue.toFixed(2),
          expenses: periodExpenses.toFixed(2),
          operatingResult: periodRevenue.minus(periodExpenses).toFixed(2),
          netCashFlow: moveCash.toFixed(2),
          deferredChange: periodDeferredMove.toFixed(2),
          founderChange: periodFounderMove.toFixed(2),
        },
        closingBalances: {
          cashBalance: openCash.plus(moveCash).toFixed(2),
          deferredAnnualPrepayments: openDeferred.plus(periodDeferredMove).toFixed(2),
          founderFundedLiabilities: openFounder.plus(periodFounderMove).toFixed(2),
        },
        accrual: {
          revenue: periodRevenue.toFixed(2),
          expenses: periodExpenses.toFixed(2),
          operatingResult: periodRevenue.minus(periodExpenses).toFixed(2),
          deferredAnnualPrepayments: openDeferred.plus(periodDeferredMove).toFixed(2),
          founderFundedLiabilities: openFounder.plus(periodFounderMove).toFixed(2),
          accounts: accrual,
        },
        cashBasis: {
          cashBalance: openCash.plus(moveCash).toFixed(2),
          netCashFlow: moveCash.toFixed(2),
        },
      };
    });
  }

  @Post('corporate-finance/recognize-deferred')
  @OrganizationAccess('team')
  async recognizeDeferred(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(z.strictObject({ recognitionMonth: z.iso.date(), currency: z.string().trim().length(3).toUpperCase() })))
    input: { recognitionMonth: string; currency: string },
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_WRITE', 'CORP_DEFERRED_RECOGNIZE', input.recognitionMonth);
      const actorId = req.scope!.userId;
      const due = (await tx.$queryRaw`
        SELECT id, entry_id AS "entryId", to_char(recognition_month, 'YYYY-MM-DD') AS month, amount::text AS amount
        FROM corp_deferred_schedules_v1
        WHERE recognized = false
          AND currency = ${input.currency}
          AND recognition_month <= date_trunc('month', ${input.recognitionMonth}::date)::date
        ORDER BY recognition_month ASC
        LIMIT 100
      `) as Array<{ id: string; entryId: string; month: string; amount: string }>;

      let postedCount = 0;
      let totalRecognized = new Prisma.Decimal(0);
      for (const item of due) {
        const key = `DEFREC:${item.entryId}:${item.month}`;
        const payloadHash = sha256({ key, currency: input.currency, amount: item.amount });
        const inserted = (await tx.$queryRaw`
          INSERT INTO corp_journal_entries_v1 (
            idempotency_key, payload_hash, entry_date, description, currency, tax_basis, created_by
          ) VALUES (
            ${key}, ${payloadHash}, ${item.month}::date, ${'Ertelenmiş gelir tahakkuku ' + item.month},
            ${input.currency}, 'NET', ${actorId}::uuid
          )
          ON CONFLICT (idempotency_key) DO NOTHING
          RETURNING id
        `) as Array<{ id: string }>;
        if (inserted.length > 0) {
          await tx.$executeRaw`
            INSERT INTO corp_journal_lines_v1 (entry_id, account_code, debit, credit, memo)
            VALUES (${inserted[0].id}::uuid, '2400', ${item.amount}::numeric, 0, 'Deferred recognition')
          `;
          await tx.$executeRaw`
            INSERT INTO corp_journal_lines_v1 (entry_id, account_code, debit, credit, memo)
            VALUES (${inserted[0].id}::uuid, '4000', 0, ${item.amount}::numeric, 'Recognized SaaS revenue')
          `;
          await tx.$executeRaw`
            UPDATE corp_deferred_schedules_v1 SET recognized = true, recognized_at = now()
            WHERE id = ${item.id}::uuid
          `;
          postedCount += 1;
          totalRecognized = totalRecognized.plus(new Prisma.Decimal(item.amount));
        }
      }
      return { ok: true, postedCount, totalRecognized: totalRecognized.toFixed(2), currency: input.currency };
    });
  }

  @Post('corporate-finance/period-locks')
  @OrganizationAccess('team')
  async lockPeriod(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(periodLockSchema)) input: z.infer<typeof periodLockSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_APPROVE', 'CORP_PERIOD_LOCK', input.periodMonth);
      await requireDualApproval(tx, req, 'billing', { action: 'lock-period', periodMonth: input.periodMonth, currency: input.currency });
      await tx.$executeRaw`
        INSERT INTO corp_period_locks_v1 (period_month, currency, reason, locked_by)
        VALUES (date_trunc('month', ${input.periodMonth}::date)::date, ${input.currency}, ${input.reason}, ${req.scope!.userId}::uuid)
        ON CONFLICT (period_month, currency) DO NOTHING
      `;
      return { ok: true, locked: true };
    });
  }

  @Get('corporate-finance/invoices')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async listInvoices(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_READ', 'CORP_INVOICES_READ');
      const rows = await tx.$queryRaw`
        SELECT id, direction, invoice_no AS "invoiceNo", counterparty_name AS "counterpartyName",
               issue_date AS "issueDate", due_date AS "dueDate", currency,
               net_amount::text AS "netAmount", vat_amount::text AS "vatAmount",
               gross_amount::text AS "grossAmount", collected_amount::text AS "collectedAmount",
               refunded_amount::text AS "refundedAmount", status, evidence_ref AS "evidenceRef"
        FROM corp_invoices_v1 ORDER BY issue_date DESC LIMIT 200
      `;
      return { separatedFromTenantGmv: true, rows };
    });
  }

  @Post('corporate-finance/invoices')
  @OrganizationAccess('team')
  async createInvoice(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(invoiceSchema)) input: z.infer<typeof invoiceSchema>,
  ) {
    const net = new Prisma.Decimal(input.netAmount);
    const vat = new Prisma.Decimal(input.vatAmount);
    const gross = net.plus(vat);
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_WRITE', 'CORP_INVOICE_CREATE', input.invoiceNo);
      const inserted = (await tx.$queryRaw`
        INSERT INTO corp_invoices_v1 (
          idempotency_key, direction, invoice_no, counterparty_name, organization_id,
          issue_date, due_date, currency, net_amount, vat_amount, gross_amount,
          is_annual_prepayment, deferred_months, evidence_ref, created_by
        ) VALUES (
          ${input.idempotencyKey}, ${input.direction}, ${input.invoiceNo}, ${input.counterpartyName},
          ${input.organizationId ?? null}::uuid, ${input.issueDate}::date, ${input.dueDate}::date,
          ${input.currency}, ${net.toFixed(4)}::numeric, ${vat.toFixed(4)}::numeric, ${gross.toFixed(4)}::numeric,
          ${input.isAnnualPrepayment}, ${input.deferredMonths ?? null}, ${input.evidenceRef ?? null},
          ${req.scope!.userId}::uuid
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id
      `) as Array<{ id: string }>;
      return { ok: true, deduplicated: inserted.length === 0, id: inserted[0]?.id ?? null };
    });
  }

  @Post('corporate-finance/budgets')
  @OrganizationAccess('team')
  async upsertBudget(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(budgetSchema)) input: z.infer<typeof budgetSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_WRITE', 'CORP_FINANCE_BUDGET_WRITE', input.accountCode);
      await tx.$executeRaw`
        INSERT INTO corp_budgets_v1 (period_month, account_code, currency, budget_amount, note, created_by)
        VALUES (date_trunc('month', ${input.periodMonth}::date)::date, ${input.accountCode}, ${input.currency}, ${input.budgetAmount}::numeric, ${input.note ?? null}, ${req.scope!.userId}::uuid)
        ON CONFLICT (period_month, account_code, currency) DO UPDATE SET
          budget_amount = EXCLUDED.budget_amount,
          note = EXCLUDED.note
      `;
      return { ok: true };
    });
  }

  @Post('corporate-finance/reconciliations')
  @OrganizationAccess('team')
  async reconcileCorp(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(reconciliationSchema)) input: z.infer<typeof reconciliationSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_APPROVE', 'CORP_FINANCE_RECONCILE', input.periodMonth);
      const [balRow] = (await tx.$queryRaw`
        SELECT coalesce(sum(l.debit - l.credit), 0)::text AS bal
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        WHERE l.account_code = '1000'
          AND e.currency = ${input.currency}
          AND e.cash_date IS NOT NULL
          AND e.cash_date < (date_trunc('month', ${input.periodMonth}::date)::date + interval '1 month')::date
      `) as Array<{ bal: string }>;

      const ledgerBal = new Prisma.Decimal(balRow?.bal ?? '0');
      const stmtBal = new Prisma.Decimal(input.statementBalance);
      const variance = stmtBal.minus(ledgerBal);
      const status = variance.eq(0) ? 'MATCHED' : 'VARIANCE';

      await tx.$executeRaw`
        INSERT INTO corp_reconciliations_v1 (
          period_month, currency, statement_balance, ledger_balance, variance, status, evidence_ref, reconciled_by
        ) VALUES (
          date_trunc('month', ${input.periodMonth}::date)::date, ${input.currency},
          ${stmtBal.toFixed(4)}::numeric, ${ledgerBal.toFixed(4)}::numeric, ${variance.toFixed(4)}::numeric,
          ${status}, ${input.evidenceRef ?? null}, ${req.scope!.userId}::uuid
        )
      `;
      return {
        ok: true,
        status,
        ledgerBalance: ledgerBal.toFixed(4),
        statementBalance: stmtBal.toFixed(4),
        variance: variance.toFixed(4),
      };
    });
  }

  @Post('cost-allocations')
  @OrganizationAccess('team')
  async recordCostAllocation(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(costAllocationSchema)) input: z.infer<typeof costAllocationSchema>,
  ) {
    if (input.costBasis === 'ALLOCATED' && !input.allocationRuleVersion) {
      throw new BadRequestException({
        code: 'ALLOCATION_RULE_REQUIRED',
        message: 'ALLOCATED maliyet kayıtları allocationRuleVersion içermelidir.',
      });
    }
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'FINANCE_WRITE', 'ADMIN_COST_ALLOCATION_WRITE', input.targetLevel);
      const res = await tx.$executeRaw`
        INSERT INTO admin_cost_allocations_v1 (
          idempotency_key, period_month, target_level, target_id, category,
          cost_basis, allocation_rule_version, currency, amount_numeric, source_ref
        ) VALUES (
          ${input.idempotencyKey}, date_trunc('month', ${input.periodMonth}::date)::date,
          ${input.targetLevel}, ${input.targetId}, ${input.category},
          ${input.costBasis}, ${input.allocationRuleVersion ?? null},
          ${input.currency ?? null}, ${input.amountNumeric ?? null}::numeric, ${input.sourceRef ?? null}
        )
        ON CONFLICT (idempotency_key) DO NOTHING
      `;
      return { ok: true, deduplicated: res === 0 };
    });
  }

  @Get('data-quality')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async dataQuality(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'FINANCE_READ', 'ADMIN_DATA_QUALITY_READ');
      const [unbalanced] = (await tx.$queryRaw`
        SELECT count(*)::int AS cnt FROM (
          SELECT entry_id FROM corp_journal_lines_v1
          GROUP BY entry_id HAVING sum(debit) <> sum(credit)
        ) u
      `) as Array<{ cnt: number }>;

      const [coverage] = (await tx.$queryRaw`
        SELECT
          count(*) FILTER (WHERE event_type = 'ADVERTISED' AND is_current = true)::int AS "advertisedEvents",
          count(*) FILTER (WHERE event_type = 'ADVERTISED' AND is_repost_duplicate = true)::int AS "repostDuplicates",
          count(*) FILTER (WHERE event_type = 'PICKED_UP' AND is_current = true)::int AS "evidencedPickups",
          count(*) FILTER (WHERE event_type = 'DELIVERED' AND measured_weight_kg IS NOT NULL)::int AS "measuredDeliveries",
          count(*) FILTER (WHERE event_type = 'DELIVERED' AND measured_weight_kg IS NULL)::int AS "unknownDeliveryWeights"
        FROM fie_lifecycle_events_v2
        WHERE tenant = ${organizationId}::uuid
      `) as Array<Record<string, number>>;

      const pipeline = await getPipelineStatus(tx);

      return {
        status: unbalanced.cnt > 0 || pipeline.failedOutboxBuckets > 0 ? 'ACTION_REQUIRED' : 'OK',
        pipeline,
        checks: {
          unbalancedCorporateJournals: unbalanced.cnt,
          failedOutboxBuckets: pipeline.failedOutboxBuckets,
        },
        coverageInventory: coverage,
      };
    });
  }
}

@Module({
  imports: [AuthorizationModule, OperationsStoreModule, DatabaseModule],
  controllers: [AdminFoundationController],
  providers: [FieOutboxWorker],
})
export class AdminFoundationModule {}
