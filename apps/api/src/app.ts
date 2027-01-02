import { CommandModule } from './command';
import { AdminFoundationModule } from './admin-foundation';
import { AdminManagementModule } from './admin-management';
import { AdminGeospatialModule } from './admin-geospatial';
import { AdminFounderAnalyticsModule } from './admin-founder-analytics';
import 'reflect-metadata';
import { allowAttempt, clientBucket } from './identity-limit';
import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { ApiTags, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { emailSchema, healthSchema, readySchema } from '@freightos/contracts';
import { randomUUID } from 'node:crypto';
import { json, raw, type Request, type Response, type NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthModule, sessionCookie } from './auth';
import { CONFIG, ConfigModule, type Config } from './config';
import { Database, DatabaseModule } from './database';
import { DocumentsModule } from './documents-controller';
import { FreightListingsModule } from './freight-listings';
import { ErrorFilter, logger, sendError, validInputShape, validQuery, type ApiRequest } from './http';
import { Contract } from './openapi';
import { OrganizationsModule } from './organizations';
import { AccountsModule } from './accounts';
import { OrganizationManagementModule } from './organization-management';

import { FinanceModule } from './finance';
import { CatalogModule } from './catalog';
import { MarketplaceModule } from './marketplace';
import { DriverMarketplaceModule } from './driver-marketplace';
import { MatchingModule } from './matching';
import { RecurringModule } from './recurring';
import { OpsAssistantModule } from './ops-assistant';
import { RoutingModule } from './routing';
import { TrustRequestsModule } from './trust-requests';
import { TrustVerificationModule } from './trust-verification';
import { TrustPoliciesModule } from './trust-policies';
import { TrustSecurityModule } from './trust-security';
import { BillingModule } from './billing';
import { PilotModule } from './pilot';
import { TripsModule } from './trips';
import { DriversModule } from './drivers';
import { VehiclesModule } from './vehicles';
import { DriverPortalModule } from './driver-portal';
import { DataPortabilityModule } from './data-portability';
import { ReceivablesModule } from './receivables';
import { LiveDataModule } from './live-data/controller';
import { ReIntelligenceModule } from './re-intelligence';

export const prefix = 'api/v1';

@ApiTags('Sistem')
@Controller()
class HealthController {
  constructor(private readonly db: Database) {}

  @Get('health')
  @Contract({ result: healthSchema })
  health() { return { status: 'ok' }; }

  @Get('ready')
  @Contract({ result: readySchema, errors: [503] })
  async ready() {
    try {
      await this.db.checkReadiness();
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}

@Module({ imports: [DatabaseModule], controllers: [HealthController] })
class HealthModule {}

@Module({ imports: [ConfigModule, HealthModule, AuthModule, AccountsModule, OrganizationsModule,
  OrganizationManagementModule, FreightListingsModule, VehiclesModule, DriversModule, TripsModule, FinanceModule, AuditLogsModule, CatalogModule,
  MarketplaceModule, DriverMarketplaceModule, MatchingModule, OpsAssistantModule, RecurringModule, RoutingModule, DocumentsModule, PilotModule, BillingModule, TrustRequestsModule, TrustPoliciesModule, TrustVerificationModule, TrustSecurityModule, CommandModule, AdminFoundationModule, AdminManagementModule, AdminGeospatialModule, AdminFounderAnalyticsModule, DriverPortalModule, DataPortabilityModule, ReceivablesModule, LiveDataModule, ReIntelligenceModule] })
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    abortOnError: false,
    logger: false,
  });
  const config = app.get<Config>(CONFIG);
  const audit = app.get(AuditLogs);
  const browserOrigins = new Set(config.origins);
  const mutationOrigins = new Set(browserOrigins);
  if (config.swagger) {
    mutationOrigins.add('http://localhost:' + config.port);
    mutationOrigins.add('http://127.0.0.1:' + config.port);
    mutationOrigins.add('http://[::1]:' + config.port);
  }
  app.setGlobalPrefix(prefix);
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((request: ApiRequest, response: Response, next: NextFunction) => {
    request.requestId = randomUUID();
    response.setHeader('X-Request-Id', request.requestId);
    response.setHeader('Cache-Control', 'no-store');
    response.on('finish', () => logger.info({
      requestId: request.requestId, method: request.method, status: response.statusCode,
    }, 'HTTP isteği'));
    next();
  });
  app.use(helmet(config.secureCookies ? undefined : { strictTransportSecurity: false, contentSecurityPolicy: {
    directives: { upgradeInsecureRequests: null },
  } }));
  app.enableCors({ origin: [...browserOrigins], credentials: true, methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Organization-Id'], exposedHeaders: ['X-Request-Id'] });
  const keyGenerator = (request: Request) => clientBucket(
    request.socket.remoteAddress ?? '', request.get('x-freightos-client-ip'), config.trustedIngress,
  );
  const sharedE2eOrigin = process.env.NODE_ENV === 'test' && process.env.FREIGHTOS_E2E_SHARED_ORIGIN === 'true';
  app.use('/' + prefix, rateLimit({
    // Playwright's separate browser sessions share a single loopback proxy address.
    windowMs: 60_000, limit: sharedE2eOrigin ? 1200 : 300,
    standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator, validate: { xForwardedForHeader: false },
    handler: (request, response) => sendError(response, (request as ApiRequest).requestId, 429),
  }));
  app.use('/' + prefix, async (request: ApiRequest, response: Response, next: NextFunction) => {
    if (!validQuery(request.originalUrl)) return sendError(response, request.requestId, 400);
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next();
    const origin = request.get('origin');
    if (!origin || !mutationOrigins.has(origin)) {
      await audit.denied(request);
      sendError(response, request.requestId, 403);
      return;
    }
    next();
  });
  app.use('/' + prefix + '/tracking', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  }, rateLimit({
    windowMs: 60_000, limit: sharedE2eOrigin ? 300 : 40,
    standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator, validate: { xForwardedForHeader: false },
    handler: (request, response) => sendError(response, (request as ApiRequest).requestId, 429),
  }));
  app.use(['/' + prefix + '/auth/login', '/' + prefix + '/auth/factor'], rateLimit({
    windowMs: 15 * 60_000, limit: sharedE2eOrigin ? 100 : 10, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator, validate: { xForwardedForHeader: false },
    skip: request => request.method !== 'POST',
    handler: async (request, response) => {
      const apiRequest = request as ApiRequest;
      try {
        await audit.record(apiRequest, 'LOGIN_FAILED');
      } catch {
        logger.error({ requestId: apiRequest.requestId }, 'Giriş sınırı kaydı yazılamadı');
      }
      sendError(response, apiRequest.requestId, 429);
    },
  }));
  app.use(['/' + prefix + '/account', '/' + prefix + '/security', '/' + prefix + '/driver-portal/exchange'], rateLimit({
    windowMs: 15 * 60_000, limit: sharedE2eOrigin ? 120 : 30, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator, validate: { xForwardedForHeader: false },
    skip: request => request.method !== 'POST',
    handler: (request, response) => sendError(response, (request as ApiRequest).requestId, 429),
  }));
  const base64JsonPathRe = /^\/(?:api\/v1\/)?(?:driver-portal\/documents|data-portability\/imports\/preview)$/i;
  const uploadPathRe = /^\/documents\/[0-9a-f-]+\/versions\/[0-9a-f-]+\/upload$/i;
  const fullUploadPathRe = /^\/api\/v1\/documents\/[0-9a-f-]+\/versions\/[0-9a-f-]+\/upload$/i;
  const uploadMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'application/octet-stream'];
  const uploadRawParser = raw({ type: uploadMimeTypes, limit: '10mb', inflate: false });
  const largeJsonParser = json({ limit: '12mb', inflate: false, strict: true });
  const jsonParser = json({ limit: '16kb', inflate: false, strict: true });

  app.use('/' + prefix, (request: ApiRequest, response: Response, next: NextFunction) => {
    if (request.method === 'POST' && uploadPathRe.test(request.path)) {
      if (!request.is(uploadMimeTypes)) {
        sendError(response, request.requestId, 415);
        return;
      }
      next();
      return;
    }
    const bodyless = ['/auth/logout', '/account/sessions/revoke-others'].includes(request.path)
      || /^\/organization-management\/(?:invitations\/[a-z0-9-]+\/(?:resend|revoke)|team\/[a-z0-9-]+\/remove)$/i.test(request.path)
      || /^\/documents\/[0-9a-f-]+\/(?:download-token|shares\/[0-9a-f-]+\/revoke)$/i.test(request.path)
      || /^\/tracking\/[0-9a-f-]+\/revoke$/i.test(request.path)
      || /^\/wait-disputes\/[0-9a-f-]+\/post-fee$/i.test(request.path)
      || /^\/driver-portal\/links\/[0-9a-f-]+\/revoke$/i.test(request.path)
      || /^\/data-portability\/(?:imports\/[0-9a-f-]+\/commit|exports\/[0-9a-f-]+\/retry)$/i.test(request.path)
      || request.path === '/receivables/compliance-alerts/generate';
    if ((request.method === 'PATCH' || (request.method === 'POST' && !bodyless))
      && !request.is('application/json')) {
      sendError(response, request.requestId, 415);
      return;
    }
    next();
  });
  app.use('/' + prefix, (request: Request, response: Response, next: NextFunction) => {
    if (request.method === 'POST' && uploadPathRe.test(request.path)) {
      uploadRawParser(request, response, next);
      return;
    }
    next();
  });
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (request.method === 'POST' && fullUploadPathRe.test(request.path)) {
      next();
      return;
    }
    if (request.method === 'POST' && base64JsonPathRe.test(request.path)) {
      largeJsonParser(request, response, next);
      return;
    }
    jsonParser(request, response, next);
  });
  const db = app.get(Database);
  app.use('/' + prefix, async (request: ApiRequest, response: Response, next: NextFunction) => {
    if (!Buffer.isBuffer(request.body) && !validInputShape(request.body)) {
      return sendError(response, request.requestId, 400);
    }
    if (config.nodeEnv !== 'production' || request.method !== 'POST' || !/^\/(auth\/(login|factor)|security|account|driver-portal\/exchange)(\/|$)/i.test(request.path)) return next();
    const login = /^\/auth\/(login|factor)(\/|$)/i.test(request.path);
    const peer = keyGenerator(request);
    const email = emailSchema.safeParse(request.body?.email).data;
    try {
      if (!await allowAttempt(db, (login ? 'login:' : 'identity:') + peer, login ? 10 : 30)
        || (email && !await allowAttempt(db, (login ? 'credential:' : 'account:') + email, 10))) {
        return sendError(response, request.requestId, 429);
      }
    } catch {
      return sendError(response, request.requestId, 503);
    }
    next();
  });
  app.use((error: { status?: number }, request: Request, response: Response, _next: NextFunction) => {
    void _next;
    const status = [400, 413, 415].includes(error.status ?? 0) ? error.status! : 500;
    if (status === 413) response.setHeader('Connection', 'close');
    sendError(response, (request as ApiRequest).requestId, status);
  });
  app.useGlobalFilters(new ErrorFilter());

  if (config.swagger) {
    const options = new DocumentBuilder()
      .setTitle('ZARVEKT Özel Operasyon API')
      .setVersion('1.0.0')
      .setDescription('Geliştirme hesabıyla giriş yaptıktan sonra korumalı uç noktaları bu sekmede kullanabilirsiniz.')
      .addCookieAuth(sessionCookie, { type: 'apiKey' }, 'session')
      .build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, options), {
      swaggerOptions: { persistAuthorization: false },
    });
  }
  return app;
}
