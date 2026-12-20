import { z } from 'zod';
import { idSchema } from './index';

export const driverLinkEventTypeSchema = z.enum([
  'ARRIVED_PICKUP',
  'LOADING_COMPLETE',
  'DEPARTED_PICKUP',
  'ARRIVED_DELIVERY',
  'DELIVERY_COMPLETE',
  'WAITING_START',
  'WAITING_END',
  'NOTE',
]);

export const driverPortalUploadCategorySchema = z.enum([
  'LOADING_PHOTO',
  'UNLOADING_PHOTO',
  'POD',
  'CMR',
  'OTHER',
]);

export const smsDispatchPurposeSchema = z.enum(['DRIVER_LINK', 'DOCUMENT_LINK']);
export const smsDispatchStatusSchema = z.enum(['SANDBOX_QUEUED', 'SENT', 'BLOCKED_PROVIDER', 'FAILED']);

export const createDriverAccessLinkSchema = z.strictObject({
  tripId: idSchema,
  driverId: idSchema.optional(),
  recipientName: z.string().trim().min(1).max(120).optional(),
  recipientPhone: z.string().trim().regex(/^\+?[0-9\s\-()]{8,24}$/).optional(),
  ttlHours: z.number().int().min(1).max(168).default(24),
  maxExchanges: z.number().int().min(1).max(50).default(20),
  sendSmsSandbox: z.boolean().default(false),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const driverAccessLinkViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  tripId: idSchema,
  driverId: idSchema.nullable(),
  recipientName: z.string().nullable(),
  recipientPhoneMasked: z.string().nullable(),
  expiresAt: z.iso.datetime(),
  exchangedAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  exchangeCount: z.number().int(),
  maxExchanges: z.number().int(),
  status: z.enum(['ACTIVE', 'EXPIRED', 'REVOKED']),
  createdAt: z.iso.datetime(),
});

export const driverAccessLinkCreatedSchema = z.object({
  link: driverAccessLinkViewSchema,
  rawToken: z.string(),
  portalPath: z.string(),
  sms: z.object({
    id: idSchema,
    provider: z.string(),
    status: smsDispatchStatusSchema,
    phoneMasked: z.string(),
    sandboxNotice: z.string(),
  }).nullable(),
});

export const sendDocumentSmsSchema = z.strictObject({
  documentId: idSchema,
  recipientPhone: z.string().trim().regex(/^\+?[0-9\s\-()]{8,24}$/),
  idempotencyKey: z.string().trim().min(8).max(120),
});

export const smsDispatchLogViewSchema = z.object({
  id: idSchema,
  tripId: idSchema.nullable(),
  driverAccessLinkId: idSchema.nullable(),
  documentId: idSchema.nullable(),
  purpose: smsDispatchPurposeSchema,
  phoneMasked: z.string(),
  provider: z.string(),
  status: smsDispatchStatusSchema,
  messagePreview: z.string(),
  errorDetail: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const driverTokenExchangeSchema = z.strictObject({
  token: z.string().trim().min(20).max(200),
});

export const driverTripEventInputSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(8).max(160),
  eventType: driverLinkEventTypeSchema,
  occurredAtUtc: z.iso.datetime({ offset: true }),
  note: z.string().trim().max(500).optional(),
  geoConsentGiven: z.boolean().default(false),
  geoLat: z.number().finite().min(-90).max(90).optional(),
  geoLng: z.number().finite().min(-180).max(180).optional(),
  geoAccuracyM: z.number().finite().min(0).max(10000).optional(),
  documentId: idSchema.optional(),
});

export const driverTripEventViewSchema = z.object({
  id: idSchema,
  tripId: idSchema,
  eventType: driverLinkEventTypeSchema,
  occurredAtUtc: z.iso.datetime(),
  receivedAtUtc: z.iso.datetime(),
  note: z.string().nullable(),
  geoConsentGiven: z.boolean(),
  documentId: idSchema.nullable(),
  epodId: idSchema.nullable(),
  waitingMinutes: z.number().int().nullable(),
});

export const driverPortalDocumentMetaSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(8).max(160),
  category: driverPortalUploadCategorySchema,
  originalFileName: z.string().trim().min(1).max(160),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
  base64Content: z.string().min(4).max(8_000_000),
  note: z.string().trim().max(300).optional(),
});

