import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma, type RecurringLoadTemplateRecord, RecurringOccurrenceRecord } from '@prisma/client';
import {
  approveOccurrenceFreightInputSchema,
  generateOccurrencesInputSchema,
  publishOccurrenceFreightInputSchema,
  recurringLoadTemplateInputSchema,
  recurringLoadTemplatePatchSchema,
  runSchedulerTickInputSchema,
  type ApproveOccurrenceFreightInput,
  type DstAdjustment,
  type GeneratedOccurrenceRecord,
  type GenerateOccurrencesInput,
  type PublishOccurrenceFreightInput,
  type RecurringLoadTemplate,
  type RecurringLoadTemplateInput,
  type RecurringLoadTemplatePatch,
  type RecurringRouteWaypoint,
  type RecurringTemplateStatus,
  type Role,
  type RunSchedulerTickInput,
} from '@freightos/contracts';
import { generateRecurringOccurrences } from '@freightos/matching';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';

const CAN_MANAGE_RECURRING: ReadonlySet<Role> = new Set(['OWNER', 'ADMIN', 'DISPATCHER']);
const CPIE_FRESHNESS_MAX_AGE_MS = 24 * 3_600_000;

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

function mapTemplate(row: RecurringLoadTemplateRecord): RecurringLoadTemplate {
  return {
    id: row.id,
    organizationId: row.organizationId,
    templateKind: (row.templateKind as RecurringLoadTemplate['templateKind']) ?? 'LOAD',
    title: row.title,
    originCity: row.originCity,
    originCountry: row.originCountry,
    originLat: row.originLat ?? null,
    originLng: row.originLng ?? null,
    destinationCity: row.destinationCity,
    destinationCountry: row.destinationCountry,
    destinationLat: row.destinationLat ?? null,
    destinationLng: row.destinationLng ?? null,
    vehicleType: (row.vehicleType as RecurringLoadTemplate['vehicleType']) ?? null,
    waypoints: Array.isArray(row.waypoints) ? (row.waypoints as RecurringRouteWaypoint[]) : [],
    cargoLabel: row.cargoLabel,
    weightKg: row.weightKg,
    defaultRateAmount: row.defaultRateAmount ? row.defaultRateAmount.toFixed(2) : null,
    defaultCurrency: row.defaultCurrency ?? null,
    routeCorridorCode: row.routeCorridorCode ?? null,
    publicationMode: row.publicationMode as RecurringLoadTemplate['publicationMode'],
    status: row.status as RecurringTemplateStatus,
    version: row.version ?? 1,
    schedulerLastRunAtIso: row.schedulerLastRunAt?.toISOString() ?? null,
    schedulerLastWindowEnd: row.schedulerLastWindowEnd ?? null,
    createdByUserId: row.createdByUserId,
    createdAtIso: row.createdAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
    schedule: {
      frequency: row.frequency as RecurringLoadTemplate['schedule']['frequency'],
      daysOfWeek: row.daysOfWeek,
      dayOfMonth: row.dayOfMonth ?? undefined,
      pickupTimeHm: row.pickupTimeHm,
      timeZone: row.timeZone,
      startDate: row.startDate,
      endDate: row.endDate,
      excludedDates: row.excludedDates,
    },
  };
}

function mapOccurrence(row: RecurringOccurrenceRecord): GeneratedOccurrenceRecord {
  return {
    id: row.id,
    idempotencyKey: row.idempotencyKey,
    templateId: row.templateId,
    organizationId: row.organizationId,
    localDate: row.localDate,
    localTimeHm: row.localTimeHm,
    timeZone: row.timeZone,
    pickupAtUtcIso: row.pickupAtUtc.toISOString(),
    dstAdjustment: (row.dstAdjustment as DstAdjustment) ?? 'NONE',
    publicationState: row.publicationState as GeneratedOccurrenceRecord['publicationState'],
    requiresFreshCpieEvaluation: row.requiresFreshCpieEvaluation,
    cpieSnapshotId: row.cpieSnapshotId ?? null,
    cpieEvaluationStatus: (row.cpieEvaluationStatus as GeneratedOccurrenceRecord['cpieEvaluationStatus']) ?? 'PENDING',
    cpieValidatedAtIso: row.cpieValidatedAt?.toISOString() ?? null,
    explicitRateAmount: row.explicitRateAmount ? row.explicitRateAmount.toFixed(2) : null,
    explicitCurrency: row.explicitCurrency ?? null,
    linkedFreightId: row.linkedFreightId ?? null,
    approvedAtIso: row.approvedAt?.toISOString() ?? null,
    publishedAtIso: row.publishedAt?.toISOString() ?? null,
    originCity: row.originCity,
    originCountry: row.originCountry,
    destinationCity: row.destinationCity,
    destinationCountry: row.destinationCountry,
    weightKg: row.weightKg,
    createdAtIso: row.createdAt.toISOString(),
  };
}

