import { Body, ForbiddenException, CanActivate, Controller, ExecutionContext, Get, HttpCode, Inject, Injectable, Module, OnModuleInit, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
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
import { consumeFactor } from './mfa';

export const sessionCookie = 'freightos_session';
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

  async login(input: Login, request: ApiRequest) {
    const user = await this.users.credentials(input.email);
    const verified = await argon2.verify(user?.passwordHash ?? this.dummyHash, input.password);
    if (!verified || !user || user.disabledAt || (this.config.nodeEnv === 'production' && user.email.endsWith('.test'))) {
      await this.audit.record(request, 'LOGIN_FAILED', { actorId: user?.id });
      throw new UnauthorizedException();
    }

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
    const idleCutoff = new Date(now.getTime() - 30 * 60_000);
    const session = await this.db.session.findUnique({
      where: { tokenHash: digest(token), revokedAt: null, updatedAt: { gt: idleCutoff }, expiresAt: { gt: now }, user: { disabledAt: null } },
      select: { id: true, userId: true, updatedAt: true, expiresAt: true, user: { select: { email: true } } },
    });
    if (this.config.nodeEnv === 'production' && session?.user.email.endsWith('.test')) return;
    // Bound writes for busy clients. Background identity polling must not extend sessions.
    if (session && !request.path.endsWith('/auth/me') && now.getTime() - session.updatedAt.getTime() >= 60_000) {
      const touched = await this.db.session.updateMany({
        where: { id: session.id, tokenHash: digest(token), revokedAt: null, updatedAt: { gt: idleCutoff }, expiresAt: { gt: now } },
        data: { updatedAt: now },
      });
      if (!touched.count) return;
    }
    if (session) return { id: session.id, userId: session.userId, expiresAt: session.expiresAt, email: session.user.email };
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