export const driverPortalDocumentViewSchema = z.object({
  id: idSchema,
  category: driverPortalUploadCategorySchema,
  originalFileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  scanStatus: z.string(),
  quarantined: z.boolean(),
  createdAt: z.iso.datetime(),
});

export const driverPortalDeliveryProofSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(8).max(160),
  recipientName: z.string().trim().min(2).max(120),
  recipientRole: z.string().trim().min(1).max(80).default('Teslim Alan'),
  deliveredAtUtc: z.iso.datetime({ offset: true }),
  deliveryStatus: z.enum(['DELIVERED_CLEAN', 'DELIVERED_WITH_RESERVATIONS', 'PARTIAL_DELIVERY', 'REFUSED']),
  deliveredQuantity: z.number().int().nonnegative().max(100000).optional(),
  damagedQuantity: z.number().int().nonnegative().max(100000).optional(),
  missingQuantity: z.number().int().nonnegative().max(100000).optional(),
  reservations: z.string().trim().max(600).optional(),
  remarks: z.string().trim().max(600).optional(),
  photoDocumentIds: z.array(idSchema).max(6).default([]),
  geoConsentGiven: z.boolean().default(false),
  geoLat: z.number().finite().min(-90).max(90).optional(),
  geoLng: z.number().finite().min(-180).max(180).optional(),
  geoAccuracyM: z.number().finite().min(0).max(10000).optional(),
});

export const driverPortalWaitingIntervalSchema = z.object({
  phase: z.enum(['PICKUP', 'DELIVERY', 'MANUAL']),
  startedAtUtc: z.iso.datetime(),
  endedAtUtc: z.iso.datetime(),
  durationMinutes: z.number().int().nonnegative(),
});

/**
 * Intentionally excludes ALL financial fields (rates, prices, margins, invoices, revenue).
 */
export const driverPortalSessionStateSchema = z.object({
  linkId: idSchema,
  expiresAt: z.iso.datetime(),
  trip: z.object({
    id: idSchema,
    reference: z.string(),
    status: z.string(),
    vehiclePlate: z.string(),
    trailerPlate: z.string().nullable(),
    driverName: z.string(),
    originCity: z.string(),
    originCountry: z.string(),
    destinationCity: z.string(),
    destinationCountry: z.string(),
    cargo: z.string(),
    weightKg: z.number().int(),
    plannedPickup: z.iso.datetime(),
    plannedDelivery: z.iso.datetime(),
  }),
  events: z.array(driverTripEventViewSchema),
  documents: z.array(driverPortalDocumentViewSchema),
  waitingIntervals: z.array(driverPortalWaitingIntervalSchema),
  totalWaitingMinutes: z.number().int().nonnegative(),
  legalNotice: z.string(),
});

export type DriverLinkEventType = z.infer<typeof driverLinkEventTypeSchema>;
export type DriverPortalUploadCategory = z.infer<typeof driverPortalUploadCategorySchema>;
export type CreateDriverAccessLinkInput = z.infer<typeof createDriverAccessLinkSchema>;
export type DriverAccessLinkView = z.infer<typeof driverAccessLinkViewSchema>;
export type DriverAccessLinkCreated = z.infer<typeof driverAccessLinkCreatedSchema>;
export type SmsDispatchLogView = z.infer<typeof smsDispatchLogViewSchema>;
export type DriverTripEventInput = z.infer<typeof driverTripEventInputSchema>;
export type DriverTripEventView = z.infer<typeof driverTripEventViewSchema>;
export type DriverPortalDocumentMeta = z.infer<typeof driverPortalDocumentMetaSchema>;
export type DriverPortalDocumentView = z.infer<typeof driverPortalDocumentViewSchema>;
export type DriverPortalDeliveryProof = z.infer<typeof driverPortalDeliveryProofSchema>;
export type DriverPortalSessionState = z.infer<typeof driverPortalSessionStateSchema>;

export const DRIVER_LEGAL_NOTICE_TR =
  'Bu ekran dijital operasyon kanıtı toplar; nitelikli elektronik imza veya hukuki geçerlilik taahhüdü içermez. Konum paylaşımı isteğe bağlıdır.';
