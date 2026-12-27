import type { DemoManifest } from './manifest';
import type {
  CmrDocumentView,
  CustomerTrackingLinkView,
  DocumentExtractionJobView,
  DocumentInvoiceView,
  DocumentRequirementRuleView,
  DocumentRetentionPolicyView,
  DocumentView,
  Driver,
  EpodRecordView,
  Freight,
  MarketBidTerms,
  MarketTerms,
  Trip,
  Vehicle,
  WaitDisputeCaseView,
  marketBid,
  marketBooking,
  marketCompany,
  marketConversation,
  marketMessage,
  marketNotice,
  marketQuote,
  marketTemplate,
  entryView,
  estimateView,
  odometerRecordSchema,
  profileView,
} from '@freightos/contracts';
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
  manifests?: DemoManifest[];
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
  documents: DocumentView[];
  requirementRules: DocumentRequirementRuleView[];
  retentionPolicies: DocumentRetentionPolicyView[];
  extractions: DocumentExtractionJobView[];
  cmrs: CmrDocumentView[];
  epods: EpodRecordView[];
  invoices: DocumentInvoiceView[];
  waitDisputes: WaitDisputeCaseView[];
  trackingLinks: CustomerTrackingLinkView[];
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
  vehicles[14]={...vehicles[14],payloadKg:1000,volumeM3:10,model:'Panel 10 m³',
    registeredTechnical:{energy:'DIESEL',curbKg:2000,maxGrossKg:3200,maxCombinationKg:null,heightMm:null,
      axleConfiguration:null,trailerKind:null,space:{body:'PANEL',source:'Demo',operatingTareKg:2000,equipment:[]}}};
  for(const [i,title] of ['Bursa · A','Gemlik · B','Nilüfer · C'].entries()){
    const kg=[600,400,100][i];
    const pickupAt=date(6,7+i),deliveryAt=date(6,12+i);
    const listing={...listings[0].terms,title,originCity:title.split(' ·')[0],originCountry:'TR',
      destinationCity:['Gebze','Pendik','Tuzla'][i],destinationCountry:'TR',mode:'LTL' as const,weightKg:kg,
      volumeM3:[4,5,2][i],pallets:null,vehicleType:'VAN' as const,trailerKind:null,temperatureC:null,adr:false,equipment:null,
      pickup:{start:pickupAt,end:pickupAt},delivery:{start:deliveryAt,end:deliveryAt},
      shipment:{shared:true,body:'PANEL' as const,lines:[{quantity:2,unit:'CARTON' as const,kg:kg/2,rotate:false,stackable:false}],
        handling:[],segregation:'GENERAL' as const,pickupMinutes:15,deliveryMinutes:15}};
    bookings.push({...bookings[0],id:demoId(4781+i),listingId:demoId(4791+i),bidId:demoId(4801+i),listing,
      terms:{...bookings[0].terms,validUntil:date(4),pickupAt,deliveryAt,price:['170','115','55'][i],currency:'EUR',taxBasis:'NET',vehicleType:'VAN',trailerKind:null},
      transportStatus:null,freightId:demoId(4901+i)});
  }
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
    ],
    ...seedDemoDocuments(anchor, carrier.id, shipper.id, vehicles, drivers, trips) };
}

function seedDemoDocuments(
  anchor: string,
  carrierId: string,
  shipperId: string,
  vehicles: Vehicle[],
  drivers: Driver[],
  trips: Trip[],
): Pick<
  DemoState,
  | 'documents'
  | 'requirementRules'
  | 'retentionPolicies'
  | 'extractions'
  | 'cmrs'
  | 'epods'
  | 'invoices'
  | 'waitDisputes'
  | 'trackingLinks'
