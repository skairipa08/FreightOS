import { Body, ConflictException, Controller, ForbiddenException, Get, Module, NotFoundException, Post, Req } from '@nestjs/common';
import type { Prisma, TrustPolicy } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { platformAdmin, requireTrustAdmin } from './trust-security';

type Tx = Prisma.TransactionClient;
const ref = { id: z.uuid(), hash: z.string().regex(/^[a-f0-9]{64}$/) };
const decision = z.strictObject({
  ...ref, action: z.enum(['PRESENTED','NOTICE_DELIVERED','ACCEPTED','CONSENTED','REVOKED']),
  // Prevent a delayed retry of an earlier consent from reversing a later revocation.
  previous: z.number().int().nonnegative(),
});
const manage = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('DRAFT'), id: z.uuid(), document: z.string().regex(/^[a-z][a-z0-9-]{1,49}$/),
    title: z.string().trim().min(3).max(120), kind: z.enum(['REQUIRED','NOTICE','MARKETING']),
    content: z.string().min(10).max(12000).refine(v => v.trim().length >= 10 && !v.includes('\0')),
    effectiveAt: z.iso.datetime(), reaccept: z.boolean(),
  }),
  z.strictObject({ ...ref, action: z.literal('REVIEW'), reviewRef: z.string().trim().min(4).max(150) }),
  z.strictObject({ ...ref, action: z.enum(['PUBLISH','ARCHIVE']) }),
]);

async function current(tx: Tx, organizationId: string) {
  const rows = await tx.trustPolicy.findMany({
    where: { organizationId, publishedAt: { not: null }, effectiveAt: { lte: new Date() } },
    orderBy: { version: 'desc' },
  });
  const heads = new Map<string, TrustPolicy>();
  const floors = new Map<string, number>();
  for (const row of rows) {
    if (!heads.has(row.document)) heads.set(row.document, row);
    if (row.reaccept && !floors.has(row.document)) floors.set(row.document, row.version);
  }
  return [...heads.values()].map(row => ({ ...row, floor: floors.get(row.document) ?? 1 }));
}

export async function requireAccepted(tx: Tx, req: ApiRequest) {
  const { organizationId, userId: actorId } = req.scope!;
  const required = (await current(tx, organizationId)).filter(p => p.kind === 'REQUIRED' && !p.archivedAt);
  if (!required.length) throw new ForbiddenException();
  const accepted = await tx.trustPolicyEvent.findMany({
    where: { organizationId, actorId, action: 'ACCEPTED' }, select: { document: true, version: true },
  });
  if (!required.every(p => accepted.some(e => e.document === p.document && e.version >= p.floor)))
    throw new ForbiddenException();
}

@Controller('trust/policies')
class TrustPoliciesController {
  constructor(private readonly store: OperationsStore) {}

  @Get()
  @OrganizationAccess('trust-self')
  account(@Req() req: ApiRequest) {
    return this.store.write(req, 'trust-self', async (tx, organizationId) => {
      const events = await tx.trustPolicyEvent.findMany({
        where: { organizationId, actorId: req.scope!.userId }, orderBy: { sequence: 'desc' },
      });
      const policies = (await current(tx, organizationId)).filter(p => !p.archivedAt);
      const history = await tx.trustPolicy.findMany({
        where: { organizationId, id: { in: events.map(e => e.policyId) } },
        select: { id: true, title: true, content: true, hash: true, version: true },
      });
      return { events, history, policies: policies.map(({ id, title, document, content, hash, version, kind, effectiveAt, floor }) =>
        ({ id, title, document, content, hash, version, kind, effectiveAt, floor })) };
    });
  }

  @Post()
  @OrganizationAccess('trust-self')
  record(@Req() req: ApiRequest, @Body(new SchemaPipe(decision)) input: z.infer<typeof decision>) {
    return this.store.write(req, 'trust-self', async (tx, organizationId) => {
      const actorId = req.scope!.userId;
      const policy = await tx.trustPolicy.findFirst({
        where: { id: input.id, hash: input.hash, organizationId, publishedAt: { not: null } },
      });
      if (!policy) throw new NotFoundException();
      const { document, version, hash, kind } = policy;
      const { action } = input;
      const last = await tx.trustPolicyEvent.findFirst({
        where: { actorId, organizationId, document }, orderBy: { sequence: 'desc' },
      });
      if (last?.policyId === policy.id && last.action === action) return last;
      if ((last?.sequence ?? 0) !== input.previous) throw new ConflictException();
      if (action === 'REVOKED') {
        if (kind !== 'MARKETING') throw new ConflictException();
        const grant = await tx.trustPolicyEvent.findFirst({
          where: { actorId, organizationId, document, action: { in: ['CONSENTED', 'REVOKED'] } },
          orderBy: { sequence: 'desc' },
        });
        if (grant?.action !== 'CONSENTED' || grant.policyId !== policy.id) throw new ConflictException();
      } else {
        if (!(await current(tx, organizationId)).some(p => !p.archivedAt && p.id === policy.id)) throw new ConflictException();
        const presented = last?.policyId === policy.id && last.action === 'PRESENTED';
        const valid = kind === 'NOTICE' ? action === 'NOTICE_DELIVERED'
          : action === 'PRESENTED' || (presented && action === (kind === 'REQUIRED' ? 'ACCEPTED' : 'CONSENTED'));
        if (!valid) throw new ConflictException();
      }
      return tx.trustPolicyEvent.create({
        data: { organizationId, actorId, policyId: policy.id, document, version, hash, action },
      });
    });
  }

