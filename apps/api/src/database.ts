import { Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { CONFIG, ConfigModule, type Config } from './config';

const ALLOWED_APP_ENVS = new Set(['test', 'production', 'development', 'staging', 'ci', 'synthetic']);

/**
 * F08: Pool-safe, server-controlled propagation of freightos.app_env into every
 * PostgreSQL connection created by Prisma (never reads request data or caller metadata).
 */
export function withAppEnvOption(rawUrl: string, rawEnv?: string): string {
  const candidate = (rawEnv ?? process.env.NODE_ENV ?? 'development').toLowerCase();
  const safeEnv = ALLOWED_APP_ENVS.has(candidate) ? candidate : 'development';
  const parsed = new URL(rawUrl);
  const existing = parsed.searchParams.get('options') ?? '';
  const appEnvOpt = `-c freightos.app_env=${safeEnv}`;
  if (!existing.includes('freightos.app_env=')) {
    parsed.searchParams.set('options', existing ? `${existing} ${appEnvOpt}` : appEnvOpt);
  }
  return parsed.toString();
}

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(CONFIG) config: Config) {
    super({ datasourceUrl: withAppEnvOption(config.databaseUrl, config.nodeEnv) });
  }

  async checkReadiness() {
    // A connected but unmigrated pilot cannot serve requests.
    await this.billingCatalog.findFirstOrThrow({ select: { version: true } });
    await this.$queryRaw`SELECT "revision" FROM "TrustRequest" LIMIT 0`;
    // Require the driver column even on a fresh database with no accounts.
    await this.$queryRaw`SELECT "driverId" FROM "OrganizationMembership" LIMIT 0`;
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Module({ imports: [ConfigModule], providers: [Database], exports: [Database] })
export class DatabaseModule {}
