import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Module, NotFoundException, SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import { Database, DatabaseModule } from './database';
import { recordMeterEvent } from './unit-economics';
import { Reflector } from '@nestjs/core';
import { idSchema, type Role } from '@freightos/contracts';
import { SessionGuard, AuthModule } from './auth';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import type { ApiRequest } from './http';
import { Memberships, MembershipsModule } from './memberships';

export type Permission = 'trust-self' | 'driver-tasks' | 'delivery-proof' | 'read' | 'write' | 'archive' | 'team' | 'settings' | 'fleet-manage' | 'dispatch' | 'finance-read' | 'finance-estimate'
  | 'finance-profile' | 'finance-cost' | 'finance-revenue' | 'finance-correct' | 'finance-export' | 'marketplace-write' | 'marketplace-book'
  | 'documents-verify' | 'documents-quarantine-release' | 'documents-anonymize' | 'documents-share';
const financeManagement = ['finance-read', 'finance-estimate', 'finance-profile', 'finance-cost',
  'finance-revenue', 'finance-correct', 'finance-export'] as const;
const documentManagement = ['documents-verify', 'documents-quarantine-release', 'documents-anonymize', 'documents-share'] as const;
const permissions: Record<Role, readonly Permission[]> = {
  OWNER: ['trust-self', 'read', 'write', 'archive', 'team', 'settings', 'fleet-manage', 'dispatch', 'marketplace-write', 'marketplace-book', ...financeManagement, ...documentManagement],
  ADMIN: ['trust-self', 'read', 'write', 'archive', 'team', 'fleet-manage', 'dispatch', 'marketplace-write', 'marketplace-book', ...financeManagement, ...documentManagement],
  DISPATCHER: ['trust-self', 'read', 'write', 'dispatch', 'finance-estimate', 'marketplace-write', 'documents-share'],
  ACCOUNTANT: ['trust-self', 'read', 'finance-read', 'finance-export'],
  DRIVER: ['trust-self', 'driver-tasks', 'delivery-proof'],
  VIEWER: ['trust-self', 'read'],
};

export function permits(role: Role, permission: Permission) {
  if (permission === 'delivery-proof' && role !== 'DRIVER') return permissions[role].includes('write');
  return permissions[role].includes(permission);
}

const PERMISSION = Symbol('PERMISSION');

@Injectable()
class OrganizationGuard implements CanActivate {
  constructor(private readonly db:Database,private readonly memberships: Memberships, private readonly audit: AuditLogs, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const organizationId = idSchema.safeParse(request.get('x-organization-id'));
    const userId = request.session!.userId;
    const role = organizationId.success ? await this.memberships.role(userId, organizationId.data) : undefined;
    if (!organizationId.success || !role) {
      await this.audit.denied(request);
      throw new NotFoundException();
    }
    request.scope = { userId, organizationId: organizationId.data, role };
    const permission = this.reflector.get<Permission>(PERMISSION, context.getHandler());
    if (!permits(role, permission)) {
      await this.audit.denied(request);
      throw new ForbiddenException();
    }
    const period=new Date().toISOString().slice(0,7);
    const key={organizationId:organizationId.data,period};
    await this.db.billingUsage.upsert({where:{organizationId_period:key},create:{...key,api:1},update:{api:{increment:1}}});
    if (request.requestId) {
      await recordMeterEvent(this.db, {
        idempotencyKey: `compute:${organizationId.data}:${request.requestId}`,
        organizationId: organizationId.data,
        userId,
        category: 'compute',
        units: 1,
        unitLabel: 'api_request',
        rateMinor: null,
        currency: null,
        basis: 'measured',
        source: 'api-guard',
        sourceDate: new Date().toISOString(),
        isSharedOverhead: false,
      }).catch(() => undefined);
    }
    return true;
  }
}

export function OrganizationAccess(permission: Permission) {
  return applyDecorators(SetMetadata(PERMISSION, permission), UseGuards(SessionGuard, OrganizationGuard));
}

@Module({ imports: [DatabaseModule, AuthModule, MembershipsModule, AuditLogsModule], providers: [OrganizationGuard], exports: [DatabaseModule, OrganizationGuard, AuthModule, MembershipsModule, AuditLogsModule] })
export class AuthorizationModule {}
