import { z } from 'zod';
import { country, idSchema, pageQuerySchema } from './index';
import { localeSchema } from './accounts';
import { costCategory, decimalInput, financeCurrency } from './finance';
import { waitEventKindSchema } from './routing';

const instant = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/i);
const noNullByte = (v: string) => !v.includes('\0');
const shortText = (max = 120) =>
  z.string().trim().min(1).max(max).refine(noNullByte, 'NULL_BYTE_NOT_ALLOWED');

// ---------------------------------------------------------------------------
// 1. Enums
// ---------------------------------------------------------------------------

export const documentCategorySchema = z.enum([
  'CMR',
  'ECMR',
  'POD',
  'EPOD',
  'WAYBILL',
  'INVOICE',
  'TRANSPORT_CONTRACT',
  'LOADING_PHOTO',
  'UNLOADING_PHOTO',
  'VEHICLE_REGISTRATION',
  'TRAILER_REGISTRATION',
  'INSURANCE_CERTIFICATE',
  'INSPECTION_CERTIFICATE',
  'DRIVER_LICENSE',
  'ADR_CERTIFICATE',
  'COMPETENCE_CERTIFICATE',
  'TRANSPORT_PERMIT',
  'CUSTOMS_TRANSIT',
  'FUEL_RECEIPT',
  'TOLL_RECEIPT',
  'OTHER',
]);

export const documentLifecycleStatusSchema = z.enum([
  'PENDING_UPLOAD',
  'ACTIVE',
  'SUPERSEDED',
  'ARCHIVED',
  'CANCELLED',
  'ANONYMIZED',
]);

export const documentVerificationStatusSchema = z.enum([
  'UNVERIFIED',
  'PENDING_REVIEW',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'VERIFICATION_UNAVAILABLE',
]);

export const documentVerificationSourceLevelSchema = z.enum([
  'NONE',
  'MANUAL_INTERNAL_REVIEW',
  'OFFICIAL_AUTHORITY_VERIFIED',
]);

export const malwareScanStatusSchema = z.enum([
  'QUARANTINED',
  'SCAN_UNAVAILABLE',
  'CLEAN',
  'INFECTED',
]);

export const documentEntityKindSchema = z.enum([
  'ORGANIZATION',
  'VEHICLE',
  'TRAILER',
  'DRIVER',
  'FREIGHT',
  'BOOKING',
  'TRIP',
  'TRIP_STOP',
  'FINANCE_ENTRY',
  'INVOICE',
  'WAIT_DISPUTE',
]);

export const cmrLifecycleStatusSchema = z.enum([
  'DRAFT',
  'ISSUED',
  'PARTIALLY_SIGNED',
  'SIGNED',
  'AMENDED',
  'CANCELLED',
]);

export const cmrLegalValidityStatusSchema = z.enum([
  'DRAFT_NOT_VALID',
  'DIGITAL_CMR_OPERATIONAL_ONLY',
  'NOT_LEGALLY_VALID_ECMR_UNVERIFIED_COUNTRY',
  'NOT_LEGALLY_VALID_ECMR_DOMESTIC',
  'NOT_LEGALLY_VALID_ECMR_MISSING_ART5_AGREEMENT',
  'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE',
  'LEGALLY_VALID_ECMR',
]);

export const signatureMethodSchema = z.enum([
  'SIMPLE_DRAWN',
  'USER_APPROVAL',
  'QUALIFIED_ESIGNATURE',
]);

export const signerPartyRoleSchema = z.enum([
  'CONSIGNOR',
  'CARRIER',
  'CONSIGNEE',
  'DRIVER',
  'CUSTOMS_AGENT',
]);

export const epodDeliveryStatusSchema = z.enum([
  'DELIVERED_CLEAN',
  'DELIVERED_WITH_RESERVATIONS',
  'PARTIAL_DELIVERY',
  'REFUSED',
]);

export const epodVerificationStatusSchema = z.enum([
  'UNVERIFIED',
  'PENDING_REVIEW',
  'VERIFIED',
  'DISPUTED',
]);

export const requirementComplianceStatusSchema = z.enum([
  'MISSING',
  'UPLOADED',
  'PENDING_REVIEW',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'EXPIRING_SOON',
  'NOT_APPLICABLE',
  'VERIFICATION_UNAVAILABLE',
]);

export const requirementScopeKindSchema = z.enum([
  'COMPANY',
  'VEHICLE',
  'TRAILER',
  'DRIVER',
  'FREIGHT',
  'ROUTE_COUNTRY',
]);

export const extractionStatusSchema = z.enum([
  'PENDING',
  'EXTRACTED',
  'NEEDS_REVIEW',
  'APPROVED',
  'REJECTED',
  'BLOCKED_ENGINE_UNAVAILABLE',
  'FAILED',
]);

export const extractionFieldApprovalStatusSchema = z.enum([
  'PENDING',
  'APPROVED',
  'CORRECTED',
  'REJECTED',
]);

export const invoiceLifecycleStatusSchema = z.enum([
  'DRAFT',
  'ACTIVE',
  'VOIDED',
  'CANCELLED',
]);

export const invoiceDirectionSchema = z.enum([
  'PAYABLE',
  'RECEIVABLE',
]);

export const invoicePaymentStatusSchema = z.enum([
  'UNPAID',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'DISPUTED',
]);

export const invoiceTaxBasisSchema = z.enum([
  'NET',
  'GROSS',
]);

export const waitDisputeStatusSchema = z.enum([
  'DRAFT',
  'EVIDENCE_COLLECTED',
  'SUBMITTED',
  'UNDER_REVIEW',
  'OBJECTED',
  'RESOLVED_AGREED',
  'CLOSED_UNRESOLVED',
]);

export const waitDisputeRateUnitSchema = z.enum([
  'HOURLY',
  'DAILY',
]);

export const waitDisputeEventKindSchema = z.enum([
  'ARRIVED',
  'LOADING_START',
  'LOADING_END',
  'UNLOADING_START',
  'UNLOADING_END',
  'DELAY_LOGGED',
  'PARTY_APPROVED',
  'OBJECTION_RAISED',
  'EVIDENCE_ATTACHED',
  'STATUS_CHANGED',
]);

export const allowedDocumentMimeTypeSchema = z.enum([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
]);

// ---------------------------------------------------------------------------
// 2. Centralized Document Metadata, Upload, Quarantine, Download, Share & KVKK
// ---------------------------------------------------------------------------

export const documentLinkInputSchema = z.strictObject({
  entityKind: documentEntityKindSchema,
  entityId: idSchema,
  stopSequence: z.number().int().min(1).max(100).optional(),
});