@Injectable()
export class RecurringLoadsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecurringLoadsService.name);
  private schedulerTimer: NodeJS.Timeout | null = null;

  constructor(private readonly db: Database) {}

  onModuleInit(): void {
    if (process.env.RECURRING_SCHEDULER_ENABLED !== 'true') return;
    const intervalMs = Math.max(60_000, Number(process.env.RECURRING_SCHEDULER_INTERVAL_MS ?? 300_000));
    this.logger.log(`REC-01 durable scheduler enabled: intervalMs=${intervalMs}`);
    this.schedulerTimer = setInterval(() => {
      void this.runDueScheduleTickAllOrgs().catch(err => {
        this.logger.warn(`REC-01 scheduler tick failed: ${err instanceof Error ? err.message : String(err)}`);
      });
    }, intervalMs);
    this.schedulerTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private assertCanManage(role: Role): void {
    if (!CAN_MANAGE_RECURRING.has(role)) {
      throw new ForbiddenException();
    }
  }

  async listTemplates(organizationId: string): Promise<RecurringLoadTemplate[]> {
    const rows = await this.db.recurringLoadTemplateRecord.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapTemplate);
  }

  async createTemplate(
    organizationId: string,
    userId: string,
    role: Role,
    input: RecurringLoadTemplateInput,
  ): Promise<RecurringLoadTemplate> {
    this.assertCanManage(role);
    const parsed = recurringLoadTemplateInputSchema.parse(input);
    const row = await this.db.recurringLoadTemplateRecord.create({
      data: {
        id: randomUUID(),
        organizationId,
        templateKind: parsed.templateKind,
        title: parsed.title,
        originCity: parsed.originCity,
        originCountry: parsed.originCountry,
        originLat: parsed.originLat ?? null,
        originLng: parsed.originLng ?? null,
        destinationCity: parsed.destinationCity,
        destinationCountry: parsed.destinationCountry,
        destinationLat: parsed.destinationLat ?? null,
        destinationLng: parsed.destinationLng ?? null,
        vehicleType: parsed.vehicleType ?? null,
        waypoints: (parsed.waypoints ?? []) as Prisma.InputJsonValue,
        cargoLabel: parsed.cargoLabel,
        weightKg: parsed.weightKg,
        defaultRateAmount: parsed.defaultRateAmount ?? null,
        defaultCurrency: parsed.defaultCurrency ?? null,
        routeCorridorCode: parsed.routeCorridorCode ?? null,
        publicationMode: parsed.publicationMode,
        status: 'ACTIVE',
        frequency: parsed.schedule.frequency,
        daysOfWeek: parsed.schedule.daysOfWeek ?? [],
        dayOfMonth: parsed.schedule.dayOfMonth ?? null,
        pickupTimeHm: parsed.schedule.pickupTimeHm,
        timeZone: parsed.schedule.timeZone,
        startDate: parsed.schedule.startDate,
        endDate: parsed.schedule.endDate ?? null,
        excludedDates: parsed.schedule.excludedDates ?? [],
        version: 1,
        createdByUserId: userId,
      },
    });
    return mapTemplate(row);
  }

  async editTemplate(
    organizationId: string,
    role: Role,
    templateId: string,
    input: RecurringLoadTemplatePatch,
  ): Promise<RecurringLoadTemplate> {
    this.assertCanManage(role);
    const parsed = recurringLoadTemplatePatchSchema.parse(input);
    return this.db.$transaction(async tx => {
      const existing = await tx.recurringLoadTemplateRecord.findFirst({
        where: { id: templateId, organizationId },
      });
      if (!existing) throw new NotFoundException();
      if (existing.status === 'CANCELLED') {
        throw new ForbiddenException('CANCELLED_TEMPLATE_IS_TERMINAL');
      }
      const res = await tx.recurringLoadTemplateRecord.updateMany({
        where: { id: templateId, organizationId, version: parsed.version, status: { not: 'CANCELLED' } },
        data: {
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.cargoLabel !== undefined ? { cargoLabel: parsed.cargoLabel } : {}),
          ...(parsed.weightKg !== undefined ? { weightKg: parsed.weightKg } : {}),
          ...(parsed.originCity !== undefined ? { originCity: parsed.originCity } : {}),
          ...(parsed.originCountry !== undefined ? { originCountry: parsed.originCountry } : {}),
          ...(parsed.destinationCity !== undefined ? { destinationCity: parsed.destinationCity } : {}),
          ...(parsed.destinationCountry !== undefined ? { destinationCountry: parsed.destinationCountry } : {}),
          ...(parsed.waypoints !== undefined ? { waypoints: parsed.waypoints as Prisma.InputJsonValue } : {}),
          ...(parsed.vehicleType !== undefined ? { vehicleType: parsed.vehicleType } : {}),
          ...(parsed.defaultRateAmount !== undefined ? { defaultRateAmount: parsed.defaultRateAmount } : {}),
          ...(parsed.defaultCurrency !== undefined ? { defaultCurrency: parsed.defaultCurrency } : {}),
          ...(parsed.routeCorridorCode !== undefined ? { routeCorridorCode: parsed.routeCorridorCode } : {}),
          ...(parsed.publicationMode !== undefined ? { publicationMode: parsed.publicationMode } : {}),
          ...(parsed.schedule
            ? {
                frequency: parsed.schedule.frequency,
                daysOfWeek: parsed.schedule.daysOfWeek ?? [],
                dayOfMonth: parsed.schedule.dayOfMonth ?? null,
                pickupTimeHm: parsed.schedule.pickupTimeHm,
                timeZone: parsed.schedule.timeZone,
                startDate: parsed.schedule.startDate,
                endDate: parsed.schedule.endDate ?? null,
                excludedDates: parsed.schedule.excludedDates ?? [],
              }
            : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new ConflictException('TEMPLATE_VERSION_CONFLICT');
      }
      const updated = await tx.recurringLoadTemplateRecord.findUniqueOrThrow({ where: { id: templateId } });
      return mapTemplate(updated);
    });
  }

  async setStatus(
    organizationId: string,
    role: Role,
    templateId: string,
    nextStatus: RecurringTemplateStatus,
  ): Promise<RecurringLoadTemplate> {
    this.assertCanManage(role);
    return this.db.$transaction(async tx => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rec:tpl:${templateId}`}))`;
      }
      const existing = await tx.recurringLoadTemplateRecord.findFirst({
        where: { id: templateId, organizationId },
      });
      if (!existing) throw new NotFoundException();
      if (existing.status === 'CANCELLED' && nextStatus !== 'CANCELLED') {
        throw new ForbiddenException('CANCELLED_TEMPLATE_IS_TERMINAL');
      }
      if (nextStatus === 'CANCELLED') {
        await tx.recurringLoadTemplateRecord.update({
          where: { id: existing.id },
          data: { status: 'CANCELLED', version: { increment: 1 } },
        });
        // Cancel any un-published pending/draft occurrences atomically so they can never be approved later
        await tx.recurringOccurrenceRecord.updateMany({
          where: {
            templateId: existing.id,
            organizationId,
            publicationState: { in: ['DRAFT', 'PENDING_APPROVAL'] },
          },
          data: { publicationState: 'CANCELLED' },
        });
      } else {
        const res = await tx.recurringLoadTemplateRecord.updateMany({
          where: { id: existing.id, organizationId, status: { not: 'CANCELLED' } },
          data: { status: nextStatus, version: { increment: 1 } },
        });
        if (res.count === 0) throw new ForbiddenException('CANCELLED_TEMPLATE_IS_TERMINAL');
      }
      const updated = await tx.recurringLoadTemplateRecord.findUniqueOrThrow({ where: { id: existing.id } });
      return mapTemplate(updated);
    });
  }

  /**
   * Concurrency-safe, transactional idempotent occurrence generation backed by PostgreSQL UNIQUE(idempotencyKey).
   */
  async generateOccurrences(
    organizationId: string,
    role: Role,
    templateId: string,
    input: GenerateOccurrencesInput,
    nowIso = new Date().toISOString(),
  ): Promise<GeneratedOccurrenceRecord[]> {
    this.assertCanManage(role);
    const parsed = generateOccurrencesInputSchema.parse(input);
    return this.db.$transaction(async tx => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rec:tpl:${templateId}`}))`;
      }
      const tplRow = await tx.recurringLoadTemplateRecord.findFirst({
        where: { id: templateId, organizationId },
      });
      if (!tplRow) throw new NotFoundException();
      const tpl = mapTemplate(tplRow);
      if (tpl.status !== 'ACTIVE') return [];

      const existingRows = await tx.recurringOccurrenceRecord.findMany({
        where: { templateId: tpl.id, organizationId },
        select: { idempotencyKey: true },
      });
      const existingKeys = new Set(existingRows.map(r => r.idempotencyKey));
      const candidates = generateRecurringOccurrences({
        template: tpl,
        windowStartDate: parsed.windowStartDate,
        windowEndDate: parsed.windowEndDate,
        existingKeys,
        nowIso,
      });
      if (candidates.length === 0) return [];

      await tx.recurringOccurrenceRecord.createMany({
        data: candidates.map(c => ({
          id: randomUUID(),
          idempotencyKey: c.idempotencyKey,
          templateId: c.templateId,
          organizationId: c.organizationId,
          localDate: c.localDate,
          localTimeHm: c.localTimeHm,
          timeZone: c.timeZone,
          pickupAtUtc: new Date(c.pickupAtUtcIso),
          dstAdjustment: c.dstAdjustment ?? 'NONE',
          publicationState: c.publicationState,
          requiresFreshCpieEvaluation: true,
          cpieEvaluationStatus: 'PENDING',
          originCity: c.originCity,
          originCountry: c.originCountry,
          destinationCity: c.destinationCity,
          destinationCountry: c.destinationCountry,
          weightKg: c.weightKg,
        })),
        skipDuplicates: true,
      });

      const inserted = await tx.recurringOccurrenceRecord.findMany({
        where: {
          organizationId,
          templateId: tpl.id,
          idempotencyKey: { in: candidates.map(c => c.idempotencyKey) },
        },
        orderBy: { pickupAtUtc: 'asc' },
      });
      return inserted.map(mapOccurrence);
    });
  }

  /**
   * Durable, restart-safe scheduler tick for a single organization with bounded catch-up
   * and PostgreSQL advisory lock (multi-replica safe). Never publishes freight automatically.
   */
  async runDueScheduleTick(
    organizationId: string,
    role: Role,
    input: RunSchedulerTickInput = { lookaheadDays: 14, maxCatchUpDays: 7 },
  ): Promise<{ templatesProcessed: number; occurrencesGenerated: number; windowStartDate: string; windowEndDate: string }> {
    this.assertCanManage(role);
    const parsed = runSchedulerTickInputSchema.parse(input);
    const now = parsed.nowIso ? new Date(parsed.nowIso) : new Date();
    const today = now.toISOString().slice(0, 10);
    const windowEndDate = addDaysYmd(today, parsed.lookaheadDays);
    const earliestCatchUp = addDaysYmd(today, -parsed.maxCatchUpDays);

    return this.db.$transaction(async tx => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rec:sched:${organizationId}`}))`;
      }
      const activeTemplates = await tx.recurringLoadTemplateRecord.findMany({
        where: { organizationId, status: 'ACTIVE' },
      });
      let occurrencesGenerated = 0;
      for (const tplRow of activeTemplates) {
        const tpl = mapTemplate(tplRow);
        const startCandidate = tplRow.schedulerLastWindowEnd
          ? addDaysYmd(tplRow.schedulerLastWindowEnd, 1)
          : earliestCatchUp;
        const windowStart = startCandidate < earliestCatchUp ? earliestCatchUp : startCandidate;
        if (windowStart <= windowEndDate) {
          const existingRows = await tx.recurringOccurrenceRecord.findMany({
            where: { templateId: tpl.id, organizationId },
            select: { idempotencyKey: true },
          });
          const existingKeys = new Set(existingRows.map(r => r.idempotencyKey));
          const candidates = generateRecurringOccurrences({
            template: tpl,
            windowStartDate: windowStart,
            windowEndDate,
            existingKeys,
            nowIso: now.toISOString(),
          });
          if (candidates.length > 0) {
            const res = await tx.recurringOccurrenceRecord.createMany({
              data: candidates.map(c => ({
                id: randomUUID(),
                idempotencyKey: c.idempotencyKey,
                templateId: c.templateId,
                organizationId: c.organizationId,
                localDate: c.localDate,
                localTimeHm: c.localTimeHm,
                timeZone: c.timeZone,
                pickupAtUtc: new Date(c.pickupAtUtcIso),
                dstAdjustment: c.dstAdjustment ?? 'NONE',
                publicationState: c.publicationState,
                requiresFreshCpieEvaluation: true,
                cpieEvaluationStatus: 'PENDING',
                originCity: c.originCity,
                originCountry: c.originCountry,
                destinationCity: c.destinationCity,
                destinationCountry: c.destinationCountry,
                weightKg: c.weightKg,
              })),
              skipDuplicates: true,
            });
            occurrencesGenerated += res.count;
          }
        }
        await tx.recurringLoadTemplateRecord.update({
          where: { id: tplRow.id },
          data: { schedulerLastRunAt: now, schedulerLastWindowEnd: windowEndDate },
        });
      }
      return {
        templatesProcessed: activeTemplates.length,
        occurrencesGenerated,
        windowStartDate: earliestCatchUp,
        windowEndDate,
      };
    });
  }

  private async runDueScheduleTickAllOrgs(): Promise<void> {
    const orgs = await this.db.recurringLoadTemplateRecord.findMany({
      where: { status: 'ACTIVE' },
      select: { organizationId: true },
      distinct: ['organizationId'],
    });
    for (const o of orgs) {
      await this.runDueScheduleTick(o.organizationId, 'ADMIN', { lookaheadDays: 14, maxCatchUpDays: 7 });
    }
  }

  /**
   * Canonical Step 1: Approve an occurrence into a DRAFT FreightListing (NEVER directly ACTIVE!).
   * Preserves real cargo, actual pickupAtUtc, explicit positive rate and currency.
   * Uses PostgreSQL advisory lock per template+occurrence to prevent concurrent approval/cancellation races and orphan rows.
   */
  async createDraftFreightFromOccurrence(
    organizationId: string,
    role: Role,
    occurrenceId: string,
    input: ApproveOccurrenceFreightInput,
    userId?: string,
    now = new Date(),
  ): Promise<{
    occurrenceId: string;
    freightId: string;
    freightStatus: 'DRAFT' | 'ACTIVE';
    requiresFreshCpieEvaluation: boolean;
    cpieEvaluationStatus: string;
  }> {
    this.assertCanManage(role);
    const parsed = approveOccurrenceFreightInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException('EXPLICIT_RATE_REQUIRED_NO_ZERO_FABRICATION');
    }
    return this.db.$transaction(async tx => {
      const prelim = await tx.recurringOccurrenceRecord.findFirst({
        where: { id: occurrenceId, organizationId },
        select: { id: true, templateId: true },
      });
      if (!prelim) throw new NotFoundException();

      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rec:tpl:${prelim.templateId}`}))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rec:occ:${prelim.id}`}))`;
      }

      const occ = await tx.recurringOccurrenceRecord.findFirst({
        where: { id: occurrenceId, organizationId },
        include: { template: true },
      });
      if (!occ) throw new NotFoundException();
      if (occ.linkedFreightId) {
        return {
          occurrenceId: occ.id,
          freightId: occ.linkedFreightId,
          freightStatus: occ.publicationState === 'PUBLISHED' ? 'ACTIVE' : 'DRAFT',
          requiresFreshCpieEvaluation: occ.requiresFreshCpieEvaluation,
          cpieEvaluationStatus: occ.cpieEvaluationStatus,
        };
      }
      if (occ.publicationState === 'CANCELLED' || occ.template?.status === 'CANCELLED') {
        throw new ForbiddenException('CANCELLED_TEMPLATE_CANNOT_APPROVE');
      }
      if (occ.template?.status === 'PAUSED') {
        throw new ConflictException('PAUSED_TEMPLATE_CANNOT_APPROVE');
      }

      const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { currency: true } });
      if (!org) throw new BadRequestException('ORGANIZATION_NOT_FOUND');

      let cpieStatus: 'PENDING' | 'VALID' = 'PENDING';
      let validatedAt: Date | null = null;
      const chosenCurrency = parsed.data.currency ?? org.currency ?? 'TRY';
      if (parsed.data.cpieSnapshotId) {
        await this.assertFreshValidCpieSnapshot(tx, organizationId, parsed.data.cpieSnapshotId, now, {
          originCity: occ.originCity,
          originCountry: occ.originCountry,
          destinationCity: occ.destinationCity,
          destinationCountry: occ.destinationCountry,
          waypoints: Array.isArray(occ.template?.waypoints) ? (occ.template.waypoints as RecurringRouteWaypoint[]) : [],
          weightKg: occ.weightKg,
          pickupAtUtc: occ.pickupAtUtc,
          rateAmount: parsed.data.rateAmount,
          currency: chosenCurrency,
          vehicleType: occ.template?.vehicleType ?? null,
        });
        cpieStatus = 'VALID';
        validatedAt = now;
      }
      const freight = await tx.freightListing.create({
        data: {
          organizationId,
          originCity: occ.originCity,
          originCountry: occ.originCountry,
          destinationCity: occ.destinationCity,
          destinationCountry: occ.destinationCountry,
          cargo: occ.template?.cargoLabel ?? `RECURRING:${occ.localDate}`,
          pickupDate: occ.pickupAtUtc,
          weightKg: occ.weightKg,
          distanceKm: parsed.data.distanceKm ?? null,
          rateAmount: parsed.data.rateAmount,
          currency: chosenCurrency,
          status: 'DRAFT',
        },
      });

      const claim = await tx.recurringOccurrenceRecord.updateMany({
        where: {
          id: occ.id,
          organizationId,
          linkedFreightId: null,
          publicationState: { in: ['DRAFT', 'PENDING_APPROVAL'] },
        },
        data: {
          linkedFreightId: freight.id,
          publicationState: 'APPROVED',
          explicitRateAmount: parsed.data.rateAmount,
          explicitCurrency: chosenCurrency,
          cpieSnapshotId: parsed.data.cpieSnapshotId ?? null,
          cpieEvaluationStatus: cpieStatus,
          cpieValidatedAt: validatedAt,
          requiresFreshCpieEvaluation: cpieStatus !== 'VALID',
          approvedByUserId: userId ?? null,
          approvedAt: now,
        },
      });
      if (claim.count === 0) {
        // Atomic rollback prevents orphan FreightListing on concurrent race
        throw new ConflictException('CONCURRENT_APPROVAL_OR_CANCEL_RETRY');
      }

      return {
        occurrenceId: occ.id,
        freightId: freight.id,
        freightStatus: 'DRAFT',
        requiresFreshCpieEvaluation: cpieStatus !== 'VALID',
        cpieEvaluationStatus: cpieStatus,
      };
    });
  }

  private async assertFreshValidCpieSnapshot(
    tx: Prisma.TransactionClient,
    organizationId: string,
    snapshotId: string,
    now: Date,
    binding: {
      freightId?: string | null;
      freightVersion?: number | null;
      originCity: string;
      originCountry: string;
      destinationCity: string;
      destinationCountry: string;
      waypoints?: readonly RecurringRouteWaypoint[];
      weightKg: number;
      pickupAtUtc: Date;
      rateAmount: string;
      currency: string;
      vehicleType?: string | null;
    },
  ): Promise<void> {
    const snap = await tx.routeSnapshot.findFirst({
      where: { id: snapshotId, organizationId },
      include: { economicEstimates: true, alternatives: true, request: true },
    });
    if (!snap) {
      throw new BadRequestException('CPIE_SNAPSHOT_NOT_FOUND');
    }
    const ageMs = now.getTime() - snap.createdAt.getTime();
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > CPIE_FRESHNESS_MAX_AGE_MS) {
      throw new BadRequestException('FRESH_CPIE_EVALUATION_REQUIRED_STALE_SNAPSHOT');
    }
    if (snap.routeStatus !== 'OK') {
      throw new BadRequestException(`CPIE_SNAPSHOT_ROUTE_NOT_COMPLETE:${snap.routeStatus}`);
    }
    if (!snap.vehicleProfileHash || !snap.vehicleProfileHash.trim()) {
      throw new BadRequestException('CPIE_SNAPSHOT_MISSING_VEHICLE_PROFILE');
    }
    if (snap.currency !== binding.currency) {
      throw new BadRequestException('CPIE_SNAPSHOT_CURRENCY_MISMATCH');
    }
    // Fail closed: publication MUST bind to a snapshot with exact matching freightId (never null/missing!)
    if (binding.freightId && snap.freightId !== binding.freightId) {
      throw new BadRequestException('CPIE_SNAPSHOT_FREIGHT_ID_REQUIRED_OR_MISMATCH');
    }

    // Require non-empty vehicle profile data and exact vehicleType match when template specifies one
    const vp = (snap.vehicleProfile && typeof snap.vehicleProfile === 'object' && !Array.isArray(snap.vehicleProfile))
      ? (snap.vehicleProfile as Record<string, unknown>)
      : null;
    if (!vp || Object.keys(vp).length === 0) {
      throw new BadRequestException('CPIE_SNAPSHOT_EMPTY_VEHICLE_PROFILE');
    }
    if (binding.vehicleType) {
      const profileVehicleType = vp.vehicleCategory ?? vp.vehicleType;
      if (!profileVehicleType || String(profileVehicleType) !== binding.vehicleType) {
        throw new BadRequestException('CPIE_SNAPSHOT_VEHICLE_TYPE_REQUIRED_OR_MISMATCH');
      }
    }

    // Bind payload weight and freightVersion via request criteria when present
    const criteria = (snap.request?.criteria && typeof snap.request.criteria === 'object')
      ? (snap.request.criteria as Record<string, unknown>)
      : null;
    if (criteria && criteria.payloadKg !== undefined && Number(criteria.payloadKg) !== binding.weightKg) {
      throw new BadRequestException('CPIE_SNAPSHOT_PAYLOAD_MISMATCH');
    }
    // Fail closed: freightVersion MUST be present in request.criteria and match exactly
    if (binding.freightVersion === undefined || binding.freightVersion === null) {
      throw new BadRequestException('CPIE_SNAPSHOT_FREIGHT_VERSION_REQUIRED_OR_MISMATCH');
    }
    const snapFreightVersionRaw = criteria?.freightVersion;
    const snapFreightVersion = (
      typeof snapFreightVersionRaw === 'number'
      || (typeof snapFreightVersionRaw === 'string' && snapFreightVersionRaw.trim() !== '')
    )
      ? Number(snapFreightVersionRaw)
      : NaN;
    if (!Number.isInteger(snapFreightVersion) || snapFreightVersion !== binding.freightVersion) {
      throw new BadRequestException('CPIE_SNAPSHOT_FREIGHT_VERSION_REQUIRED_OR_MISMATCH');
    }

    // Require explicit selectedAlternativeId — NO fallback to alts[0]
    if (!snap.selectedAlternativeId || !snap.selectedAlternativeId.trim()) {
      throw new BadRequestException('CPIE_SNAPSHOT_MISSING_SELECTED_ALTERNATIVE');
    }

    // Inspect stored responseSnapshot for blocking closures, exact selected alternative, ordered waypoints, departure & payload
    const rs = (snap.responseSnapshot && typeof snap.responseSnapshot === 'object')
      ? (snap.responseSnapshot as Record<string, unknown>)
      : null;
    const warnings = Array.isArray(rs?.warnings) ? rs.warnings.map(String) : [];
    if (warnings.includes('ROUTE_INELIGIBLE_BLOCKING_CLOSURE') || warnings.includes('ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE')) {
      throw new BadRequestException('CPIE_SNAPSHOT_BLOCKED_BY_CLOSURE');
    }
    const alts = Array.isArray(rs?.alternatives) ? (rs.alternatives as Array<Record<string, unknown>>) : [];
    const selectedAlt = alts.find(a => a.alternativeId === snap.selectedAlternativeId);
    if (!selectedAlt) {
      throw new BadRequestException('CPIE_SNAPSHOT_SELECTED_ALTERNATIVE_NOT_FOUND');
    }
    const altWarnings = Array.isArray(selectedAlt.warnings) ? selectedAlt.warnings.map(String) : [];
    if (altWarnings.includes('ROUTE_INELIGIBLE_BLOCKING_CLOSURE') || altWarnings.includes('ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE')) {
      throw new BadRequestException('CPIE_SNAPSHOT_BLOCKED_BY_CLOSURE');
    }
    const legs = Array.isArray(selectedAlt.legs) ? (selectedAlt.legs as Array<Record<string, unknown>>) : [];
    if (legs.length === 0) {
      throw new BadRequestException('CPIE_SNAPSHOT_MISSING_LEGS');
    }
    const norm = (v: unknown) => String(v ?? '').trim().toLocaleLowerCase('tr-TR');
    const firstLoadedIdx = legs.findIndex(l => l.isLoaded === true);
    const loadedStartIdx = firstLoadedIdx >= 0 ? firstLoadedIdx : 0;
    const loadedLegs = legs.slice(loadedStartIdx);
    const firstLoadedLeg = loadedLegs[0]!;
    const lastLeg = loadedLegs[loadedLegs.length - 1]!;
    const orig = (firstLoadedLeg.origin && typeof firstLoadedLeg.origin === 'object')
      ? (firstLoadedLeg.origin as Record<string, unknown>)
      : {};
    const dest = (lastLeg.destination && typeof lastLeg.destination === 'object')
      ? (lastLeg.destination as Record<string, unknown>)
      : {};
    if (
      norm(orig.city) !== norm(binding.originCity)
      || norm(orig.countryCode) !== norm(binding.originCountry)
      || norm(dest.city) !== norm(binding.destinationCity)
      || norm(dest.countryCode) !== norm(binding.destinationCountry)
    ) {
      throw new BadRequestException('CPIE_SNAPSHOT_ROUTE_ENDPOINTS_MISMATCH');
    }
    if (Number(firstLoadedLeg.payloadKg) !== binding.weightKg) {
      throw new BadRequestException('CPIE_SNAPSHOT_PAYLOAD_MISMATCH');
    }
    // Bind departure timestamp within +-60 min of occurrence pickupAtUtc
    const depIso = typeof firstLoadedLeg.departureAt === 'string' ? firstLoadedLeg.departureAt : null;
    if (!depIso) {
      throw new BadRequestException('CPIE_SNAPSHOT_MISSING_DEPARTURE');
    }
    const depMs = Date.parse(depIso);
    const occMs = binding.pickupAtUtc.getTime();
    if (!Number.isFinite(depMs) || Math.abs(depMs - occMs) > 60 * 60_000) {
      throw new BadRequestException('CPIE_SNAPSHOT_DEPARTURE_MISMATCH');
    }

    // Bind ORDERED intermediate waypoint sequence (including rejecting unexpected extra waypoints when expected list is empty)
    const expectedWps = binding.waypoints ?? [];
    const actualStops = loadedLegs.slice(0, -1).map(l =>
      (l.destination && typeof l.destination === 'object') ? (l.destination as Record<string, unknown>) : {},
    );
    if (actualStops.length !== expectedWps.length) {
      throw new BadRequestException('CPIE_SNAPSHOT_WAYPOINT_COUNT_MISMATCH');
    }
    for (let i = 0; i < expectedWps.length; i += 1) {
      const exp = expectedWps[i]!;
      const act = actualStops[i]!;
      if (norm(act.city) !== norm(exp.city) || norm(act.countryCode) !== norm(exp.country)) {
        throw new BadRequestException(`CPIE_SNAPSHOT_WAYPOINT_ORDER_OR_IDENTITY_MISMATCH:${i}:${exp.city}`);
      }
      if (exp.lat !== null && exp.lat !== undefined && exp.lng !== null && exp.lng !== undefined) {
        const actLat = Number(act.lat);
        const actLng = Number(act.lng);
        if (
          !Number.isFinite(actLat)
          || !Number.isFinite(actLng)
          || Math.abs(actLat - exp.lat) > 0.05
          || Math.abs(actLng - exp.lng) > 0.05
        ) {
          throw new BadRequestException(`CPIE_SNAPSHOT_WAYPOINT_COORDS_MISMATCH:${i}:${exp.city}`);
        }
      }
    }

    // Bind CPIE economic estimate to the EXACT selected RouteAlternative row!
    const selectedAltRecord = (snap.alternatives ?? []).find(a => a.alternativeKey === snap.selectedAlternativeId);
    if (!selectedAltRecord) {
      throw new BadRequestException('CPIE_SNAPSHOT_ALTERNATIVE_RECORD_MISSING');
    }
    const est = snap.economicEstimates.find(
      e => e.alternativeId === selectedAltRecord.id && e.comparable && e.totalCost !== null && e.economicScope === 'FULL' && e.coverage === 'FULL',
    );
    if (!est) {
      throw new BadRequestException('CPIE_SNAPSHOT_SELECTED_ESTIMATE_NOT_FULL_COMPARABLE');
    }
    if (est.currency !== binding.currency) {
      throw new BadRequestException('CPIE_SNAPSHOT_ESTIMATE_CURRENCY_MISMATCH');
    }
    if (!Array.isArray(est.lines) || est.lines.length === 0) {
      throw new BadRequestException('CPIE_SNAPSHOT_MISSING_FINANCE_LINES');
    }
    const hasMissingLine = est.lines.some(
      l => l && typeof l === 'object' && (l as Record<string, unknown>).status === 'MISSING',
    );
    if (hasMissingLine) {
      throw new BadRequestException('CPIE_SNAPSHOT_INCOMPLETE_FINANCE_LINES');
    }
    if (est.revenue === null || !new Prisma.Decimal(est.revenue).eq(binding.rateAmount)) {
      throw new BadRequestException('CPIE_SNAPSHOT_RATE_MISMATCH');
    }
  }

  /**
   * Canonical Step 2: Explicitly publish an APPROVED DRAFT freight to ACTIVE
   * ONLY after verifying a fresh, tenant-scoped, comparable CPIE RouteSnapshot.
   */
  async publishOccurrenceFreight(
    organizationId: string,
    role: Role,
    occurrenceId: string,
    input: PublishOccurrenceFreightInput,
    now = new Date(),
  ): Promise<{ occurrenceId: string; freightId: string; freightStatus: 'ACTIVE'; cpieSnapshotId: string; publishedAtIso: string }> {
    this.assertCanManage(role);
    const parsed = publishOccurrenceFreightInputSchema.parse(input);
    return this.db.$transaction(async tx => {
      const prelim = await tx.recurringOccurrenceRecord.findFirst({
        where: { id: occurrenceId, organizationId },
        select: { id: true, templateId: true },
      });
      if (!prelim) throw new NotFoundException();

      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rec:tpl:${prelim.templateId}`}))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rec:occ:${prelim.id}`}))`;
      }

      const occ = await tx.recurringOccurrenceRecord.findFirst({
        where: { id: occurrenceId, organizationId },
        include: { template: true },
      });
      if (!occ) throw new NotFoundException();
      if (occ.template?.status === 'CANCELLED' || occ.publicationState === 'CANCELLED') {
        throw new ForbiddenException('CANCELLED_TEMPLATE_CANNOT_PUBLISH');
      }
      if (occ.template?.status !== 'ACTIVE' || occ.publicationState !== 'APPROVED' || !occ.linkedFreightId) {
        throw new ConflictException('OCCURRENCE_MUST_BE_ACTIVE_TEMPLATE_AND_APPROVED_DRAFT');
      }

      const freight = await tx.freightListing.findFirst({
        where: { id: occ.linkedFreightId, organizationId },
      });
      if (!freight) throw new NotFoundException('LINKED_FREIGHT_NOT_FOUND');
      if (freight.status === 'ACTIVE' && occ.publishedAt) {
        return {
          occurrenceId: occ.id,
          freightId: freight.id,
          freightStatus: 'ACTIVE',
          cpieSnapshotId: occ.cpieSnapshotId ?? parsed.cpieSnapshotId,
          publishedAtIso: occ.publishedAt.toISOString(),
        };
      }
      if (freight.status !== 'DRAFT') {
        throw new ConflictException('ONLY_DRAFT_FREIGHT_CAN_BE_PUBLISHED');
      }
      if (new Prisma.Decimal(freight.rateAmount).lte(0)) {
        throw new BadRequestException('POSITIVE_EXPLICIT_RATE_REQUIRED');
      }

      await this.assertFreshValidCpieSnapshot(tx, organizationId, parsed.cpieSnapshotId, now, {
        freightId: freight.id,
        freightVersion: freight.version,
        originCity: occ.originCity,
        originCountry: occ.originCountry,
        destinationCity: occ.destinationCity,
        destinationCountry: occ.destinationCountry,
        waypoints: Array.isArray(occ.template?.waypoints) ? (occ.template.waypoints as RecurringRouteWaypoint[]) : [],
        weightKg: occ.weightKg,
        pickupAtUtc: occ.pickupAtUtc,
        rateAmount: new Prisma.Decimal(freight.rateAmount).toFixed(2),
        currency: freight.currency,
        vehicleType: occ.template?.vehicleType ?? null,
      });

      const flUpdate = await tx.freightListing.updateMany({
        where: { id: freight.id, organizationId, status: 'DRAFT' },
        data: { status: 'ACTIVE', version: { increment: 1 } },
      });
      if (flUpdate.count === 0) {
        throw new ConflictException('CONCURRENT_PUBLICATION_RETRY');
      }

      await tx.recurringOccurrenceRecord.update({
        where: { id: occ.id },
        data: {
          publicationState: 'PUBLISHED',
          cpieSnapshotId: parsed.cpieSnapshotId,
          cpieEvaluationStatus: 'VALID',
          cpieValidatedAt: now,
          requiresFreshCpieEvaluation: false,
          publishedAt: now,
        },
      });

      return {
        occurrenceId: occ.id,
        freightId: freight.id,
        freightStatus: 'ACTIVE',
        cpieSnapshotId: parsed.cpieSnapshotId,
        publishedAtIso: now.toISOString(),
      };
    });
  }

  async listOccurrences(organizationId: string, templateId?: string): Promise<GeneratedOccurrenceRecord[]> {
    const rows = await this.db.recurringOccurrenceRecord.findMany({
      where: { organizationId, ...(templateId ? { templateId } : {}) },
      orderBy: { pickupAtUtc: 'asc' },
    });
    return rows.map(mapOccurrence);
  }
}

