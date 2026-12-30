import { requireTradingPair } from './marketplace-integrity';
import { verifyMember } from './trust-verification';
import { permits } from './authorization';
import { requireLegal } from './billing-policy';
import { Injectable, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { manifestCommand } from './manifest-execution';
import { marketBidTerms, marketTerms, publicMarketTerms } from '@freightos/contracts';
import { Prisma } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { canonical, json } from './finance-estimates';
import { logger, type ApiRequest } from './http';
import { company, companyFields, listingOpen, marketActor, notice } from './marketplace-access';
import { partyBid, recordBid } from './marketplace-bids';
import { privateListingTerms } from './marketplace-listings';
import { operationConflict, OperationsStore } from './operations-store';

const include = {
  feedback: { select: { fromCarrier: true, score: true, comment: true } },
  assignments:{where:{plan:{state:{in:['CONFIRMED','RUNNING','DELIVERED','COMPLETED']}}},
    select:{plan:{select:{events:{orderBy:{version:'asc'},select:{occurredAt:true,detail:true}},trip:{select:{status:true}}}}},take:1},
  carrier: { select: companyFields },
  listing: { include: { organization: { select: companyFields } } },
  freight: { select: { trips: { where:{status:{not:'CANCELLED'}}, select: { status: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } } },
} as const satisfies Prisma.TransportBookingInclude;
type Booking = Prisma.TransportBookingGetPayload<{ include: typeof include }>;

function snapshot(row: Booking) {
  const data = row.snapshot as { terms: Prisma.JsonValue; listing: Prisma.JsonValue };
  return { terms: marketBidTerms.parse(data.terms), listing: marketTerms.parse(data.listing) };
}

function show(row: Booking, organizationId: string) {
  const fromCarrier = row.carrierId === organizationId;
  const feedback = (side: boolean) => {
    const entry = row.feedback.find(item => item.fromCarrier === side);
    return entry ? { score: entry.score, comment: entry.comment } : null;
  };
  const data = snapshot(row);
  const plan=row.assignments[0]?.plan;
  let redirect:import('@freightos/contracts').PlanAction['redirect'];
  let rescheduledAt:string|undefined;
  const toLoad=data.listing.shipment?.lines.map(l=>l.quantity)??[1];
  const inTransit=toLoad.map(()=>0);
  const handlingHistory=plan?.events.flatMap(e=>{
    const revised=(e.detail as {reorder?:{slots:{key:string;arrival:number}[]}}).reorder;
    if(revised){
      const own=revised.slots.find(x=>x.key.slice(1)===row.id);
      if(own){
        const agreed=own.key.startsWith('P')?data.terms.pickupAt:data.terms.deliveryAt;
        rescheduledAt=own.arrival===Date.parse(agreed)?undefined:new Date(own.arrival).toISOString();
      }
      return [];
    }
    const command=manifestCommand(e.detail);
    if(!command)return [];
    if(command.action==='RESCHEDULE'&&(e.detail as {stop?:string}).stop?.slice(1)===row.id){
      rescheduledAt=command.retryAt;
      if(command.redirect)redirect=command.redirect;
    }
    const event=command.event;
    if(!event||event.stop.slice(1)!==row.id)return [];
    rescheduledAt=undefined;
    const pickup=event.stop.startsWith('P');
    event.quantities.forEach((q,i)=>{
      if(pickup)toLoad[i]-=q;
      inTransit[i]+=pickup?q:-q;
    });
    const remaining=[...(pickup?toLoad:inTransit)];
    return [{at:e.occurredAt.toISOString(),pickup,quantities:event.quantities,remaining,
      damaged:event.damaged,missing:event.outcome==='MISSING'?remaining:undefined,
      outcome:event.outcome,proof:!!event.evidenceId}];
  });
  const delivered=handlingHistory?.filter(e=>!e.pickup).reduce((n,e)=>n+e.quantities.reduce((a,b)=>a+b,0),0);
  const expected=data.listing.shipment?.lines.reduce((n,l)=>n+l.quantity,0)??1;
  const ownStatus=delivered===expected?'DELIVERED':handlingHistory?.length?'IN_TRANSIT':'PLANNED';
  // For shared trips only this consignment's delivery can unlock feedback.
  const finished = plan ? ownStatus === 'DELIVERED' : row.freight?.trips[0]?.status === 'COMPLETED';

  return {
    id: row.id, listingId: row.listingId, bidId: row.bidId, bidVersion: row.bidVersion, listingVersion: row.listingVersion,
    carrier: company(row.carrier), shipper: company(row.listing.organization),
    status: row.status === 'PENDING' && row.expiresAt <= new Date() ? 'EXPIRED' : row.status,
    freightId: row.carrierId === organizationId ? row.freightId : null,
    expiresAt: row.expiresAt.toISOString(), selectedAt: row.selectedAt.toISOString(), confirmedAt: row.confirmedAt?.toISOString() ?? null,
    terms: data.terms, listing: publicMarketTerms.parse(data.listing),
    ...(row.status === 'CONFIRMED' && { privateTerms: { ...privateListingTerms(data.listing), privateNote: null } }),
    handlingHistory,rescheduledAt,redirect,
    ...(row.status === 'CONFIRMED' && finished && { feedback: { sent: feedback(fromCarrier), received: feedback(!fromCarrier) } }),
    transportStatus: plan && row.carrierId!==organizationId ? ownStatus : plan?.trip?.status ?? row.freight?.trips[0]?.status ?? null,
  };
}

async function release(tx: Prisma.TransactionClient, booking: Booking, status: 'EXPIRED' | 'REJECTED', now: Date, actorId?: string) {
  const changed = await tx.transportBooking.updateMany({ where: { id: booking.id, status: 'PENDING' }, data: { status } });
  if (!changed.count) return;
  await tx.marketBookingEvent.create({ data: { bookingId: booking.id, status, actorId } });
  await tx.marketplaceListing.updateMany({ where: { id: booking.listingId, status: 'RESERVED' },
    data: { status: booking.listing.deadline > now ? 'PUBLISHED' : 'EXPIRED' } });
  const bidStatus = status === 'REJECTED' ? 'WITHDRAWN' : new Date(snapshot(booking).terms.validUntil) <= now ? 'EXPIRED' : 'REJECTED';
  await tx.freightBid.updateMany({ where: { id: booking.bidId, status: 'SELECTED' }, data: { status: bidStatus } });
  await recordBid(tx, booking.bidId, bidStatus, actorId);
  await notice(tx, booking.listing.organizationId, 'BOOKING_' + status, booking.id);
  if (status === 'EXPIRED') await notice(tx, booking.carrierId, 'BOOKING_EXPIRED', booking.id);
}

export function summarizePerformance(rows: {
  cancelled: boolean; delivered: number | undefined; agreed: number; rating?: number;
}[]) {
  let onTime = 0, late = 0, cancelled = 0, ratings = 0, points = 0;
  for (const row of rows) {
    if (row.cancelled) { cancelled++; continue; }
    if (row.delivered === undefined) continue;
    if (row.delivered <= row.agreed) onTime++;
    else late++;
    if (row.rating !== undefined) { ratings++; points += row.rating; }
  }
  const resolved = onTime + late + cancelled;
  const average = ratings ? points / ratings : null;
  return { bookings: rows.length, onTime, late, cancelled, ratings, average,
    score: resolved && average !== null ? Math.round(50 * (onTime / resolved + average / 5)) : null };
}

@Injectable()
export class MarketplaceBookings implements OnModuleInit, OnModuleDestroy {
  private cleanup?: ReturnType<typeof setInterval>;
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  onModuleInit() {
    this.cleanup = setInterval(() => { void this.expire().catch(() => logger.error('Süresi dolan rezervasyonlar işlenemedi.')); }, 30_000);
    this.cleanup.unref();
  }

  onModuleDestroy() { clearInterval(this.cleanup); }

  private async expire() {
    const now = new Date();
    const entries = await this.store.db.transportBooking.findMany({
      where: { status: 'PENDING', expiresAt: { lte: now } }, orderBy: { expiresAt: 'asc' }, take: 50, include,
    });
    for (const entry of entries) await this.store.db.$transaction(tx => release(tx, entry, 'EXPIRED', now));
  }

  async list(request: ApiRequest, page: number, limit: number) {
    return (await this.history(request, page, limit)).items;
  }

  async performance(request: ApiRequest) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request, 'carrier');
      const rows = await tx.transportBooking.findMany({
        where: { carrierId: organizationId, status: 'CONFIRMED' },
        orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }], take: 50,
        include: { ...include, freight: { select: { trips: {
          where: { manifest: null },
          select: { status: true, deliveredAt: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1,
        } } } },
      });
      return summarizePerformance(rows.map(row => {
        const trip = row.freight?.trips[0];
        const shared = row.assignments.length > 0;
        const shipment = show(row, row.listing.organizationId);
        const handover = shipment.handlingHistory?.filter(event => !event.pickup).at(-1);
        return {
          agreed: Date.parse(shipment.terms.deliveryAt),
          delivered: shared ? (shipment.transportStatus === 'DELIVERED' && handover ? Date.parse(handover.at) : undefined)
            : trip?.deliveredAt?.getTime(),
          cancelled: !shared && trip?.status === 'CANCELLED',
          rating: row.feedback.find(entry => !entry.fromCarrier)?.score,
        };
      }));
    }, { isolationLevel: 'RepeatableRead' });
  }

  async history(request: ApiRequest, page: number, limit: number, reference?: string) {
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request);
      const where = { OR: [{ carrierId: organizationId }, { listing: { organizationId } }] };
      const bookings = await tx.transportBooking.findMany({
        where,
        orderBy: [{ selectedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit + 1, include,
      });
      const items = bookings.slice(0, limit).map(row => show(row, organizationId));
      const focus = reference && !items.some(item => item.id === reference)
        ? await tx.transportBooking.findFirst({ where: { ...where, id: reference }, include })
        : null;
      return { items, hasMore: bookings.length > limit, focus: focus ? show(focus, organizationId) : null };
    }, { isolationLevel: 'RepeatableRead' });
  }

  select(request: ApiRequest, bidId: string, input: { id: string; version: number; listingVersion: number }) {
    return this.store.write(request, 'marketplace-book', async tx => {
      const { organizationId, userId } = await marketActor(tx, request, 'shipper');
      const bid = await partyBid(tx, bidId, organizationId);
      if (bid.listing.organizationId !== organizationId) throw new NotFoundException();
      const prior = await tx.transportBooking.findFirst({ where: { id: input.id, listing: { organizationId } }, include });
      if (prior) {
        if (prior.bidId !== bidId || prior.bidVersion !== input.version || prior.listingVersion !== input.listingVersion) {
          operationConflict('MARKET_DUPLICATE', 'Rezervasyon işlem anahtarı kullanılmış.');
        }
        return show(prior, organizationId);
      }
      const now = new Date();
      const expired = await tx.transportBooking.findFirst({ where: { listingId: bid.listingId, status: 'PENDING', expiresAt: { lte: now } }, include });
      if (expired) await release(tx, expired, 'EXPIRED', now);
      const listing = expired ? await tx.marketplaceListing.findUniqueOrThrow({ where: { id: bid.listingId } }) : bid.listing;
      await requireLegal(tx, !!listing.recipientId, true); listingOpen(listing, now);
      if (input.version !== bid.version || input.listingVersion !== listing.version || bid.listingVersion !== listing.version
        || bid.validUntil <= now || !(bid.authorParty === 'CARRIER' ? ['SUBMITTED','REVISED'].includes(bid.status) : bid.status === 'ACCEPTED')) {
        operationConflict('MARKET_VERSION', 'Geçerli ve iki tarafın kabul edebileceği teklif revizyonunu seçin.');
      }
      await requireTradingPair(tx, organizationId, bid.carrierId, userId, organizationId);
      const revision = await tx.marketBidRevision.findUniqueOrThrow({
        where: { bidId_version: { bidId, version: bid.version } },
      });
      const original = await tx.marketListingRevision.findUniqueOrThrow({
        where: { listingId_version: { listingId: listing.id, version: listing.version } },
      });
      if (revision.authorParty !== bid.authorParty || revision.listingVersion !== listing.version
        || canonical(revision.terms) !== canonical(bid.terms) || canonical(original.terms) !== canonical(listing.terms)) {
        operationConflict('MARKET_VERSION', 'Teklif ve ilan geçmişi uyuşmuyor.');
      }
      const expiresAt = new Date(Math.min(now.getTime() + 86400000, listing.deadline.getTime(), bid.validUntil.getTime()));
      const booking = await tx.transportBooking.create({ data: {
        id: input.id, listingId: listing.id, bidId, carrierId: bid.carrierId, selectedBy: userId,
        bidVersion: input.version, listingVersion: listing.version, expiresAt,
        snapshot: json({ terms: marketBidTerms.parse(bid.terms), listing: marketTerms.parse(listing.terms) }),
        events: { create: { status: 'PENDING', actorId: userId } },
      }, include });
      await tx.marketplaceListing.update({ where: { id: listing.id }, data: { status: 'RESERVED' } });
      await tx.freightBid.update({ where: { id: bidId }, data: { status: 'SELECTED' } });
      await recordBid(tx, bidId, 'SELECTED', userId);
      await notice(tx, bid.carrierId, 'BOOKING_REQUEST', booking.id);
      await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: booking.id }, tx);
      return show(booking, organizationId);
    }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        operationConflict('MARKET_BOOKING_CONFLICT', 'İlan için zaten etkin bir rezervasyon var.');
      }
      throw error;
    });
  }

  rate(request: ApiRequest, id: string, input: { score: number; comment: string | null }) {
    return this.store.write(request, 'marketplace-book', async tx => {
      const { organizationId, userId } = await marketActor(tx, request);
      const row = await tx.transportBooking.findFirst({
        where: { id, OR: [{ carrierId: organizationId }, { listing: { organizationId } }] }, include,
      });
      if (!row) throw new NotFoundException();
      if (!show(row, organizationId).feedback) operationConflict('MARKET_STATUS', 'Taşıma henüz tamamlanmadı.');
      await requireTradingPair(tx, row.listing.organizationId, row.carrierId, userId, organizationId);
      const entry = { fromCarrier: row.carrierId === organizationId, score: input.score, comment: input.comment };
      const result = await tx.bookingFeedback.createMany({
        data: [{ bookingId: id, actorId: userId, ...entry }], skipDuplicates: true,
      });
      if (!result.count) operationConflict('MARKET_STATUS', 'Bu taşıma zaten değerlendirildi.');
      await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return show({ ...row, feedback: [...row.feedback, entry] }, organizationId);
    });
  }

  confirm(request: ApiRequest, id: string, version: number, confirm: boolean) {
    return this.store.write(request, 'marketplace-book', async tx => {
      const { organizationId, userId } = await marketActor(tx, request, 'carrier');
      const row = await tx.transportBooking.findFirst({ where: { id, carrierId: organizationId }, include });
      if (!row) throw new NotFoundException();
      if (version !== row.bidVersion) operationConflict('MARKET_VERSION', 'Seçilen teklif revizyonunu onaylayın.');
      if(confirm) await requireLegal(tx, !!row.listing.recipientId, true);
      if (row.status === (confirm ? 'CONFIRMED' : 'REJECTED') || row.status === 'EXPIRED') return show(row, organizationId);
      if (row.status !== 'PENDING') operationConflict('MARKET_STATUS', 'Rezervasyonun durumu değişmiş.');
      const now = new Date();
      if (row.expiresAt <= now || !confirm) {
        await release(tx, row, row.expiresAt <= now ? 'EXPIRED' : 'REJECTED', now, userId);
      } else {
        const shipper = row.listing.organizationId;
        await requireTradingPair(tx, shipper, organizationId, userId, organizationId);
        const selector = await tx.organizationMembership.findFirst({
          where: { organizationId: shipper, userId: row.selectedBy, user: { disabledAt: null, emailVerifiedAt: { not: null } } },
          select: {
            role: true, organization: { select: { activities: true } },
            user: { select: { memberships: { where: { organizationId }, select: { organizationId: true } } } },
          },
        });
        if (!selector || selector.user.memberships.length || !permits(selector.role, 'marketplace-book')) throw new NotFoundException();
        await verifyMember(tx, row.selectedBy, shipper, selector.organization.activities.some(activity => activity === 'CARRIER' || activity === 'FORWARDER'));
        const bid = await tx.freightBid.findUniqueOrThrow({ where: { id: row.bidId } });
        if (row.listing.status !== 'RESERVED' || bid.status !== 'SELECTED' || bid.version !== row.bidVersion
          || row.listing.version !== row.listingVersion) operationConflict('MARKET_VERSION', 'Seçilen ticari şartlar değişmiş.');
        const { terms, listing } = snapshot(row);
        const freight = await tx.freightListing.create({ data: {
          organizationId, originCountry: listing.originCountry, originCity: listing.originCity,
          destinationCountry: listing.destinationCountry, destinationCity: listing.destinationCity,
          cargo: listing.title, weightKg: listing.weightKg, pickupDate: new Date(terms.pickupAt.slice(0, 10)),
          rateAmount: terms.price, currency: terms.currency,
        } });
        await tx.transportBooking.update({ where: { id }, data: { status: 'CONFIRMED', freightId: freight.id,
          confirmedAt: now, confirmedBy: userId, events: { create: { status: 'CONFIRMED', actorId: userId } } } });
        await tx.marketplaceListing.update({ where: { id: row.listingId }, data: { status: 'BOOKED' } });
        await tx.freightBid.update({ where: { id: row.bidId }, data: { status: 'ACCEPTED' } });
        await recordBid(tx, row.bidId, 'ACCEPTED', userId);
        const others = await tx.freightBid.updateManyAndReturn({ where: { listingId: row.listingId, id: { not: row.bidId },
          status: { in: ['SUBMITTED','COUNTERED','REVISED','ACCEPTED','STALE'] } }, data: { status: 'REJECTED' },
          select: { id: true, carrierId: true } });
        if (others.length) {
          await tx.marketBidEvent.createMany({ data: others.map(bid => ({ bidId: bid.id, status: 'REJECTED', actorId: userId })) });
          await tx.marketNotice.createMany({ data: others.map(bid => ({ organizationId: bid.carrierId, kind: 'BID_REJECTED', resourceId: bid.id })) });
        }
        await notice(tx, row.listing.organizationId, 'BOOKING_CONFIRMED', id);
        await this.audit.record(request, 'FREIGHT_CREATED', { resourceId: freight.id }, tx);
      }
      await this.audit.record(request, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return show(await tx.transportBooking.findUniqueOrThrow({ where: { id }, include }), organizationId);
    });
  }
}
