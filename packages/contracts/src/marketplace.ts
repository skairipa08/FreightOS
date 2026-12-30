import { consignment, deliveryRedirect } from './consolidation';
import { z } from 'zod';
import { country, idSchema, pageQuerySchema } from './index';
import { calculationBase, calculationResult, financeCurrency } from './finance';
import { trailerKind } from './catalog';
import { vehicleTypeSchema } from './vehicles';

export const marketStatus = z.enum(['DRAFT','PUBLISHED','PAUSED','RESERVED','BOOKED','EXPIRED','CANCELLED','CLOSED']);
export const marketBidStatus = z.enum(['SUBMITTED','COUNTERED','REVISED','WITHDRAWN','REJECTED','SELECTED','ACCEPTED','EXPIRED','STALE']);
const instant = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().min(1).max(max);
const optional = <T extends z.ZodType>(schema: T) => schema.nullable().default(null);
export const marketPrice = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/);
const positivePrice = marketPrice.refine(value => Number(value) > 0);
const version = z.number().int().positive().max(2147483647);
const taxBasis = z.enum(['NET','GROSS']);
export const marketWindow = z.strictObject({ start: instant, end: instant }).refine(row => Date.parse(row.start) <= Date.parse(row.end));
const publicMarketFields = {
  borderCrossing: text(120).optional(),
  shipment: consignment.optional(),
  title: text(120), originCountry: country, originCity: text(120), destinationCountry: country, destinationCity: text(120),
  pickup: marketWindow, delivery: marketWindow, category: text(80), description: text(600), weightKg: z.number().int().min(1).max(100000),
  volumeM3: optional(z.number().positive().max(500)), pallets: optional(z.number().int().positive().max(150)),
  vehicleType: optional(vehicleTypeSchema.exclude(['TRAILER'])), trailerKind: optional(trailerKind), mode: z.enum(['FTL','LTL']),
  temperatureC: optional(z.number().min(-100).max(100)), adr: optional(z.boolean()), equipment: optional(text(80)),
  price: optional(positivePrice), currency: financeCurrency, taxBasis, paymentDays: optional(z.number().int().min(0).max(365)),
  deadline: instant, conditions: optional(text(800)),
};
export const publicMarketTerms = z.object(publicMarketFields);
export const marketTerms = z.strictObject({
  ...publicMarketFields, originAddress: optional(text(240)), destinationAddress: optional(text(240)),
  contact: optional(text(240)), privateNote: optional(text(600)),
}).superRefine((row,ctx)=>{
  const s=row.shipment;
  if(!s) return;
  const kg=s.lines.reduce((n,l)=>n+l.quantity*l.kg,0);
  const volume=s.lines.reduce((n,l)=>n+(l.sizeMm ? l.quantity*l.sizeMm[0]*l.sizeMm[1]*l.sizeMm[2]/1e9 : 0),0);
  const pallets=s.lines.reduce((n,l)=>n+(l.unit==='PALLET'?l.quantity:0),0);
  if(Math.abs(kg-row.weightKg)>0.00001 || (s.shared && row.mode!=='LTL')
    || (row.volumeM3!==null && volume>row.volumeM3+1e-7)
    || (row.pallets!==null && pallets!==row.pallets)
    || (s.quote?.basis==='PALLET' && !pallets) || (s.quote?.basis==='M3' && !row.volumeM3)
    || (s.quote?.basis==='LDM' && !s.loadingMetres))
    ctx.addIssue({code:'custom',path:['shipment'],message:'Check package totals, shared consent and billing units'});
}).refine(row => Date.parse(row.deadline) <= Date.parse(row.pickup.start)
  && Date.parse(row.pickup.end) < Date.parse(row.delivery.start), { path: ['deadline'] });

