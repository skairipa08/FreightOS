import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { RecurringLoadTemplateRecord, RecurringOccurrenceRecord } from '@prisma/client';
import {
  generateOccurrencesInputSchema,
  recurringLoadTemplateInputSchema,
  type GeneratedOccurrenceRecord,
  type GenerateOccurrencesInput,
  type RecurringLoadTemplate,
  type RecurringLoadTemplateInput,
  type RecurringTemplateStatus,
  type Role,
} from '@freightos/contracts';
import { generateRecurringOccurrences } from '@freightos/matching';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';

const CAN_MANAGE_RECURRING: ReadonlySet<Role> = new Set(['OWNER', 'ADMIN', 'DISPATCHER']);

function mapTemplate(row: RecurringLoadTemplateRecord): RecurringLoadTemplate {
  return {
    id: row.id,
    organizationId: row.organizationId,
    title: row.title,
    originCity: row.originCity,
    originCountry: row.originCountry,
    destinationCity: row.destinationCity,
    destinationCountry: row.destinationCountry,
    cargoLabel: row.cargoLabel,
    weightKg: row.weightKg,
    routeCorridorCode: row.routeCorridorCode ?? null,
    publicationMode: row.publicationMode as RecurringLoadTemplate['publicationMode'],
    status: row.status as RecurringTemplateStatus,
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
    idempotencyKey: row.idempotencyKey,
    templateId: row.templateId,
    organizationId: row.organizationId,
    localDate: row.localDate,
    localTimeHm: row.localTimeHm,
    timeZone: row.timeZone,
    pickupAtUtcIso: row.pickupAtUtc.toISOString(),
    publicationState: row.publicationState as GeneratedOccurrenceRecord['publicationState'],
    requiresFreshCpieEvaluation: true,
    originCity: row.originCity,
    originCountry: row.originCountry,
    destinationCity: row.destinationCity,
    destinationCountry: row.destinationCountry,
    weightKg: row.weightKg,
    createdAtIso: row.createdAt.toISOString(),
  };
}

@Injectable()
export class RecurringLoadsService {
  constructor(private readonly db: Database) {}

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
        title: parsed.title,
        originCity: parsed.originCity,
        originCountry: parsed.originCountry,
        destinationCity: parsed.destinationCity,
        destinationCountry: parsed.destinationCountry,
        cargoLabel: parsed.cargoLabel,
        weightKg: parsed.weightKg,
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
        createdByUserId: userId,
      },
    });
    return mapTemplate(row);
  }

  async setStatus(
    organizationId: string,
    role: Role,
    templateId: string,
    nextStatus: RecurringTemplateStatus,
  ): Promise<RecurringLoadTemplate> {
    this.assertCanManage(role);
    const existing = await this.db.recurringLoadTemplateRecord.findFirst({
      where: { id: templateId, organizationId },
    });
    if (!existing) throw new NotFoundException();
    if (existing.status === 'CANCELLED' && nextStatus !== 'CANCELLED') {
      throw new ForbiddenException();
    }
    const updated = await this.db.recurringLoadTemplateRecord.update({
      where: { id: existing.id },
      data: { status: nextStatus },
    });
    return mapTemplate(updated);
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
          publicationState: c.publicationState,
          requiresFreshCpieEvaluation: true,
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
   * Links a generated occurrence to a real draft Freight record for downstream routing/CPIE.
   */
  async createDraftFreightFromOccurrence(
    organizationId: string,
    role: Role,
    occurrenceId: string,
  ): Promise<{ occurrenceId: string; freightId: string }> {
    this.assertCanManage(role);
    return this.db.$transaction(async tx => {
      const occ = await tx.recurringOccurrenceRecord.findFirst({
        where: { id: occurrenceId, organizationId },
      });
      if (!occ) throw new NotFoundException();
      if (occ.linkedFreightId) {
        return { occurrenceId: occ.id, freightId: occ.linkedFreightId };
      }
      const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { currency: true } });
      if (!org) throw new BadRequestException('ORGANIZATION_NOT_FOUND');

      const freight = await tx.freightListing.create({
        data: {
          organizationId,
          originCity: occ.originCity,
          originCountry: occ.originCountry,
          destinationCity: occ.destinationCity,
          destinationCountry: occ.destinationCountry,
          cargo: `RECURRING:${occ.localDate}`,
          pickupDate: new Date(`${occ.localDate}T00:00:00Z`),
          weightKg: occ.weightKg,
          distanceKm: null,
          rateAmount: '0.00',
          currency: org.currency || 'TRY',
          status: 'ACTIVE',
        },
      });
      await tx.recurringOccurrenceRecord.update({
        where: { id: occ.id },
        data: { linkedFreightId: freight.id, publicationState: 'APPROVED' },
      });
      return { occurrenceId: occ.id, freightId: freight.id };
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

  @Post('occurrences/:occurrenceId/approve-freight')
  @OrganizationAccess('write')
  async approveFreight(@Req() req: ApiRequest, @Param('occurrenceId') occurrenceId: string) {
    const res = await this.service.createDraftFreightFromOccurrence(req.scope!.organizationId, req.scope!.role, occurrenceId);
    await this.audit.record(req, 'FREIGHT_CREATED', { resourceId: res.freightId });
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
