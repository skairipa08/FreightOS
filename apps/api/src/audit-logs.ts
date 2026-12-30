import { observe } from './security-monitor';
import { Injectable, Module } from '@nestjs/common';
import type { AuditAction, Prisma } from '@prisma/client';
import { Database, DatabaseModule } from './database';
import { logger, type ApiRequest } from './http';

export async function writeAudit(database: Pick<Prisma.TransactionClient, 'auditLog'>,
  data: Prisma.AuditLogUncheckedCreateInput, notify = observe) {
  notify(data.action, data.requestId, data.actorId, data.organizationId);
  try {
    await database.auditLog.create({ select: { id: true }, data });
  } catch (error) {
    notify('AUDIT_WRITE_FAILED', data.requestId);
    throw error;
  }
}

@Injectable()
export class AuditLogs {
  constructor(private readonly db: Database) {}

  async record(request: ApiRequest, action: AuditAction,
    context: { actorId?: string; organizationId?: string; resourceId?: string } = {},
    database: Pick<Prisma.TransactionClient, 'auditLog'> = this.db) {
    await writeAudit(database, {
      action,
      requestId: request.requestId,
      actorId: context.actorId ?? request.session?.userId,
      organizationId: context.organizationId ?? request.scope?.organizationId,
      resourceId: context.resourceId,
    });
  }

  async denied(request: ApiRequest, resourceId?: string) {
    try {
      await this.record(request, 'ACCESS_DENIED', { resourceId });
    } catch {
      logger.error({ requestId: request.requestId }, 'Yetki reddi kaydı yazılamadı');
    }
  }
}

@Module({ imports: [DatabaseModule], providers: [AuditLogs], exports: [AuditLogs] })
export class AuditLogsModule {}
