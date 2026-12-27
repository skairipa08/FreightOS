import { observe } from './security-monitor';
import { Injectable, Module } from '@nestjs/common';
import type { AuditAction, Prisma } from '@prisma/client';
import { Database, DatabaseModule } from './database';
import { logger, type ApiRequest } from './http';

@Injectable()
export class AuditLogs {
  constructor(private readonly db: Database) {}

  async record(request: ApiRequest, action: AuditAction,
    context: { actorId?: string; organizationId?: string; resourceId?: string } = {},
    database: Pick<Prisma.TransactionClient, 'auditLog'> = this.db) {
    observe(action, request.requestId);
    await database.auditLog.create({
      select: { id: true },
      data: {
        action,
        requestId: request.requestId,
        actorId: context.actorId ?? request.session?.userId,
        organizationId: context.organizationId ?? request.scope?.organizationId,
        resourceId: context.resourceId,
      },
    }).catch((error: unknown) => {
      observe('AUDIT_WRITE_FAILED', request.requestId);
      throw error;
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
