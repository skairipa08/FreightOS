import { shipmentPrice } from '@freightos/cpie';
import { marketBidChange, marketBidRevise, marketBidWrite, marketChange, marketConfirmation, marketCreate, marketEdit, marketMessageInput,
  marketQuery, marketSave, marketSelection, marketTemplateInput, marketTemplateUse, publicMarketTerms, type MarketBidTerms } from '@freightos/contracts';
import { demoBidTerms, demoCompanies, demoFreight, type DemoListing, type DemoState } from './fixtures';
import { check, pageOf, record, type DemoRequest } from './operations';

type Bid = DemoState['bids'][number];

export function marketplace({ state, query, id: area, action: id, detail: action, organizationId, body, method, now }: DemoRequest): unknown {
  const { carrier, shipper, rival } = demoCompanies;
  const sender = organizationId === shipper.id ? shipper : carrier;
  const notice = (companyId: string, kind: string, resourceId: string) => state.notices.unshift({
    id: crypto.randomUUID(), companyId, kind, resourceId, createdAt: now, readAt: null,
  });
  const myListing = (row: DemoListing) => row.owner.id === organizationId;
  const visible = (row: DemoListing) => myListing(row) || ((!row.recipient || row.recipient.id === organizationId) &&
    (row.status === 'PUBLISHED' || state.bids.some(bid => bid.listingId === row.id && bid.carrier.id === organizationId)));
  const listing = (listingId: string | undefined) => record(state.listings.find(row => row.id === listingId && visible(row)));
  const allowedBid = (bid: Bid) => bid.carrier.id === organizationId || state.listings.some(row => row.id === bid.listingId && myListing(row));
  const bidView = (bid: Bid) => ({ ...bid, mine: bid.carrier.id === organizationId });
  const linkEstimate = (bid: Bid, estimateId?: string) => {
    if (!estimateId) return;
    check(bid.carrier.id === organizationId && state.quotes.some(quote => quote.id === estimateId &&
      quote.listingId === bid.listingId && quote.listingVersion === bid.listingVersion));
    state.bidEstimateLinks[bid.id] = estimateId;
  };
  const listingView = (row: DemoListing) => ({ id: row.id, owner: row.owner, version: row.version, status: row.status,
    direct: Boolean(row.recipient), mine: myListing(row), terms: publicMarketTerms.parse(row.terms),
    privateTerms: myListing(row) ? { originAddress: row.terms.originAddress, destinationAddress: row.terms.destinationAddress,
      contact: row.terms.contact, privateNote: row.terms.privateNote } : undefined,
    publishedAt: row.publishedAt, recipient: row.recipient, saved: row.savedBy.includes(organizationId),
    myBidStatus: !myListing(row) ? state.bids.find(bid => bid.listingId === row.id && bid.carrier.id === organizationId)?.status : undefined });
  const jobs = state.bookings.filter(row => row.carrier.id === organizationId || row.shipper.id === organizationId);
  const threads = state.threads.filter(row => row.parties.some(party => party.id === organizationId));
  const notices = state.notices.filter(row => row.companyId === organizationId);
  const addBid = (row: DemoListing, bidder: typeof carrier, terms: MarketBidTerms, bidId: string) => {
    const bid: Bid = { id: bidId, carrier: bidder, listingId: row.id, listingTitle: row.terms.title, listingVersion: row.version,
      mine: bidder.id === organizationId, status: 'SUBMITTED', version: 1, authorParty: 'CARRIER', terms,
      revisions: [{ version: 1, listingVersion: row.version, authorParty: 'CARRIER', terms, createdAt: now }] };
    state.bids.unshift(bid);
    notice(row.owner.id, 'BID_SUBMITTED', bid.id);
    return bid;
  };
  const revision = (bid: Bid, terms: MarketBidTerms, authorParty: Bid['authorParty']) => {
    bid.version += 1;
    bid.terms = terms;
    bid.status = authorParty === 'SHIPPER' ? 'COUNTERED' : 'REVISED';
    bid.authorParty = authorParty;
    bid.revisions.push({ version: bid.version, listingVersion: bid.listingVersion, authorParty, terms, createdAt: now });
  };
  if (area === 'metrics') return { listings: state.listings.filter(row => myListing(row) && row.status === 'PUBLISHED').length,
    inbound: state.bids.filter(row => row.carrier.id !== organizationId && allowedBid(row)).length,
    outbound: state.bids.filter(row => row.carrier.id === organizationId).length, pending: jobs.filter(row => row.status === 'PENDING').length,
    confirmed: jobs.filter(row => row.status === 'CONFIRMED').length,
    unread: threads.flatMap(row => row.messages).filter(item => item.senderId !== organizationId && !item.readAt).length };
  if (area === 'carriers') return organizationId === shipper.id ? [carrier, rival] : [];
  if (area === 'listings') {
    if (!id && method === 'POST') {
      check(organizationId === shipper.id);
      const input = marketCreate.parse(body);
      input.terms.price=shipmentPrice(input.terms);
      const existing = state.listings.find(row => row.id === input.id && myListing(row));
      if (existing) return listingView(existing);
      const row: DemoListing = { id: input.id, owner: sender, version: 1, status: 'DRAFT', publishedAt: null,
        terms: input.terms, savedBy: [], recipient: input.recipientId ? record([carrier, rival].find(item => item.id === input.recipientId)) : undefined };
      state.listings.unshift(row);
      return listingView(row);
    }
    if (!id) {
      const filter = marketQuery.parse(Object.fromEntries(query));
      const rows = state.listings.filter(row => {
        if (!visible(row)) return false;
        if (filter.view === 'mine' && (!myListing(row) || row.recipient)) return false;
        if (filter.view === 'saved' && !row.savedBy.includes(organizationId)) return false;
        if (filter.view === 'requests' && !row.recipient) return false;
        if (filter.view === 'open' && (row.status !== 'PUBLISHED' || row.recipient || myListing(row))) return false;
        const terms = row.terms;
        if(filter.body && terms.shipment?.body!==filter.body || filter.maxVolume && (terms.volumeM3??Infinity)>filter.maxVolume ||
          filter.maxPallets && (terms.pallets??Infinity)>filter.maxPallets) return false;
        const searchText = [terms.title, terms.originCity, terms.destinationCity, terms.description].join(' ').toLocaleLowerCase();
        return (!filter.search || searchText.includes(filter.search.toLocaleLowerCase())) &&
          (!filter.originCountry || terms.originCountry === filter.originCountry) && (!filter.destinationCountry || terms.destinationCountry === filter.destinationCountry) &&
          (!filter.originCity || terms.originCity.toLocaleLowerCase().includes(filter.originCity.toLocaleLowerCase())) &&
          (!filter.destinationCity || terms.destinationCity.toLocaleLowerCase().includes(filter.destinationCity.toLocaleLowerCase())) &&
          (!filter.category || terms.category.toLocaleLowerCase().includes(filter.category.toLocaleLowerCase())) &&
          (!filter.pickupOn || terms.pickup.start.startsWith(filter.pickupOn)) &&
          (!filter.publishedSince || (row.publishedAt?.slice(0, 10) ?? '') >= filter.publishedSince) &&
          (!filter.mode || filter.mode === terms.mode) && (!filter.vehicleType || filter.vehicleType === terms.vehicleType) &&
          (!filter.trailerKind || filter.trailerKind === terms.trailerKind) && (!filter.currency || filter.currency === terms.currency) &&
          terms.weightKg >= (filter.minWeight ?? 0) && terms.weightKg <= (filter.maxWeight ?? Infinity) &&
          (filter.minPrice === undefined || (terms.price !== null && Number(terms.price) >= filter.minPrice)) &&
          (filter.maxPrice === undefined || (terms.price !== null && Number(terms.price) <= filter.maxPrice));
      });
      rows.sort((a, b) => filter.sort === 'pickup' ? a.terms.pickup.start.localeCompare(b.terms.pickup.start)
        : filter.sort === 'price' ? Number(a.terms.price ?? Infinity) - Number(b.terms.price ?? Infinity) : (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
      return pageOf(rows.map(listingView), query);
    }
    const row = listing(id);
    if (action === 'bids') {
      if (!method) return pageOf(state.bids.filter(bid => bid.listingId === id && allowedBid(bid)).map(bidView), query).items;
      const input = marketBidWrite.parse(body);
      check(organizationId === carrier.id && !myListing(row) && row.status === 'PUBLISHED' && input.listingVersion === row.version);
      const prior = state.bids.find(bid => bid.id === input.requestKey && bid.carrier.id === organizationId);
      if (prior) return bidView(prior);
      check(!state.bids.some(bid => bid.listingId === id && bid.carrier.id === organizationId));
      validateBid(input.terms, row);
      const bid = addBid(row, carrier, input.terms, input.requestKey);
      linkEstimate(bid, input.estimateId);
      if (!state.threads.some(thread => thread.listingId === id)) state.threads.unshift({
        id: crypto.randomUUID(), listingId: id, listingTitle: row.terms.title, parties: [carrier, shipper], messages: [],
      });
      const counter = (Number(bid.terms.price) * 0.97).toFixed(2);
      if (Number(counter) > 0) {
        revision(bid, { ...input.terms, price: counter, note: null }, 'SHIPPER');
        notice(carrier.id, 'BID_COUNTERED', bid.id);
      }
      return bidView(bid);
    }
    if (action === 'saved' && method === 'PATCH') {
      const { saved } = marketSave.parse(body);
      row.savedBy = row.savedBy.filter(id => id !== organizationId);
      if (saved) row.savedBy.push(organizationId);
      return { saved };
    }
    if (method === 'PATCH') {
      check(myListing(row));
      if (action === 'status') {
        const input = marketChange.parse(body);
        check(input.version === row.version && !['RESERVED', 'BOOKED'].includes(row.status));
        const firstPublish = input.status === 'PUBLISHED' && !row.publishedAt;
        row.status = input.status;
        if (input.status === 'PUBLISHED') row.publishedAt = now;
        row.version += 1;
        if (firstPublish) {
          for (const bidder of row.recipient ? [row.recipient] : [carrier, rival]) {
            const price = (Number(row.terms.price ?? '3000') * (bidder.id === carrier.id ? 0.99 : 1.04)).toFixed(2);
            if (Number(price) > 0) addBid(row, bidder, demoBidTerms(row.terms, price), crypto.randomUUID());
          }
        }
      } else if (!action) {
        const input = marketEdit.parse(body);
      input.terms.price=shipmentPrice(input.terms);
        check(input.version === row.version && ['DRAFT', 'PAUSED', 'PUBLISHED'].includes(row.status));
        row.terms = input.terms;
        row.version += 1;
      } else return undefined;
    }
    return listingView(row);
  }
  if (area === 'bids') {
    if (!id) return pageOf(state.bids.filter(allowedBid).map(bidView), query).items;
    const bid = record(state.bids.find(row => row.id === id && allowedBid(row)));
    const row = listing(bid.listingId);
    const seller = myListing(row);
    check(row.status === 'PUBLISHED' && bid.listingVersion === row.version && ['COUNTERED', 'SUBMITTED', 'REVISED', 'ACCEPTED'].includes(bid.status));
    if (action === 'revisions' && method === 'POST') {
      const input = marketBidRevise.parse(body);
      check(input.version === bid.version && input.listingVersion === row.version);
      check(!seller || bid.authorParty === 'CARRIER');
      validateBid(input.terms, row);
      revision(bid, input.terms, seller ? 'SHIPPER' : 'CARRIER');
      linkEstimate(bid, input.estimateId);
      notice(seller ? bid.carrier.id : row.owner.id, 'BID_' + bid.status, bid.id);
      return bidView(bid);
    }
    if (action === 'status' && method === 'PATCH') {
      const input = marketBidChange.parse(body);
      check(input.version === bid.version && (seller ? input.status === 'REJECTED'
        : input.status === 'WITHDRAWN' || (input.status === 'ACCEPTED' && bid.status === 'COUNTERED')));
      bid.status = input.status;
      notice(seller ? bid.carrier.id : row.owner.id, 'BID_' + bid.status, bid.id);
      return bidView(bid);
    }
    if (action === 'select' && method === 'POST') {
      const input = marketSelection.parse(body);
      check(seller && input.version === bid.version && input.listingVersion === row.version &&
        (bid.authorParty === 'CARRIER' || bid.status === 'ACCEPTED'));
      const job: DemoState['bookings'][number] = { id: input.id, listingId: row.id, bidId: bid.id, bidVersion: bid.version,
        listingVersion: row.version, carrier: bid.carrier, shipper: row.owner, status: 'PENDING', terms: bid.terms,
        expiresAt: bid.terms.validUntil, selectedAt: now, confirmedAt: null, freightId: null,
        listing: publicMarketTerms.parse(row.terms), privateTerms: undefined, transportStatus: null };
      state.bookings.unshift(job);
      row.status = 'RESERVED';
      bid.status = 'SELECTED';
      notice(bid.carrier.id, 'BOOKING_REQUEST', job.id);
      if (bid.carrier.id === rival.id) finalizeBooking(job, row, true);
      return job;
    }
  }
  if (area === 'bookings') {
    const view = (row: DemoState['bookings'][number]) => ({ ...row, freightId: row.carrier.id === organizationId ? row.freightId : null });
    if (!id) return pageOf(jobs.map(view), query).items;
    if (id === 'history') {
      const page = pageOf(jobs.map(view), query);
      const focus = jobs.find(job => job.id === query.get('reference') && !page.items.some(item => item.id === job.id));
      return { items: page.items, hasMore: page.page * page.limit < page.total, focus: focus ? view(focus) : null };
    }
    const job = record(jobs.find(row => row.id === id));
    if (action === 'confirm' && method === 'PATCH') {
      const input = marketConfirmation.parse(body);
      check(job.status === 'PENDING' && job.bidVersion === input.version && job.carrier.id === organizationId);
      finalizeBooking(job, listing(job.listingId), input.confirm);
    }
    return view(job);
  }
  function finalizeBooking(job: DemoState['bookings'][number], row: DemoListing, confirm: boolean) {
    job.status = confirm ? 'CONFIRMED' : 'REJECTED';
    job.confirmedAt = confirm ? now : null;
    row.status = confirm ? 'BOOKED' : 'PUBLISHED';
    const bid = record(state.bids.find(item => item.id === job.bidId));
    if (!confirm) bid.status = 'REJECTED';
    if (confirm) {
      const load = demoFreight(row, job.carrier.id, now, crypto.randomUUID());
      load.rateAmount = job.terms.price;
      load.pickupDate = job.terms.pickupAt.slice(0, 10);
      load.currency = job.terms.currency;
      state.freight.unshift(load);
      job.freightId = load.id;
      for (const other of state.bids.filter(item => item.listingId === row.id && item.id !== job.bidId)) other.status = 'REJECTED';
    }
    notice(job.shipper.id, 'BOOKING_' + job.status, job.id);
  }
  if (area === 'conversations') {
    if (!id) return pageOf(threads.map(row => ({ id: row.id, listingId: row.listingId, listingTitle: row.listingTitle,
      participant: row.parties.find(party => party.id !== organizationId),
      unread: row.messages.filter(message => message.senderId !== organizationId && !message.readAt).length })), query).items;
    const thread = record(threads.find(row => row.id === id));
    const view = (row: typeof thread.messages[number]) => ({ ...row, mine: row.senderId === organizationId });
    if (action === 'read' && method === 'PATCH') {
      for (const row of thread.messages) if (row.senderId !== organizationId && !row.readAt) row.readAt = now;
      return { read: true };
    }
    if (action === 'messages') {
      if (!method) return pageOf([...thread.messages].reverse().map(view), query).items;
      const input = marketMessageInput.parse(body);
      const message = { ...input, senderId: organizationId, readAt: null, createdAt: now };
      thread.messages.push(message);
      const other = record(thread.parties.find(party => party.id !== organizationId));
      notice(other.id, 'MESSAGE_RECEIVED', thread.id);
      return view(message);
    }
  }
  if (area === 'notifications') {
    if (!id) return pageOf(notices, query).items;
    if (action === 'read' && method === 'PATCH') {
      record(notices.find(row => row.id === id)).readAt = now;
      return { read: true };
    }
  }
  if (area === 'templates') {
    if (!method) return pageOf(state.templates, query).items;
    if (!id) {
      const input = marketTemplateInput.parse(body);
      check(myListing(listing(input.listingId)));
      const row = { ...input, createdAt: now };
      state.templates.unshift(row);
      return row;
    }
    const template = record(state.templates.find(row => row.id === id));
    const source = listing(template.listingId);
    const input = marketTemplateUse.parse(body);
    const draft: DemoListing = { ...source, id: input.id, version: 1, status: 'DRAFT', publishedAt: null,
      terms: { ...source.terms, pickup: input.pickup, delivery: input.delivery, deadline: input.deadline }, savedBy: [] };
    state.listings.unshift(draft);
    return listingView(draft);
  }
  return undefined;
}

function validateBid(terms: MarketBidTerms, listing: DemoListing) {
  const source = listing.terms;
  const inside = (value: string, window: { start: string; end: string }) =>
    Date.parse(value) >= Date.parse(window.start) && Date.parse(value) <= Date.parse(window.end);
  check(terms.currency === source.currency && inside(terms.pickupAt, source.pickup) &&
    inside(terms.deliveryAt, source.delivery) && Date.parse(terms.validUntil) <= Date.parse(source.deadline), 'MARKET_BID_DATES');
}
