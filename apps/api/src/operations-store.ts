import { ConflictException, ForbiddenException, Injectable, Module, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { permits, type Permission } from './authorization';
import { Database, DatabaseModule } from './database';
import type { ApiRequest } from './http';
import { Memberships, MembershipsModule } from './memberships';

export function operationConflict(code: string, message: string): never {
  throw new ConflictException({ code, message });
}

function isRetryableSerializationError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2034') return true;
  if (error.code === 'P2010') {
    const pgCode = typeof error.meta?.code === 'string' ? error.meta.code : '';
    return pgCode === '40001' || pgCode === '40P01';
  }
  return false;
}

@Injectable()
export class OperationsStore {
  constructor(readonly db: Database, private readonly memberships: Memberships, private readonly audit: AuditLogs) {}

  scoped(request: ApiRequest) {
    const { organizationId, userId } = request.scope!;
    return { organizationId, organization: { memberships: { some: { userId } } } };
  }

  async write<T>(request: ApiRequest, permission: Permission, change: (tx: Prisma.TransactionClient, organizationId: string) => Promise<T>) {
    const { organizationId, userId } = request.scope!;
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.db.$transaction(async tx => {
          // Defense-in-depth alongside connection-level options (covers transaction poolers like PgBouncer)
          const serverEnv = (process.env.NODE_ENV ?? 'development').toLowerCase();
          if (/^(test|production|development|staging|ci|synthetic)$/.test(serverEnv)) {
            await tx.$executeRaw`SELECT set_config('freightos.app_env', ${serverEnv}, true)`;
          }
          const role = await this.memberships.role(userId, organizationId, tx);
          if (!role) throw new NotFoundException();
          if (role !== request.scope!.role || !permits(role, permission)) throw new ForbiddenException();
          return change(tx, organizationId);
        }, { isolationLevel: 'Serializable' });
      } catch (error) {
        if (isRetryableSerializationError(error)) {
          if (attempt < 3) continue;
          operationConflict('OPERATIONS_CONCURRENT', 'Kayıt aynı anda değiştirildi. Yenileyip tekrar deneyin.');
        }
        if (error instanceof NotFoundException || error instanceof ForbiddenException) await this.audit.denied(request);
        throw error;
      }
    }
  }
}

@Module({ imports: [DatabaseModule, MembershipsModule, AuditLogsModule], providers: [OperationsStore], exports: [OperationsStore] })
export class OperationsStoreModule {}