> {
  const date = (days: number) =>
    new Date(Date.parse(anchor.slice(0, 10)) + days * 86_400_000).toISOString();
  const ymd = (days: number) => date(days).slice(0, 10);
  const actorId = demoId(10);

  const documents: DocumentView[] = [
    {
      id: demoId(1100),
      organizationId: carrierId,
      category: 'VEHICLE_REGISTRATION',
      title: 'Demo Tractor Registration · DEMO 110',
      documentNumber: 'TR-REG-110',
      issuingAuthority: 'Demo Registry Authority',
      issueDate: ymd(-300),
      validFrom: ymd(-300),
      validUntil: ymd(240),
      status: 'ACTIVE',
      verificationStatus: 'VERIFIED',
      verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
      verifiedById: actorId,
      verifiedAt: date(-10),
      verificationNote: 'Verified in demo fixture',
      verifiedAmount: null,
      verifiedCurrency: null,
      verifiedTaxBasis: null,
      currentVersionNumber: 1,
      containsPersonalData: false,
      retentionUntil: date(1825),
      anonymizedAt: null,
      version: 1,
      createdById: actorId,
      createdAt: date(-20),
      updatedAt: date(-10),
      versions: [
        {
          id: demoId(1101),
          documentId: demoId(1100),
          versionNumber: 1,
          originalFileName: 'demo-tractor-reg.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2048,
          contentHash: 'a'.repeat(64),
          storageProvider: 'DEMO_SESSION',
          scanStatus: 'SCAN_UNAVAILABLE',
          quarantined: false,
          quarantineReleasedAt: date(-10),
          quarantineReleasedById: actorId,
          scanDetail: 'Released in demo fixture',
          scannedAt: null,
          uploadedById: actorId,
          createdAt: date(-20),
        },
      ],
      links: [{ id: demoId(1102), documentId: demoId(1100), entityKind: 'VEHICLE', entityId: vehicles[0].id, stopSequence: null, createdAt: date(-20) }],
      shares: [],
    },
    {
      id: demoId(1110),
      organizationId: carrierId,
      category: 'DRIVER_LICENSE',
      title: 'Demo Driver Licence (Expiring Soon)',
      documentNumber: 'DL-DEMO-200',
      issuingAuthority: 'Demo Licensing Office',
      issueDate: ymd(-1000),
      validFrom: ymd(-1000),
      validUntil: ymd(12),
      status: 'ACTIVE',
      verificationStatus: 'PENDING_REVIEW',
      verificationSourceLevel: 'NONE',
      verifiedById: null,
      verifiedAt: null,
      verificationNote: null,
      verifiedAmount: null,
      verifiedCurrency: null,
      verifiedTaxBasis: null,
      currentVersionNumber: 1,
      containsPersonalData: true,
      retentionUntil: date(1825),
      anonymizedAt: null,
      version: 1,
      createdById: actorId,
      createdAt: date(-12),
      updatedAt: date(-12),
      versions: [
        {
          id: demoId(1111),
          documentId: demoId(1110),
          versionNumber: 1,
          originalFileName: 'demo-driver-license.png',
          mimeType: 'image/png',
          sizeBytes: 4096,
          contentHash: 'b'.repeat(64),
          storageProvider: 'DEMO_SESSION',
          scanStatus: 'SCAN_UNAVAILABLE',
          quarantined: true,
          quarantineReleasedAt: null,
          quarantineReleasedById: null,
          scanDetail: 'Unscanned demo upload (quarantined)',
          scannedAt: null,
          uploadedById: actorId,
          createdAt: date(-12),
        },
      ],
      links: [{ id: demoId(1112), documentId: demoId(1110), entityKind: 'DRIVER', entityId: drivers[0].id, stopSequence: null, createdAt: date(-12) }],
      shares: [],
    },
    {
      id: demoId(1120),
      organizationId: carrierId,
      category: 'FUEL_RECEIPT',
      title: 'Demo Fuel Invoice · Kapıkule Station',
      documentNumber: 'FUEL-2026-0091',
      issuingAuthority: 'Demo Energy Co.',
      issueDate: ymd(-2),
      validFrom: null,
      validUntil: null,
      status: 'ACTIVE',
      verificationStatus: 'UNVERIFIED',
      verificationSourceLevel: 'NONE',
      verifiedById: null,
      verifiedAt: null,
      verificationNote: null,
      verifiedAmount: null,
      verifiedCurrency: null,
      verifiedTaxBasis: null,
      currentVersionNumber: 1,
      containsPersonalData: false,
      retentionUntil: date(3650),
      anonymizedAt: null,
      version: 1,
      createdById: actorId,
      createdAt: date(-2),
      updatedAt: date(-2),
      versions: [
        {
          id: demoId(1121),
          documentId: demoId(1120),
          versionNumber: 1,
          originalFileName: 'demo-fuel-invoice.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 3200,
          contentHash: 'c'.repeat(64),
          storageProvider: 'DEMO_SESSION',
          scanStatus: 'SCAN_UNAVAILABLE',
          quarantined: false,
          quarantineReleasedAt: date(-2),
          quarantineReleasedById: actorId,
          scanDetail: 'Released in demo fixture',
          scannedAt: null,
          uploadedById: actorId,
          createdAt: date(-2),
        },
      ],
      links: [{ id: demoId(1122), documentId: demoId(1120), entityKind: 'TRIP', entityId: trips[0].id, stopSequence: null, createdAt: date(-2) }],
      shares: [],
    },
  ];

  const requirementRules: DocumentRequirementRuleView[] = [
    {
      id: demoId(1200),
      organizationId: null,
      ruleKey: 'SYS_VEHICLE_REGISTRATION',
      ruleVersion: 1,
      scopeKind: 'VEHICLE',
      countryCode: null,
      requiredCategory: 'VEHICLE_REGISTRATION',
      conditionExpr: {},
      expiringWarningDays: 30,
      legalSource: 'EU Reg. 1071/2009 & National Road Transport Law',
      effectiveFrom: '2025-01-01',
      isActive: true,
    },
    {
      id: demoId(1201),
      organizationId: null,
      ruleKey: 'SYS_VEHICLE_INSURANCE',
      ruleVersion: 1,
      scopeKind: 'VEHICLE',
      countryCode: null,
      requiredCategory: 'INSURANCE_CERTIFICATE',
      conditionExpr: {},
      expiringWarningDays: 30,
      legalSource: 'Motor Third-Party Liability Directive 2009/103/EC',
      effectiveFrom: '2025-01-01',
      isActive: true,
    },
    {
      id: demoId(1202),
      organizationId: null,
      ruleKey: 'SYS_DRIVER_LICENSE',
      ruleVersion: 1,
      scopeKind: 'DRIVER',
      countryCode: null,
      requiredCategory: 'DRIVER_LICENSE',
      conditionExpr: {},
      expiringWarningDays: 30,
      legalSource: 'Directive 2006/126/EC on Driving Licences',
      effectiveFrom: '2025-01-01',
      isActive: true,
    },
    {
      id: demoId(1203),
      organizationId: null,
      ruleKey: 'SYS_DRIVER_ADR',
      ruleVersion: 1,
      scopeKind: 'DRIVER',
      countryCode: null,
      requiredCategory: 'ADR_CERTIFICATE',
      conditionExpr: { adrRequired: true },
      expiringWarningDays: 30,
      legalSource: 'UNECE ADR Agreement Ch. 8.2',
      effectiveFrom: '2025-01-01',
      isActive: true,
    },
  ];

  const cmrs: CmrDocumentView[] = [
    {
      id: demoId(1300),
      organizationId: carrierId,
      tripId: trips[1].id,
      freightId: trips[1].freightId,
      bookingId: null,
      documentId: null,
      cmrNumber: 'DEMO-CMR-2026-0001',
      status: 'PARTIALLY_SIGNED',
      legalValidityStatus: 'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE',
      locale: 'tr',
      currentRevision: 1,
      art5ProcedureAgreed: true,
      art5AgreementAt: date(-3),
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'IT',
      cancelledAt: null,
      cancelledReason: null,
      version: 1,
      createdById: actorId,
      createdAt: date(-3),
      updatedAt: date(-2),
      revisions: [
        {
          id: demoId(1301),
          cmrId: demoId(1300),
          revisionNumber: 1,
          contentHash: 'd'.repeat(64),
          amendmentReason: null,
          createdById: actorId,
          createdAt: date(-3),
          particulars: {
            placeOfIssue: 'Bursa',
            dateOfIssue: ymd(-3),
            consignor: { name: 'Bosphorus Assembly', address: 'OSB Cad. 10', city: 'Bursa', postalCode: '16140', country: 'TR', taxOrRegNo: '', contact: '' },
            carrier: { name: 'Marmara Atlas Transport', address: 'Lojistik Cad. 44', city: 'İstanbul', postalCode: '34885', country: 'TR', taxOrRegNo: '', contact: '' },
            placeOfTakingOver: 'Bursa, TR',
            dateOfTakingOver: ymd(-1),
            placeOfDelivery: 'Milano, IT',
            consignee: { name: 'Milano Industrial Hub', address: 'Via Logistica 9', city: 'Milano', postalCode: '20100', country: 'IT', taxOrRegNo: '', contact: '' },
            goodsNatureAndMethodOfPacking: trips[1].snapshot.cargo,
            numberOfPackages: 22,
            marksAndNumbers: 'DEMO-MK-01..22',
            grossWeightKg: trips[1].snapshot.weightKg,
            volumeM3: 64,
            carrierChargesAndTerms: 'Prepaid / DAP Milano',
            customsAndFormalitiesInstructions: 'T1 transit document attached',
            cmrConventionParamountStatement: true,
            dangerousGoods: { isDangerousGoods: false },
            cashOnDeliveryAmount: null,
            cashOnDeliveryCurrency: null,
            declaredValueAmount: null,
            declaredValueCurrency: null,
            agreedFreightAmount: '2890.00',
            agreedFreightCurrency: 'EUR',
            agreedDeliveryTimeLimit: null,
            transshipmentProhibited: false,
            attachedDocumentsList: ['DEMO-INV-01'],
            specialAgreements: '',
            reservationsAndObservations: '',
            vehicleRegistrationPlate: trips[1].vehiclePlate,
            trailerRegistrationPlate: trips[1].trailerPlate ?? null,
            driverName: trips[1].driverName,
          },
          signatures: [
            {
              id: demoId(1302),
              organizationId: carrierId,
              cmrId: demoId(1300),
              cmrRevisionId: demoId(1301),
              epodId: null,
              documentVersionId: null,
              targetContentHash: 'd'.repeat(64),
              signerPartyRole: 'CARRIER',
              signerName: 'Deniz Kaya',
              signerAuthority: 'Dispatch Lead',
              signerUserId: actorId,
              signatureMethod: 'USER_APPROVAL',
              providerId: 'INTERNAL_DEMO',
              providerVerificationStatus: 'OPERATIONAL_ONLY',
              consentStatement: 'Carrier dispatch approval on demo CMR',
              drawnSvgOrDataRef: null,
              signedAtUtc: date(-2),
              createdAt: date(-2),
            },
          ],
        },
      ],
      legalEvaluation: {
        legalValidityStatus: 'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE',
        treatyRef: 'UNTC_XI_B_11_b',
        treatySnapshotDate: '2026-12-11',
        originIsContractingParty: true,
        destinationIsContractingParty: true,
        art6Validation: { valid: true, missingMandatory: [], missingConditional: [], warnings: [] },
        art3SignatureReliability: 'OPERATIONAL_APPROVAL_ONLY',
        reasons: ['ECMR_ART3_QUALIFIED_TSP_SIGNATURE_REQUIRED_BLOCKED_EXTERNAL_PROVIDER'],
      },
    },
  ];

  const epods: EpodRecordView[] = [
    {
      id: demoId(1400),
      organizationId: carrierId,
      tripId: trips[0].id,
      stopSequence: 1,
      revisionNumber: 1,
      isCurrent: true,
      parentEpodId: null,
      documentId: null,
      deliveryStatus: 'DELIVERED_CLEAN',
      verificationStatus: 'VERIFIED',
      recipientName: 'H. Müller (Demo)',
      recipientRole: 'Receiving Clerk',
      deliveredAtUtc: date(-1),
      expectedQuantity: 24,
      deliveredQuantity: 24,
      damagedQuantity: 0,
      missingQuantity: 0,
      unitLabel: 'pallet',
      reservations: null,
      remarks: 'Demo clean delivery fixture',
      geoConsentGiven: false,
      geoLat: null,
      geoLng: null,
      geoAccuracyM: null,
      version: 1,
      recordedById: actorId,
      verifiedById: actorId,
      verifiedAt: date(-1),
      createdAt: date(-1),
      updatedAt: date(-1),
      photos: [],
      signatures: [],
    },
  ];

  const invoices: DocumentInvoiceView[] = [
    {
      id: demoId(1500),
      organizationId: carrierId,
      documentId: demoId(1120),
      status: 'ACTIVE',
      direction: 'PAYABLE',
      issuerName: 'Demo Energy Co.',
      issuerNormalized: 'DEMOENERGYCO',
      invoiceNumber: 'FUEL-2026-0091',
      invoiceNumberNormalized: 'FUEL20260091',
      invoiceDate: ymd(-2),
      dueDate: ymd(28),
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '783.33',
      taxAmount: '156.67',
      grossAmount: '940.00',
      fxRateDate: null,
      fxRate: null,
      paymentStatus: 'PARTIALLY_PAID',
      paidAmount: '500.00',
      originalInvoiceId: null,
      isCreditNote: false,
      bookingId: null,
      carrierOrgId: null,
      paymentProofDocumentId: null,
      contentHash: 'e'.repeat(64),
      voidedAt: null,
      voidReason: null,
      createdById: actorId,
      createdAt: date(-2),
      updatedAt: date(-2),
      allocations: [
        {
          id: demoId(1501),
          organizationId: carrierId,
          invoiceId: demoId(1500),
          tripId: trips[0].id,
          financeEntryId: null,
          postedToLedger: true,
          category: 'FUEL',
          allocatedNetAmount: '783.33',
          allocatedTaxAmount: '156.67',
          allocatedGrossAmount: '940.00',
          currency: 'EUR',
          createdById: actorId,
          createdAt: date(-2),
        },
      ],
    },
  ];

  const waitDisputes: WaitDisputeCaseView[] = [
    {
      id: demoId(1600),
      organizationId: carrierId,
      tripId: trips[0].id,
      bookingId: null,
      routeSnapshotId: null,
      linkedFinanceEntryId: null,
      status: 'EVIDENCE_COLLECTED',
      contractFreeWaitMinutes: 120,
      totalRecordedWaitMinutes: 240,
      billableWaitMinutes: 120,
      rateAmount: '45.00',
      rateUnit: 'HOURLY',
      currency: 'EUR',
      claimedAmount: '90.00',
      legalDisclaimer: 'EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION',
      version: 1,
      createdById: actorId,
      createdAt: date(-2),
      updatedAt: date(-2),
      events: [
        {
          id: demoId(1601),
          disputeId: demoId(1600),
          eventKind: 'DELAY_LOGGED',
          waitKind: 'BORDER_CROSSING',
          occurredAtUtc: date(-2),
          endAtUtc: new Date(Date.parse(date(-2)) + 240 * 60_000).toISOString(),
          durationMinutes: 240,
          countsAsLegalRest: false,
          partyRole: 'CARRIER',
          note: 'Kapıkule queue demo log (4h total, 2h free)',
          documentId: null,
          actorId,
          createdAt: date(-2),
        },
      ],
    },
  ];

  const retentionPolicies: DocumentRetentionPolicyView[] = [
    {
      id: demoId(1700),
      organizationId: carrierId,
      category: 'DRIVER_LICENSE',
      retentionDays: 1825,
      anonymizePersonalDataAfterDays: 365,
      legalBasisNote: 'KVKK / GDPR Art. 5 & 17 (Demo fixture)',
      updatedById: actorId,
      updatedAt: date(-10),
    },
  ];

  void shipperId;
  return {
    documents,
    requirementRules,
    retentionPolicies,
    extractions: [],
    cmrs,
    epods,
    invoices,
    waitDisputes,
    trackingLinks: [],
  };
}
