import { requireTradingPair, revisionBudget } from './marketplace-integrity';
import { requireLegal } from './billing-policy';
import { Injectable, NotFoundException } from '@nestjs/common';
import { marketBidTerms, marketTerms, type MarketBidTerms, type MarketBidWrite } from '@freightos/contracts';
import { Prisma, type MarketBidStatus, type MarketplaceListing } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { canonical, json } from './finance-estimates';
import type { ApiRequest } from './http';
import { availableListing, company, companyFields, listingOpen, marketActor, notice } from './marketplace-access';
import { operationConflict, OperationsStore } from './operations-store';

const include = {
  carrier: { select: companyFields }, listing: { select: { title: true, organizationId: true, version: true } },
  revisions: { orderBy: { version: 'desc' }, take: 50 },
} as const satisfies Prisma.FreightBidInclude;
const active = ['SUBMITTED', 'COUNTERED', 'REVISED', 'ACCEPTED'] as const;
type BidRow = Prisma.FreightBidGetPayload<{ include: typeof include }>;

function show(row: BidRow, organizationId: string) {
  return {
    id: row.id, listingId: row.listingId, listingTitle: row.listing.title, carrier: company(row.carrier), mine: row.carrierId === organizationId,
    status: active.some(status => row.status === status) && row.validUntil <= new Date() ? 'EXPIRED' : row.status,
    version: row.version, listingVersion: row.listingVersion, authorParty: row.authorParty, terms: marketBidTerms.parse(row.terms),
    revisions: row.revisions.map(revision => ({ version: revision.version, listingVersion: revision.listingVersion,
      authorParty: revision.authorParty, terms: marketBidTerms.parse(revision.terms), createdAt: revision.createdAt.toISOString() })),
  };
}

export async function partyBid(tx: Prisma.TransactionClient, id: string, organizationId: string) {
  const row = await tx.freightBid.findFirst({ where: { id, OR: [{ carrierId: organizationId }, { listing: { organizationId } }] },
    include: { listing: true } });
  if (!row) throw new NotFoundException();
  return row;
}

export async function recordBid(tx: Prisma.TransactionClient, bidId: string, status: MarketBidStatus, actorId?: string) {
  await tx.marketBidEvent.create({ data: { bidId, status, actorId } });
}

function verifyTerms(listing: MarketplaceListing, input: MarketBidWrite) {
  const terms = marketTerms.parse(listing.terms);
  const detail = input.terms;
  const within = (date: string, window: MarketTermsWindow) => Date.parse(date) >= Date.parse(window.start) && Date.parse(date) <= Date.parse(window.end);
  if (listing.version !== input.listingVersion) operationConflict('MARKET_VERSION', 'İlanın güncel revizyonunu kullanın.');
  listingOpen(listing);
  if (new Date(detail.validUntil) <= new Date() || !within(detail.pickupAt, terms.pickup) || !within(detail.deliveryAt, terms.delivery)) {
    operationConflict('MARKET_BID_DATES', 'Teklif süresi, yükleme ve teslimat aralıklarını kontrol edin.');
  }
  if ((terms.vehicleType && terms.vehicleType !== detail.vehicleType) || (terms.trailerKind && terms.trailerKind !== detail.trailerKind)) {
    operationConflict('MARKET_EQUIPMENT', 'Teklif ilandaki araç ve dorse koşullarına uymalı.');
  }
}
type MarketTermsWindow = { start: string; end: string };

