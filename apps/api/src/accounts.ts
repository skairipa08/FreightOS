import { ForbiddenException, BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable, Module, Patch, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  accountProfileInput, accountProfileSchema, acknowledgementSchema, changePasswordSchema, mailRequestSchema,
  registrationSchema, resetPasswordSchema, revokeOthersSchema, sessionsSchema, tokenSchema,
  type AccountProfileInput, type ChangePassword, type MailRequest, type Registration, type ResetPassword, type TokenInput,
} from '@freightos/contracts';
import type { z } from 'zod';
import { Prisma, type UserTokenKind } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { CONFIG, ConfigModule, type Config } from './config';
import { consumeFactor } from './mfa';
import { screenPassword } from './password-policy';
import { verify } from 'argon2';
import { createToken, tokenDigest } from './account-tokens';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthModule, SessionGuard, hashPassword, sensitiveRoles, sessionCookie, sessionToken } from './auth';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';
import { LocalMail, LocalMailModule } from './local-mail';
import { Contract } from './openapi';

const acknowledged = { status: 'accepted' } as const;
const profileFields = { id: true, firstName: true, lastName: true, email: true, emailVerifiedAt: true, locale: true } as const;
function serializeProfile(record: Prisma.UserGetPayload<{ select: typeof profileFields }>) {
  const { emailVerifiedAt, ...values } = record;
  return { ...values, emailVerified: Boolean(emailVerifiedAt) };
}

function proofRequired() {
  return new ForbiddenException({ code: 'MFA_REQUIRED', message: 'Güncel iki aşamalı doğrulama gerekli.' });
}

// Call under the user lock. A direct code is consumed only for this mutation.
// Return false instead of throwing on invalid codes so the failure counter commits.
async function accountProof(tx: Prisma.TransactionClient, request: ApiRequest, config: Config, code?: string) {
  const { id, userId } = request.session!;
  const factor = await tx.securityFactor.findUnique({ where: { userId } });
  if (!factor?.enabled) {
    if (config.nodeEnv === 'production' && await tx.organizationMembership.findFirst({
      where: { userId: request.session!.userId, role: { in: sensitiveRoles } },
    })) throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'İki aşamalı doğrulama gerekli.' });
    return true;
  }
  const session = await tx.session.findFirst({
    where: { id, userId, tokenHash: tokenDigest(sessionToken(request)!), revokedAt: null,
      expiresAt: { gt: new Date() }, user: { disabledAt: null } },
  });
  if (!session) throw new UnauthorizedException();
  if (code) {
    if (!await consumeFactor(tx, factor, code)) return false;
    await tx.securityElevation.deleteMany({ where: { sessionId: id } });
    return true;
  }
  const proof = await tx.securityElevation.deleteMany({ where: { sessionId: id, expiresAt: { gt: new Date() } } });
  return proof.count === 1;
}

@Injectable()
class Accounts {
  constructor(private readonly db: Database, private readonly audit: AuditLogs, private readonly mail: LocalMail,
    @Inject(CONFIG) private readonly config: Config) {}

