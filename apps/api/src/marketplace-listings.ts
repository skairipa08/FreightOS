import { requireTradingPair, revisionBudget } from './marketplace-integrity';
import { enforce,requireLegal } from './billing-policy';
import { shipmentPrice } from '@freightos/cpie';
import { readTruckRoutes } from './marketplace-routes';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { marketTerms, publicMarketTerms, type MarketQuery, type MarketTerms } from '@freightos/contracts';
import { Prisma, type MarketplaceStatus } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { canonical, json } from './finance-estimates';
import type { ApiRequest } from './http';
import { availableListing, company, companyFields, marketActor, marketplaceProfile, notice } from './marketplace-access';
import { operationConflict, OperationsStore } from './operations-store';

function listingFields(terms: MarketTerms) {
  if (terms.shipment?.quote) {
    const price = shipmentPrice(terms);
    if (!price || Number(price)<=0 || Number(price)>=1e9) operationConflict('PRICE_INVALID','Birim fiyatı kontrol edin.');
    terms = { ...terms, price };
  }
  return {
    title: terms.title, originCountry: terms.originCountry, originCity: terms.originCity,
    destinationCountry: terms.destinationCountry, destinationCity: terms.destinationCity,
    pickupStart: new Date(terms.pickup.start), deadline: new Date(terms.deadline), weightKg: terms.weightKg,
    category: terms.category, mode: terms.mode, vehicleType: terms.vehicleType, trailerKind: terms.trailerKind,
    currency: terms.currency, price: terms.price, terms: json(terms),
  };
}

const listingRelations = (organizationId: string) => ({
  organization: { select: companyFields }, recipient: { select: companyFields }, saves: { where: { organizationId }, select: { organizationId: true }, take: 1 },
  bids: { where: { carrierId: organizationId }, select: { status: true }, take: 1 },
}) satisfies Prisma.MarketplaceListingInclude;

export function privateListingTerms(terms: MarketTerms) {
  const { originAddress, destinationAddress, contact, privateNote } = terms;
  return { originAddress, destinationAddress, contact, privateNote };
}

const truckRoute = readTruckRoutes(process.env.MARKET_TRUCK_ROUTES);

function listingView(row: Prisma.MarketplaceListingGetPayload<{ include: ReturnType<typeof listingRelations> }>, organizationId: string) {
  const terms = marketTerms.parse(row.terms);
  const mine = row.organizationId === organizationId;
  return {
    routeEstimate: truckRoute(row.id, row.version),
    id: row.id, owner: company(row.organization), version: row.version,
    status: (row.status === 'PUBLISHED' || row.status === 'PAUSED') && row.deadline <= new Date() ? 'EXPIRED' : row.status,
    direct: row.recipientId !== null, mine, saved: !!row.saves.length, terms: publicMarketTerms.parse(terms),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    ...(!mine && row.bids[0] && { myBidStatus: row.bids[0].status }),
    ...(mine && { privateTerms: privateListingTerms(terms), recipient: row.recipient ? company(row.recipient) : undefined }),
  };
}

function filter(query: MarketQuery): Prisma.MarketplaceListingWhereInput {
  const { search, originCountry, destinationCountry, originCity, destinationCity, pickupOn, publishedSince,
    vehicleType, trailerKind, category, mode, currency, minWeight, maxWeight, minPrice, maxPrice } = query;
  return {
    originCountry, destinationCountry, vehicleType, trailerKind, mode, currency,
    AND: [
      ...(query.body ? [{ terms:{ path:['shipment','body'], equals:query.body } }] : []),
      ...(query.maxVolume ? [{ terms:{ path:['volumeM3'], lte:query.maxVolume } }] : []),
      ...(query.maxPallets ? [{ terms:{ path:['pallets'], lte:query.maxPallets } }] : []),
    ],
    originCity: originCity ? { contains: originCity, mode: 'insensitive' } : undefined,
    destinationCity: destinationCity ? { contains: destinationCity, mode: 'insensitive' } : undefined,
    category: category ? { equals: category, mode: 'insensitive' } : undefined,
    pickupStart: pickupOn ? { gte: new Date(pickupOn), lt: new Date(Date.parse(pickupOn) + 86400000) } : undefined,
    publishedAt: publishedSince ? { gte: new Date(publishedSince) } : undefined,
    weightKg: minWeight !== undefined || maxWeight !== undefined ? { gte: minWeight, lte: maxWeight } : undefined,
    price: minPrice !== undefined || maxPrice !== undefined ? { gte: minPrice, lte: maxPrice } : undefined,
    ...(search && { OR: ['title','originCity','destinationCity'].map(key => ({ [key]: { contains: search, mode: 'insensitive' } })) }),
  };
}

