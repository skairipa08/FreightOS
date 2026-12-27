import { observe } from './security-monitor';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject, Module,
  Post,
  Req,
  Res,
  ConflictException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { sessionCookie, sessionToken } from './auth';
import { CONFIG, ConfigModule, type Config } from './config';
import { verify } from 'argon2';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { base32, seal, consumeFactor } from './mfa';
import { tokenDigest } from './account-tokens';
import { AuthorizationModule, FactorAccess, OrganizationAccess } from './authorization';
import { Database } from './database';
import { SchemaPipe, type ApiRequest } from './http';

type Tx = Prisma.TransactionClient;
export const platformAdmin = (id: string) =>
  !!process.env.BILLING_ADMIN_USER_IDS?.split(',')
    .map((s) => s.trim())
    .includes(id);
export { totp } from './mfa';
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(obj)
        .sort()
        .filter((k) => obj[k] !== undefined)
        .map((k) => JSON.stringify(k) + ':' + canonical(obj[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value);
}

async function verifiedMember(tx: Tx, userId: string, organizationId: string) {
  return tx.organizationMembership.findFirst({
    where: { userId, organizationId, user: { disabledAt: null, emailVerifiedAt: { not: null } } },
    select: { userId: true },
  });
}

async function eligible(tx: Tx, userId: string, organizationId: string) {
  return (
    platformAdmin(userId) &&
    !!(await tx.organizationMembership.findFirst({
      where: {
        userId,
        organizationId,
        role: { in: ['OWNER', 'ADMIN'] },
        user: { disabledAt: null, emailVerifiedAt: { not: null } },
      },
      select: { userId: true },
    }))
  );
}
export async function fresh(tx: Tx, req: ApiRequest) {
  const { id, userId } = req.session!;
  const token = sessionToken(req);
  if (!token || req.scope!.userId !== userId) return false;
  const now = new Date();
  return (
    !!(await tx.session.findFirst({
      where: { id, userId, tokenHash: tokenDigest(token), revokedAt: null, expiresAt: { gt: now }, user: { disabledAt: null } },
      select: { id: true },
    })) && !!(await tx.securityElevation.findFirst({ where: { sessionId: id, expiresAt: { gt: now } } }))
  );
}
export async function requireTrustAdmin(tx: Tx, req: ApiRequest) {
  const { userId, organizationId } = req.scope!;
  if (!(await eligible(tx, userId, organizationId)) || !(await fresh(tx, req))) {
    throw new ForbiddenException({
      code: 'MFA_REQUIRED',
      message: 'Yönetici yetkisi ve güncel iki aşamalı doğrulama gerekli.',
    });
  }
}
async function audit(tx: Tx, req: ApiRequest, kind: string, reference?: string) {
  const { userId, organizationId } = req.scope!;
  observe(kind, req.requestId);
  await tx.securityEvent.create({ data: { actorId: userId, userId, organizationId, kind, reference } });
}
export async function requireDualApproval(
  tx: Tx,
  req: ApiRequest,
  kind: string,
  payload: unknown,
  excludedUserId?: string,
) {
  await requireTrustAdmin(tx, req);
  const { userId, organizationId } = req.scope!;
  const where = {
    organizationId,
    requestedBy: userId,
    state: 'APPROVED',
    kind,
    digest: tokenDigest(canonical(payload)),
    expiresAt: { gt: new Date() },
  };
  const ticket = await tx.securityApproval.findFirst({ where });
  if (
    !ticket?.approvedBy ||
    ticket.approvedBy === userId ||
    ticket.approvedBy === excludedUserId ||
    !(await eligible(tx, ticket.approvedBy, organizationId)) ||
    !(
      await tx.securityApproval.updateMany({
        where: { ...where, id: ticket.id },
        data: { state: 'CONSUMED' },
      })
    ).count
  )
    throw new ForbiddenException({
      code: 'DUAL_REQUIRED',
      message: 'Bu işlem için bağımsız yönetici onayı gerekli.',
    });
  await audit(tx, req, 'CONSUMED', ticket.id);
}
const password = z.string().min(1).max(256);
const challenge = z.object({ code: z.string().regex(/^(?:[0-9]{6}|[a-f0-9]{32})$/), password }).strict();
const proposal = z
  .object({
    kind: z.enum(['billing', 'verification', 'account-closure', 'admin-invite', 'admin-role']),
    payload: z.record(z.string(), z.json()),
  })
  .strict();
const decision = z.object({ id: z.uuid(), approve: z.boolean() }).strict();

@Controller('security')
class SecurityController {
  constructor(private db: Database,
    @Inject(CONFIG) private readonly config: Config) {}

  @Get('status')
  @FactorAccess()
  async status(@Req() req: ApiRequest) {
    const { userId, organizationId } = req.scope!;
    const admin = await eligible(this.db, userId, organizationId);
    const elevated = await fresh(this.db, req);
    const alerts = await this.db.securityEvent.findMany({
      where: { userId, OR: [{ organizationId }, { organizationId: null }] },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { kind: true, createdAt: true, id: true },
    });
    const tickets = admin && elevated
      ? await this.db.securityApproval.findMany({
          where: { organizationId, expiresAt: { gt: new Date() }, state: { in: ['PENDING', 'APPROVED'] } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        })
      : [];
    const enrolled = !!(await this.db.securityFactor.findFirst({
      where: { userId, enabled: true },
      select: { userId: true },
    }));
    return {
      admin,
      fresh: elevated,
      enrolled,
      alerts,
      tickets: tickets.map((t) => ({ ...t, mine: t.requestedBy === userId })),
    };
  }

  private async authenticate(req: ApiRequest, password: string) {
    const { userId, organizationId } = req.scope!;
    if (!(await verifiedMember(this.db, userId, organizationId))) throw new ForbiddenException();
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!(await verify(user.passwordHash, password))) throw new ForbiddenException();
    return user.passwordHash;
  }

  private async lockSession(tx: Tx, req: ApiRequest, passwordHash: string) {
    const { userId, organizationId } = req.scope!;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    const session = await tx.session.findFirst({
      where: { id: req.session!.id, userId, tokenHash: tokenDigest(sessionToken(req)!), revokedAt: null, expiresAt: { gt: new Date() },
        user: { disabledAt: null, passwordHash } },
    });
    if (!session || !(await verifiedMember(tx, userId, organizationId))) throw new ForbiddenException();
    return session;
  }

  @Post('enroll')
  @FactorAccess()
  async enroll(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(z.object({ password }).strict())) input: { password: string },
  ) {
    const passwordHash = await this.authenticate(req, input.password);
    const { userId } = req.scope!;
    const bytes = randomBytes(20);
    const secret = seal(userId, bytes);
    await this.db.$transaction(
      async (tx) => {
        await this.lockSession(tx, req, passwordHash);
        const old = await tx.securityFactor.findUnique({ where: { userId } });
        if (old?.enabled || (old && old.createdAt.getTime() > Date.now() - 600000))
          throw new ConflictException();
        await tx.securityFactor.upsert({
          where: { userId },
          create: { userId, secret, recovery: [] },
          update: { secret, createdAt: new Date() },
        });
        await audit(tx, req, 'ENROLL');
      },
      { isolationLevel: 'ReadCommitted' },
    );
    return { secret: base32(bytes) };
  }

  @Post('challenge')
  @FactorAccess()
  async challenge(@Res({ passthrough: true }) response: Response, @Req() req: ApiRequest, @Body(new SchemaPipe(challenge)) input: z.infer<typeof challenge>) {
    const passwordHash = await this.authenticate(req, input.password);
    const { userId } = req.scope!;
    const sessionId = req.session!.id;
    const result = await this.db.$transaction(
      async (tx) => {
        const session = await this.lockSession(tx, req, passwordHash);
        const f = await tx.securityFactor.findUnique({ where: { userId } });
        if (!f) throw new ForbiddenException();
        const proof = await consumeFactor(tx, f, input.code);
        if (!proof) {
          await audit(tx, req, 'MFA_FAILED');
          return null;
        }
        const { codes, recovery } = proof;
        const expiresAt = new Date(Date.now() + 600000);
        await tx.securityElevation.upsert({
          where: { sessionId },
          create: { sessionId, expiresAt },
          update: { expiresAt },
        });
        await audit(tx, req, recovery ? 'RECOVERED' : 'MFA_OK');
        const token = randomBytes(32).toString('base64url');
        const rotated = await tx.session.updateMany({
          where: { id: sessionId, tokenHash: session.tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
          data: { tokenHash: tokenDigest(token) },
        });
        if (!rotated.count) throw new ForbiddenException();
        if (recovery || !f.enabled)
          await tx.session.updateMany({
            where: { userId, id: { not: sessionId }, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        return { codes, expiresAt, token, end: session.expiresAt };
      },
      { isolationLevel: 'ReadCommitted' },
    );
    if (!result) throw new ForbiddenException();
    response.cookie(sessionCookie, result.token, {
      httpOnly: true, secure: this.config.secureCookies, sameSite: 'strict', path: '/api/v1', expires: result.end,
    });
    return { codes: result.codes, expiresAt: result.expiresAt };
  }

  @Post('propose')
  @OrganizationAccess('team')
  async propose(@Req() req: ApiRequest, @Body(new SchemaPipe(proposal)) input: z.infer<typeof proposal>) {
    const { userId, organizationId } = req.scope!;
    return this.db.$transaction(
      async (tx) => {
        await requireTrustAdmin(tx, req);
        const digest = tokenDigest(canonical(input.payload));
        const key = { kind: input.kind, organizationId, requestedBy: userId, digest };
        const active = await tx.securityApproval.findFirst({
          where: { ...key, state: { in: ['PENDING', 'APPROVED'] }, expiresAt: { gt: new Date() } },
        });
        if (active) return { id: active.id };
        const ticket = await tx.securityApproval.create({
          data: {
            ...key,
            payload: input.payload as Prisma.InputJsonObject,
            expiresAt: new Date(Date.now() + 900000),
          },
        });
        await audit(tx, req, 'PROPOSED', ticket.id);
        return { id: ticket.id };
      },
      { isolationLevel: 'Serializable' },
    );
  }
  @Post('decide')
  @OrganizationAccess('team')
  async decide(@Req() req: ApiRequest, @Body(new SchemaPipe(decision)) input: z.infer<typeof decision>) {
    const { userId, organizationId } = req.scope!;
    return this.db.$transaction(async (tx) => {
      await requireTrustAdmin(tx, req);
      const ticket = await tx.securityApproval.findFirst({
        where: { id: input.id, organizationId, state: 'PENDING', expiresAt: { gt: new Date() } },
      });
      if (!ticket) throw new ForbiddenException();
      const target = ticket.payload as Prisma.JsonObject;
      if (
        target.userId === userId ||
        target.subjectId === userId ||
        (ticket.kind === 'admin-invite' &&
          typeof target.email === 'string' &&
          (await tx.user.findFirst({
            where: { id: userId, email: target.email },
            select: { id: true },
          }))) ||
        (ticket.kind === 'account-closure' &&
          typeof target.requestId === 'string' &&
          (await tx.trustRequest.findFirst({
            where: { id: target.requestId, userId, organizationId },
            select: { id: true },
          })))
      )
        throw new ForbiddenException();
      const action = input.approve ? 'APPROVED' : 'REJECTED';
      const changed = await tx.securityApproval.updateMany({
        where: {
          id: input.id,
          organizationId,
          requestedBy: { not: userId },
          state: 'PENDING',
          expiresAt: { gt: new Date() },
        },
        data: { approvedBy: userId, state: action },
      });
      if (!changed.count) throw new ForbiddenException();
      await audit(tx, req, action, input.id);
      return { id: input.id };
    });
  }
}
@Module({ imports: [ConfigModule, AuthorizationModule], controllers: [SecurityController] })
export class TrustSecurityModule {}
