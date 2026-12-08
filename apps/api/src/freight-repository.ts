import { Injectable } from '@nestjs/common';
import type { FreightInput, FreightPatch, FreightQuery } from '@freightos/contracts';
import { Prisma } from '@prisma/client';
import { Database } from './database';

const orderBy: Record<FreightQuery['sort'], Prisma.FreightListingOrderByWithRelationInput[]> = {
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
  pickup: [{ pickupDate: 'asc' }, { id: 'asc' }],
};

function ownedBy(organizationId: string, userId: string): Prisma.FreightListingWhereInput {
  return { organizationId, organization: { memberships: { some: { userId } } } };
}

@Injectable()
export class FreightRepository {
  constructor(private readonly db: Database) {}

  list(organizationId: string, userId: string, query: FreightQuery) {
    const search = query.search?.replace(/[\\%_]/g, '\\$&');
    const match = { contains: search, mode: 'insensitive' } as const;
    const where: Prisma.FreightListingWhereInput = {
      ...ownedBy(organizationId, userId),
      status: query.status,
      originCountry: query.originCountry,
      destinationCountry: query.destinationCountry,
      OR: search ? [{ cargo: match }, { originCity: match }, { destinationCity: match }] : undefined,
    };
    return this.db.$transaction([
      this.db.freightListing.findMany({
        where, orderBy: orderBy[query.sort], skip: (query.page - 1) * query.limit, take: query.limit,
      }),
      this.db.freightListing.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
  }

  get(organizationId: string, userId: string, id: string, db: Prisma.TransactionClient = this.db) {
    return db.freightListing.findFirst({ where: { id, ...ownedBy(organizationId, userId) } });
  }

  create(db: Prisma.TransactionClient, organizationId: string, input: FreightInput) {
    return db.freightListing.create({
      data: { ...input, organizationId, pickupDate: new Date(input.pickupDate) },
    });
  }

  update(db: Prisma.TransactionClient, organizationId: string, userId: string, id: string, input: FreightPatch) {
    const { version, status, pickupDate, ...changes } = input;
    return db.freightListing.updateManyAndReturn({
      where: { id, ...ownedBy(organizationId, userId), version, status: 'ACTIVE' },
      data: {
        ...changes, status, pickupDate: pickupDate ? new Date(pickupDate) : undefined,
        archivedAt: status === 'ARCHIVED' ? new Date() : undefined,
        version: { increment: 1 },
      },
    });
  }
}