const transitions: Partial<Record<MarketplaceStatus, readonly MarketplaceStatus[]>> = {
  DRAFT: ['PUBLISHED','CANCELLED'], PUBLISHED: ['PAUSED','CANCELLED'], PAUSED: ['PUBLISHED','CANCELLED'], BOOKED: ['CLOSED'],
};

@Injectable()
export class MarketplaceListings {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  async profile(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const row = await this.store.db.organization.findFirstOrThrow({ where: { id: scope.organizationId, ...scope.organization } });
    const profile = marketplaceProfile(row);
    if (profile.enabled) {
      try {
        await marketActor(this.store.db, request);
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
        return { ...profile, enabled: false };
      }
    }
    return profile;
  }

  async list(request: ApiRequest, query: MarketQuery) {
    return this.store.db.$transaction(async tx => {
      const { organizationId, carrier } = await marketActor(tx, request);
      const now = new Date();
      const available = availableListing(organizationId, now);
      const access: Prisma.MarketplaceListingWhereInput = query.view === 'mine' ? { organizationId, recipientId: null }
        : query.view === 'requests' ? { recipientId: { not: null }, OR: [
          { organizationId }, ...(carrier ? [{ recipientId: organizationId, publishedAt: { not: null } }] : []),
        ] }
        : carrier ? { ...available, recipientId: null, ...(query.view === 'saved' && { saves: { some: { organizationId } } }) }
          : { id: { in: [] } };
      const where = { AND: [access, filter(query)] };
      const order: Prisma.MarketplaceListingOrderByWithRelationInput = query.sort === 'pickup' ? { pickupStart: 'asc' }
        : query.sort === 'price' ? { price: { sort: 'asc', nulls: 'last' } } : { publishedAt: { sort: 'desc', nulls: 'last' } };
      const [rows, total] = await Promise.all([
        tx.marketplaceListing.findMany({ where, orderBy: [order, { createdAt: 'desc' }, { id: 'asc' }], include: listingRelations(organizationId),
          skip: (query.page - 1) * query.limit, take: query.limit }),
        tx.marketplaceListing.count({ where }),
      ]);
      return { items: rows.map(row => listingView(row, organizationId)), total, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async get(request: ApiRequest, id: string) {
    return this.store.db.$transaction(async tx => {
      const { organizationId, carrier } = await marketActor(tx, request);
      const row = await tx.marketplaceListing.findFirst({ where: { id, OR: [{ organizationId }, ...(carrier ? [
        availableListing(organizationId, new Date()), { bids: { some: { carrierId: organizationId } } },
        { recipientId: organizationId, publishedAt: { not: null } },
      ] : [])] }, include: listingRelations(organizationId) });
      if (!row) throw new NotFoundException();
      return listingView(row, organizationId);
    }, { isolationLevel: 'RepeatableRead' });
  }

  create(request: ApiRequest, input: { id: string; terms: MarketTerms; freightId?: string; recipientId?: string }) {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId, userId } = await marketActor(tx, request, 'shipper');
      const old = await tx.marketplaceListing.findFirst({ where: { id: input.id, organizationId }, include: listingRelations(organizationId) });
      const terms = input.terms;
      if (old) {
        const original = await tx.marketListingRevision.findUniqueOrThrow({ where: { listingId_version: { listingId: old.id, version: 1 } } });
        if (canonical(original.terms) !== canonical(terms) || old.freightId !== (input.freightId ?? null) || old.recipientId !== (input.recipientId ?? null)) {
          operationConflict('MARKET_DUPLICATE', 'Aynı işlem anahtarı farklı bir taslakta kullanılmış.');
        }
        return listingView(old, organizationId);
      }
      if (input.freightId && !await tx.freightListing.findFirst({ where: { id: input.freightId, organizationId, archivedAt: null } })) {
        throw new NotFoundException();
      }
      if (input.recipientId) {
        const recipient = await tx.organization.findFirst({ where: { id: input.recipientId, marketplacePilot: true,
          AND: [{ id: { not: organizationId } }, { activities: { hasSome: ['CARRIER','FORWARDER'] } }] } });
        if (!recipient) throw new NotFoundException();
      }
      if (input.freightId && await tx.marketplaceListing.findFirst({ where: { organizationId, freightId: input.freightId, status: { not: 'CANCELLED' } } })) {
        operationConflict('MARKET_DUPLICATE', 'Bu yük zaten ilana bağlı.');
      }
      await revisionBudget(tx, request, this.audit, 'LISTING');
      const row = await tx.marketplaceListing.create({ data: {
        ...listingFields(terms), id: input.id, organizationId, freightId: input.freightId, recipientId: input.recipientId,
        revisions: { create: { version: 1, actorId: userId, terms: json(terms) } },
      }, include: listingRelations(organizationId) });
      await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: row.id }, tx);
      return listingView(row, organizationId);
    });
  }

  edit(request: ApiRequest, id: string, input: { version: number; terms: MarketTerms }) {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId, userId } = await marketActor(tx, request, 'shipper');
      const current = await tx.marketplaceListing.findFirst({ where: { id, organizationId } });
      if (!current) throw new NotFoundException();
      if (current.version !== input.version || !['DRAFT','PUBLISHED','PAUSED'].includes(current.status)) {
        operationConflict('MARKET_VERSION', 'İlan durumunu veya güncel revizyonu kontrol edin.');
      }
      if (current.status === 'PUBLISHED' && new Date(input.terms.deadline) <= new Date()) {
        operationConflict('MARKET_DEADLINE', 'Teklif bitişini ileri bir zamana ayarlayın.');
      }
      await revisionBudget(tx, request, this.audit, 'LISTING');
      const row = await tx.marketplaceListing.update({ where: { id }, data: {
        ...listingFields(input.terms), version: { increment: 1 },
        revisions: { create: { version: current.version + 1, actorId: userId, terms: json(input.terms) } },
      }, include: listingRelations(organizationId) });
      await this.invalidateBids(tx, id, 'STALE', userId);
      await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return listingView(row, organizationId);
    });
  }

  change(request: ApiRequest, id: string, version: number, status: MarketplaceStatus) {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId, userId } = await marketActor(tx, request, 'shipper');
      const current = await tx.marketplaceListing.findFirst({ where: { id, organizationId }, include: listingRelations(organizationId) });
      if (!current) throw new NotFoundException();
      if (current.version !== version) operationConflict('MARKET_VERSION', 'İlanın güncel revizyonunu kullanın.');
      if (current.status === status) return listingView(current, organizationId);
      if (!transitions[current.status]?.includes(status)) operationConflict('MARKET_STATUS', 'İlan durum geçişi geçersiz.');
      if (status === 'PUBLISHED' && current.deadline <= new Date()) operationConflict('MARKET_DEADLINE', 'Teklif bitişini ileri bir zamana ayarlayın.');
      if (status === 'PUBLISHED' && current.recipientId && !await tx.organization.findFirst({
        where: { id: current.recipientId, marketplacePilot: true, activities: { hasSome: ['CARRIER','FORWARDER'] } },
      })) throw new NotFoundException();
      if(status==='PUBLISHED'){
        if (current.recipientId) await requireTradingPair(tx, organizationId, current.recipientId, userId, organizationId);
        else if (!await tx.organization.findFirst({ where: { id: organizationId, businessVerifiedAt: { lte: new Date() } } })) {
          throw new ForbiddenException();
        }
        await requireLegal(tx,!!current.recipientId);
        if(!current.publishedAt) await enforce(tx,request,'publish');
      }
      const row = await tx.marketplaceListing.update({ where: { id }, data: {
        status, publishedAt: status === 'PUBLISHED' ? current.publishedAt ?? new Date() : undefined,
      }, include: listingRelations(organizationId) });
      if (status === 'PUBLISHED' && !current.publishedAt && row.recipientId) await notice(tx, row.recipientId, 'REQUEST_RECEIVED', row.id);
      if (status === 'CANCELLED') await this.invalidateBids(tx, id, 'REJECTED', userId);
      await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return listingView(row, organizationId);
    });
  }

  private async invalidateBids(tx: Prisma.TransactionClient, listingId: string, status: 'STALE' | 'REJECTED', actorId: string) {
    const bids = await tx.freightBid.updateManyAndReturn({
      where: { listingId, status: { in: ['SUBMITTED','COUNTERED','REVISED','ACCEPTED'] } }, data: { status }, select: { id: true, carrierId: true },
    });
    if (bids.length) {
      await tx.marketBidEvent.createMany({ data: bids.map(bid => ({ bidId: bid.id, status, actorId })) });
      await tx.marketNotice.createMany({ data: bids.map(bid => ({ organizationId: bid.carrierId, resourceId: bid.id, kind: 'BID_' + status })) });
    }
  }

  save(request: ApiRequest, id: string, saved: boolean) {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId } = await marketActor(tx, request, 'carrier');
      if (!saved) await tx.savedMarketListing.deleteMany({ where: { organizationId, listingId: id } });
      else {
        if (!await tx.marketplaceListing.findFirst({ where: { id, ...availableListing(organizationId, new Date()), recipientId: null } })) throw new NotFoundException();
        await tx.savedMarketListing.upsert({ where: { organizationId_listingId: { organizationId, listingId: id } },
          create: { organizationId, listingId: id }, update: {} });
      }
      return { saved };
    });
  }
}