  async register(input: Registration, request: ApiRequest) {
    screenPassword(input.password, input.email, input.firstName, input.lastName);
    await this.mail.ready();
    const passwordHash = await hashPassword(input.password);
    const { token, ...record } = createToken(24 * 60);
    try {
      await this.db.$transaction(async tx => {
        const user = await tx.user.create({
          data: { firstName: input.firstName, lastName: input.lastName, email: input.email, locale: input.locale, passwordHash },
          select: { id: true },
        });
        await tx.userActionToken.create({ data: { userId: user.id, kind: 'VERIFY_EMAIL', ...record } });
        await this.audit.record(request, 'ACCOUNT_REGISTERED', { actorId: user.id }, tx);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return acknowledged;
      throw error;
    }
    await this.mail.send('verify', input.email, input.locale, token);
    return acknowledged;
  }

  async requestToken(input: MailRequest, kind: UserTokenKind) {
    await this.mail.ready();
    const user = await this.db.user.findUnique({
      where: { email: input.email },
      select: { id: true, disabledAt: true, emailVerifiedAt: true },
    });
    if (!user || user.disabledAt || Boolean(user.emailVerifiedAt) !== (kind === 'RESET_PASSWORD')) return acknowledged;
    const { token, tokenHash, expiresAt } = createToken(kind === 'VERIFY_EMAIL' ? 1440 : 30);
    const now = new Date();
    const cutoff = new Date(now.getTime() - 60_000);
    const issued = await this.db.$executeRaw`
      INSERT INTO "UserActionToken" ("userId", "kind", "tokenHash", "expiresAt", "updatedAt")
      VALUES (${user.id}::uuid, ${kind}::"UserTokenKind", ${tokenHash}, ${expiresAt}, ${now})
      ON CONFLICT ("userId", "kind") DO UPDATE SET "tokenHash" = EXCLUDED."tokenHash",
        "expiresAt" = EXCLUDED."expiresAt", "consumedAt" = NULL, "updatedAt" = EXCLUDED."updatedAt"
      WHERE "UserActionToken"."updatedAt" <= ${cutoff}
    `;
    if (issued) await this.mail.send(kind === 'VERIFY_EMAIL' ? 'verify' : 'reset', input.email, input.locale, token);
    return acknowledged;
  }

  private async consume(tx: Prisma.TransactionClient, token: string, kind: UserTokenKind) {
    const where = { tokenHash: tokenDigest(token), kind, consumedAt: null, expiresAt: { gt: new Date() }, user: { disabledAt: null } };
    const [record] = await tx.userActionToken.updateManyAndReturn({
      where, data: { consumedAt: new Date() }, select: { userId: true },
    });
    if (!record) throw new BadRequestException({ fields: ['token'] });
    return record.userId;
  }

  async confirmEmail(input: TokenInput, request: ApiRequest) {
    await this.db.$transaction(async tx => {
      const userId = await this.consume(tx, input.token, 'VERIFY_EMAIL');
      await tx.user.update({ where: { id: userId, disabledAt: null }, data: { emailVerifiedAt: new Date() } });
      await this.audit.record(request, 'EMAIL_VERIFIED', { actorId: userId }, tx);
    });
    return acknowledged;
  }

  async resetPassword(input: ResetPassword, request: ApiRequest) {
    const tokenHash = tokenDigest(input.token);
    const valid = await this.db.userActionToken.findUnique({
      where: { tokenHash, kind: 'RESET_PASSWORD', consumedAt: null, expiresAt: { gt: new Date() } },
      select: { userId: true, user: { select: { email: true, firstName: true, lastName: true } } },
    });
    if (!valid) throw new BadRequestException({ fields: ['token'] });
    screenPassword(input.password, valid.user.email, valid.user.firstName, valid.user.lastName);
    const passwordHash = await hashPassword(input.password);
    const completed = await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "userId" FROM "UserActionToken" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${valid.userId}::uuid FOR UPDATE`;
      const factor = await tx.securityFactor.findUnique({ where: { userId: valid.userId } });
      if (factor?.enabled && (!input.code || !await consumeFactor(tx, factor, input.code))) return false;
      const userId = await this.consume(tx, input.token, 'RESET_PASSWORD');
      await tx.user.update({ where: { id: userId, disabledAt: null }, data: { passwordHash } });
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.record(request, 'PASSWORD_RESET', { actorId: userId }, tx);
      await this.audit.record(request, 'SESSION_REVOKED', { actorId: userId }, tx);
      return true;
    });
    if (!completed) throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'İki aşamalı doğrulama gerekli.' });
    return acknowledged;
  }

  async changePassword(input: ChangePassword, request: ApiRequest, response: Response) {
    const userId = request.session!.userId;
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true, email: true, firstName: true, lastName: true } });
    if (!await verify(user.passwordHash, input.currentPassword)) {
      await this.audit.denied(request);
      throw new UnauthorizedException();
    }
    screenPassword(input.password, user.email, user.firstName, user.lastName);
    const passwordHash = await hashPassword(input.password);
    const token = randomBytes(32).toString('base64url');
    const completed = await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "userId" FROM "UserActionToken" WHERE "userId" = ${userId}::uuid AND kind = 'RESET_PASSWORD' FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      if (!await accountProof(tx, request, this.config, input.code)) return false;
      await tx.userActionToken.deleteMany({ where: { userId, kind: 'RESET_PASSWORD' } });
      const changed = await tx.user.updateMany({ where: { id: userId, passwordHash: user.passwordHash, disabledAt: null }, data: { passwordHash } });
      if (!changed.count) throw new UnauthorizedException();
      const rotated = await tx.session.updateMany({
        where: { id: request.session!.id, userId, revokedAt: null, tokenHash: tokenDigest(sessionToken(request)!),
          expiresAt: { gt: new Date() },
          },
        data: { tokenHash: tokenDigest(token) },
      });
      if (!rotated.count) throw new UnauthorizedException();
      await tx.securityElevation.deleteMany({ where: { sessionId: request.session!.id } });
      await tx.session.updateMany({
        where: { userId, revokedAt: null, id: { not: request.session!.id } }, data: { revokedAt: new Date() },
      });
      await this.audit.record(request, 'PASSWORD_CHANGED', {}, tx);
      await this.audit.record(request, 'SESSION_REVOKED', {}, tx);
      return true;
    });
    if (!completed) throw proofRequired();
    response.cookie(sessionCookie, token, {
      httpOnly: true, secure: this.config.secureCookies, sameSite: 'strict', path: '/api/v1',
      expires: request.session!.expiresAt,
    });
    return acknowledged;
  }

  async profile(request: ApiRequest, input?: AccountProfileInput) {
    const where = { id: request.session!.userId };
    const record = input
      ? await this.db.user.update({ where, data: input, select: profileFields })
      : await this.db.user.findUniqueOrThrow({ where, select: profileFields });
    return serializeProfile(record);
  }

  async sessions(request: ApiRequest) {
    const sessions = await this.db.session.findMany({
      where: { userId: request.session!.userId, expiresAt: { gt: new Date() }, revokedAt: null },
      select: { id: true, createdAt: true, expiresAt: true }, orderBy: { createdAt: 'desc' }, take: 100,
    });
    return sessions.map(s => ({
      id: s.id, createdAt: s.createdAt.toISOString(), expiresAt: s.expiresAt.toISOString(), current: s.id === request.session!.id,
    }));
  }

  async revokeOthers(request: ApiRequest, input: z.infer<typeof revokeOthersSchema>) {
    const userId = request.session!.userId;
    const proof = 'code' in input ? input : undefined;
    const user = proof && await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
    if (proof && user && !await verify(user.passwordHash, proof.currentPassword)) throw new UnauthorizedException();
    const completed = await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      if (user && !await tx.user.findFirst({ where: { id: userId, passwordHash: user.passwordHash, disabledAt: null } }))
        throw new UnauthorizedException();
      if (!await accountProof(tx, request, this.config, proof?.code)) return false;
      await tx.session.updateMany({
        where: { userId: request.session!.userId, revokedAt: null, id: { not: request.session!.id } },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(request, 'SESSION_REVOKED', {}, tx);
      return true;
    });
    if (!completed) throw proofRequired();
    return acknowledged;
  }
}

@ApiTags('Hesap')
@Controller('account')
class AccountController {
  constructor(private readonly accounts: Accounts) {}

  @Post('register')
  @HttpCode(202)
  @Contract({ status: 202, result: acknowledgementSchema, body: registrationSchema, errors: [503] })
  register(@Body(new SchemaPipe(registrationSchema)) input: Registration, @Req() request: ApiRequest) {
    return this.accounts.register(input, request);
  }

  @Post('verify/request')
  @HttpCode(202)
  @Contract({ status: 202, result: acknowledgementSchema, body: mailRequestSchema, errors: [503] })
  requestVerification(@Body(new SchemaPipe(mailRequestSchema)) input: MailRequest) {
    return this.accounts.requestToken(input, 'VERIFY_EMAIL');
  }

  @Post('verify')
  @HttpCode(200)
  @Contract({ result: acknowledgementSchema, body: tokenSchema })
  verify(@Body(new SchemaPipe(tokenSchema)) input: TokenInput, @Req() request: ApiRequest) {
    return this.accounts.confirmEmail(input, request);
  }

  @Post('password/forgot')
  @HttpCode(202)
  @Contract({ status: 202, result: acknowledgementSchema, body: mailRequestSchema, errors: [503] })
  forgot(@Body(new SchemaPipe(mailRequestSchema)) input: MailRequest) {
    return this.accounts.requestToken(input, 'RESET_PASSWORD');
  }

  @Post('password/reset')
  @HttpCode(200)
  @Contract({ result: acknowledgementSchema, body: resetPasswordSchema })
  reset(@Body(new SchemaPipe(resetPasswordSchema)) input: ResetPassword, @Req() request: ApiRequest) {
    return this.accounts.resetPassword(input, request);
  }

  @Post('password/change')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @Contract({ result: acknowledgementSchema, body: changePasswordSchema, auth: true })
  change(@Body(new SchemaPipe(changePasswordSchema)) input: ChangePassword, @Req() request: ApiRequest, @Res({ passthrough: true }) response: Response) {
    return this.accounts.changePassword(input, request, response);
  }

  @Get()
  @UseGuards(SessionGuard)
  @Contract({ result: accountProfileSchema, auth: true })
  profile(@Req() request: ApiRequest) { return this.accounts.profile(request); }

  @Patch()
  @UseGuards(SessionGuard)
  @Contract({ result: accountProfileSchema, body: accountProfileInput, auth: true })
  update(@Body(new SchemaPipe(accountProfileInput)) input: AccountProfileInput, @Req() request: ApiRequest) {
    return this.accounts.profile(request, input);
  }

  @Get('sessions')
  @UseGuards(SessionGuard)
  @Contract({ result: sessionsSchema, auth: true })
  sessions(@Req() request: ApiRequest) { return this.accounts.sessions(request); }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @Contract({ result: acknowledgementSchema, auth: true, body: revokeOthersSchema })
  revoke(@Req() request: ApiRequest, @Body(new SchemaPipe(revokeOthersSchema)) input: z.infer<typeof revokeOthersSchema>) {
    return this.accounts.revokeOthers(request, input);
  }
}

@Module({
  imports: [ConfigModule, AuthModule, AuditLogsModule, DatabaseModule, LocalMailModule],
  controllers: [AccountController], providers: [Accounts],
})
export class AccountsModule {}