  @Get('admin')
  @OrganizationAccess('team')
  drafts(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireTrustAdmin(tx, req);
      const actor = req.scope!.userId;
      const rows = await tx.trustPolicy.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' } });
      const accepted = await tx.trustPolicyEvent.findMany({
        where: { organizationId, action: 'ACCEPTED' }, select: { actorId: true, version: true, document: true },
      });
      const members = await tx.organizationMembership.findMany({ where: { organizationId }, select: { userId: true } });
      const ids = new Set(members.map(m => m.userId));
      return { publishEnabled: process.env.LEGAL_POLICY_PUBLISH_ENABLED === 'true', rows: rows.map(row => {
        const floor = Math.max(1, ...rows.filter(p => p.document === row.document && p.version <= row.version &&
          p.reaccept && (p.publishedAt || p.id === row.id)).map(p => p.version));
        const covered = new Set(accepted.filter(e => ids.has(e.actorId) && e.document === row.document &&
          e.version >= floor && e.version <= row.version).map(e => e.actorId)).size;
        const newer = rows.filter(p => p.document === row.document && p.publishedAt && p.version > row.version);
        return {
          ...row, affected: row.kind === 'REQUIRED' ? ids.size - covered : ids.size,
          canReview: row.authorId !== actor && !row.reviewedAt,
          canPublish: !!row.reviewedAt && row.reviewerId !== actor && !row.publishedAt && !newer.length,
          canArchive: !row.publishedAt || (row.reviewerId === actor &&
            newer.some(p => !p.archivedAt && p.effectiveAt <= new Date())),
        };
      }) };
    });
  }

  @Post('admin')
  @OrganizationAccess('team')
  manage(@Req() req: ApiRequest, @Body(new SchemaPipe(manage)) input: z.infer<typeof manage>) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireTrustAdmin(tx, req);
      const actor = req.scope!.userId;
      const now = new Date();
      if (input.action === 'DRAFT') {
        const { id, document, title, content, kind, reaccept } = input;
        const old = await tx.trustPolicy.findFirst({ where: { organizationId, document }, orderBy: { version: 'desc' } });
        if (old?.id === id && old.authorId === actor) return old;
        if (old && old.kind !== kind) throw new ConflictException();
        return tx.trustPolicy.create({ data: {
          id, document, title, content, kind, reaccept, organizationId, authorId: actor,
          effectiveAt: new Date(input.effectiveAt), version: (old?.version ?? 0) + 1,
          hash: createHash('sha256').update(content).digest('hex'),
        } });
      }
      const row = await tx.trustPolicy.findFirst({ where: { organizationId, id: input.id, hash: input.hash } });
      if (!row) throw new NotFoundException();
      if (row.archivedAt) throw new ConflictException();
      const where = { id: row.id, organizationId };
      await tx.securityEvent.create({ data: {
        actorId: actor, userId: actor, organizationId, kind: 'POLICY_' + input.action, reference: row.id,
      } });
      if (input.action === 'ARCHIVE') {
        if (row.publishedAt && row.reviewerId !== actor) throw new ForbiddenException();
        // An effective document can only be archived once a replacement is effective.
        if (row.publishedAt && !await tx.trustPolicy.findFirst({ where: { organizationId, document: row.document, version: { gt: row.version }, effectiveAt: { lte: now }, publishedAt: { not: null }, archivedAt: null } })) throw new ConflictException();
        return tx.trustPolicy.update({ where, data: { archivedAt: now, archivedBy: actor } });
      }
      if (row.publishedAt) throw new ConflictException();
      if (input.action === 'REVIEW') {
        if (row.authorId === actor || row.reviewedAt) throw new ForbiddenException();
        return tx.trustPolicy.update({ where, data: { reviewedAt: now, reviewerId: actor, reviewRef: input.reviewRef } });
      }
      if (!row.reviewedAt || row.reviewerId === actor || process.env.LEGAL_POLICY_PUBLISH_ENABLED !== 'true')
        throw new ForbiddenException();
      if (!row.reviewerId || !platformAdmin(row.reviewerId) || !await tx.organizationMembership.findFirst({
        where: { organizationId, userId: row.reviewerId, role: { in: ['OWNER','ADMIN'] },
          user: { disabledAt: null, emailVerifiedAt: { not: null } } },
      })) throw new ForbiddenException();
      const previous = await tx.trustPolicy.findFirst({
        where: { organizationId, document: row.document, publishedAt: { not: null } }, orderBy: { version: 'desc' },
      });
      if (previous && (previous.version >= row.version || previous.effectiveAt > row.effectiveAt))
        throw new ConflictException();
      return tx.trustPolicy.update({ where, data: { publisherId: actor, publishedAt: now } });
    });
  }
}

@Module({ imports: [AuthorizationModule, OperationsStoreModule], controllers: [TrustPoliciesController] })
export class TrustPoliciesModule {}
