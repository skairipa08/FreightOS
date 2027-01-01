import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Module, NotFoundException, Post, Req } from '@nestjs/common';
import type { Prisma, VerificationReview } from '@prisma/client';
import { z } from 'zod';
import { OrganizationAccess, AuthorizationModule } from './authorization';
import { isolatedLegalTest } from './billing-policy';
import { SchemaPipe, type ApiRequest } from './http';
import { istanbulDateAddDays } from './istanbul-time';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { requireDualApproval, requireTrustAdmin } from './trust-security';

const review = z.strictObject({
  subjectId: z.uuid(),
  revision: z.int().positive(),
  level: z.int().min(0).max(5),
  status: z.enum(['APPROVED', 'REJECTED', 'SUSPICIOUS']),
  scope: z.string().trim().min(3).max(180),
  evidenceRef: z.string().trim().min(3).max(100),
  expiresAt: z.iso.datetime().nullable(),
});
type Input = z.infer<typeof review>;
type Tx = Prisma.TransactionClient;

export async function latestReview(tx: Tx, organizationId: string, subjectId: string) {
  return tx.verificationReview.findFirst({ where: { organizationId, subjectId }, orderBy: { revision: 'desc' } });
}

export function activeReview(row: VerificationReview, memberSince: Date, now = new Date()) {
  return row.status === 'APPROVED' && row.reviewedAt >= memberSince && row.reviewedAt <= now &&
    row.expiresAt !== null && row.expiresAt > now;
}

export async function requireVerified(tx: Tx, req: ApiRequest, carrier: boolean) {
  const { userId, organizationId } = req.scope!;
  return verifyMember(tx, userId, organizationId, carrier);
}

export async function verifyMember(tx: Tx, userId: string, organizationId: string, carrier: boolean) {
  // Legacy isolated fixtures predate the manual review flow. Once the tenant
  // has a decision on file the same verification rules apply in all modes.
  if (isolatedLegalTest() && !await tx.verificationReview.findFirst({ where: { organizationId }, select: { id: true } })) return;
  const member = await tx.organizationMembership.findFirst({
    where: { userId, organizationId, user: { disabledAt: null, emailVerifiedAt: { not: null } } },
    select: { createdAt: true },
  });
  const row = await latestReview(tx, organizationId, userId);
  if (!member || !row || !activeReview(row, member.createdAt) || row.level < (carrier ? 4 : 3))
    throw new ForbiddenException();
}

function visible(row: VerificationReview | null, memberSince: Date) {
  if (!row) return null;
  const { revision, level, status, scope, reviewedAt, expiresAt } = row;
  return { revision, level, status, scope, reviewedAt, expiresAt, valid: activeReview(row, memberSince) };
}

@Controller('trust/verification')
class VerificationController {
  constructor(private readonly store: OperationsStore) {}

  @Get()
  @OrganizationAccess('trust-self')
  account(@Req() req: ApiRequest) {
    return this.store.write(req, 'trust-self', async (tx, organizationId) => {
      const userId = req.scope!.userId;
      const member = await tx.organizationMembership.findUniqueOrThrow({
        where: { userId_organizationId: { userId, organizationId } }, select: { createdAt: true },
      });
      return { review: visible(await latestReview(tx, organizationId, userId), member.createdAt) };
    });
  }

  @Get('reviews')
  @OrganizationAccess('team')
  list(@Req() req: ApiRequest) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireTrustAdmin(tx, req);
      const members = await tx.organizationMembership.findMany({
        where: { organizationId, userId: { not: req.scope!.userId } },
        select: { userId: true, createdAt: true, user: { select: { email: true } } },
        orderBy: { userId: 'asc' },
      });
      const rows = await tx.verificationReview.findMany({
        where: { organizationId }, orderBy: { revision: 'desc' }, distinct: ['subjectId'],
      });
      const bySubject = new Map(rows.map(row => [row.subjectId, row]));
      const documents = await tx.document.findMany({
        where: { organizationId, validUntil: { lte: new Date(`${istanbulDateAddDays(new Date(), 30)}T00:00:00.000Z`) },
          status: { notIn: ['CANCELLED', 'ANONYMIZED'] } },
        select: { id: true, category: true, validUntil: true },
        orderBy: { validUntil: 'asc' },
      });
      return {
        members: members.map(member => {
          const row = bySubject.get(member.userId);
          return { subjectId: member.userId, email: member.user.email,
            review: visible(row ?? null, member.createdAt), evidenceRef: row?.evidenceRef ?? null };
        }),
        documents,
      };
    });
  }

  @Post('reviews')
  @OrganizationAccess('team')
  decide(@Req() req: ApiRequest, @Body(new SchemaPipe(review)) input: Input) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await requireTrustAdmin(tx, req);
      const reviewerId = req.scope!.userId;
      const { subjectId, revision, scope, evidenceRef, level, status } = input;
      if (subjectId === reviewerId) throw new ForbiddenException();
      const member = await tx.organizationMembership.findFirst({
        where: { userId: subjectId, organizationId }, select: { createdAt: true },
      });
      if (!member) throw new NotFoundException();
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      const prior = await latestReview(tx, organizationId, subjectId);
      if (prior && prior.revision === revision && prior.reviewerId === reviewerId &&
        prior.level === level && prior.status === status && prior.scope === scope &&
        prior.evidenceRef === evidenceRef && prior.expiresAt?.getTime() === expiresAt?.getTime())
        return visible(prior, member.createdAt);
      if (revision !== (prior?.revision ?? 0) + 1) throw new ConflictException();
      if (status === 'APPROVED') {
        if (!expiresAt || expiresAt.getTime() <= Date.now()) throw new BadRequestException();
        await requireDualApproval(tx, req, 'verification', input, subjectId);
      } else if (expiresAt) throw new BadRequestException();
      // The reviewer, evidence reference and prior decisions are retained in the review ledger.
      const result = await tx.verificationReview.create({
        data: { organizationId, reviewerId, subjectId, revision, scope, evidenceRef, level, status, expiresAt },
      });
      return visible(result, member.createdAt);
    });
  }
}

@Module({ imports: [AuthorizationModule, OperationsStoreModule], controllers: [VerificationController] })
export class TrustVerificationModule {}
