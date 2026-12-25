import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { ApiRequest } from './http';
import { requireTrustAdmin } from './trust-security';

export type AdminPermission =
  | 'FINANCE_READ'
  | 'FINANCE_WRITE'
  | 'FINANCE_APPROVE'
  | 'DOMAIN_EVENTS'
  | 'JOBS'
  | 'PLATFORM_ANALYTICS'
  | 'MANAGEMENT';

const PERM_ENV: Record<AdminPermission, string> = {
  FINANCE_READ: 'ADMIN_FINANCE_READ_USER_IDS',
  FINANCE_WRITE: 'ADMIN_FINANCE_WRITE_USER_IDS',
  FINANCE_APPROVE: 'ADMIN_FINANCE_APPROVE_USER_IDS',
  DOMAIN_EVENTS: 'ADMIN_DOMAIN_EVENTS_USER_IDS',
  JOBS: 'ADMIN_JOBS_USER_IDS',
  PLATFORM_ANALYTICS: 'PLATFORM_ANALYTICS_ADMIN_USER_IDS',
  MANAGEMENT: 'ADMIN_MANAGEMENT_USER_IDS',
};

function parseAllowlist(envName: string): Set<string> {
  const raw = process.env[envName];
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

/**
 * Least-privilege, scope-specific authorization for ADMIN-03 (A03-03).
 * - Requires active verified account, matching session, org membership, AND fresh MFA.
 * - Global finance/domain/jobs/platform scopes are STRICTLY fail-closed:
 *   an empty allowlist NEVER falls back to generic BILLING_ADMIN_USER_IDS!
 */
export async function requireAdminPermission(
  tx: Prisma.TransactionClient,
  req: ApiRequest,
  permission: AdminPermission,
  auditKind: string,
  reference?: string,
): Promise<void> {
  await requireTrustAdmin(tx, req);
  const { userId, organizationId } = req.scope!;
  const allowlist = parseAllowlist(PERM_ENV[permission]);
  const allowed =
    permission === 'MANAGEMENT'
      ? allowlist.has(userId) || (!process.env[PERM_ENV.MANAGEMENT] && parseAllowlist('BILLING_ADMIN_USER_IDS').has(userId))
      : allowlist.has(userId);

  if (!allowed) {
    await tx.securityEvent.create({
      data: { actorId: userId, userId, organizationId, kind: `DENIED_${auditKind}`, reference: permission },
    });
    throw new ForbiddenException({
      code: `${permission}_REQUIRED`,
      message: `Bu işlem için açık ${permission} yönetici yetkisi gerekli.`,
    });
  }

  await tx.securityEvent.create({
    data: { actorId: userId, userId, organizationId, kind: auditKind, reference },
  });
}