export const createDocumentInputSchema = z.strictObject({
  category: documentCategorySchema,
  title: shortText(160),
  documentNumber: shortText(80).nullable().optional(),
  issuingAuthority: shortText(120).nullable().optional(),
  issueDate: isoDate.nullable().optional(),
  validFrom: isoDate.nullable().optional(),
  validUntil: isoDate.nullable().optional(),
  containsPersonalData: z.boolean().default(false),
  originalFileName: shortText(200),
  mimeType: allowedDocumentMimeTypeSchema,
  links: z.array(documentLinkInputSchema).max(20).default([]),
}).refine(
  d => !d.validFrom || !d.validUntil || d.validFrom <= d.validUntil,
  { path: ['validUntil'], message: 'validUntil must be on or after validFrom' },
);

export const createDocumentVersionInputSchema = z.strictObject({
  originalFileName: shortText(200),
  mimeType: allowedDocumentMimeTypeSchema,
});

export const documentVerificationInputSchema = z.strictObject({
  verificationStatus: z.enum(['PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED', 'VERIFICATION_UNAVAILABLE']),
  verificationSourceLevel: documentVerificationSourceLevelSchema,
  verificationNote: shortText(500).nullable().optional(),
  verifiedAmount: decimalInput.nullable().optional(),
  verifiedCurrency: financeCurrency.nullable().optional(),
  verifiedTaxBasis: z.enum(['NET', 'GROSS']).nullable().optional(),
  version: z.number().int().positive(),
}).superRefine((val, ctx) => {
  if (val.verificationStatus === 'VERIFIED' && val.verificationSourceLevel === 'NONE') {
    ctx.addIssue({
      code: 'custom',
      path: ['verificationSourceLevel'],
      message: 'VERIFIED requires MANUAL_INTERNAL_REVIEW or OFFICIAL_AUTHORITY_VERIFIED',
    });
  }
  const hasAnyFin =
    val.verifiedAmount !== undefined && val.verifiedAmount !== null ||
    val.verifiedCurrency !== undefined && val.verifiedCurrency !== null ||
    val.verifiedTaxBasis !== undefined && val.verifiedTaxBasis !== null;
  const hasAllFin =
    val.verifiedAmount !== undefined && val.verifiedAmount !== null &&
    val.verifiedCurrency !== undefined && val.verifiedCurrency !== null &&
    val.verifiedTaxBasis !== undefined && val.verifiedTaxBasis !== null;
  if (hasAnyFin && !hasAllFin) {
    ctx.addIssue({
      code: 'custom',
      path: ['verifiedAmount'],
      message: 'verifiedAmount, verifiedCurrency, and verifiedTaxBasis must all be provided together',
    });
  }
  if (hasAnyFin && val.verificationStatus !== 'VERIFIED') {
    ctx.addIssue({
      code: 'custom',
      path: ['verifiedAmount'],
      message: 'Financial verification metadata requires verificationStatus=VERIFIED',
    });
  }
  if (val.verifiedAmount !== undefined && val.verifiedAmount !== null && !/[1-9]/.test(val.verifiedAmount)) {
    ctx.addIssue({
      code: 'custom',
      path: ['verifiedAmount'],
      message: 'verifiedAmount must be greater than zero',
    });
  }
});

export const quarantineReleaseInputSchema = z.strictObject({
  acknowledgeUnscannedRisk: z.literal(true),
  reason: z.string().trim().min(3).max(240),
});

export const createDocumentShareInputSchema = z.strictObject({
  targetOrgId: idSchema.nullable().optional(),
  bookingId: idSchema.nullable().optional(),
  tripId: idSchema.nullable().optional(),
  allowDownload: z.boolean().default(true),
  expiresAt: instant.nullable().optional(),
}).refine(
  s => Boolean(s.targetOrgId || s.bookingId || s.tripId),
  { path: ['targetOrgId'], message: 'targetOrgId, bookingId, or tripId is required' },
);

export const anonymizeDocumentInputSchema = z.strictObject({
  reason: z.string().trim().min(3).max(240),
  version: z.number().int().positive(),
});

export const documentRetentionPolicyInputSchema = z.strictObject({
  category: documentCategorySchema,
  retentionDays: z.number().int().min(1).max(7300),
  anonymizePersonalDataAfterDays: z.number().int().min(1).max(7300).nullable().optional(),
  legalBasisNote: z.string().trim().min(3).max(300),
});

export const documentQuerySchema = pageQuerySchema.extend({
  category: documentCategorySchema.optional(),
  status: documentLifecycleStatusSchema.optional(),
  verificationStatus: documentVerificationStatusSchema.optional(),
  entityKind: documentEntityKindSchema.optional(),
  entityId: idSchema.optional(),
  expiringWithinDays: z.string().regex(/^[1-9][0-9]{0,2}$/).transform(Number).optional(),
  sort: z.enum(['newest', 'oldest', 'validUntil']).default('newest'),
});

export const documentVersionViewSchema = z.object({
  id: idSchema,
  documentId: idSchema,
  versionNumber: z.number().int().positive(),
  originalFileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  contentHash: z.string(),
  storageProvider: z.string(),
  scanStatus: malwareScanStatusSchema,
  quarantined: z.boolean(),
  quarantineReleasedAt: instant.nullable(),
  quarantineReleasedById: idSchema.nullable(),
  scanDetail: z.string().nullable(),
  scannedAt: instant.nullable(),
  uploadedById: idSchema,
  createdAt: instant,
});

export const documentLinkViewSchema = z.object({
  id: idSchema,
  documentId: idSchema,
  entityKind: documentEntityKindSchema,
  entityId: idSchema,
  stopSequence: z.number().int().nullable(),
  createdAt: instant,
});

export const documentShareViewSchema = z.object({
  id: idSchema,
  documentId: idSchema,
  ownerOrgId: idSchema,
  targetOrgId: idSchema.nullable(),
  bookingId: idSchema.nullable(),
  tripId: idSchema.nullable(),
  allowDownload: z.boolean(),
  expiresAt: instant.nullable(),
  revokedAt: instant.nullable(),
  revokedById: idSchema.nullable(),
  grantedById: idSchema,
  createdAt: instant,
});

export const documentViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  category: documentCategorySchema,
  title: z.string(),
  documentNumber: z.string().nullable(),
  issuingAuthority: z.string().nullable(),
  issueDate: isoDate.nullable(),
  validFrom: isoDate.nullable(),
  validUntil: isoDate.nullable(),
  status: documentLifecycleStatusSchema,
  verificationStatus: documentVerificationStatusSchema,
  verificationSourceLevel: documentVerificationSourceLevelSchema,
  verifiedById: idSchema.nullable(),
  verifiedAt: instant.nullable(),
  verificationNote: z.string().nullable(),
  verifiedAmount: z.string().nullable(),
  verifiedCurrency: z.string().nullable(),
  verifiedTaxBasis: z.string().nullable(),
  currentVersionNumber: z.number().int().nonnegative(),
  containsPersonalData: z.boolean(),
  retentionUntil: instant.nullable(),
  anonymizedAt: instant.nullable(),
  version: z.number().int().positive(),
  createdById: idSchema,
  createdAt: instant,
  updatedAt: instant,
  versions: z.array(documentVersionViewSchema).optional(),
  links: z.array(documentLinkViewSchema).optional(),
  shares: z.array(documentShareViewSchema).optional(),
});