export const marketCreate = z.strictObject({
  id: idSchema, terms: marketTerms, freightId: idSchema.optional(), recipientId: idSchema.optional(),
});
export const marketEdit = z.strictObject({ version, terms: marketTerms });
export const marketChange = z.strictObject({ version, status: z.enum(['PUBLISHED','PAUSED','CANCELLED','CLOSED']) });
export const marketCompany = z.object({ id: idSchema, name: text(120), verified: z.boolean() });
export const marketRouteEstimate = z.object({
  provider: z.enum(['PTV_LOGISTICS', 'HERE', 'CUSTOM']),
  loadedMeters: z.number().int().positive().max(9_999_999_999),
  drivingMinutes: z.number().int().positive().max(599_999_999),
  validUntil: instant,
});
export const marketListing = z.object({
  id: idSchema, owner: marketCompany, version, status: marketStatus, direct: z.boolean(), mine: z.boolean(),
  terms: publicMarketTerms, privateTerms: z.object({ originAddress: optional(text(240)), destinationAddress: optional(text(240)),
    contact: optional(text(240)), privateNote: optional(text(600)) }).optional(),
  publishedAt: instant.nullable(), saved: z.boolean(), recipient: marketCompany.optional(),
  routeEstimate: marketRouteEstimate.nullable().optional(),
  myBidStatus: marketBidStatus.optional(),
});
const queryAmount = marketPrice.transform(Number).optional();
export const marketQuery = pageQuerySchema.extend({
  view: z.enum(['open','mine','saved','requests']).default('open'),
  originCountry: country.optional(), destinationCountry: country.optional(), originCity: text(120).optional(), destinationCity: text(120).optional(),
  pickupOn: z.iso.date().optional(), publishedSince: z.iso.date().optional(), mode: z.enum(['FTL','LTL']).optional(),
  vehicleType: vehicleTypeSchema.exclude(['TRAILER']).optional(), trailerKind: trailerKind.optional(), category: text(80).optional(),
  body:consignment.shape.body, maxVolume:z.coerce.number().positive().max(500).optional(),
  maxPallets:z.coerce.number().int().positive().max(150).optional(),
  minWeight: z.string().regex(/^\d{1,6}$/).transform(Number).optional(), maxWeight: z.string().regex(/^\d{1,6}$/).transform(Number).optional(),
  minPrice: queryAmount, maxPrice: queryAmount, currency: financeCurrency.optional(),
  sort: z.enum(['newest','pickup','price']).default('newest'),
}).refine(row => (!(row.minPrice !== undefined || row.maxPrice !== undefined || row.sort === 'price') || row.currency)
  && (row.minPrice ?? 0) <= (row.maxPrice ?? Infinity) && (row.minWeight ?? 0) <= (row.maxWeight ?? Infinity), { path: ['currency'] });
export const marketPage = z.object({ items: marketListing.array(), page: z.number().int(), limit: z.number().int(), total: z.number().int() });
export const marketProfile = z.object({ enabled: z.boolean(), shipper: z.boolean(), carrier: z.boolean(), verified: z.boolean() });
export const marketSave = z.strictObject({ saved: z.boolean() });
export type MarketTerms = z.infer<typeof marketTerms>;
export type MarketQuery = z.infer<typeof marketQuery>;

export const marketBidTerms = z.strictObject({
  price: positivePrice, currency: financeCurrency, taxBasis,
  pickupAt: instant, deliveryAt: instant, validUntil: instant,
  vehicleType: optional(vehicleTypeSchema.exclude(['TRAILER'])), trailerKind: optional(trailerKind),
  paymentDays: optional(z.number().int().min(0).max(365)), conditions: optional(text(800)), note: optional(text(600)),
}).refine(row => Date.parse(row.validUntil) <= Date.parse(row.pickupAt) && Date.parse(row.pickupAt) < Date.parse(row.deliveryAt),
  { path: ['deliveryAt'] });