@ApiTags('recurring-loads')
@Controller('recurring-loads')
class RecurringLoadsController {
  constructor(
    private readonly service: RecurringLoadsService,
    private readonly audit: AuditLogs,
  ) {}

  @Get()
  @OrganizationAccess('read')
  list(@Req() req: ApiRequest) {
    return this.service.listTemplates(req.scope!.organizationId);
  }

  @Post()
  @OrganizationAccess('write')
  async create(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(recurringLoadTemplateInputSchema)) body: RecurringLoadTemplateInput,
  ) {
    const tpl = await this.service.createTemplate(req.scope!.organizationId, req.scope!.userId, req.scope!.role, body);
    await this.audit.record(req, 'FREIGHT_CREATED', { resourceId: tpl.id });
    return tpl;
  }

  @Patch(':id')
  @OrganizationAccess('write')
  async edit(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body(new SchemaPipe(recurringLoadTemplatePatchSchema)) body: RecurringLoadTemplatePatch,
  ) {
    const tpl = await this.service.editTemplate(req.scope!.organizationId, req.scope!.role, id, body);
    await this.audit.record(req, 'FREIGHT_UPDATED', { resourceId: tpl.id });
    return tpl;
  }

  @Post(':id/pause')
  @OrganizationAccess('write')
  async pause(@Req() req: ApiRequest, @Param('id') id: string) {
    const tpl = await this.service.setStatus(req.scope!.organizationId, req.scope!.role, id, 'PAUSED');
    await this.audit.record(req, 'FREIGHT_UPDATED', { resourceId: tpl.id });
    return tpl;
  }

  @Post(':id/resume')
  @OrganizationAccess('write')
  async resume(@Req() req: ApiRequest, @Param('id') id: string) {
    const tpl = await this.service.setStatus(req.scope!.organizationId, req.scope!.role, id, 'ACTIVE');
    await this.audit.record(req, 'FREIGHT_UPDATED', { resourceId: tpl.id });
    return tpl;
  }

  @Post(':id/cancel')
  @OrganizationAccess('write')
  async cancel(@Req() req: ApiRequest, @Param('id') id: string) {
    const tpl = await this.service.setStatus(req.scope!.organizationId, req.scope!.role, id, 'CANCELLED');
    await this.audit.record(req, 'FREIGHT_ARCHIVED', { resourceId: tpl.id });
    return tpl;
  }

  @Post(':id/generate')
  @OrganizationAccess('write')
  async generate(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body(new SchemaPipe(generateOccurrencesInputSchema)) body: GenerateOccurrencesInput,
  ) {
    const created = await this.service.generateOccurrences(req.scope!.organizationId, req.scope!.role, id, body);
    await this.audit.record(req, 'FREIGHT_CREATED', { resourceId: id });
    return { createdCount: created.length, items: created };
  }

  @Post('scheduler/run')
  @OrganizationAccess('write')
  async runScheduler(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(runSchedulerTickInputSchema)) body: RunSchedulerTickInput,
  ) {
    const res = await this.service.runDueScheduleTick(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'FREIGHT_CREATED', { resourceId: req.scope!.organizationId });
    return res;
  }

  @Post('occurrences/:occurrenceId/approve-freight')
  @OrganizationAccess('write')
  async approveFreight(
    @Req() req: ApiRequest,
    @Param('occurrenceId') occurrenceId: string,
    @Body(new SchemaPipe(approveOccurrenceFreightInputSchema)) body: ApproveOccurrenceFreightInput,
  ) {
    const res = await this.service.createDraftFreightFromOccurrence(
      req.scope!.organizationId,
      req.scope!.role,
      occurrenceId,
      body,
      req.scope!.userId,
    );
    await this.audit.record(req, 'FREIGHT_CREATED', { resourceId: res.freightId });
    return res;
  }

  @Post('occurrences/:occurrenceId/publish-freight')
  @OrganizationAccess('write')
  async publishFreight(
    @Req() req: ApiRequest,
    @Param('occurrenceId') occurrenceId: string,
    @Body(new SchemaPipe(publishOccurrenceFreightInputSchema)) body: PublishOccurrenceFreightInput,
  ) {
    const res = await this.service.publishOccurrenceFreight(
      req.scope!.organizationId,
      req.scope!.role,
      occurrenceId,
      body,
    );
    await this.audit.record(req, 'FREIGHT_UPDATED', { resourceId: res.freightId });
    return res;
  }

  @Get(':id/occurrences')
  @OrganizationAccess('read')
  occurrences(@Req() req: ApiRequest, @Param('id') id: string) {
    return this.service.listOccurrences(req.scope!.organizationId, id);
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, AuditLogsModule],
  controllers: [RecurringLoadsController],
  providers: [RecurringLoadsService],
  exports: [RecurringLoadsService],
})
export class RecurringModule {}