export const documentCreateResponseSchema = z.object({
  document: documentViewSchema,
  version: documentVersionViewSchema,
  uploadPath: z.string(),
});

export const documentUploadResponseSchema = z.object({
  document: documentViewSchema,
  version: documentVersionViewSchema,
});

export const documentDownloadTokenResponseSchema = z.object({
  token: z.string(),
  downloadUrl: z.string(),
  expiresAt: instant,
  maxUses: z.number().int().positive(),
});

export const documentRetentionPolicyViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  category: documentCategorySchema,
  retentionDays: z.number().int().positive(),
  anonymizePersonalDataAfterDays: z.number().int().positive().nullable(),
  legalBasisNote: z.string(),
  updatedById: idSchema,
  updatedAt: instant,
});

// ---------------------------------------------------------------------------
// 3. CMR / e-CMR Particulars (UNECE Art. 6(1) & 6(2)) + Electronic Signatures
// ---------------------------------------------------------------------------

export const cmrPartyInfoSchema = z.strictObject({
  name: z.string().trim().max(160).default(''),
  address: z.string().trim().max(240).default(''),
  city: z.string().trim().max(120).default(''),
  postalCode: z.string().trim().max(24).optional().default(''),
  country: country.or(z.literal('')).default(''),
  taxOrRegNo: z.string().trim().max(80).optional().default(''),
  contact: z.string().trim().max(120).optional().default(''),
});

export const cmrDangerousGoodsSchema = z.strictObject({
  isDangerousGoods: z.boolean().default(false),
  adrClass: z.string().trim().max(32).nullable().optional(),
  unNumber: z.string().trim().max(16).nullable().optional(),
  properShippingName: z.string().trim().max(160).nullable().optional(),
  packingGroup: z.string().trim().max(16).nullable().optional(),
  tunnelCode: z.string().trim().max(16).nullable().optional(),
});

export const cmrParticularsSchema = z.strictObject({
  // Art. 6(1)(a) Date and place at which the consignment note is made out
  placeOfIssue: z.string().trim().max(120).default(''),
  dateOfIssue: isoDate.or(z.literal('')).default(''),
  // Art. 6(1)(b) Name and address of the sender (consignor)
  consignor: cmrPartyInfoSchema,
  // Art. 6(1)(c) Name and address of the carrier
  carrier: cmrPartyInfoSchema,
  // Art. 6(1)(d) Place and date of taking over of the goods and place designated for delivery
  placeOfTakingOver: z.string().trim().max(160).default(''),
  dateOfTakingOver: isoDate.or(z.literal('')).default(''),
  placeOfDelivery: z.string().trim().max(160).default(''),
  // Art. 6(1)(e) Name and address of the consignee
  consignee: cmrPartyInfoSchema,
  // Art. 6(1)(f) Description in common use of the nature of the goods and method of packing
  goodsNatureAndMethodOfPacking: z.string().trim().max(400).default(''),
  // Art. 6(1)(g) Number of packages and special marks and numbers
  numberOfPackages: z.number().int().nonnegative().nullable().default(null),
  marksAndNumbers: z.string().trim().max(240).default(''),
  // Art. 6(1)(h) Gross weight of the goods or quantity otherwise expressed
  grossWeightKg: z.number().nonnegative().nullable().default(null),
  volumeM3: z.number().nonnegative().nullable().optional().default(null),
  // Art. 6(1)(i) Charges relating to the carriage (carriage charges, supplementary charges, customs duties, etc.)
  carrierChargesAndTerms: z.string().trim().max(500).default(''),
  // Art. 6(1)(j) Requisite instructions for Customs and other formalities
  customsAndFormalitiesInstructions: z.string().trim().max(500).default(''),
  // Art. 6(1)(k) Statement that the carriage is subject to CMR Convention notwithstanding any clause to the contrary
  cmrConventionParamountStatement: z.boolean().default(true),
  // Art. 6(2) Conditional / additional particulars
  dangerousGoods: cmrDangerousGoodsSchema.default({ isDangerousGoods: false }),
  cashOnDeliveryAmount: decimalInput.nullable().optional().default(null),
  cashOnDeliveryCurrency: financeCurrency.nullable().optional().default(null),
  declaredValueAmount: decimalInput.nullable().optional().default(null),
  declaredValueCurrency: financeCurrency.nullable().optional().default(null),
  agreedFreightAmount: decimalInput.nullable().optional().default(null),
  agreedFreightCurrency: financeCurrency.nullable().optional().default(null),
  agreedDeliveryTimeLimit: z.string().trim().max(120).nullable().optional().default(null),
  transshipmentProhibited: z.boolean().optional().default(false),
  attachedDocumentsList: z.array(z.string().trim().max(160)).max(30).default([]),
  specialAgreements: z.string().trim().max(500).default(''),
  reservationsAndObservations: z.string().trim().max(500).default(''),
  vehicleRegistrationPlate: z.string().trim().max(40).nullable().optional().default(null),
  trailerRegistrationPlate: z.string().trim().max(40).nullable().optional().default(null),
  driverName: z.string().trim().max(161).nullable().optional().default(null),
});

export const createCmrInputSchema = z.strictObject({
  tripId: idSchema,
  freightId: idSchema.optional(),
  bookingId: idSchema.optional(),
  locale: localeSchema.default('tr'),
  isInternational: z.boolean().default(true),
  originCountry: country,
  destinationCountry: country,
  art5ProcedureAgreed: z.boolean().default(false),
  particulars: cmrParticularsSchema,
});

export const createCmrFromTripInputSchema = z.strictObject({
  locale: localeSchema.default('tr'),
  bookingId: idSchema.optional(),
  art5ProcedureAgreed: z.boolean().default(false),
  overrides: cmrParticularsSchema.partial().optional(),
});

export const issueCmrInputSchema = z.strictObject({
  version: z.number().int().positive(),
  art5ProcedureAgreed: z.boolean().optional(),
});

export const amendCmrInputSchema = z.strictObject({
  requestKey: idSchema,
  version: z.number().int().positive(),
  amendmentReason: z.string().trim().min(3).max(240),
  particulars: cmrParticularsSchema,
  art5ProcedureAgreed: z.boolean().optional(),
});

export const cancelCmrInputSchema = z.strictObject({
  version: z.number().int().positive(),
  reason: z.string().trim().min(3).max(240),
});

