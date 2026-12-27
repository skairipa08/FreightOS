import { observe } from './security-monitor';
import { Body, ForbiddenException, CanActivate, Controller, ExecutionContext, Get, HttpCode, Inject, Injectable, Module, OnModuleInit, Post, Req, Res, SetMetadata, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { identitySchema, loginSchema, type Identity, type Login } from '@freightos/contracts';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import type { CookieOptions, Response } from 'express';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { CONFIG, ConfigModule, type Config } from './config';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { Users, UsersModule } from './users';
import { tokenDigest as digest } from './account-tokens';
import { z } from 'zod';
import type { Role } from '@freightos/contracts';
import { backupCodes, base32, open, seal, trustedTime, validTotp, consumeFactor } from './mfa';

export const sensitiveRoles: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'DISPATCHER'];
const SENSITIVE_READ = Symbol('SENSITIVE_READ');
export const SensitiveRead = () => SetMetadata(SENSITIVE_READ, true);

const credentials = z.object({ email: z.email().max(254).toLowerCase(), password: z.string().min(1).max(256) }).strict();
const replacement = credentials.extend({
  code: z.string().regex(/^(?:[0-9]{6}|[a-f0-9]{32})$/),
  nextCode: z.string().regex(/^[0-9]{6}$/),
  issued: z.number().int().nonnegative(),
  ticket: z.string().length(64),
});

export const sessionCookie = 'freightos_session';
const idleMs = 30 * 60_000;
const sessionAgeMs = 8 * 60 * 60 * 1000;

