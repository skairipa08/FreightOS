import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, Module, NotFoundException, SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import { Database, DatabaseModule } from './database';
import { Reflector } from '@nestjs/core';
import { idSchema, roleSchema, type Role } from '@freightos/contracts';
import { CONFIG, ConfigModule, type Config } from './config';
import { tokenDigest } from './account-tokens';
import { SessionGuard, AuthModule, sensitiveRoles, sessionToken } from './auth';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import type { ApiRequest } from './http';
import { Memberships, MembershipsModule } from './memberships';
import { istanbulPeriod } from './istanbul-time';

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
  if (!roleSchema.safeParse(role).success) return false;
  if (permission === 'delivery-proof' && role !== 'DRIVER') return permissions[role].includes('write');
  return permissions[role].includes(permission);
}

export function requiresElevation(role: Role, permission: Permission, method: string) {
  return sensitiveRoles.includes(role) &&
    (!['GET', 'HEAD'].includes(method) || !['read', 'trust-self'].includes(permission));
}

const FACTOR_ACCESS = Symbol('FACTOR_ACCESS');
// Only the three enrollment/status endpoints may bootstrap a proof.
export function FactorAccess() {
  return applyDecorators(SetMetadata(FACTOR_ACCESS, true), OrganizationAccess('trust-self'));
}

export const PERMISSION = Symbol('PERMISSION');

@Injectable()
class OrganizationGuard implements CanActivate {
  constructor(private readonly db:Database,private readonly memberships: Memberships, private readonly audit: AuditLogs, private readonly reflector: Reflector,
    @Inject(CONFIG) private readonly config: Config) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const organizationId = idSchema.safeParse(request.get('x-organization-id'));
    const userId = request.session!.userId;
    const role = organizationId.success ? await this.memberships.role(userId, organizationId.data) : undefined;
    if (!organizationId.success || !role) {
      await this.audit.denied(request);
      throw new NotFoundException();
    }
    // Audit and downstream handlers use the same server-resolved context.
    Object.defineProperty(request, 'scope', {
      enumerable: true, writable: false, configurable: false,
      value: Object.freeze({ userId, organizationId: organizationId.data, role }),
    });
    const permission = this.reflector.get<Permission>(PERMISSION, context.getHandler());
    if (!permits(role, permission)) {
      await this.audit.denied(request);
      throw new ForbiddenException();
    }
    if (this.config.nodeEnv === 'production' && requiresElevation(role, permission, request.method)
        && !this.reflector.get<boolean>(FACTOR_ACCESS, context.getHandler())) {
      const sessionId = request.session!.id;
      const now = new Date();
      const token = sessionToken(request);
      const valid = token && await this.db.session.findFirst({
        where: { id: sessionId, userId, tokenHash: tokenDigest(token), revokedAt: null,
          expiresAt: { gt: now }, user: { disabledAt: null, emailVerifiedAt: { not: null } } },
        select: { id: true },
      });
      if (!valid || !await this.db.securityFactor.findFirst({ where: { userId, enabled: true } }) ||
          !await this.db.securityElevation.findFirst({ where: { sessionId, expiresAt: { gt: now } } })) {
        await this.audit.denied(request);
        throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'Güncel iki aşamalı doğrulama gerekli.' });
      }
    }
    const now = new Date();
    const period = istanbulPeriod(now);
    const key = { organizationId: organizationId.data, period };
    const usageWrite = this.db.billingUsage.upsert({
      where: { organizationId_period: key },
      create: { ...key, api: 1 },
      update: { api: { increment: 1 } },
    });
    if (request.requestId) {
      await Promise.all([
        usageWrite,
        this.db.serviceMeterEvent.createMany({
          data: [{
            organizationId: organizationId.data,
            userId,
            idempotencyKey: `compute:${organizationId.data}:${request.requestId}`,
            category: 'compute',
            units: 1,
            unitLabel: 'api_request',
            rateMinor: null,
            costMinor: null,
            currency: null,
            basis: 'measured',
            source: 'api-guard',
            sourceDate: now,
            period,
            isSharedOverhead: false,
            billReference: null,
            metadata: {},
          }],
          skipDuplicates: true,
        }).catch(() => undefined),
      ]);
    } else {
      await usageWrite;
    }
    // The session, elevation and usage checks can yield to a membership change.
    if (await this.memberships.role(userId, organizationId.data) !== role) {
      await this.audit.denied(request);
      throw new NotFoundException();
    }
    return true;
  }
}

export function OrganizationAccess(permission: Permission) {
  return applyDecorators(SetMetadata(PERMISSION, permission), UseGuards(SessionGuard, OrganizationGuard));
}

@Module({ imports: [ConfigModule, DatabaseModule, AuthModule, MembershipsModule, AuditLogsModule], providers: [OrganizationGuard], exports: [ConfigModule, DatabaseModule, OrganizationGuard, AuthModule, MembershipsModule, AuditLogsModule] })
export class AuthorizationModule {}