export const signCmrInputSchema = z.strictObject({
  requestKey: idSchema,
  version: z.number().int().positive(),
  signerPartyRole: signerPartyRoleSchema,
  signerName: shortText(120),
  signerAuthority: shortText(120),
  signatureMethod: signatureMethodSchema,
  consentStatement: z.string().trim().min(10).max(500),
  drawnSvgOrDataRef: z.string().trim().max(8000).nullable().optional(),
});

export const electronicSignatureRecordViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  cmrId: idSchema.nullable(),
  cmrRevisionId: idSchema.nullable(),
  epodId: idSchema.nullable(),
  documentVersionId: idSchema.nullable(),
  targetContentHash: z.string(),
  signerPartyRole: signerPartyRoleSchema,
  signerName: z.string(),
  signerAuthority: z.string(),
  signerUserId: idSchema.nullable(),
  signatureMethod: signatureMethodSchema,
  providerId: z.string(),
  providerVerificationStatus: z.string(),
  consentStatement: z.string(),
  drawnSvgOrDataRef: z.string().nullable(),
  signedAtUtc: instant,
  createdAt: instant,
});

export const cmrRevisionViewSchema = z.object({
  id: idSchema,
  cmrId: idSchema,
  revisionNumber: z.number().int().positive(),
  particulars: cmrParticularsSchema,
  contentHash: z.string(),
  amendmentReason: z.string().nullable(),
  createdById: idSchema,
  createdAt: instant,
  signatures: z.array(electronicSignatureRecordViewSchema).optional(),
});

export const art3AuthenticationClassSchema = z.enum([
  'QES_VERIFIED',
  'RELIABLE_ELECTRONIC_AUTH_UNVERIFIED',
  'INTERNAL_APPROVAL_ONLY',
  'SIMPLE_VISUAL_ONLY',
  'UNSIGNED',
]);

export const eftiClassificationSchema = z.object({
  applicableForEuAuthorityInspection: z.boolean(),
  mandatoryForEcmrContractValidity: z.literal(false),
  regulatoryScope: z.enum(['EU_B2G_AUTHORITY_INSPECTION', 'NON_EU_CORRIDOR_NOT_APPLICABLE']),
});

export const ecmrLegalEvaluationSchema = z.object({
  legalValidityStatus: cmrLegalValidityStatusSchema,
  treatyRef: z.literal('UNTC_XI_B_11_b'),
  treatySnapshotDate: z.string(),
  originIsContractingParty: z.boolean(),
  destinationIsContractingParty: z.boolean(),
  art6Validation: z.object({
    valid: z.boolean(),
    missingMandatory: z.array(z.string()),
    missingConditional: z.array(z.string()),
    warnings: z.array(z.string()),
  }),
  art3SignatureReliability: z.enum(['ART3_QUALIFIED_TSP_REQUIRED', 'OPERATIONAL_APPROVAL_ONLY', 'SIMPLE_VISUAL_ONLY', 'UNSIGNED']),
  art3AuthenticationClass: art3AuthenticationClassSchema.optional(),
  art5ProcedureStatus: z.enum(['AGREED', 'MISSING_MUTUAL_AGREEMENT']).optional(),
  eftiClassification: eftiClassificationSchema.optional(),
  reasons: z.array(z.string()),
});

export const cmrDocumentViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  tripId: idSchema,
  freightId: idSchema.nullable(),
  bookingId: idSchema.nullable(),
  documentId: idSchema.nullable(),
  cmrNumber: z.string(),
  status: cmrLifecycleStatusSchema,
  legalValidityStatus: cmrLegalValidityStatusSchema,
  locale: localeSchema,
  currentRevision: z.number().int().positive(),
  art5ProcedureAgreed: z.boolean(),
  art5AgreementAt: instant.nullable(),
  isInternational: z.boolean(),
  originCountry: country,
  destinationCountry: country,
  cancelledAt: instant.nullable(),
  cancelledReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdById: idSchema,
  createdAt: instant,
  updatedAt: instant,
  revisions: z.array(cmrRevisionViewSchema).optional(),
  legalEvaluation: ecmrLegalEvaluationSchema.optional(),
});

// ---------------------------------------------------------------------------
// 4. ePOD (Electronic Proof of Delivery)
// ---------------------------------------------------------------------------

export const epodPhotoInputSchema = z.strictObject({
  documentId: idSchema,
  caption: z.string().trim().max(240).refine(noNullByte, 'NULL_BYTE_NOT_ALLOWED').optional().default(''),
  sortOrder: z.number().int().min(0).max(50).optional().default(0),
});

export const createEpodInputSchema = z.strictObject({
  driverStop: z.strictObject({ version: z.number().int().positive(), key: z.string().max(40) }).optional(),
  stopSequence: z.number().int().min(1).max(100).default(1),
  deliveryStatus: epodDeliveryStatusSchema,
  recipientName: shortText(120),
  recipientRole: shortText(80),
  deliveredAtUtc: instant,
  expectedQuantity: z.number().nonnegative().nullable().optional(),
  deliveredQuantity: z.number().nonnegative().nullable().optional(),
  damagedQuantity: z.number().nonnegative().nullable().optional(),
  missingQuantity: z.number().nonnegative().nullable().optional(),
  unitLabel: z.string().trim().max(32).nullable().optional(),
  reservations: z.string().trim().max(1000).nullable().optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
  geoConsentGiven: z.boolean().default(false),
  geoLat: z.number().min(-90).max(90).nullable().optional(),
  geoLng: z.number().min(-180).max(180).nullable().optional(),
  geoAccuracyM: z.number().nonnegative().max(100000).nullable().optional(),
  photos: z.array(epodPhotoInputSchema).max(20).default([]),
  signature: z.strictObject({
    requestKey: idSchema,
    signatureMethod: signatureMethodSchema.default('SIMPLE_DRAWN'),
    consentStatement: z.string().trim().min(10).max(500),
    drawnSvgOrDataRef: z.string().trim().max(8000).nullable().optional(),
  }).optional(),
});

export const verifyEpodInputSchema = z.strictObject({
  verificationStatus: z.enum(['PENDING_REVIEW', 'VERIFIED', 'DISPUTED']),
  remarks: z.string().trim().max(500).nullable().optional(),
  version: z.number().int().positive(),
});

export const epodPhotoViewSchema = z.object({
  id: idSchema,
  epodId: idSchema,
  documentId: idSchema,
  caption: z.string(),
  sortOrder: z.number().int().nonnegative(),
  createdAt: instant,
});

