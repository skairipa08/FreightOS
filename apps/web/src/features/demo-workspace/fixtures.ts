import type { Driver, Freight, MarketBidTerms, MarketTerms, Trip, Vehicle, marketBid, marketBooking, marketCompany,
  marketConversation, marketMessage, marketNotice, marketQuote, marketTemplate, entryView, estimateView, odometerRecordSchema, profileView } from '@freightos/contracts';
import type { z } from 'zod';

export const demoTimeZone = 'Europe/Istanbul';
export const demoId = (number: number) => `75000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
export const demoCompanies = {
  carrier: { id: demoId(1), name: 'Marmara Atlas Transport', verified: false },
  shipper: { id: demoId(2), name: 'Bosphorus Assembly', verified: false },
  rival: { id: demoId(3), name: 'Rhein Delta Cargo', verified: false },
} satisfies Record<string, z.infer<typeof marketCompany>>;
export type DemoRole = 'carrier' | 'shipper';
type Company = (typeof demoCompanies)[keyof typeof demoCompanies];
export type DemoListing = { id: string; owner: Company; version: number; status: 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'RESERVED' | 'BOOKED' | 'CANCELLED' | 'CLOSED';
  terms: MarketTerms; publishedAt: string | null; recipient?: Company; savedBy: string[] };
type Bid = z.infer<typeof marketBid>;
type Thread = Omit<z.infer<typeof marketConversation>, 'participant' | 'unread'> & {
  parties: Company[]; messages: Array<Omit<z.infer<typeof marketMessage>, 'mine'> & { senderId: string }>;
};
export type DemoState = {
  anchor: string;
  role: DemoRole;
  vehicles: Vehicle[];
  odometer: Record<string, z.infer<typeof odometerRecordSchema>[]>;
  drivers: Driver[];
  freight: Freight[];
  trips: Trip[];
  listings: DemoListing[];
  bids: Bid[];
  bookings: z.infer<typeof marketBooking>[];
  templates: Array<z.infer<typeof marketTemplate> & { listingId: string }>;
  threads: Thread[];
  notices: Array<z.infer<typeof marketNotice> & { companyId: string }>;
  entries: Array<z.infer<typeof entryView>>;
  estimates: Array<z.infer<typeof estimateView>>;
  profiles: Array<z.infer<typeof profileView>>;
  quotes: Array<z.infer<typeof marketQuote>>;
  bidEstimateLinks: Record<string, string>;
};

const corridors = [
  ['İstanbul', 'TR', 'München', 'DE', 'Industrial components'],
  ['Bursa', 'TR', 'Milano', 'IT', 'Machine parts'],
  ['İzmir', 'TR', 'Lyon', 'FR', 'Paper rolls'],
  ['Tekirdağ', 'TR', 'Wien', 'AT', 'Dry goods'],
  ['Sakarya', 'TR', 'Poznań', 'PL', 'Packaging'],
  ['Gebze', 'TR', 'Rotterdam', 'NL', 'Retail pallets'],
  ['Konya', 'TR', 'Praha', 'CZ', 'Workshop supplies'],
  ['Çorlu', 'TR', 'Sofia', 'BG', 'Textiles'],
  ['Edirne', 'TR', 'Budapest', 'HU', 'Insulated panels'],
] as const;

const demoHubLocations = [
  ['İstanbul', 'TR', 41.0082, 28.9784],
  ['München', 'DE', 48.1351, 11.5820],
  ['Bursa', 'TR', 40.1885, 29.0610],
  ['Milano', 'IT', 45.4642, 9.1900],
  ['Wien', 'AT', 48.2082, 16.3738],
  ['Sofia', 'BG', 42.6977, 23.3219],
] as const;

export function demoBidTerms(terms: MarketTerms, price: string): MarketBidTerms {
  return { price, currency: terms.currency, taxBasis: terms.taxBasis, pickupAt: terms.pickup.start,
    deliveryAt: terms.delivery.start, validUntil: terms.deadline, vehicleType: terms.vehicleType,
    trailerKind: terms.trailerKind, paymentDays: terms.paymentDays, conditions: terms.conditions, note: null };
}

export function demoFreight(listing: DemoListing, organizationId: string, date: string, id: string): Freight {
  const terms = listing.terms;
  return { id, organizationId, cargo: terms.title, originCity: terms.originCity, originCountry: terms.originCountry,
    destinationCity: terms.destinationCity, destinationCountry: terms.destinationCountry, weightKg: terms.weightKg,
    pickupDate: terms.pickup.start.slice(0, 10), distanceKm: null, rateAmount: terms.price ?? '0',
    currency: terms.currency, status: 'ACTIVE', archivedAt: null, version: 1, createdAt: date, updatedAt: date };
}

export function initialDemo(anchor = new Date().toISOString()): DemoState {
  const date = (days: number, hours = 0) => new Date(Date.parse(anchor.slice(0, 10)) + (days * 24 + hours) * 3_600_000).toISOString();
  const { carrier, shipper, rival } = demoCompanies;
  const vehicles: Vehicle[] = Array.from({ length: 22 }, (_, index) => {
    const trailer = index >= 16;
    const status = index === 9 ? 'MAINTENANCE' : index === 12 ? 'OUT_OF_SERVICE' : 'AVAILABLE';
    const [hubCity, hubCountry, hubLat, hubLng] = demoHubLocations[index % demoHubLocations.length];
    return { id: demoId(100 + index), organizationId: carrier.id, make: 'Atlas Demo', model: trailer ? 'T-serisi' : 'M-serisi',
      plate: `DEMO ${110 + index}`, plateCountry: 'TR', modelYear: 2023 + index % 3,
      type: trailer ? 'TRAILER' : index < 10 ? 'TRACTOR' : index < 14 ? 'RIGID' : 'VAN',
      equipment: trailer ? ['Curtainsider', 'Reefer', 'Box', 'Flatbed'][index % 4] : null,
      payloadKg: !trailer && index < 10 ? null : trailer ? 24000 : index < 14 ? 18000 : 2200,
      volumeM3: trailer ? 90 : null, pallets: trailer ? 33 : null, status, baseStatus: status,
      ...(!trailer && index < 9
        ? {
            registeredTechnical: {
              energy: 'DIESEL' as const,
              curbKg: 7800,
              maxGrossKg: 18000,
              maxCombinationKg: 40000,
              heightMm: 3950,
              axleConfiguration: '4x2',
              trailerKind: null,
            },
          }
        : {}),
      activeTrip: null, archivedAt: null, odometerKm: trailer ? null : 82000 + index * 11130,
      lastKnownCity: trailer ? null : hubCity,
      lastKnownCountry: trailer ? null : hubCountry,
      lastKnownLat: trailer ? null : hubLat,
      lastKnownLng: trailer ? null : hubLng,
      locationRecordedAt: trailer ? null : date(-1, 8),
      locationSource: trailer ? null : 'MANUAL',
      createdAt: date(-32), updatedAt: date(-1) };
  });
  const drivers: Driver[] = Array.from({ length: 19 }, (_, index) => {
    const firstNames = ['Deniz', 'Ekin', 'Selin', 'Cem', 'Ada', 'Baran', 'Yıldız', 'Kerem', 'Suna', 'Ece'];
    const lastNames = ['Kaya', 'Çelik', 'Demir', 'Aydın', 'Kaplan', 'Erdem', 'Işık'];
    const status = index === 14 ? 'ON_LEAVE' : 'AVAILABLE';
    return { id: demoId(200 + index), organizationId: carrier.id, firstName: firstNames[index % firstNames.length],
      lastName: lastNames[index % lastNames.length], workEmail: null, workPhone: null, licenseClass: 'CE',
      licenseExpires: date(365 + index).slice(0, 10), status, baseStatus: status, activeTrip: null, archivedAt: null,
      createdAt: date(-42), updatedAt: date(-2) };
  });
  const listings: DemoListing[] = Array.from({ length: 36 }, (_, index) => {
    const [originCity, originCountry, destinationCity, destinationCountry, cargo] = corridors[index % corridors.length];
    const pickup = index === 0 ? 3 : 4 + index % 12;
    return { id: demoId(300 + index), owner: shipper, version: 1, status: index === 34 ? 'DRAFT' : index === 35 ? 'BOOKED' : 'PUBLISHED',
      publishedAt: index === 34 ? null : date(-1, 10 - index / 24), savedBy: index === 1 ? [carrier.id] : [],
      terms: { title: `${cargo} · ${originCity}–${destinationCity} · ${String(index + 1).padStart(2, '0')}`, originCity,
        originCountry, destinationCity, destinationCountry, pickup: { start: date(pickup, 6), end: date(pickup, 10) },
        delivery: { start: date(pickup + 3, 6), end: date(pickup + 3, 13) }, category: cargo,
        description: cargo, weightKg: index === 0 ? 20000 : 9800 + (index % 11) * 1050, volumeM3: null,
        pallets: 18 + index % 10, vehicleType: 'TRACTOR', trailerKind: index % 5 === 2 ? 'REEFER' : 'CURTAINSIDER',
        mode: index % 4 === 3 ? 'LTL' : 'FTL', temperatureC: null, adr: false, equipment: null,
        price: index === 0 ? '3000.00' : String(2450 + index * 44), currency: 'EUR', taxBasis: 'NET',
        paymentDays: 30, deadline: date(pickup - 1, 12), conditions: null,
        originAddress: null, destinationAddress: null, contact: null, privateNote: null } };
  });
  // Customize indices 31..33 for Sprint 08 matching & return-corridor scenarios while preserving total 34 published listings
  listings[31] = {
    id: demoId(331), owner: shipper, version: 1, status: 'PUBLISHED', publishedAt: date(-1, 6), savedBy: [],
    terms: {
      title: 'Return industrial pallets · München–İstanbul',
      originCity: 'München', originCountry: 'DE', destinationCity: 'İstanbul', destinationCountry: 'TR',
      pickup: { start: date(2, 12), end: date(2, 16) }, delivery: { start: date(5, 10), end: date(5, 16) },
      category: 'Return components', description: 'Return corridor demo load (fictional)',
      weightKg: 16500, volumeM3: 72, pallets: 26, vehicleType: 'TRACTOR', trailerKind: 'CURTAINSIDER',
      mode: 'FTL', temperatureC: null, adr: false, equipment: 'Curtainsider',
      price: '2550.00', currency: 'EUR', taxBasis: 'NET', paymentDays: 30,
      deadline: date(2, 6), conditions: null, originAddress: null, destinationAddress: null, contact: null, privateNote: null,
    },
  };
  listings[32] = {
    id: demoId(332), owner: shipper, version: 1, status: 'PUBLISHED', publishedAt: date(-1, 4), savedBy: [],
    terms: {
      title: 'Urgent express fasteners · İstanbul–Wien',
      originCity: 'İstanbul', originCountry: 'TR', destinationCity: 'Wien', destinationCountry: 'AT',
      pickup: { start: new Date(Date.parse(anchor) + 18 * 3_600_000).toISOString(), end: new Date(Date.parse(anchor) + 22 * 3_600_000).toISOString() },
      delivery: { start: date(3, 8), end: date(3, 14) },
      category: 'Priority machinery', description: 'Urgent deadline demo load (fictional)',
      weightKg: 18500, volumeM3: 68, pallets: 24, vehicleType: 'TRACTOR', trailerKind: 'CURTAINSIDER',
      mode: 'FTL', temperatureC: null, adr: false, equipment: null,
      price: '2780.00', currency: 'EUR', taxBasis: 'NET', paymentDays: 21,
      deadline: new Date(Date.parse(anchor) + 10 * 3_600_000).toISOString(),
      conditions: null, originAddress: null, destinationAddress: null, contact: null, privateNote: null,
    },
  };
  listings[33] = {
    id: demoId(333), owner: shipper, version: 1, status: 'PUBLISHED', publishedAt: date(-1, 2), savedBy: [],
    terms: {
      title: 'Temperature + ADR chemicals · Milano–İstanbul',
      originCity: 'Milano', originCountry: 'IT', destinationCity: 'İstanbul', destinationCountry: 'TR',
      pickup: { start: date(4, 7), end: date(4, 11) }, delivery: { start: date(7, 9), end: date(7, 15) },
      category: 'Chemical cold-chain', description: 'Requires ADR verification & reefer (fictional)',
      weightKg: 14000, volumeM3: 55, pallets: 20, vehicleType: 'TRACTOR', trailerKind: 'REEFER',
      mode: 'FTL', temperatureC: 4, adr: true, equipment: 'Reefer',
      price: '3350.00', currency: 'EUR', taxBasis: 'NET', paymentDays: 30,
      deadline: date(3, 18), conditions: null, originAddress: null, destinationAddress: null, contact: null, privateNote: null,
    },
  };
  const freight = [0, 1, 2, 3, 4, 5, 6].map(index => {
    const row = demoFreight(listings[index === 1 ? 35 : index], carrier.id, date(-6), demoId(400 + index));
    return { ...row, pickupDate: date(index - 2).slice(0, 10), distanceKm: index === 0 ? 1800 : null };
  });
  const trips: Trip[] = freight.slice(0, 4).map((load, index) => {
    const status = (['COMPLETED', 'IN_TRANSIT', 'LOADING', 'PLANNED'] as const)[index];
    const vehicle = vehicles[index], trailer = vehicles[16 + index], driver = drivers[index];
    const pickup = date(index - 2, 6), delivery = date(index + 1, 11);
    const reference = 'DEMO-T' + (index + 1);
    const id = demoId(500 + index);
    if (status === 'IN_TRANSIT' || status === 'LOADING') {
      vehicle.status = 'ON_TRIP';
      vehicle.activeTrip = { id, reference };
      trailer.status = 'ON_TRIP';
      trailer.activeTrip = { id, reference };
      driver.status = 'ON_TRIP';
      driver.activeTrip = { id, reference, plate: vehicle.plate };
    }
    return { id, organizationId: carrier.id, reference, status, freightId: load.id, vehicleId: vehicle.id, trailerId: trailer.id,
      driverId: driver.id, plannedPickup: pickup, plannedDelivery: delivery, requiredEquipment: null, note: null,
      snapshot: load, vehiclePlate: vehicle.plate, trailerPlate: trailer.plate, driverName: driver.firstName + ' ' + driver.lastName,
      warnings: [], startedAt: status === 'PLANNED' ? null : pickup, deliveredAt: status === 'COMPLETED' ? date(-1, 13) : null,
      startKm: status === 'PLANNED' ? null : vehicle.odometerKm, endKm: status === 'COMPLETED' ? 84240 : null,
      version: 1, createdAt: date(-6), updatedAt: date(-1),
      events: [{ id: demoId(600 + index), actorId: carrier.id, previous: null, next: status, reason: null, recordedAt: date(-1) }] };
  });
  const bids: Bid[] = [[0, rival], [1, carrier], [1, rival], [35, carrier]].map(([index, company], sequence) => {
    const listing = listings[index as number];
    const terms = demoBidTerms(listing.terms, String(2890 + sequence * 85));
    return { id: demoId(700 + sequence), listingId: listing.id, listingTitle: listing.terms.title, carrier: company as Company,
      mine: false, status: sequence === 3 ? 'SELECTED' : 'SUBMITTED', version: 1, listingVersion: 1, authorParty: 'CARRIER',
      terms, revisions: [{ version: 1, listingVersion: 1, authorParty: 'CARRIER', terms, createdAt: date(-1, 12) }] };
  });
  const bookings: DemoState['bookings'] = [{ id: demoId(780), listingId: listings[35].id, bidId: bids[3].id,
    bidVersion: 1, listingVersion: 1, carrier, shipper, status: 'CONFIRMED', expiresAt: date(1), selectedAt: date(-4),
    confirmedAt: date(-3), freightId: freight[1].id, terms: bids[3].terms, listing: listings[35].terms,
    privateTerms: undefined, transportStatus: 'IN_TRANSIT' }];
  const threads: Thread[] = [listings[0], listings[1], listings[35]].map((row, index) => ({
    id: demoId(800 + index), listingId: row.id, listingTitle: row.terms.title, parties: [carrier, shipper],
    messages: [
      { id: demoId(810 + index), senderId: carrier.id, body: 'Please confirm the loading window.', createdAt: date(-1, 7), readAt: date(-1, 8) },
      { id: demoId(820 + index), senderId: shipper.id, body: 'The loading window in the listing is confirmed.', createdAt: date(-1, 9), readAt: null },
    ],
  }));
  const entries: DemoState['entries'] = [
    { id: demoId(900), tripId: trips[0].id, kind: 'REVENUE', category: 'FREIGHT', currency: 'EUR', amount: '3000.00' },
    { id: demoId(901), tripId: trips[0].id, kind: 'COST', category: 'FUEL', currency: 'EUR', amount: '940.00' },
    { id: demoId(902), tripId: trips[0].id, kind: 'COST', category: 'TOLL', currency: 'EUR', amount: '322.00' },
    { id: demoId(903), tripId: trips[0].id, kind: 'COST', category: 'DRIVER', currency: 'EUR', amount: '420.00' },
    { id: demoId(904), tripId: trips[0].id, kind: 'COST', category: 'OFFICE', currency: 'EUR', amount: '1098.00' },
  ].map(row => ({ ...row, transactionOn: date(-1).slice(0, 10), reversedAt: null, reversalReason: null,
    details: { id: row.id, category: row.category, quantity: '1', unitPrice: row.amount, unit: 'trip', currency: 'EUR',
      description: 'P02 · Demo', classification: 'ECONOMIC', transactionOn: date(-1).slice(0, 10),
      source: { label: 'Demo', evidence: 'C' } } } as DemoState['entries'][number]));
  return { anchor, role: 'carrier', vehicles, odometer: {}, drivers, freight, trips, listings, bids, bookings, threads, entries,
    estimates: [], profiles: [], templates: [], quotes: [], bidEstimateLinks: {}, notices: [
      { id: demoId(850), companyId: carrier.id, kind: 'MESSAGE_RECEIVED', resourceId: threads[0].id, createdAt: date(-1, 9), readAt: null },
      { id: demoId(851), companyId: shipper.id, kind: 'BID_SUBMITTED', resourceId: bids[0].id, createdAt: date(-1, 12), readAt: null },
    ] };
}