export function hashPassword(password: string) {
  return argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export function sessionToken(request: ApiRequest) {
  if (request.headers.cookie?.split(';').filter(part => part.trim().startsWith('freightos_session=')).length !== 1) return;
  return request.headers.cookie?.match(/(?:^|;\s*)freightos_session=([\w-]{43})(?=;|$)/u)?.[1];
}

@Injectable()
class AuthService implements OnModuleInit {
  private dummyHash!: string;

  constructor(private readonly db: Database, private readonly users: Users, private readonly audit: AuditLogs,
    @Inject(CONFIG) private readonly config: Config) {}

  async onModuleInit() {
    this.dummyHash = await hashPassword(randomBytes(32).toString('base64url'));
  }

  private async checkPassword(input: Login, request: ApiRequest) {
    const user = await this.users.credentials(input.email);
    const verified = await argon2.verify(user?.passwordHash ?? this.dummyHash, input.password);
    if (!verified || !user || user.disabledAt || (this.config.nodeEnv === 'production' && user.email.endsWith('.test'))) {
      await this.audit.record(request, 'LOGIN_FAILED', { actorId: user?.id });
      throw new UnauthorizedException();
    }

    return user;
  }

  // No factor changes during setup. The sealed ticket is bound to this exact enrollment.
  async replace(input: z.infer<typeof credentials> | z.infer<typeof replacement>, request: ApiRequest) {
    const user = await this.checkPassword(input, request);
    const userId = user.id;
    const result = await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      const current = await tx.user.findFirst({ where: { id: userId, passwordHash: user.passwordHash, disabledAt: null } });
      const factor = await tx.securityFactor.findUnique({ where: { userId } });
      if (!current || !factor?.enabled) throw new UnauthorizedException();
      const { now, step } = await trustedTime(tx);
      const binding = (issued: number) => ['replacement', userId, digest(factor.secret), issued].join(':');
      if (!('ticket' in input)) {
        const seed = randomBytes(20);
        return { secret: base32(seed), issued: now, ticket: seal(binding(now), seed) };
      }
      if (input.issued > now || now - input.issued >= 600000) throw new UnauthorizedException();
      let seed: Buffer;
      try {
        seed = open(binding(input.issued), input.ticket);
      } catch {
        throw new UnauthorizedException();
      }
      if (!validTotp(seed, step, input.nextCode)) throw new UnauthorizedException();
      const proof = await consumeFactor(tx, factor, input.code);
      if (!proof) {
        await this.audit.record(request, 'LOGIN_FAILED', { actorId: userId }, tx);
        return null;
      }
      const codes = backupCodes();
      await tx.securityFactor.update({
        where: { userId },
        data: { secret: seal(userId, seed), createdAt: new Date(now), recovery: codes.map(digest), lastStep: step },
      });
      await tx.$executeRaw`
        DELETE FROM "SecurityElevation" AS elevation USING "Session" AS session
        WHERE elevation."sessionId" = session.id AND session."userId" = ${userId}::uuid`;
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(now) } });
      await tx.securityApproval.updateMany({
        where: { state: { in: ['PENDING', 'APPROVED'] }, OR: [{ requestedBy: userId }, { approvedBy: userId }] },
        data: { state: 'REJECTED' },
      });
      observe('FACTOR_REPLACED', request.requestId);
      await tx.securityEvent.create({ data: { userId, actorId: userId, kind: 'FACTOR_REPLACED' } });
      await this.audit.record(request, 'SESSION_REVOKED', { actorId: userId }, tx);
      return { codes };
    });
    if (!result) throw new UnauthorizedException();
    return result;
  }

  async login(input: Login, request: ApiRequest) {
    const user = await this.checkPassword(input, request);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + sessionAgeMs);
    const device = request.headers.cookie?.match(/(?:^|;\s*)freightos_device=([\w-]{43})(?=;|$)/u)?.[1]
      ?? randomBytes(32).toString('base64url');
    const reference = digest(user.id + ':' + device);
    const success = await this.db.$transaction(async tx => {
      const current = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash, disabledAt: null },
        data: { updatedAt: new Date() },
      });
      if (!current.count) throw new UnauthorizedException();
      const factor = await tx.securityFactor.findUnique({ where: { userId: user.id } });
      if (factor?.enabled) {
        const proof = input.code && await consumeFactor(tx, factor, input.code);
        if (!proof) {
          await this.audit.record(request, 'LOGIN_FAILED', { actorId: user.id }, tx);
          return false;
        }
        if (proof.recovery) {
          await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
          observe('RECOVERED', request.requestId);
          await tx.securityEvent.create({ data: { userId: user.id, actorId: user.id, kind: 'RECOVERED' } });
        }
      }
      const previous = sessionToken(request);
      if (previous) {
        await tx.session.updateMany({
          where: { tokenHash: digest(previous), revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      const known = await tx.securityEvent.findFirst({where:{userId:user.id,kind:'NEW_DEVICE',reference}});
      if (!known) await tx.securityEvent.create({data:{userId:user.id,actorId:user.id,kind:'NEW_DEVICE',reference}});
      await tx.session.create({ data: { userId: user.id, tokenHash: digest(token), expiresAt } });
      await this.audit.record(request, 'LOGIN_SUCCEEDED', { actorId: user.id }, tx);
      return true;
    });
    if (!success) throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'İki aşamalı doğrulama gerekli.' });
    return { token, device, identity: { id: user.id, email: user.email, expiresAt: expiresAt.toISOString() } };
  }

  async authenticate(request: ApiRequest) {
    const token = sessionToken(request);
    if (!token) return;
    const now = new Date();
    const idleCutoff = new Date(now.getTime() - idleMs);
    const session = await this.db.session.findUnique({
      where: { tokenHash: digest(token), revokedAt: null, updatedAt: { gt: idleCutoff }, expiresAt: { gt: now }, user: { disabledAt: null } },
      select: { id: true, userId: true, updatedAt: true, expiresAt: true, user: { select: { email: true } } },
    });
    if (this.config.nodeEnv === 'production' && session?.user.email.endsWith('.test')) return;
    if (session) return { id: session.id, userId: session.userId, expiresAt: session.expiresAt, email: session.user.email };
  }

  async activity(request: ApiRequest) {
    const now = new Date();
    const result = await this.db.session.updateMany({
      where: { id: request.session!.id, tokenHash: digest(sessionToken(request)!), revokedAt: null,
        updatedAt: { gt: new Date(now.getTime() - idleMs) }, expiresAt: { gt: now } },
      data: { updatedAt: now },
    });
    if (!result.count) throw new UnauthorizedException();
  }

  async requireReadProof(session: NonNullable<ApiRequest['session']>) {
    if (this.config.nodeEnv !== 'production') return;
    const userId = session.userId;
    if (!await this.db.organizationMembership.findFirst({ where: { userId, role: { in: sensitiveRoles } } })) return;
    if (!await this.db.securityFactor.findFirst({ where: { userId, enabled: true } }) ||
        !await this.db.securityElevation.findFirst({ where: { sessionId: session.id, expiresAt: { gt: new Date() } } })) {
      throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'Güncel iki aşamalı doğrulama gerekli.' });
    }
  }

  async logout(request: ApiRequest) {
    await this.db.$transaction(async tx => {
      const id = request.session!.id;
      const revoked = await tx.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
      if (revoked.count) await this.audit.record(request, 'SESSION_REVOKED', { resourceId: id }, tx);
    });
  }
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly audit: AuditLogs) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const session = await this.auth.authenticate(request);
    if (!session) {
      await this.audit.denied(request);
      throw new UnauthorizedException();
    }
    if (Reflect.getMetadata(SENSITIVE_READ, context.getHandler())) await this.auth.requireReadProof(session);
    request.session = session;
    return true;
  }
}

