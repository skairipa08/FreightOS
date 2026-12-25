import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Module,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { METRIC_DEFINITIONS } from './admin-saas-metrics';
import { HANDLING_CONSTRAINTS, VEHICLE_TRAILER_TAXONOMY } from './admin-vehicle-taxonomy';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { requireTrustAdmin } from './trust-security';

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
    .enum(['LIVE_TRANSACTIONAL', 'BACKFILL', 'MANUAL_WITH_EVIDENCE', 'CORRECTION', 'REVERSAL'])
    .default('LIVE_TRANSACTIONAL'),
  reversesEventId: z.uuid().nullable().optional(),
  isDemo: z.boolean().default(false),
  isTest: z.boolean().default(false),
  isAdmin: z.boolean().default(false),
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

async function auditAdmin(tx: Prisma.TransactionClient, req: ApiRequest, kind: string, reference?: string) {
  await requireTrustAdmin(tx, req);
  const { userId, organizationId } = req.scope!;
  await tx.securityEvent.create({ data: { actorId: userId, userId, organizationId, kind, reference } });
}

@Controller('admin')
export class AdminFoundationController {
  constructor(private readonly store: OperationsStore) {}

  @Get('metric-definitions')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async definitions(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await auditAdmin(tx, req, 'ADMIN_METRIC_DEFINITIONS_READ');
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
      await auditAdmin(tx, req, 'ADMIN_DOMAIN_EVENT_WRITE', input.domain);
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
          ${input.isDemo}, ${input.isTest}, ${input.isAdmin},
          ${input.currency ?? null}, ${input.amountNumeric ?? null}::numeric,
          ${input.taxBasis}, ${input.fxRate ?? null}::numeric, ${input.fxSource ?? null},
          ${input.fxDate ?? null}::date, ${JSON.stringify(input.payload)}::jsonb
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING event_id AS "eventId"
      `) as Array<{ eventId: string }>;

      return {
        ok: true,
        deduplicated: inserted.length === 0,
        eventId: inserted[0]?.eventId ?? null,
      };
    });
  }

  @Get('pilot-outcomes')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async pilotOutcomes(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await auditAdmin(tx, req, 'ADMIN_PILOT_OUTCOMES_READ');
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
      await auditAdmin(tx, req, 'CORP_FINANCE_ACCOUNTS_READ');
      return {
        separatedFromTenantGmv: true,
        accounts: await tx.$queryRaw`
          SELECT code, name, account_type AS "accountType", normal_side AS "normalSide", active
          FROM corp_ledger_accounts_v1 ORDER BY code ASC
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
    // Enforce exact balanced double-entry using Prisma.Decimal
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

    return this.store.write(req, 'team', async (tx) => {
      await auditAdmin(tx, req, 'CORP_FINANCE_JOURNAL_CREATE', input.idempotencyKey);
      const actorId = req.scope!.userId;
      const inserted = (await tx.$queryRaw`
        INSERT INTO corp_journal_entries_v1 (
          idempotency_key, entry_date, cash_date, description, currency, tax_basis,
          fx_rate, fx_source, fx_date, is_founder_funded, is_refund,
          is_annual_prepayment, deferred_months, evidence_ref, reverses_entry_id, created_by
        ) VALUES (
          ${input.idempotencyKey}, ${input.entryDate}::date, ${input.cashDate ?? null}::date,
          ${input.description}, ${input.currency}, ${input.taxBasis},
          ${input.fxRate ?? null}::numeric, ${input.fxSource ?? null}, ${input.fxDate ?? null}::date,
          ${input.isFounderFunded}, ${input.isRefund},
          ${input.isAnnualPrepayment}, ${input.deferredMonths ?? null},
          ${input.evidenceRef ?? null}, ${input.reversesEntryId ?? null}::uuid, ${actorId}::uuid
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id
      `) as Array<{ id: string }>;

      if (!inserted.length) {
        return { ok: true, deduplicated: true, entryId: null };
      }

      const entryId = inserted[0].id;
      for (const l of input.lines) {
        await tx.$executeRaw`
          INSERT INTO corp_journal_lines_v1 (
            entry_id, account_code, debit, credit, organization_id, feature_key, memo
          ) VALUES (
            ${entryId}::uuid, ${l.accountCode}, ${l.debit}::numeric, ${l.credit}::numeric,
            ${l.organizationId ?? null}::uuid, ${l.featureKey ?? null}, ${l.memo ?? null}
          )
        `;
      }
      return { ok: true, deduplicated: false, entryId, totalBalanced: debitSum.toFixed(4) };
    });
  }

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
      await auditAdmin(tx, req, 'CORP_FINANCE_SUMMARY_READ');

      // Accrual P&L (strictly separated by currency, never summing mixed currencies!)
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

      let revenue = new Prisma.Decimal(0);
      let expenses = new Prisma.Decimal(0);
      let cashBalance = new Prisma.Decimal(0);
      let deferredRevenue = new Prisma.Decimal(0);
      let founderAdvance = new Prisma.Decimal(0);
      for (const r of accrual) {
        const b = new Prisma.Decimal(r.balance);
        if (r.accountType === 'REVENUE') revenue = revenue.plus(b);
        if (r.accountType === 'EXPENSE') expenses = expenses.plus(b);
        if (r.code === '1000') cashBalance = cashBalance.plus(b);
        if (r.code === '2400') deferredRevenue = deferredRevenue.plus(b);
        if (r.code === '2800') founderAdvance = founderAdvance.plus(b);
      }

