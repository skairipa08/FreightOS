import { Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { CONFIG, ConfigModule, type Config } from './config';

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(CONFIG) config: Config) {
    super({ datasourceUrl: config.databaseUrl });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Module({ imports: [ConfigModule], providers: [Database], exports: [Database] })
export class DatabaseModule {}
