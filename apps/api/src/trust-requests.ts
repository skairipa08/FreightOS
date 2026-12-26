import { Body, ConflictException, Controller, ForbiddenException, Get, Module, NotFoundException, Param, Post, Req } from '@nestjs/common';
import type { Prisma, TrustRequest } from '@prisma/client';
import { trustCase, trustDecision, trustExport, trustSubmission } from '@freightos/contracts';
import { z } from 'zod';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { SensitiveRead } from './auth';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { OperationsStore, OperationsStoreModule, operationConflict } from './operations-store';
import { requireDualApproval, requireTrustAdmin } from './trust-security';

const scoped = { auth: true, scoped: true, errors: [409] };
function visible(row: TrustRequest) {
  return trustCase.parse({
    id: row.id, kind: row.kind, summary: row.summary, revision: row.revision,
    status: row.status, response: row.response,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  });
}

async function closeAccount(tx: Prisma.TransactionClient, request: ApiRequest, row: TrustRequest) {
  const { userId, organizationId, revision } = row;
  if (process.env.TRUST_RETENTION_APPROVED !== 'true')
    operationConflict('RETENTION_PENDING', 'Saklama kuralları onay bekliyor.');
  // No tenant may disable another tenant's member or orphan a company.
  const memberships = await tx.organizationMembership.findMany({ where: { userId }, select: { organizationId: true, role: true } });
  if (memberships.length !== 1 || memberships[0].organizationId !== organizationId ||
    (memberships[0].role === 'OWNER' && !await tx.organizationMembership.findFirst({
      where: { organizationId, userId: { not: userId }, role: 'OWNER', user: { disabledAt: null } },
    }))) operationConflict('TRANSFER_REQUIRED', 'Önce diğer üyelikleri ve şirket sahipliğini inceleyin.');
  const [hold, dispute, retained] = await Promise.all([
    tx.trustRequest.findFirst({ where: { organizationId, userId, status: 'HOLD' }, select: { id: true } }),
    tx.waitDisputeCase.findFirst({ where: { organizationId, status: { notIn: ['RESOLVED_AGREED', 'CLOSED_UNRESOLVED'] } }, select: { id: true } }),
    tx.document.findFirst({ where: {
      organizationId, createdById: userId, anonymizedAt: null,
      OR: [{ retentionUntil: null }, { retentionUntil: { gt: new Date() } }],
    }, select: { id: true } }),
  ]);
  if (hold || dispute || retained)
    operationConflict('RETENTION_HOLD', 'Açık inceleme, uyuşmazlık veya saklama kısıtı var.');
  await requireDualApproval(tx, request, 'account-closure', { requestId: row.id, revision }, userId);
  const now = new Date();
  await tx.user.update({ where: { id: userId }, data: { disabledAt: now } });
  await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
}

@Controller('trust/requests')
class TrustRequests {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  @Get()
  @OrganizationAccess('trust-self')
  @Contract({ ...scoped, result: trustCase.array() })
  own(@Req() req: ApiRequest) {
    return this.store.write(req, 'trust-self', async (tx, organizationId) =>
      (await tx.trustRequest.findMany({
        where: { organizationId, userId: req.scope!.userId }, orderBy: { createdAt: 'desc' },
      })).map(visible));
  }

  @Post()
  @OrganizationAccess('trust-self')
  @Contract({ ...scoped, body: trustSubmission, result: trustCase, status: 201 })
  create(@Req() req: ApiRequest, @Body(new SchemaPipe(trustSubmission)) input: z.infer<typeof trustSubmission>) {
    return this.store.write(req, 'trust-self', async (tx, organizationId) => {
      const userId = req.scope!.userId;
      const previous = await tx.trustRequest.findUnique({ where: { id: input.id } });
      if (previous) {
        if (previous.userId !== userId || previous.organizationId !== organizationId) throw new NotFoundException();
        if (previous.kind !== input.kind || previous.summary !== input.summary) throw new ConflictException();
        return visible(previous);
      }
      if (input.kind === 'CLOSURE' && await tx.trustRequest.findFirst({
        where: { organizationId, userId, kind: 'CLOSURE', status: { in: ['OPEN','REVIEW','HOLD'] } },
      })) operationConflict('ALREADY_OPEN', 'Açık bir kapatma talebiniz var.');
      const row = await tx.trustRequest.create({ data: { ...input, userId, organizationId } });
      await this.audit.record(req, 'TRUST_REQUESTED', { resourceId: row.id }, tx);
      return visible(row);
    });
  }

