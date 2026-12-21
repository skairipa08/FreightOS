import { randomUUID } from 'node:crypto';
import {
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
import {
  generateOccurrencesInputSchema,
  recurringLoadTemplateInputSchema,
  type GeneratedOccurrenceRecord,
  type GenerateOccurrencesInput,
  type RecurringLoadTemplate,
  type RecurringLoadTemplateInput,
  type Role,
} from '@freightos/contracts';
import { generateRecurringOccurrences } from '@freightos/matching';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';

const CAN_MANAGE_RECURRING: ReadonlySet<Role> = new Set(['OWNER', 'ADMIN', 'DISPATCHER']);

@Injectable()
export class RecurringLoadsService {
  private readonly templates = new Map<string, RecurringLoadTemplate>();
  private readonly occurrences = new Map<string, GeneratedOccurrenceRecord>();

  private assertCanManage(role: Role): void {
    if (!CAN_MANAGE_RECURRING.has(role)) {
      throw new ForbiddenException();
    }
  }

  listTemplates(organizationId: string): RecurringLoadTemplate[] {
    return Array.from(this.templates.values()).filter(t => t.organizationId === organizationId);
  }

  createTemplate(
    organizationId: string,
    userId: string,
    role: Role,
    input: RecurringLoadTemplateInput,
    nowIso = new Date().toISOString(),
  ): RecurringLoadTemplate {
    this.assertCanManage(role);
    const parsed = recurringLoadTemplateInputSchema.parse(input);
    const tpl: RecurringLoadTemplate = {
      ...parsed,
      id: randomUUID(),
      organizationId,
      status: 'ACTIVE',
      createdByUserId: userId,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    this.templates.set(tpl.id, tpl);
    return tpl;
  }

  setStatus(
    organizationId: string,
    role: Role,
    templateId: string,
    nextStatus: 'ACTIVE' | 'PAUSED' | 'CANCELLED',
    nowIso = new Date().toISOString(),
  ): RecurringLoadTemplate {
    this.assertCanManage(role);
    const tpl = this.templates.get(templateId);
    if (!tpl || tpl.organizationId !== organizationId) {
      throw new NotFoundException();
    }
    if (tpl.status === 'CANCELLED' && nextStatus !== 'CANCELLED') {
      throw new ForbiddenException();
    }
    const updated: RecurringLoadTemplate = { ...tpl, status: nextStatus, updatedAtIso: nowIso };
    this.templates.set(updated.id, updated);
    return updated;
  }

  generateOccurrences(
    organizationId: string,
    role: Role,
    templateId: string,
    input: GenerateOccurrencesInput,
    nowIso = new Date().toISOString(),
  ): GeneratedOccurrenceRecord[] {
    this.assertCanManage(role);
    const tpl = this.templates.get(templateId);
    if (!tpl || tpl.organizationId !== organizationId) {
      throw new NotFoundException();
    }
    const existingKeys = new Set(this.occurrences.keys());
    const created = generateRecurringOccurrences({
      template: tpl,
      windowStartDate: input.windowStartDate,
      windowEndDate: input.windowEndDate,
      existingKeys,
      nowIso,
    });
    const persisted: GeneratedOccurrenceRecord[] = [];
    for (const occ of created) {
      if (!this.occurrences.has(occ.idempotencyKey)) {
        this.occurrences.set(occ.idempotencyKey, occ);
        persisted.push(occ);
      }
    }
    return persisted;
  }

  listOccurrences(organizationId: string, templateId?: string): GeneratedOccurrenceRecord[] {
    return Array.from(this.occurrences.values()).filter(
      o => o.organizationId === organizationId && (!templateId || o.templateId === templateId),
    );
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
    const tpl = this.service.createTemplate(req.scope!.organizationId, req.scope!.userId, req.scope!.role, body);
    await this.audit.record(req, 'FREIGHT_CREATED', { resourceId: tpl.id });
    return tpl;
  }

  @Post(':id/pause')
  @OrganizationAccess('write')
  async pause(@Req() req: ApiRequest, @Param('id') id: string) {
    const tpl = this.service.setStatus(req.scope!.organizationId, req.scope!.role, id, 'PAUSED');
    await this.audit.record(req, 'FREIGHT_UPDATED', { resourceId: tpl.id });
    return tpl;
  }

  @Post(':id/resume')
  @OrganizationAccess('write')
  async resume(@Req() req: ApiRequest, @Param('id') id: string) {
    const tpl = this.service.setStatus(req.scope!.organizationId, req.scope!.role, id, 'ACTIVE');
    await this.audit.record(req, 'FREIGHT_UPDATED', { resourceId: tpl.id });
    return tpl;
  }

  @Post(':id/cancel')
  @OrganizationAccess('write')
  async cancel(@Req() req: ApiRequest, @Param('id') id: string) {
    const tpl = this.service.setStatus(req.scope!.organizationId, req.scope!.role, id, 'CANCELLED');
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
    const created = this.service.generateOccurrences(req.scope!.organizationId, req.scope!.role, id, body);
    await this.audit.record(req, 'FREIGHT_CREATED', { resourceId: id });
    return { createdCount: created.length, items: created };
  }

  @Get(':id/occurrences')
  @OrganizationAccess('read')
  occurrences(@Req() req: ApiRequest, @Param('id') id: string) {
    return this.service.listOccurrences(req.scope!.organizationId, id);
  }
}

@Module({
  imports: [AuthorizationModule, AuditLogsModule],
  controllers: [RecurringLoadsController],
  providers: [RecurringLoadsService],
  exports: [RecurringLoadsService],
})
export class RecurringModule {}
