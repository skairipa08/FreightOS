import {
  Body,
  Controller,
  Get,
  Header,
  Module,
  Patch,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireAdminPermission } from './admin-auth';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';

const goalSchema = z.strictObject({
  title: z.string().trim().min(3).max(160),
  metricKey: z.string().trim().min(2).max(48),
  periodMonth: z.iso.date(),
  targetValue: z.string().regex(/^-?\d+(?:\.\d{1,4})?$/),
  currentValue: z.string().regex(/^-?\d+(?:\.\d{1,4})?$/).nullable().optional(),
  unit: z.string().trim().min(1).max(24),
  note: z.string().trim().max(400).optional(),
});

const decisionSchema = z.strictObject({
  title: z.string().trim().min(3).max(180),
  context: z.string().trim().min(5).max(800),
  rationale: z.string().trim().min(5).max(800),
  expectedImpact: z.string().trim().max(400).optional(),
  reviewDate: z.iso.date().nullable().optional(),
});

const scenarioSchema = z.strictObject({
  name: z.string().trim().min(2).max(160),
  currency: z.string().trim().length(3).toUpperCase().default('TRY'),
  activeOrgs: z.number().int().min(0).max(100000),
  monthlyArpa: z.number().finite().min(0).max(1000000),
  monthlyFixedCost: z.number().finite().min(0).max(100000000),
  variableCostPerOrg: z.number().finite().min(0).max(1000000),
  monthlyChurnPct: z.number().finite().min(0).max(100),
});