@ApiTags('Oturum')
@Controller('auth')
class AuthController {
  constructor(private readonly auth: AuthService, @Inject(CONFIG) private readonly config: Config) {}

  private cookieOptions(): CookieOptions {
    return { httpOnly: true, sameSite: 'strict', secure: this.config.secureCookies, path: '/api/v1' };
  }

  @Post('factor/setup')
  setup(@Body(new SchemaPipe(credentials)) input: z.infer<typeof credentials>, @Req() request: ApiRequest) {
    return this.auth.replace(input, request);
  }

  @Post('factor/replace')
  replace(@Body(new SchemaPipe(replacement)) input: z.infer<typeof replacement>, @Req() request: ApiRequest) {
    return this.auth.replace(input, request);
  }

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Oturum açar ve HttpOnly çerezi ayarlar' })
  @Contract({ result: identitySchema, body: loginSchema, errors: [401, 403, 413, 415] })
  async login(@Body(new SchemaPipe(loginSchema)) input: Login, @Req() request: ApiRequest,
    @Res({ passthrough: true }) response: Response): Promise<Identity> {
    const { token, device, identity } = await this.auth.login(input, request);
    response.cookie(sessionCookie, token, { ...this.cookieOptions(), maxAge: sessionAgeMs });
    response.cookie('freightos_device', device, { ...this.cookieOptions(), maxAge: 90 * 86400000 });
    return identity;
  }

  @Post('activity')
  @UseGuards(SessionGuard)
  @HttpCode(204)
  @Contract({ status: 204, auth: true, errors: [403] })
  async activity(@Req() request: ApiRequest) {
    await this.auth.activity(request);
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @Contract({ status: 204, auth: true, errors: [403] })
  async logout(@Req() request: ApiRequest, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(request);
    response.clearCookie(sessionCookie, this.cookieOptions());
  }

  @Get('me')
  @UseGuards(SessionGuard)
  @Contract({ result: identitySchema, auth: true })
  me(@Req() request: ApiRequest): Identity {
    const { userId: id, email, expiresAt } = request.session!;
    return { id, email, expiresAt: expiresAt.toISOString() };
  }
}

@Module({
  imports: [ConfigModule, DatabaseModule, UsersModule, AuditLogsModule],
  controllers: [AuthController],
  providers: [AuthService, SessionGuard],
  exports: [SessionGuard, AuthService],
})
export class AuthModule {}