  @Get('admin')
  @OrganizationAccess('team')
  @Contract({ ...scoped, result: trustCase.array() })
  queue(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireTrustAdmin(tx, req);
      return (await tx.trustRequest.findMany({
        where: { organizationId, userId: { not: req.scope!.userId }, status: { in: ['OPEN','REVIEW','HOLD'] } },
        orderBy: { createdAt: 'asc' },
      })).map(visible);
    });
  }

  @Post('admin')
  @OrganizationAccess('team')
  @Contract({ ...scoped, body: trustDecision, result: trustCase, status: 201 })
  decide(@Req() req: ApiRequest, @Body(new SchemaPipe(trustDecision)) input: z.infer<typeof trustDecision>) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireTrustAdmin(tx, req);
      const reviewerId = req.scope!.userId;
      const row = await tx.trustRequest.findFirst({ where: { id: input.id, organizationId } });
      if (!row) throw new NotFoundException();
      if (row.userId === reviewerId) throw new ForbiddenException();
      const { status, response, revision } = input;
      if (row.revision === revision + 1 && row.status === status && row.response === response && row.reviewerId === reviewerId)
        return visible(row);
      if (row.revision !== revision || (row.status === 'REVIEW' ? status === 'REVIEW' :
        !['OPEN','HOLD'].includes(row.status) || status !== 'REVIEW')) throw new ConflictException();
      if (status === 'COMPLETED' && row.kind === 'CLOSURE') await closeAccount(tx, req, row);
      const result = await tx.trustRequest.update({
        where: { id: row.id, organizationId, revision }, data: { status, response, reviewerId, revision: { increment: 1 } },
      });
      await this.audit.record(req, 'TRUST_REVIEWED', { resourceId: row.id }, tx);
      await tx.securityEvent.create({ data: {
        actorId: reviewerId, userId: row.userId, organizationId, kind: 'REQUEST_' + status, reference: row.id,
      } });
      return visible(result);
    });
  }

  @Get(':id/export')
  @SensitiveRead()
  @OrganizationAccess('trust-self')
  @Contract({ ...scoped, result: trustExport })
  download(@Req() req: ApiRequest, @Param('id', new SchemaPipe(z.uuid())) id: string) {
    return this.store.write(req, 'trust-self', async (tx, organizationId) => {
      const userId = req.scope!.userId;
      const approved = await tx.trustRequest.findFirst({
        where: { id, organizationId, userId, kind: 'EXPORT', status: 'COMPLETED' },
      });
      if (!approved) throw new NotFoundException();
      const profile = await tx.user.findUniqueOrThrow({ where: { id: userId },
        select: { id: true, email: true, firstName: true, lastName: true, locale: true, createdAt: true } });
      const requests = await tx.trustRequest.findMany({ where: { organizationId, userId } });
      const policies = await tx.trustPolicyEvent.findMany({ where: { organizationId, actorId: userId },
        select: { document: true, version: true, hash: true, action: true, createdAt: true } });
      const verification = await tx.verificationReview.findMany({ where: { organizationId, subjectId: userId },
        select: { level: true, scope: true, status: true, reviewedAt: true, expiresAt: true } });
      await this.audit.record(req, 'TRUST_EXPORTED', { resourceId: id }, tx);
      return trustExport.parse(JSON.parse(JSON.stringify({ organizationId, profile, requests: requests.map(visible), policies, verification })));
    });
  }
}

@Module({ imports: [AuthorizationModule, OperationsStoreModule, AuditLogsModule], controllers: [TrustRequests] })
export class TrustRequestsModule {}
