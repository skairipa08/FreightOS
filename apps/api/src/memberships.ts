import { Injectable, Module } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Database, DatabaseModule } from './database';

@Injectable()
export class Memberships {
  constructor(private readonly db: Database) {}

  async role(userId: string, organizationId: string, database: Pick<Prisma.TransactionClient, 'organizationMembership'> = this.db) {
    const membership = await database.organizationMembership.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
      select: { role: true },
    });
    return membership?.role;
  }
}

@Module({ imports: [DatabaseModule], providers: [Memberships], exports: [Memberships] })
export class MembershipsModule {}