      // Cash-basis flow (only entries with explicit cash_date!)
      const cashFlowRow = (await tx.$queryRaw`
        SELECT
          coalesce(sum(l.debit - l.credit), 0)::text AS net_cash
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        WHERE l.account_code = '1000'
          AND e.currency = ${q.currency}
          AND e.cash_date IS NOT NULL
          AND (${q.dateFrom ?? null}::date IS NULL OR e.cash_date >= ${q.dateFrom ?? null}::date)
          AND (${q.dateTo ?? null}::date IS NULL OR e.cash_date <= ${q.dateTo ?? null}::date)
      `) as Array<{ net_cash: string }>;

      return {
        separatedFromTenantGmv: true,
        currency: q.currency,
        accrual: {
          revenue: revenue.toFixed(2),
          expenses: expenses.toFixed(2),
          operatingResult: revenue.minus(expenses).toFixed(2),
          deferredAnnualPrepayments: deferredRevenue.toFixed(2),
          founderFundedLiabilities: founderAdvance.toFixed(2),
          accounts: accrual,
        },
        cashBasis: {
          cashBalance: cashBalance.toFixed(2),
          netCashFlow: new Prisma.Decimal(cashFlowRow[0]?.net_cash ?? '0').toFixed(2),
        },
      };
    });
  }

  @Post('corporate-finance/budgets')
  @OrganizationAccess('team')
  async upsertBudget(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(budgetSchema)) input: z.infer<typeof budgetSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await auditAdmin(tx, req, 'CORP_FINANCE_BUDGET_WRITE', input.accountCode);
      const actorId = req.scope!.userId;
      await tx.$executeRaw`
        INSERT INTO corp_budgets_v1 (period_month, account_code, currency, budget_amount, note, created_by)
        VALUES (date_trunc('month', ${input.periodMonth}::date)::date, ${input.accountCode}, ${input.currency}, ${input.budgetAmount}::numeric, ${input.note ?? null}, ${actorId}::uuid)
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
      await auditAdmin(tx, req, 'CORP_FINANCE_RECONCILE', input.periodMonth);
      const actorId = req.scope!.userId;
      const balRow = (await tx.$queryRaw`
        SELECT coalesce(sum(l.debit - l.credit), 0)::text AS bal
        FROM corp_journal_lines_v1 l
        JOIN corp_journal_entries_v1 e ON e.id = l.entry_id
        WHERE l.account_code = '1000'
          AND e.currency = ${input.currency}
          AND e.cash_date IS NOT NULL
          AND e.cash_date < (date_trunc('month', ${input.periodMonth}::date)::date + interval '1 month')::date
      `) as Array<{ bal: string }>;

      const ledgerBal = new Prisma.Decimal(balRow[0]?.bal ?? '0');
      const stmtBal = new Prisma.Decimal(input.statementBalance);
      const variance = stmtBal.minus(ledgerBal);
      const status = variance.eq(0) ? 'MATCHED' : 'VARIANCE';

      await tx.$executeRaw`
        INSERT INTO corp_reconciliations_v1 (
          period_month, currency, statement_balance, ledger_balance, variance, status, evidence_ref, reconciled_by
        ) VALUES (
          date_trunc('month', ${input.periodMonth}::date)::date, ${input.currency},
          ${stmtBal.toFixed(4)}::numeric, ${ledgerBal.toFixed(4)}::numeric, ${variance.toFixed(4)}::numeric,
          ${status}, ${input.evidenceRef ?? null}, ${actorId}::uuid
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
      await auditAdmin(tx, req, 'ADMIN_COST_ALLOCATION_WRITE', input.targetLevel);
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
      await auditAdmin(tx, req, 'ADMIN_DATA_QUALITY_READ');
      const [outbox] = (await tx.$queryRaw`
        SELECT
          count(*) FILTER (WHERE status = 'PENDING')::int AS pending,
          count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
          min(created_at) FILTER (WHERE status = 'PENDING') AS "oldestPendingAt"
        FROM fie_rollup_outbox_v2
      `) as Array<{ pending: number; failed: number; oldestPendingAt: Date | null }>;

      const [pendingCls] = (await tx.$queryRaw`
        SELECT count(*)::int AS cnt FROM fie_lifecycle_events_v2 WHERE classification_pending = true
      `) as Array<{ cnt: number }>;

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

      const [pipeline] = (await tx.$queryRaw`
        SELECT last_run_at AS "lastRunAt", last_success_at AS "lastSuccessAt", last_processed_count AS "lastProcessedCount"
        FROM fie_pipeline_status_v2 WHERE worker_name = 'fie_outbox_v3'
      `) as Array<{ lastRunAt: Date | null; lastSuccessAt: Date | null; lastProcessedCount: number }>;

      const freshnessState =
        outbox.failed > 0 ? 'DEGRADED' : outbox.pending > 20 ? 'LAGGING' : 'FRESH';

      return {
        status: unbalanced.cnt > 0 || outbox.failed > 0 ? 'ACTION_REQUIRED' : 'OK',
        pipeline: {
          freshnessState,
          pendingOutboxBuckets: outbox.pending,
          failedOutboxBuckets: outbox.failed,
          oldestPendingAt: outbox.oldestPendingAt,
          pendingClassificationEvents: pendingCls.cnt,
          lastSuccessAt: pipeline?.lastSuccessAt ?? null,
        },
        checks: {
          unbalancedCorporateJournals: unbalanced.cnt,
          failedOutboxBuckets: outbox.failed,
        },
        coverageInventory: coverage,
      };
    });
  }
}

@Module({
  imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [AdminFoundationController],
})
export class AdminFoundationModule {}