const featureRequestSchema = z.strictObject({
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(5).max(1000),
  segment: z.string().trim().min(2).max(48).default('GENERAL'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
});

const savedViewSchema = z.strictObject({
  name: z.string().trim().min(2).max(100),
  workspace: z.string().trim().min(2).max(32),
  filters: z.record(z.string(), z.unknown()),
});

const reportDefSchema = z.strictObject({
  name: z.string().trim().min(3).max(140),
  reportType: z.enum(['CEO_DAILY', 'FINANCE_MONTHLY', 'GROWTH_WEEKLY', 'OPS_QUALITY']),
  cadence: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
  format: z.enum(['CSV', 'XLSX', 'PDF']),
});

const statusUpdateSchema = z.strictObject({
  status: z.string().trim().min(2).max(20),
  outcomeNote: z.string().trim().max(400).optional(),
});

@Controller('admin/management')
export class AdminManagementController {
  constructor(private readonly store: OperationsStore) {}

  @Get('profiles-360')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async profiles360(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_PROFILES_360_READ');
      const [uniqueUsersRow] = (await tx.$queryRaw`
        SELECT
          count(DISTINCT "userId")::int AS "uniqueUsers",
          count(*)::int AS "totalRoleAssignments"
        FROM "OrganizationMembership"
        WHERE "organizationId" = ${organizationId}::uuid
      `) as Array<{ uniqueUsers: number; totalRoleAssignments: number }>;

      const roleBreakdown = await tx.organizationMembership.groupBy({
        by: ['role'],
        where: { organizationId },
        _count: true,
      });
      const drivers = await tx.driver.count({ where: { organizationId, archivedAt: null } });
      const vehicles = await tx.vehicle.count({ where: { organizationId, archivedAt: null } });
      const openSupport = await tx.trustRequest.count({ where: { organizationId, status: 'OPEN' } });
      const pendingVerifications = await tx.verificationReview.count({
        where: { organizationId, status: 'PENDING' },
      });

      return {
        uniqueUsers: uniqueUsersRow?.uniqueUsers ?? 0,
        totalRoleAssignments: uniqueUsersRow?.totalRoleAssignments ?? 0,
        roleBreakdown: roleBreakdown.map((r) => ({ role: r.role, count: r._count })),
        drivers,
        vehicles,
        openSupport,
        pendingVerifications,
        subscriptionStatus: 'UNAVAILABLE',
      };
    });
  }

  @Get('goals')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async listGoals(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GOALS_READ');
      return {
        rows: await tx.$queryRaw`
          SELECT id, title, metric_key AS "metricKey", to_char(period_month, 'YYYY-MM-DD') AS "periodMonth",
                 target_value::text AS "targetValue", current_value::text AS "currentValue",
                 unit, status, note, updated_at AS "updatedAt"
          FROM admin_goals_v1 ORDER BY period_month DESC, created_at DESC LIMIT 100
        `,
      };
    });
  }

  @Post('goals')
  @OrganizationAccess('team')
  async createGoal(@Req() req: ApiRequest, @Body(new SchemaPipe(goalSchema)) input: z.infer<typeof goalSchema>) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_GOALS_CREATE');
      const [row] = (await tx.$queryRaw`
        INSERT INTO admin_goals_v1 (title, metric_key, period_month, target_value, current_value, unit, owner_id, note)
        VALUES (${input.title}, ${input.metricKey}, date_trunc('month', ${input.periodMonth}::date)::date,
                ${input.targetValue}::numeric, ${input.currentValue ?? null}::numeric, ${input.unit},
                ${req.scope!.userId}::uuid, ${input.note ?? null})
        RETURNING id
      `) as Array<{ id: string }>;
      return { ok: true, id: row.id };
    });
  }

  @Get('decisions')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async listDecisions(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_DECISIONS_READ');
      return {
        rows: await tx.$queryRaw`
          SELECT id, title, context, rationale, expected_impact AS "expectedImpact",
                 status, review_date AS "reviewDate", outcome_note AS "outcomeNote",
                 created_at AS "createdAt"
          FROM admin_decisions_v1 ORDER BY created_at DESC LIMIT 100
        `,
      };
    });
  }

  @Post('decisions')
  @OrganizationAccess('team')
  async createDecision(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(decisionSchema)) input: z.infer<typeof decisionSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_DECISIONS_CREATE');
      const [row] = (await tx.$queryRaw`
        INSERT INTO admin_decisions_v1 (title, context, rationale, expected_impact, owner_id, review_date)
        VALUES (${input.title}, ${input.context}, ${input.rationale}, ${input.expectedImpact ?? null},
                ${req.scope!.userId}::uuid, ${input.reviewDate ?? null}::date)
        RETURNING id
      `) as Array<{ id: string }>;
      return { ok: true, id: row.id };
    });
  }

  /**
   * Deterministic rule-based recommendations computed strictly from live DB metrics.
   * Never hallucinates values; explicitly reports sample size & confidence.
   */
  @Get('recommendations')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async recommendations(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_RECOMMENDATIONS_READ');
      const [stats] = (await tx.$queryRaw`
        SELECT
          (SELECT count(*)::int FROM fie_rollup_outbox_v2 WHERE status = 'PENDING') AS pending_outbox,
          (SELECT count(*)::int FROM fie_lifecycle_events_v2 WHERE tenant = ${organizationId}::uuid AND event_type = 'ADVERTISED' AND declared_weight_kg IS NULL) AS missing_weights,
          (SELECT count(*)::int FROM fie_lifecycle_events_v2 WHERE tenant = ${organizationId}::uuid AND event_type = 'ADVERTISED') AS total_listings,
          (SELECT count(*)::int FROM "TrustRequest" WHERE "organizationId" = ${organizationId}::uuid AND status = 'OPEN') AS open_support,
          (SELECT count(*)::int FROM "VerificationReview" WHERE "organizationId" = ${organizationId}::uuid AND status = 'PENDING') AS pending_verifications
      `) as Array<{
        pending_outbox: number;
        missing_weights: number;
        total_listings: number;
        open_support: number;
        pending_verifications: number;
      }>;

      const generated = [
        stats.pending_outbox > 0
          ? {
              ruleKey: 'OUTBOX_BACKLOG',
              title: 'Bekleyen analitik outbox kovalarını işleyin',
              category: 'DATA_QUALITY',
              sampleSize: stats.pending_outbox,
              confidence: 'HIGH',
              estimatedImpact: 'Gösterge paneli veri tazeliğini FRESH durumuna taşır.',
            }
          : null,
        stats.total_listings > 0 && stats.missing_weights / stats.total_listings > 0.2
          ? {
              ruleKey: 'WEIGHT_COVERAGE_GAP',
              title: 'İlanlarda eksik tonaj girişlerini azaltın',
              category: 'FIE_QUALITY',
              sampleSize: stats.total_listings,
              confidence: stats.total_listings >= 20 ? 'HIGH' : 'MEDIUM',
              estimatedImpact: `Eksik ağırlık oranı %${Math.round((stats.missing_weights / stats.total_listings) * 100)}.`,
            }
          : null,
        stats.open_support >= 5
          ? {
              ruleKey: 'SUPPORT_QUEUE_PRESSURE',
              title: 'Açık destek taleplerini önceliklendirin',
              category: 'OPERATIONS',
              sampleSize: stats.open_support,
              confidence: 'HIGH',
              estimatedImpact: 'Pilot memnuniyet ve güven yanıt süresini iyileştirir.',
            }
          : null,
        stats.pending_verifications > 0
          ? {
              ruleKey: 'VERIFICATION_QUEUE',
              title: 'Bekleyen doğrulama incelemelerini tamamlayın',
              category: 'TRUST',
              sampleSize: stats.pending_verifications,
              confidence: 'HIGH',
              estimatedImpact: 'Doğrulanmış taşıyıcı/gönderici havuzunu büyütür.',
            }
          : null,
      ].filter((x): x is NonNullable<typeof x> => x !== null);

      for (const rec of generated) {
        await tx.$executeRaw`
          INSERT INTO admin_recommendations_v1 (organization_id, rule_key, title, category, evidence, sample_size, confidence, estimated_impact)
          VALUES (${organizationId}::uuid, ${rec.ruleKey}, ${rec.title}, ${rec.category}, ${JSON.stringify(stats)}::jsonb, ${rec.sampleSize}, ${rec.confidence}, ${rec.estimatedImpact})
          ON CONFLICT (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), rule_key) DO UPDATE SET
            sample_size = EXCLUDED.sample_size,
            evidence = EXCLUDED.evidence,
            estimated_impact = EXCLUDED.estimated_impact,
            updated_at = now()
        `;
      }

      const rows = await tx.$queryRaw`
        SELECT id, rule_key AS "ruleKey", title, category, evidence, sample_size AS "sampleSize",
               confidence, estimated_impact AS "estimatedImpact", status, outcome_note AS "outcomeNote"
        FROM admin_recommendations_v1
        WHERE organization_id = ${organizationId}::uuid
        ORDER BY updated_at DESC LIMIT 50
      `;
      return { rows };
    });
  }

  /**
   * Isolated financial scenario simulator (NEVER mutates actual corp_journal_* tables!).
   */
  @Post('scenarios')
  @OrganizationAccess('team')
  async simulateScenario(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(scenarioSchema)) input: z.infer<typeof scenarioSchema>,
  ) {
    const mrr = new Prisma.Decimal(input.activeOrgs).mul(input.monthlyArpa);
    const variableCost = new Prisma.Decimal(input.activeOrgs).mul(input.variableCostPerOrg);
    const grossProfit = mrr.minus(variableCost);
    const netResult = grossProfit.minus(input.monthlyFixedCost);
    const contribPerOrg = new Prisma.Decimal(input.monthlyArpa).minus(input.variableCostPerOrg);
    const breakEvenOrgs = contribPerOrg.gt(0)
      ? new Prisma.Decimal(input.monthlyFixedCost).div(contribPerOrg).ceil().toNumber()
      : null;

    const results = {
      simulatedOnly: true,
      mutatesActualFinances: false,
      currency: input.currency,
      projectedMrr: mrr.toFixed(2),
      projectedArr: mrr.mul(12).toFixed(2),
      projectedVariableCost: variableCost.toFixed(2),
      projectedNetMonthlyResult: netResult.toFixed(2),
      breakEvenOrgs,
    };

    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_SCENARIO_SIMULATE');
      const [row] = (await tx.$queryRaw`
        INSERT INTO admin_scenarios_v1 (name, currency, assumptions, results, created_by)
        VALUES (${input.name}, ${input.currency}, ${JSON.stringify(input)}::jsonb, ${JSON.stringify(results)}::jsonb, ${req.scope!.userId}::uuid)
        RETURNING id
      `) as Array<{ id: string }>;
      return { ok: true, id: row.id, results };
    });
  }

  @Get('scenarios')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async listScenarios(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_SCENARIO_READ');
      return {
        rows: await tx.$queryRaw`
          SELECT id, name, currency, assumptions, results, created_at AS "createdAt"
          FROM admin_scenarios_v1 ORDER BY created_at DESC LIMIT 50
        `,
      };
    });
  }

  @Get('feature-requests')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async listFeatures(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_FEATURE_REQ_READ');
      return {
        rows: await tx.$queryRaw`
          SELECT id, title, description, segment, priority, votes, status, created_at AS "createdAt"
          FROM admin_feature_requests_v1 ORDER BY votes DESC, created_at DESC LIMIT 100
        `,
      };
    });
  }

  @Post('feature-requests')
  @OrganizationAccess('team')
  async createFeature(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(featureRequestSchema)) input: z.infer<typeof featureRequestSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_FEATURE_REQ_CREATE');
      const [row] = (await tx.$queryRaw`
        INSERT INTO admin_feature_requests_v1 (title, description, segment, priority, created_by)
        VALUES (${input.title}, ${input.description}, ${input.segment}, ${input.priority}, ${req.scope!.userId}::uuid)
        RETURNING id
      `) as Array<{ id: string }>;
      return { ok: true, id: row.id };
    });
  }

  @Patch('recommendations/:id')
  @OrganizationAccess('team')
  async updateRecommendation(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body(new SchemaPipe(statusUpdateSchema)) input: z.infer<typeof statusUpdateSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_RECOMMENDATION_UPDATE', id);
      await tx.$executeRaw`
        UPDATE admin_recommendations_v1
        SET status = ${input.status}, outcome_note = ${input.outcomeNote ?? null},
            owner_id = ${req.scope!.userId}::uuid, updated_at = now()
        WHERE id = ${id}::uuid
      `;
      return { ok: true };
    });
  }

  @Get('saved-views')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async listSavedViews(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_SAVED_VIEWS_READ');
      return {
        rows: await tx.$queryRaw`
          SELECT id, name, workspace, filters, created_at AS "createdAt"
          FROM admin_saved_views_v1
          WHERE user_id = ${req.scope!.userId}::uuid
          ORDER BY created_at DESC LIMIT 50
        `,
      };
    });
  }

  @Post('saved-views')
  @OrganizationAccess('team')
  async saveView(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(savedViewSchema)) input: z.infer<typeof savedViewSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_SAVED_VIEW_CREATE');
      const [row] = (await tx.$queryRaw`
        INSERT INTO admin_saved_views_v1 (user_id, name, workspace, filters)
        VALUES (${req.scope!.userId}::uuid, ${input.name}, ${input.workspace}, ${JSON.stringify(input.filters)}::jsonb)
        RETURNING id
      `) as Array<{ id: string }>;
      return { ok: true, id: row.id };
    });
  }

  @Get('reports')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async listReports(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_REPORTS_READ');
      return {
        externalSendingBlocked: true,
        rows: await tx.$queryRaw`
          SELECT id, name, report_type AS "reportType", cadence, format,
                 internal_only AS "internalOnly", enabled, created_at AS "createdAt"
          FROM admin_scheduled_reports_v1 ORDER BY created_at DESC LIMIT 50
        `,
      };
    });
  }

  @Post('reports')
  @OrganizationAccess('team')
  async createReport(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(reportDefSchema)) input: z.infer<typeof reportDefSchema>,
  ) {
    return this.store.write(req, 'team', async (tx) => {
      await requireAdminPermission(tx, req, 'MANAGEMENT', 'ADMIN_REPORTS_CREATE');
      const [row] = (await tx.$queryRaw`
        INSERT INTO admin_scheduled_reports_v1 (name, report_type, cadence, format, internal_only, enabled, created_by)
        VALUES (${input.name}, ${input.reportType}, ${input.cadence}, ${input.format}, true, false, ${req.scope!.userId}::uuid)
        RETURNING id
      `) as Array<{ id: string }>;
      return { ok: true, id: row.id, internalOnly: true, externalSendingBlocked: true };
    });
  }
}

@Module({
  imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [AdminManagementController],
})
export class AdminManagementModule {}
