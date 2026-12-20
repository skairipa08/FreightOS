import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { calculationResult, marketTerms, type MarketQuoteInput } from '@freightos/contracts';
import type { MarketEstimate, MarketMessage } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { canonical, FinanceEstimates, json } from './finance-estimates';
import type { ApiRequest } from './http';
import { availableListing, company, companyFields, marketActor, notice } from './marketplace-access';
import { partyBid } from './marketplace-bids';
import { MarketplaceListings } from './marketplace-listings';
import { operationConflict, OperationsStore } from './operations-store';

const showQuote = (row: MarketEstimate) => ({ id: row.id, listingId: row.listingId, listingVersion: row.listingVersion, result: calculationResult.parse(row.result) });
const message = (row: MarketMessage, organizationId: string) => ({
  id: row.id, body: row.body, mine: row.senderId === organizationId,
  createdAt: row.createdAt.toISOString(), readAt: row.readAt?.toISOString() ?? null,
});
const dates = (row: { createdAt: Date; readAt: Date | null }) =>
  ({ createdAt: row.createdAt.toISOString(), readAt: row.readAt?.toISOString() ?? null });

@Injectable()
export class MarketplaceExtras {
  constructor(private readonly store: OperationsStore, private readonly finance: FinanceEstimates,
    private readonly listings: MarketplaceListings, private readonly audit: AuditLogs) {}

  quote(request: ApiRequest, id: string, input: MarketQuoteInput) {
    return this.store.write(request, 'finance-estimate', async tx => {
      const { organizationId, userId } = await marketActor(tx, request, 'carrier');
      const old = await tx.marketEstimate.findFirst({ where: { id: input.id, organizationId, actorId: userId } });
      if (old) {
        if (old.listingId !== id || canonical(old.input) !== canonical(input)) operationConflict('MARKET_DUPLICATE', 'Hesap işlem anahtarı kullanılmış.');
        return showQuote(old);
      }
      const row = await tx.marketplaceListing.findFirst({ where: { id, ...availableListing(organizationId, new Date()) } });
      if (!row) throw new NotFoundException();
      if (row.version !== input.listingVersion) operationConflict('MARKET_VERSION', 'İlanın güncel revizyonunu kullanın.');
      const { result, snapshot } = await this.finance.calculateForListing(tx, organizationId, input, {
        originCountry: row.originCountry, destinationCountry: row.destinationCountry, weightKg: row.weightKg,
        price: row.price?.toFixed(2) ?? null, currency: row.currency,
      });
      const estimate = await tx.marketEstimate.create({ data: { id: input.id, organizationId, actorId: userId, listingId: id,
        listingVersion: row.version, input: json(input), result: json(result), snapshot: json(snapshot) } });
      await this.audit.record(request, 'FINANCE_ESTIMATE_CREATED', { resourceId: estimate.id }, tx);
      return showQuote(estimate);
    });
  }

  async getQuote(request: ApiRequest, id: string) {
    return this.store.db.$transaction(async tx => {
      const { organizationId, userId } = await marketActor(tx, request, 'carrier');
      const row = await tx.marketEstimate.findFirst({ where: { id, organizationId,
        ...(request.scope!.role === 'DISPATCHER' && { actorId: userId }) } });
      if (!row) throw new NotFoundException();
      return showQuote(row);
    }, { isolationLevel: 'RepeatableRead' });
  }