export const epodRecordViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  tripId: idSchema,
  stopSequence: z.number().int().positive(),
  revisionNumber: z.number().int().positive(),
  isCurrent: z.boolean(),
  parentEpodId: idSchema.nullable(),
  documentId: idSchema.nullable(),
  deliveryStatus: epodDeliveryStatusSchema,
  verificationStatus: epodVerificationStatusSchema,
  recipientName: z.string(),
  recipientRole: z.string(),
  deliveredAtUtc: instant,
  expectedQuantity: z.number().nullable(),
  deliveredQuantity: z.number().nullable(),
  damagedQuantity: z.number().nullable(),
  missingQuantity: z.number().nullable(),
  unitLabel: z.string().nullable(),
  reservations: z.string().nullable(),
  remarks: z.string().nullable(),
  geoConsentGiven: z.boolean(),
  geoLat: z.number().nullable(),
  geoLng: z.number().nullable(),
  geoAccuracyM: z.number().nullable(),
  version: z.number().int().positive(),
  recordedById: idSchema,
  verifiedById: idSchema.nullable(),
  verifiedAt: instant.nullable(),
  createdAt: instant,
  updatedAt: instant,
  photos: z.array(epodPhotoViewSchema).optional(),
  signatures: z.array(electronicSignatureRecordViewSchema).optional(),
});

// ---------------------------------------------------------------------------
// 5. Document Requirement Rules & Compliance Evaluation
// ---------------------------------------------------------------------------

export const requirementConditionExprSchema = z.strictObject({
  adrRequired: z.boolean().optional(),
  internationalOnly: z.boolean().optional(),
  vehicleTypes: z.array(z.enum(['TRACTOR', 'RIGID', 'VAN', 'TRAILER'])).optional(),
  requiresTrailer: z.boolean().optional(),
});

export const createRequirementRuleInputSchema = z.strictObject({
  ruleKey: shortText(80),
  ruleVersion: z.number().int().positive().default(1),
  scopeKind: requirementScopeKindSchema,
  countryCode: country.nullable().optional(),
  requiredCategory: documentCategorySchema,
  conditionExpr: requirementConditionExprSchema.default({}),
  expiringWarningDays: z.number().int().min(1).max(365).default(30),
  legalSource: shortText(200),
  effectiveFrom: isoDate,
  isActive: z.boolean().default(true),
});

export const documentRequirementRuleViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema.nullable(),
  ruleKey: z.string(),
  ruleVersion: z.number().int().positive(),
  scopeKind: requirementScopeKindSchema,
  countryCode: country.nullable(),
  requiredCategory: documentCategorySchema,
  conditionExpr: z.record(z.string(), z.unknown()),
  expiringWarningDays: z.number().int().positive(),
  legalSource: z.string(),
  effectiveFrom: isoDate,
  isActive: z.boolean(),
});

export const evaluateRequirementsInputSchema = z.strictObject({
  todayUtc: isoDate.optional(),
  plannedTransportDate: isoDate.optional(),
  vehicleId: idSchema.optional(),
  trailerId: idSchema.optional(),
  driverId: idSchema.optional(),
  freightId: idSchema.optional(),
  tripId: idSchema.optional(),
  routeCountries: z.array(country).max(20).optional(),
  adrRequired: z.boolean().optional(),
  isInternational: z.boolean().optional(),
});

export const evaluatedRequirementItemSchema = z.object({
  ruleKey: z.string(),
  ruleVersion: z.number().int().positive(),
  scopeKind: requirementScopeKindSchema,
  targetEntityId: idSchema.nullable(),
  countryCode: country.nullable(),
  requiredCategory: documentCategorySchema,
  complianceStatus: requirementComplianceStatusSchema,
  verificationSourceLevel: documentVerificationSourceLevelSchema,
  documentId: idSchema.nullable(),
  validUntil: isoDate.nullable(),
  daysRemainingFromToday: z.number().int().nullable(),
  daysRemainingAtTransport: z.number().int().nullable(),
  legalSource: z.string(),
  effectiveFrom: isoDate,
  reasonCode: z.string(),
});

export const requirementsEvaluationResultSchema = z.object({
  evaluatedAtUtc: instant,
  todayUtc: isoDate,
  plannedTransportDate: isoDate,
  overallStatus: z.enum(['COMPLIANT_VERIFIED', 'ACTION_REQUIRED', 'BLOCKED_EXPIRED_OR_REJECTED', 'UNVERIFIED']),
  items: z.array(evaluatedRequirementItemSchema),
  missingCount: z.number().int().nonnegative(),
  expiredCount: z.number().int().nonnegative(),
  expiringSoonCount: z.number().int().nonnegative(),
  pendingVerificationCount: z.number().int().nonnegative(),
});

// ---------------------------------------------------------------------------
// 6. OCR / Document Text Extraction & Human Review
// ---------------------------------------------------------------------------

export const startExtractionInputSchema = z.strictObject({
  versionId: idSchema.optional(),
  preferFixture: z.boolean().optional().default(false),
  fixtureScenario: z.enum(['FUEL_INVOICE', 'CMR_STANDARD', 'DRIVER_LICENSE', 'ADR_CERT']).optional(),
});

export const reviewExtractionFieldInputSchema = z.strictObject({
  fieldId: idSchema,
  approvalStatus: z.enum(['APPROVED', 'CORRECTED', 'REJECTED']),
  correctedValue: z.string().trim().max(500).nullable().optional(),
}).superRefine((val, ctx) => {
  if (val.approvalStatus === 'CORRECTED' && (!val.correctedValue || val.correctedValue.length === 0)) {
    ctx.addIssue({
      code: 'custom',
      path: ['correctedValue'],
      message: 'correctedValue is required when approvalStatus is CORRECTED',
    });
  }
});

export const approveExtractionInputSchema = z.strictObject({
  fields: z.array(reviewExtractionFieldInputSchema).min(1).max(60),
});

export const documentExtractionFieldViewSchema = z.object({
  id: idSchema,
  jobId: idSchema,
  fieldKey: z.string(),
  rawText: z.string(),
  normalizedValue: z.string().nullable(),
  pageNumber: z.number().int().positive(),
  sourceRegion: z.string().nullable(),
  extractionMethod: z.string(),
  engineConfidence: z.number().min(0).max(1).nullable(),
  approvalStatus: extractionFieldApprovalStatusSchema,
  correctedValue: z.string().nullable(),
  reviewedById: idSchema.nullable(),
  reviewedAt: instant.nullable(),
});

export const documentExtractionJobViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  documentId: idSchema,
  versionId: idSchema,
  contentHash: z.string(),
  providerId: z.string(),
  modelVersion: z.string(),
  status: extractionStatusSchema,
  detectedCategory: documentCategorySchema.nullable(),
  rawText: z.string().nullable(),
  pageCount: z.number().int().nonnegative(),
  errorCode: z.string().nullable(),
  createdById: idSchema,
  createdAt: instant,
  updatedAt: instant,
  fields: z.array(documentExtractionFieldViewSchema).optional(),
});

// ---------------------------------------------------------------------------
// 7. Finance Invoice Reconciliation & Wait-Time Disputes
// ---------------------------------------------------------------------------