export const marketBidWrite = z.strictObject({ requestKey: idSchema, listingVersion: version, terms: marketBidTerms, estimateId: idSchema.optional() });
export const marketBidRevise = marketBidWrite.safeExtend({ version });
export const marketBidChange = z.strictObject({ version, status: z.enum(['WITHDRAWN','REJECTED','ACCEPTED']) });
export const marketBid = z.object({
  priorRating: z.object({ average: z.number().min(1).max(5), count: z.number().int().positive() }).optional(),
  id: idSchema, listingId: idSchema, listingTitle: text(120), carrier: marketCompany, mine: z.boolean(),
  status: marketBidStatus, version, listingVersion: version, authorParty: z.enum(['SHIPPER','CARRIER']), terms: marketBidTerms,
  revisions: z.array(z.object({ version, listingVersion: version, authorParty: z.enum(['SHIPPER','CARRIER']), terms: marketBidTerms, createdAt: instant })),
});
export const marketSelection = z.strictObject({ id: idSchema, version, listingVersion: version });
export const marketConfirmation = z.strictObject({ version, confirm: z.boolean() });
export const marketFeedback = z.strictObject({
  score: z.number().int().min(1).max(5),
  comment: text(500).refine(value => !/[<>\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)).nullable(),
});
export const marketBooking = z.object({
  feedback: z.object({
    sent: marketFeedback.nullable(), received: marketFeedback.nullable(),
  }).optional(),
  id: idSchema, listingId: idSchema, bidId: idSchema, bidVersion: version, listingVersion: version,
  carrier: marketCompany, shipper: marketCompany, status: z.enum(['PENDING','CONFIRMED','REJECTED','EXPIRED']),
  expiresAt: instant, selectedAt: instant, confirmedAt: instant.nullable(), freightId: idSchema.nullable(),
  terms: marketBidTerms, listing: publicMarketTerms, privateTerms: marketListing.shape.privateTerms,
  redirect:deliveryRedirect.optional(),
  rescheduledAt:z.iso.datetime().optional(),
  handlingHistory:z.array(z.object({
    at:z.iso.datetime(), pickup:z.boolean(), quantities:z.number().int().nonnegative().array(),
    remaining:z.number().int().nonnegative().array().optional(),
    damaged:z.number().int().nonnegative().array().optional(),
    missing:z.number().int().nonnegative().array().optional(),
    outcome:z.enum(['OK','REFUSED','PARTIAL','DAMAGED','MISSING']), proof:z.boolean()
  })).optional(),
  transportStatus: z.enum(['DRAFT','PLANNED','LOADING','IN_TRANSIT','DELIVERED','COMPLETED','CANCELLED']).nullable(),
});
export const carrierPerformance = z.object({
  bookings: z.number().int(), onTime: z.number().int(), late: z.number().int(), cancelled: z.number().int(),
  ratings: z.number().int(), average: z.number().nullable(), score: z.number().int().nullable(),
});
export const marketBookingPage = z.object({
  items: marketBooking.array(), hasMore: z.boolean(), focus: marketBooking.nullable(),
});

export type MarketBidWrite = z.infer<typeof marketBidWrite>;
export type MarketBidTerms = z.infer<typeof marketBidTerms>;

export const marketQuoteInput = calculationBase.omit({ id: true, freightId: true, tripId: true }).extend({
  id: idSchema, listingVersion: version,
});
export const marketQuote = z.object({ id: idSchema, listingId: idSchema, listingVersion: version, result: calculationResult });
export const marketTemplateInput = z.strictObject({ id: idSchema, listingId: idSchema, name: text(120) });
export const marketTemplate = z.object({ id: idSchema, name: text(120), createdAt: instant });
export const marketTemplateUse = z.strictObject({ id: idSchema, pickup: marketWindow, delivery: marketWindow, deadline: instant });
export const marketMessageInput = z.strictObject({ id: idSchema, body: text(2000).refine(value => !/[<>\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) });
export const marketMessage = z.object({ id: idSchema, body: text(2000), mine: z.boolean(), createdAt: instant, readAt: instant.nullable() });
export const marketConversation = z.object({ id: idSchema, listingId: idSchema, listingTitle: text(120), participant: marketCompany, unread: z.number().int() });
export const marketNotice = z.object({ id: idSchema, kind: z.string(), resourceId: idSchema, createdAt: instant, readAt: instant.nullable() });
export const marketMetrics = z.object({ listings: z.number(), inbound: z.number(), outbound: z.number(), pending: z.number(), confirmed: z.number(), unread: z.number() });
export const marketAck = z.strictObject({ read: z.literal(true) });
export type MarketQuoteInput = z.infer<typeof marketQuoteInput>;