@Injectable()
export class MarketplaceBids {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  async list(request: ApiRequest, listingId?: string, page = 1, limit = 20) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request);
      const where = { listingId, OR: [{ carrierId: organizationId }, { listing: { organizationId } }] };
      const rows = await tx.freightBid.findMany({ where, include, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit, take: limit });
      const carriers = rows.filter(row => row.listing.organizationId === organizationId).map(row => row.carrierId);
      if (!listingId || !carriers.length) return rows.map(row => show(row, organizationId));
      // Only the requesting shipper's own ratings. Never disclose comments or other customers' activity.
      const ratings = await tx.$queryRaw<{ carrierId: string; average: number; count: number }[]>`
        SELECT b."carrierId", avg(f.score)::float8 AS average, count(*)::int AS count
        FROM "BookingFeedback" f
        JOIN "TransportBooking" b ON b.id = f."bookingId"
        JOIN "MarketplaceListing" l ON l.id = b."listingId"
        WHERE l."organizationId" = ${organizationId}::uuid AND NOT f."fromCarrier"
          AND b."carrierId" IN (${Prisma.join(carriers.map(id => Prisma.sql`${id}::uuid`))})
        GROUP BY b."carrierId"`;
      const previous = new Map(ratings.map(({ carrierId, average, count }) => [carrierId, { average, count }]));
      return rows.map(row => ({ ...show(row, organizationId), priorRating: previous.get(row.carrierId) }));
    }, { isolationLevel: 'RepeatableRead' });
  }

  async get(request: ApiRequest, id: string) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request);
      await partyBid(tx, id, organizationId);
      return show(await tx.freightBid.findUniqueOrThrow({ where: { id }, include }), organizationId);
    }, { isolationLevel: 'RepeatableRead' });
  }

  write(request: ApiRequest, listingId: string | undefined, input: MarketBidWrite & { version?: number }, id?: string) {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId, userId, carrier, shipper } = await marketActor(tx, request);
      const current = id ? await partyBid(tx, id, organizationId) : null;
      const listing = current?.listing ?? await tx.marketplaceListing.findFirst({
        where: { id: listingId, ...availableListing(organizationId, new Date()) },
      });
      if (!listing) throw new NotFoundException();
      const isSeller = listing.organizationId === organizationId;
      if ((!isSeller && !carrier) || (isSeller && (!shipper || !current))) throw new NotFoundException();
      const replay = await tx.marketBidRevision.findUnique({ where: { requestKey: input.requestKey }, include: { bid: { include } } });
      if (replay) {
        if ((id ? replay.version !== (input.version ?? 0) + 1 : replay.version !== 1) || (!isSeller && replay.bid.carrierId !== organizationId) || replay.actorId !== userId || replay.bid.listingId !== listing.id || (id && id !== replay.bidId)
          || replay.authorParty !== (isSeller ? 'SHIPPER' : 'CARRIER') || replay.listingVersion !== input.listingVersion
          || canonical(replay.terms) !== canonical(input.terms) || replay.estimateId !== (input.estimateId ?? null)) {
          operationConflict('MARKET_DUPLICATE', 'Teklif işlem anahtarı kullanılmış.');
        }
        return show(replay.bid, organizationId);
      }
      await requireLegal(tx,!!listing.recipientId);
      verifyTerms(listing, input);
      if (current && (input.version !== current.version || ['SELECTED','REJECTED'].includes(current.status)
        || await tx.transportBooking.findFirst({ where: { bidId: current.id, status: 'CONFIRMED' }, select: { id: true } }))) {
        operationConflict('MARKET_VERSION', 'Teklifi güncellemeden önce durum ve revizyonu denetleyin.');
      }
      if (isSeller && (current!.listingVersion !== listing.version || current!.authorParty !== 'CARRIER'
        || !active.some(status => current!.status === status) || current!.validUntil <= new Date())) {
        operationConflict('MARKET_STATUS', 'Güncel taşıyıcı teklifini bekleyin.');
      }
      if (!current && await tx.freightBid.findUnique({ where: { listingId_carrierId: { listingId: listing.id, carrierId: organizationId } } })) {
        operationConflict('MARKET_BID_EXISTS', 'Mevcut teklif için yeni revizyon oluşturun.');
      }
      if (input.estimateId && (isSeller || !await tx.marketEstimate.findFirst({ where: {
        id: input.estimateId, organizationId, listingId: listing.id, listingVersion: listing.version,
        ...(request.scope!.role === 'DISPATCHER' && { actorId: userId }),
      } }))) throw new NotFoundException();
      await requireTradingPair(tx, listing.organizationId, current?.carrierId ?? organizationId, userId, organizationId);
      await revisionBudget(tx, request, this.audit, 'BID');
      const version = (current?.version ?? 0) + 1;
      const status = isSeller ? 'COUNTERED' : current ? 'REVISED' : 'SUBMITTED';
      const authorParty = isSeller ? 'SHIPPER' : 'CARRIER';
      const data = { status, version, listingVersion: listing.version, authorParty, validUntil: new Date(input.terms.validUntil), terms: json(input.terms) } as const;
      const rowId = current?.id ?? input.requestKey;
      if (current) await tx.freightBid.update({ where: { id: rowId }, data });
      else await tx.freightBid.create({ data: { ...data, id: rowId, listingId: listing.id, carrierId: organizationId } });
      await tx.marketBidRevision.create({ data: { bidId: rowId, version, listingVersion: listing.version,
        actorId: userId, authorParty, requestKey: input.requestKey, terms: data.terms, estimateId: input.estimateId } });
      await recordBid(tx, rowId, status, userId);
      await notice(tx, isSeller ? current!.carrierId : listing.organizationId, 'BID_' + status, rowId);
      await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: rowId }, tx);
      return show(await tx.freightBid.findUniqueOrThrow({ where: { id: rowId }, include }), organizationId);
    });
  }

  change(request: ApiRequest, id: string, version: number, status: 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN') {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId, userId, shipper, carrier } = await marketActor(tx, request);
      const row = await partyBid(tx, id, organizationId);
      const seller = row.listing.organizationId === organizationId;
      const permitted = seller ? shipper && status === 'REJECTED' : carrier && (status === 'WITHDRAWN'
        || (row.authorParty === 'SHIPPER' && ['REJECTED','ACCEPTED'].includes(status)));
      if (!permitted) throw new NotFoundException();
      if (row.version !== version) operationConflict('MARKET_VERSION', 'Teklifin güncel revizyonunu kullanın.');
      if (row.status !== status) {
        if (!active.some(item => row.status === item) && row.status !== 'STALE') operationConflict('MARKET_STATUS', 'Teklif artık değiştirilemiyor.');
        if (status === 'ACCEPTED') await requireTradingPair(tx, row.listing.organizationId, row.carrierId, userId, organizationId);
        if(status==='ACCEPTED') await requireLegal(tx, !!row.listing.recipientId, true);
        if (status === 'ACCEPTED') verifyTerms(row.listing, { requestKey: id, listingVersion: row.listingVersion, terms: marketBidTerms.parse(row.terms) as MarketBidTerms });
        await tx.freightBid.update({ where: { id }, data: { status } });
        await recordBid(tx, id, status, userId);
        await notice(tx, seller ? row.carrierId : row.listing.organizationId, 'BID_' + status, id);
        await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      }
      return show(await tx.freightBid.findUniqueOrThrow({ where: { id }, include }), organizationId);
    });
  }
}