export const invoiceAllocationInputSchema = z.strictObject({
  tripId: idSchema,
  category: z.union([costCategory, z.enum(['FREIGHT', 'EXTRA_REVENUE'])]),
  allocatedNetAmount: decimalInput,
  allocatedTaxAmount: decimalInput.default('0.00'),
  allocatedGrossAmount: decimalInput,
  postToLedger: z.boolean().default(false),
  description: shortText(120).optional(),
  transactionOn: isoDate.optional(),
});

export const createDocumentInvoiceInputSchema = z.strictObject({
  requestKey: idSchema,
  documentId: idSchema,
  direction: invoiceDirectionSchema,
  issuerName: shortText(160),
  invoiceNumber: shortText(80),
  invoiceDate: isoDate,
  dueDate: isoDate.nullable().optional(),
  currency: financeCurrency,
  taxBasis: invoiceTaxBasisSchema.default('NET'),
  netAmount: decimalInput,
  taxAmount: decimalInput.default('0.00'),
  grossAmount: decimalInput,
  fxRateDate: isoDate.nullable().optional(),
  fxRate: decimalInput.nullable().optional(),
  originalInvoiceId: idSchema.nullable().optional(),
  isCreditNote: z.boolean().default(false),
  bookingId: idSchema.nullable().optional(),
  carrierOrgId: idSchema.nullable().optional(),
  allocations: z.array(invoiceAllocationInputSchema).max(20).default([]),
}).superRefine((val, ctx) => {
  if (val.isCreditNote && !val.originalInvoiceId) {
    ctx.addIssue({
      code: 'custom',
      path: ['originalInvoiceId'],
      message: 'isCreditNote=true requires originalInvoiceId',
    });
  }
});

export const reconcileInvoiceInputSchema = z.strictObject({
  requestKey: idSchema,
  allocations: z.array(invoiceAllocationInputSchema).min(1).max(20),
});

export const recordInvoicePaymentInputSchema = z.strictObject({
  requestKey: idSchema,
  paymentAmount: decimalInput,
  paymentProofDocumentId: idSchema.nullable().optional(),
  paidOn: isoDate.optional(),
  note: z.string().trim().max(240).optional(),
});

export const reverseInvoicePaymentInputSchema = z.strictObject({
  reason: z.string().trim().min(3).max(240),
});

export const recordInvoicePaymentRefundInputSchema = z.strictObject({
  requestKey: idSchema,
  amount: decimalInput,
  currency: financeCurrency.optional(),
  refundedOn: isoDate,
  reason: z.string().trim().min(3).max(240),
  proofDocumentId: idSchema.nullable().optional(),
});

export const resolveLegacyPaymentInputSchema = z.strictObject({
  requestKey: idSchema,
  amount: decimalInput,
  paidOn: isoDate,
  proofDocumentId: idSchema,
  note: z.string().trim().min(3).max(240),
});

export const documentInvoicePaymentRefundViewSchema = z.object({
  id: idSchema,
  invoiceId: idSchema,
  paymentId: idSchema,
  amount: z.string(),
  currency: financeCurrency,
  refundedOn: isoDate,
  reason: z.string(),
  proofDocumentId: idSchema.nullable(),
  recordedById: idSchema,
  createdAt: instant,
});

export const documentInvoicePaymentViewSchema = z.object({
  id: idSchema,
  invoiceId: idSchema,
  amount: z.string(),
  currency: financeCurrency,
  paidOn: isoDate,
  proofDocumentId: idSchema.nullable(),
  note: z.string().nullable(),
  sourceKind: z.enum(['PAYMENT', 'LEGACY_RESOLVED']).optional(),
  refundedAmount: z.string().optional(),
  netPaidAmount: z.string().optional(),
  refunds: z.array(documentInvoicePaymentRefundViewSchema).optional(),
  reversedAt: instant.nullable(),
  reversalReason: z.string().nullable(),
  createdAt: instant,
});

export const voidInvoiceInputSchema = z.strictObject({
  reason: z.string().trim().min(3).max(240),
});

export const invoiceTripAllocationViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  invoiceId: idSchema,
  tripId: idSchema,
  financeEntryId: idSchema.nullable(),
  postedToLedger: z.boolean(),
  category: z.string(),
  allocatedNetAmount: z.string(),
  allocatedTaxAmount: z.string(),
  allocatedGrossAmount: z.string(),
  currency: financeCurrency,
  createdById: idSchema,
  createdAt: instant,
});

export const documentInvoiceViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  documentId: idSchema,
  status: invoiceLifecycleStatusSchema,
  direction: invoiceDirectionSchema,
  issuerName: z.string(),
  issuerNormalized: z.string(),
  invoiceNumber: z.string(),
  invoiceNumberNormalized: z.string(),
  invoiceDate: isoDate,
  dueDate: isoDate.nullable(),
  currency: financeCurrency,
  taxBasis: invoiceTaxBasisSchema,
  netAmount: z.string(),
  taxAmount: z.string(),
  grossAmount: z.string(),
  fxRateDate: isoDate.nullable(),
  fxRate: z.string().nullable(),
  paymentStatus: invoicePaymentStatusSchema,
  paidAmount: z.string(),
  legacyUndatedPaidAmount: z.string().optional(),
  creditedAmount: z.string().optional(),
  netPayableGrossAmount: z.string().optional(),
  outstandingAmount: z.string().optional(),
  originalInvoiceId: idSchema.nullable(),
  isCreditNote: z.boolean(),
  bookingId: idSchema.nullable(),
  carrierOrgId: idSchema.nullable(),
  paymentProofDocumentId: idSchema.nullable(),
  contentHash: z.string(),
  voidedAt: instant.nullable(),
  voidReason: z.string().nullable(),
  createdById: idSchema,
  createdAt: instant,
  updatedAt: instant,
  allocations: z.array(invoiceTripAllocationViewSchema).optional(),
});

export const estimatedVsActualComparisonSchema = z.object({
  tripId: idSchema,
  currency: financeCurrency,
  estimatedTotalCost: z.string().nullable(),
  estimatedFuelCost: z.string().nullable(),
  actualPostedCost: z.string(),
  actualInvoicedCost: z.string(),
  varianceAmount: z.string().nullable(),
  doubleCountGuardPassed: z.boolean(),
  currencyMismatch: z.boolean().optional(),
  coverageStatus: z.enum(['FULL', 'PARTIAL', 'FX_MISSING', 'NO_ESTIMATE']).optional(),
  unconvertedCurrencies: z.array(z.string()).optional(),
});

export const createWaitDisputeInputSchema = z.strictObject({
  tripId: idSchema,
  bookingId: idSchema.nullable().optional(),
  routeSnapshotId: idSchema.nullable().optional(),
  contractFreeWaitMinutes: z.number().int().min(0).max(10080).default(120),
  rateAmount: decimalInput,
  rateUnit: waitDisputeRateUnitSchema.default('HOURLY'),
  currency: financeCurrency.default('EUR'),
  initialNote: z.string().trim().max(500).optional(),
});