  async carriers(request: ApiRequest, search: string | undefined, page: number, limit: number) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request, 'shipper');
      const rows = await tx.organization.findMany({
        where: { id: { not: organizationId }, marketplacePilot: true, activities: { hasSome: ['CARRIER','FORWARDER'] },
          name: search ? { contains: search, mode: 'insensitive' } : undefined },
        select: companyFields, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit,
      });
      return rows.map(company);
    }, { isolationLevel: 'RepeatableRead' });
  }

  async templates(request: ApiRequest, page: number, limit: number) {
    const { organizationId } = await marketActor(this.store.db, request, 'shipper');
    const rows = await this.store.db.marketTemplate.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit, take: limit, select: { id: true, name: true, createdAt: true } });
    return rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  template(request: ApiRequest, id: string, listingId: string, name: string) {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId } = await marketActor(tx, request, 'shipper');
      const listing = await tx.marketplaceListing.findFirst({ where: { id: listingId, organizationId } });
      if (!listing) throw new NotFoundException();
      const { deadline, delivery, pickup, ...stable } = marketTerms.parse(listing.terms);
      void [deadline, delivery, pickup];
      const old = await tx.marketTemplate.findFirst({ where: { id, organizationId } });
      if (old && (old.name !== name || canonical(old.terms) !== canonical(stable))) {
        operationConflict('MARKET_DUPLICATE', 'Şablon işlem anahtarı kullanılmış.');
      }
      const row = old ?? await tx.marketTemplate.create({ data: { id, organizationId, name, terms: json(stable) } });
      return { id: row.id, name: row.name, createdAt: row.createdAt.toISOString() };
    });
  }

  async useTemplate(request: ApiRequest, templateId: string, input: { id: string; deadline: string;
    delivery: { start: string; end: string }; pickup: { start: string; end: string } }) {
    const { organizationId } = await marketActor(this.store.db, request, 'shipper');
    const row = await this.store.db.marketTemplate.findFirst({ where: { id: templateId, organizationId } });
    if (!row) throw new NotFoundException();
    const { id, ...windows } = input;
    const terms = marketTerms.safeParse({ ...(row.terms as object), ...windows });
    if (!terms.success) operationConflict('MARKET_DEADLINE', 'Yeni ilanın tarih aralığını kontrol edin.');
    return this.listings.create(request, { id, terms: terms.data });
  }

  async conversations(request: ApiRequest, page: number, limit: number) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request);
      const rows = await tx.freightBid.findMany({ where: { OR: [{ carrierId: organizationId }, { listing: { organizationId } }] },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit,
        include: { carrier: { select: companyFields }, listing: { include: { organization: { select: companyFields } } },
          _count: { select: { messages: { where: { receiverId: organizationId, readAt: null } } } } } });
      return rows.map(row => ({ id: row.id, listingId: row.listingId, listingTitle: row.listing.title,
        participant: company(row.carrierId === organizationId ? row.listing.organization : row.carrier), unread: row._count.messages }));
    }, { isolationLevel: 'RepeatableRead' });
  }

  async messages(request: ApiRequest, id: string, page: number, limit: number) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request);
      await partyBid(tx, id, organizationId);
      const rows = await tx.marketMessage.findMany({ where: { bidId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit, take: limit });
      return rows.map(row => message(row, organizationId));
    }, { isolationLevel: 'RepeatableRead' });
  }

  send(request: ApiRequest, id: string, messageId: string, body: string) {
    return this.store.write(request, 'marketplace-write', async tx => {
      const { organizationId, userId } = await marketActor(tx, request);
      const bid = await partyBid(tx, id, organizationId);
      const receiverId = bid.carrierId === organizationId ? bid.listing.organizationId : bid.carrierId;
      const old = await tx.marketMessage.findFirst({ where: { id: messageId, senderId: organizationId, actorId: userId } });
      if (old) {
        if (old.bidId !== id || old.body !== body) operationConflict('MARKET_DUPLICATE', 'Mesaj işlem anahtarı kullanılmış.');
        return message(old, organizationId);
      }
      if (await tx.marketMessage.count({ where: { actorId: userId, createdAt: { gt: new Date(Date.now() - 60000) } } }) >= 12) {
        throw new HttpException('Mesaj göndermek için kısa bir süre bekleyin.', 429);
      }
      const row = await tx.marketMessage.create({ data: { id: messageId, bidId: id, body, actorId: userId, senderId: organizationId, receiverId } });
      await notice(tx, receiverId, 'MESSAGE_RECEIVED', id);
      return message(row, organizationId);
    });
  }

  markConversation(request: ApiRequest, id: string) {
    return this.store.write(request, 'read', async tx => {
      const { organizationId } = await marketActor(tx, request);
      await partyBid(tx, id, organizationId);
      await tx.marketMessage.updateMany({ where: { bidId: id, receiverId: organizationId, readAt: null }, data: { readAt: new Date() } });
      return { read: true };
    });
  }

  async notices(request: ApiRequest, page: number, limit: number) {
    const { organizationId } = await marketActor(this.store.db, request);
    const rows = await this.store.db.marketNotice.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit, take: limit });
    return rows.map(row => ({ id: row.id, kind: row.kind, resourceId: row.resourceId, ...dates(row) }));
  }

  markNotice(request: ApiRequest, id: string) {
    return this.store.write(request, 'read', async tx => {
      const { organizationId } = await marketActor(tx, request);
      const row = await tx.marketNotice.findFirst({ where: { id, organizationId } });
      if (!row) throw new NotFoundException();
      if (!row.readAt) await tx.marketNotice.update({ where: { id }, data: { readAt: new Date() } });
      return { read: true };
    });
  }

  async metrics(request: ApiRequest) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request);
      const now = new Date();
      const party = { OR: [{ carrierId: organizationId }, { listing: { organizationId } }] };
      const [listings, inbound, outbound, pending, confirmed, unread] = await Promise.all([
        tx.marketplaceListing.count({ where: { organizationId, status: 'PUBLISHED', deadline: { gt: now } } }),
        tx.freightBid.count({ where: { listing: { organizationId } } }),
        tx.freightBid.count({ where: { carrierId: organizationId } }),
        tx.transportBooking.count({ where: { ...party, status: 'PENDING', expiresAt: { gt: now } } }),
        tx.transportBooking.count({ where: { ...party, status: 'CONFIRMED' } }),
        tx.marketMessage.count({ where: { receiverId: organizationId, readAt: null } }),
      ]);
      return { listings, inbound, outbound, pending, confirmed, unread };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
