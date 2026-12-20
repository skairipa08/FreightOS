import { Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { CONFIG, ConfigModule, type Config } from './config';

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(CONFIG) config: Config) {
    super({ datasourceUrl: config.databaseUrl });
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