export const addWaitDisputeEventInputSchema = z.strictObject({
  eventKind: waitDisputeEventKindSchema,
  waitKind: waitEventKindSchema,
  occurredAtUtc: instant,
  endAtUtc: instant.nullable().optional(),
  durationMinutes: z.number().int().min(0).max(10080).nullable().optional(),
  countsAsLegalRest: z.boolean().default(false),
  partyRole: signerPartyRoleSchema,
  note: z.string().trim().max(500).nullable().optional(),
  documentId: idSchema.nullable().optional(),
}).refine(
  ev => !ev.endAtUtc || Date.parse(ev.endAtUtc) > Date.parse(ev.occurredAtUtc),
  { path: ['endAtUtc'], message: 'endAtUtc must be after occurredAtUtc' },
);

export const updateWaitDisputeStatusInputSchema = z.strictObject({
  status: waitDisputeStatusSchema,
  version: z.number().int().positive(),
  note: z.string().trim().max(500).optional(),
});

export const waitDisputeEventViewSchema = z.object({
  id: idSchema,
  disputeId: idSchema,
  eventKind: waitDisputeEventKindSchema,
  waitKind: waitEventKindSchema,
  occurredAtUtc: instant,
  endAtUtc: instant.nullable(),
  durationMinutes: z.number().int().nullable(),
  countsAsLegalRest: z.boolean(),
  partyRole: signerPartyRoleSchema,
  note: z.string().nullable(),
  documentId: idSchema.nullable(),
  actorId: idSchema,
  createdAt: instant,
});

export const waitDisputeCaseViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  tripId: idSchema,
  bookingId: idSchema.nullable(),
  routeSnapshotId: idSchema.nullable(),
  linkedFinanceEntryId: idSchema.nullable(),
  status: waitDisputeStatusSchema,
  contractFreeWaitMinutes: z.number().int().nonnegative(),
  totalRecordedWaitMinutes: z.number().int().nonnegative(),
  billableWaitMinutes: z.number().int().nonnegative(),
  rateAmount: z.string().nullable(),
  rateUnit: waitDisputeRateUnitSchema,
  currency: financeCurrency,
  claimedAmount: z.string().nullable(),
  legalDisclaimer: z.literal('EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION'),
  redactedByRole: z.boolean().optional(),
  version: z.number().int().positive(),
  createdById: idSchema,
  createdAt: instant,
  updatedAt: instant,
  events: z.array(waitDisputeEventViewSchema).optional(),
});

// ---------------------------------------------------------------------------
// 8. Customer Tracking Link & Redacted Public View
// ---------------------------------------------------------------------------

export const createCustomerTrackingLinkInputSchema = z.strictObject({
  bookingId:idSchema.optional(),
  tripId: idSchema,
  allowEpodSummary: z.boolean().default(true),
  allowCmrStatus: z.boolean().default(true),
  redactFinancials: z.literal(true).default(true),
  redactDriverIdentity: z.literal(true).default(true),
  expiresAt: instant,
});

export const customerTrackingLinkViewSchema = z.object({
  bookingId:idSchema.nullable().optional(),
  id: idSchema,
  organizationId: idSchema,
  tripId: idSchema,
  allowEpodSummary: z.boolean(),
  allowCmrStatus: z.boolean(),
  redactFinancials: z.boolean(),
  redactDriverIdentity: z.boolean(),
  expiresAt: instant,
  revokedAt: instant.nullable(),
  createdById: idSchema,
  createdAt: instant,
});

export const customerTrackingCreateResponseSchema = z.object({
  link: customerTrackingLinkViewSchema,
  token: z.string(),
  trackingPath: z.string(),
});

export const customerTrackingPublicViewSchema = z.object({
  tripReference: z.string(),
  tripStatus: z.string(),
  originCity: z.string(),
  originCountry: country,
  destinationCity: z.string(),
  destinationCountry: country,
  plannedPickup: instant,
  plannedDelivery: instant,
  deliveredAt: instant.nullable(),
  cmrStatus: cmrLifecycleStatusSchema.nullable(),
  cmrLegalValidityStatus: cmrLegalValidityStatusSchema.nullable(),
  epodSummary: z.array(z.object({
    stopSequence: z.number().int().positive(),
    deliveryStatus: epodDeliveryStatusSchema,
    verificationStatus: epodVerificationStatusSchema,
    deliveredAtUtc: instant,
    reservations: z.string().nullable(),
  })).nullable(),
  redactedFieldsNotice: z.array(z.string()),
});

export const sha256HexSchema = sha256Hex;

// ---------------------------------------------------------------------------
// 9. Inferred TypeScript Types
// ---------------------------------------------------------------------------

export type DocumentCategory = z.infer<typeof documentCategorySchema>;
export type DocumentLifecycleStatus = z.infer<typeof documentLifecycleStatusSchema>;
export type DocumentVerificationStatus = z.infer<typeof documentVerificationStatusSchema>;
export type DocumentVerificationSourceLevel = z.infer<typeof documentVerificationSourceLevelSchema>;
export type MalwareScanStatus = z.infer<typeof malwareScanStatusSchema>;
export type DocumentEntityKind = z.infer<typeof documentEntityKindSchema>;
export type CmrLifecycleStatus = z.infer<typeof cmrLifecycleStatusSchema>;
export type CmrLegalValidityStatus = z.infer<typeof cmrLegalValidityStatusSchema>;
export type SignatureMethod = z.infer<typeof signatureMethodSchema>;
export type SignerPartyRole = z.infer<typeof signerPartyRoleSchema>;
export type EpodDeliveryStatus = z.infer<typeof epodDeliveryStatusSchema>;
export type EpodVerificationStatus = z.infer<typeof epodVerificationStatusSchema>;
export type RequirementComplianceStatus = z.infer<typeof requirementComplianceStatusSchema>;
export type RequirementScopeKind = z.infer<typeof requirementScopeKindSchema>;
export type ExtractionStatus = z.infer<typeof extractionStatusSchema>;
export type ExtractionFieldApprovalStatus = z.infer<typeof extractionFieldApprovalStatusSchema>;
export type InvoiceLifecycleStatus = z.infer<typeof invoiceLifecycleStatusSchema>;
export type InvoiceDirection = z.infer<typeof invoiceDirectionSchema>;
export type InvoicePaymentStatus = z.infer<typeof invoicePaymentStatusSchema>;
export type InvoiceTaxBasis = z.infer<typeof invoiceTaxBasisSchema>;
export type WaitDisputeStatus = z.infer<typeof waitDisputeStatusSchema>;
export type WaitDisputeRateUnit = z.infer<typeof waitDisputeRateUnitSchema>;
export type WaitDisputeEventKind = z.infer<typeof waitDisputeEventKindSchema>;
export type AllowedDocumentMimeType = z.infer<typeof allowedDocumentMimeTypeSchema>;

export type DocumentLinkInput = z.infer<typeof documentLinkInputSchema>;
export type CreateDocumentInput = z.infer<typeof createDocumentInputSchema>;
export type CreateDocumentVersionInput = z.infer<typeof createDocumentVersionInputSchema>;
export type DocumentVerificationInput = z.infer<typeof documentVerificationInputSchema>;
export type QuarantineReleaseInput = z.infer<typeof quarantineReleaseInputSchema>;
export type CreateDocumentShareInput = z.infer<typeof createDocumentShareInputSchema>;
export type AnonymizeDocumentInput = z.infer<typeof anonymizeDocumentInputSchema>;
export type DocumentRetentionPolicyInput = z.infer<typeof documentRetentionPolicyInputSchema>;
export type DocumentQuery = z.infer<typeof documentQuerySchema>;
export type DocumentVersionView = z.infer<typeof documentVersionViewSchema>;
export type DocumentLinkView = z.infer<typeof documentLinkViewSchema>;
export type DocumentShareView = z.infer<typeof documentShareViewSchema>;
export type DocumentView = z.infer<typeof documentViewSchema>;
export type DocumentCreateResponse = z.infer<typeof documentCreateResponseSchema>;
export type DocumentUploadResponse = z.infer<typeof documentUploadResponseSchema>;
export type DocumentDownloadTokenResponse = z.infer<typeof documentDownloadTokenResponseSchema>;
export type DocumentRetentionPolicyView = z.infer<typeof documentRetentionPolicyViewSchema>;

export type CmrPartyInfo = z.infer<typeof cmrPartyInfoSchema>;
export type CmrDangerousGoods = z.infer<typeof cmrDangerousGoodsSchema>;
export type CmrParticulars = z.infer<typeof cmrParticularsSchema>;
export type CreateCmrInput = z.infer<typeof createCmrInputSchema>;
export type CreateCmrFromTripInput = z.infer<typeof createCmrFromTripInputSchema>;
export type IssueCmrInput = z.infer<typeof issueCmrInputSchema>;
export type AmendCmrInput = z.infer<typeof amendCmrInputSchema>;
export type CancelCmrInput = z.infer<typeof cancelCmrInputSchema>;
export type SignCmrInput = z.infer<typeof signCmrInputSchema>;
export type ElectronicSignatureRecordView = z.infer<typeof electronicSignatureRecordViewSchema>;
export type CmrRevisionView = z.infer<typeof cmrRevisionViewSchema>;
export type EcmrLegalEvaluation = z.infer<typeof ecmrLegalEvaluationSchema>;
export type CmrDocumentView = z.infer<typeof cmrDocumentViewSchema>;

export type EpodPhotoInput = z.infer<typeof epodPhotoInputSchema>;
export type CreateEpodInput = z.infer<typeof createEpodInputSchema>;
export type VerifyEpodInput = z.infer<typeof verifyEpodInputSchema>;
export type EpodPhotoView = z.infer<typeof epodPhotoViewSchema>;
export type EpodRecordView = z.infer<typeof epodRecordViewSchema>;

export type RequirementConditionExpr = z.infer<typeof requirementConditionExprSchema>;
export type CreateRequirementRuleInput = z.infer<typeof createRequirementRuleInputSchema>;
export type DocumentRequirementRuleView = z.infer<typeof documentRequirementRuleViewSchema>;
export type EvaluateRequirementsInput = z.infer<typeof evaluateRequirementsInputSchema>;
export type EvaluatedRequirementItem = z.infer<typeof evaluatedRequirementItemSchema>;
export type RequirementsEvaluationResult = z.infer<typeof requirementsEvaluationResultSchema>;

export type StartExtractionInput = z.infer<typeof startExtractionInputSchema>;
export type ReviewExtractionFieldInput = z.infer<typeof reviewExtractionFieldInputSchema>;
export type ApproveExtractionInput = z.infer<typeof approveExtractionInputSchema>;
export type DocumentExtractionFieldView = z.infer<typeof documentExtractionFieldViewSchema>;
export type DocumentExtractionJobView = z.infer<typeof documentExtractionJobViewSchema>;

export type InvoiceAllocationInput = z.infer<typeof invoiceAllocationInputSchema>;
export type CreateDocumentInvoiceInput = z.infer<typeof createDocumentInvoiceInputSchema>;
export type ReconcileInvoiceInput = z.infer<typeof reconcileInvoiceInputSchema>;
export type RecordInvoicePaymentInput = z.infer<typeof recordInvoicePaymentInputSchema>;
export type ReverseInvoicePaymentInput = z.infer<typeof reverseInvoicePaymentInputSchema>;
export type RecordInvoicePaymentRefundInput = z.infer<typeof recordInvoicePaymentRefundInputSchema>;
export type ResolveLegacyPaymentInput = z.infer<typeof resolveLegacyPaymentInputSchema>;
export type DocumentInvoicePaymentRefundView = z.infer<typeof documentInvoicePaymentRefundViewSchema>;
export type DocumentInvoicePaymentView = z.infer<typeof documentInvoicePaymentViewSchema>;
export type VoidInvoiceInput = z.infer<typeof voidInvoiceInputSchema>;
export type InvoiceTripAllocationView = z.infer<typeof invoiceTripAllocationViewSchema>;
export type DocumentInvoiceView = z.infer<typeof documentInvoiceViewSchema>;
export type EstimatedVsActualComparison = z.infer<typeof estimatedVsActualComparisonSchema>;

export type CreateWaitDisputeInput = z.infer<typeof createWaitDisputeInputSchema>;
export type AddWaitDisputeEventInput = z.infer<typeof addWaitDisputeEventInputSchema>;
export type UpdateWaitDisputeStatusInput = z.infer<typeof updateWaitDisputeStatusInputSchema>;
export type WaitDisputeEventView = z.infer<typeof waitDisputeEventViewSchema>;
export type WaitDisputeCaseView = z.infer<typeof waitDisputeCaseViewSchema>;

export type CreateCustomerTrackingLinkInput = z.infer<typeof createCustomerTrackingLinkInputSchema>;
export type CustomerTrackingLinkView = z.infer<typeof customerTrackingLinkViewSchema>;
export type CustomerTrackingCreateResponse = z.infer<typeof customerTrackingCreateResponseSchema>;
export type CustomerTrackingPublicView = z.infer<typeof customerTrackingPublicViewSchema>;

export const bulkDocumentVerifySchema = z.strictObject({
  documentIds: z.array(idSchema).min(1).max(50),
  decision: z.enum(['VERIFIED', 'REJECTED']),
  verificationSourceLevel: documentVerificationSourceLevelSchema.optional(),
  note: z.string().trim().max(240).optional(),
  idempotencyKey: z.string().trim().min(8).max(160),
});
export type BulkDocumentVerifyInput = z.infer<typeof bulkDocumentVerifySchema>;
