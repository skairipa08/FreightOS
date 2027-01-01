import { z } from 'zod';

export const liveDataProviderIdSchema = z.enum([
  'TCMB_FX',
  'EPDK_FUEL_PETROL',
  'EPDK_FUEL_LPG',
  'MANUAL_OFFICIAL_IMPORT',
  'FUEL_OPERATOR_AUTHORIZED',
  'KGM_TOLLS',
  'GEOFABRIK_OSM',
  'VALHALLA_ROUTING',
  'IBB_OPEN_DATA',
  'KGM_ROAD_CLOSURES',
  'TOMTOM_TRAFFIC',
  'OPEN_METEO',
  'MET_NORWAY',
  'HERE_ROUTING',
  'PTV_ROUTING',
]);
export type LiveDataProviderId = z.infer<typeof liveDataProviderIdSchema>;

export const fuelPriceGranularitySchema = z.enum([
  'NATIONAL',
  'PROVINCE',
  'DISTRICT',
  'STATION',
]);
export type FuelPriceGranularity = z.infer<typeof fuelPriceGranularitySchema>;

export const tollAssetTypeSchema = z.enum(['BRIDGE', 'PLAZA', 'BARRIER', 'SEGMENT']);
export type TollAssetType = z.infer<typeof tollAssetTypeSchema>;

export const liveDataFreshnessSchema = z.enum([
  'LIVE',
  'FRESH',
  'STALE',
  'PARTIAL',
  'DEGRADED',
  'UNAVAILABLE',
  'BLOCKED_LICENSE',
  'BLOCKED_CREDENTIALS',
  'DEMO_ONLY',
]);
export type LiveDataFreshness = z.infer<typeof liveDataFreshnessSchema>;

export const liveDataSyncStatusSchema = z.enum(['SUCCEEDED', 'PARTIAL', 'FAILED', 'SKIPPED']);
export type LiveDataSyncStatus = z.infer<typeof liveDataSyncStatusSchema>;

export const liveDataFuelCategorySchema = z.enum([
  'DIESEL',
  'GASOLINE_95',
  'LPG_AUTOGAS',
  'LPG_BULK',
  'LPG_CYLINDER',
  'OTHER',
]);
export type LiveDataFuelCategory = z.infer<typeof liveDataFuelCategorySchema>;

export const liveDataVerificationLevelSchema = z.enum([
  'OFFICIAL_API',
  'OFFICIAL_XML',
  'OFFICIAL_PDF_PARSED',
  'OFFICIAL_METADATA',
  'NEEDS_REVIEW',
]);
export type LiveDataVerificationLevel = z.infer<typeof liveDataVerificationLevelSchema>;

export const liveDataProviderHealthSchema = z.object({
  providerId: liveDataProviderIdSchema,
  labelTr: z.string(),
  labelEn: z.string(),
  category: z.enum(['fx', 'fuel', 'tolls', 'osm_routing', 'traffic', 'weather']),
  sourceUrl: z.string(),
  licenseTag: z.string(),
  isNonCommercialDev: z.boolean(),
  configured: z.boolean(),
  commercialAllowed: z.boolean(),
  freshness: liveDataFreshnessSchema,
  coverageSummaryTr: z.string(),
  coverageSummaryEn: z.string(),
  recordCount: z.number().int().nonnegative(),
  lastAttemptAt: z.string().nullable(),
  lastSuccessfulSyncAt: z.string().nullable(),
  latestSourcePublishedAt: z.string().nullable(),
  validUntil: z.string().nullable(),
  latestDurationMs: z.number().int().nonnegative().nullable(),
  latestErrorCode: z.string().nullable(),
  estimatedCostMinor: z.number().int().nonnegative().nullable(),
  costCurrency: z.string().nullable(),
  blockersTr: z.array(z.string()),
  blockersEn: z.array(z.string()),
});
export type LiveDataProviderHealth = z.infer<typeof liveDataProviderHealthSchema>;

export const liveDataSnapshotSchema = z.object({
  checkedAtUtc: z.string(),
  productionGateOpen: z.boolean(),
  schedulerEnabled: z.boolean(),
  liveProviderCount: z.number().int().nonnegative(),
  degradedOrBlockedCount: z.number().int().nonnegative(),
  totalPersistedRecords: z.number().int().nonnegative(),
  providers: z.array(liveDataProviderHealthSchema),
});
export type LiveDataSnapshot = z.infer<typeof liveDataSnapshotSchema>;

export const liveDataSyncRequestSchema = z.strictObject({
  providers: z.array(liveDataProviderIdSchema).min(1).max(15).optional(),
  forceRefresh: z.boolean().default(false),
});
export type LiveDataSyncRequest = z.infer<typeof liveDataSyncRequestSchema>;

export const fxRateResponseSchema = z.object({
  provider: z.string(),
  bulletinNo: z.string().nullable(),
  rateDate: z.string(),
  currencyCode: z.string(),
  quoteCurrency: z.string(),
  unit: z.number().int().positive(),
  forexBuying: z.string().nullable(),
  forexSelling: z.string().nullable(),
  banknoteBuying: z.string().nullable(),
  banknoteSelling: z.string().nullable(),
  sourceUrl: z.string(),
  fetchedAt: z.string(),
  freshness: liveDataFreshnessSchema,
});

export const fuelPriceResponseSchema = z.object({
  provider: z.string(),
  effectiveDate: z.string(),
  provincePlateCode: z.number().int().min(1).max(81).nullable(),
  provinceName: z.string().nullable(),
  brand: z.string().nullable(),
  fuelTypeRaw: z.string(),
  fuelCategory: liveDataFuelCategorySchema,
  unit: z.string(),
  taxBasis: z.enum(['INCLUSIVE', 'EXCLUSIVE', 'UNKNOWN']).optional(),
  priceTry: z.string(),
  currency: z.string(),
  sourceUrl: z.string(),
  fetchedAt: z.string(),
  freshness: liveDataFreshnessSchema,
});

export const tollTariffResponseSchema = z.object({
  provider: z.string(),
  sourceDocument: z.string(),
  sourceUrl: z.string(),
  corridorName: z.string(),
  operatorCode: z.string().optional(),
  tariffVersion: z.string(),
  entryPlaza: z.string(),
  exitPlaza: z.string(),
  direction: z.string(),
  vehicleClass: z.number().int().min(1).max(6),
  vehicleClassLabel: z.string(),
  amountTry: z.string(),
  currency: z.string(),
  taxBasis: z.enum(['INCLUSIVE', 'EXCLUSIVE', 'KDV_INCLUSIVE', 'KDV_EXCLUSIVE', 'UNKNOWN']),
  effectiveYear: z.number().int(),
  effectiveFrom: z.string(),
  effectiveTo: z.string().nullable(),
  isBotConcession: z.boolean(),
  verificationLevel: liveDataVerificationLevelSchema,
  sourceSha256: z.string().nullable(),
  fetchedAt: z.string(),
  freshness: liveDataFreshnessSchema,
});
export type TollTariffResponse = z.infer<typeof tollTariffResponseSchema>;

export const kgmTariffEntryImportSchema = z.object({
  sourceDocument: z.string().min(1),
  sourceUrl: z.url(),
  sourceLastModified: z.string().nullable().optional(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  corridorCode: z.string().default(''),
  corridorName: z.string().min(1),
  operatorCode: z.string().default('KGM'),
  tariffVersion: z.string().default('KGM_2026_01'),
  entryPlaza: z.string().min(1),
  exitPlaza: z.string().min(1),
  direction: z.string().default('BIDIRECTIONAL'),
  vehicleClass: z.number().int().min(1).max(6),
  vehicleClassLabel: z.string().min(1),
  amountTry: z.number().positive(),
  taxBasis: z.string().default('INCLUSIVE'),
  effectiveYear: z.number().int().min(2020).max(2035),
  effectiveFrom: z.string().nullable().optional(),
  effectiveTo: z.string().nullable().optional(),
  isBotConcession: z.boolean().default(false),
  bridgeIncludedMode: z.enum(['STANDALONE', 'INCLUDED', 'EXTRA']).default('STANDALONE'),
  includedBridgeCode: z.string().nullable().optional(),
  isFullCorridor: z.boolean().default(false),
  isUTurnPenalty: z.boolean().default(false),
  verificationLevel: liveDataVerificationLevelSchema.default('OFFICIAL_PDF_PARSED'),
});
export type KgmTariffEntryImport = z.infer<typeof kgmTariffEntryImportSchema>;

export const manualFuelImportRowSchema = z.strictObject({
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  provincePlateCode: z.number().int().min(0).max(81).default(0),
  provinceName: z.string().min(1).max(80).nullable().optional(),
  districtName: z.string().max(80).default(''),
  granularity: fuelPriceGranularitySchema.default('PROVINCE'),
  brand: z.string().max(120).default(''),
  fuelTypeRaw: z.string().min(1).max(160),
  fuelCategory: liveDataFuelCategorySchema,
  unit: z.string().min(1).max(40).default('Litre'),
  taxBasis: z.enum(['INCLUSIVE', 'EXCLUSIVE', 'UNKNOWN']).default('UNKNOWN'),
  priceTry: z.number().positive().max(10000),
  sourceUrl: z.url(),
  isAuthorizedCommercial: z.boolean().default(false),
  provenanceNote: z.string().max(300).optional(),
}).superRefine((row, ctx) => {
  if (row.isAuthorizedCommercial && (!row.provenanceNote || row.provenanceNote.trim().length < 5)) {
    ctx.addIssue({
      code: 'custom',
      path: ['provenanceNote'],
      message: 'COMMERCIAL_AUTHORIZATION_REQUIRES_PROVENANCE_NOTE',
    });
  }
});

export const manualFuelImportRequestSchema = z.strictObject({
  provider: z.enum(['MANUAL_OFFICIAL_IMPORT', 'FUEL_OPERATOR_AUTHORIZED']).default('MANUAL_OFFICIAL_IMPORT'),
  rows: z.array(manualFuelImportRowSchema).min(1).max(500),
});
export type ManualFuelImportRequest = z.infer<typeof manualFuelImportRequestSchema>;

export const tollAssetLocationSchema = z.object({
  assetCode: z.string(),
  assetType: tollAssetTypeSchema,
  operatorCode: z.string(),
  corridorCode: z.string(),
  corridorName: z.string(),
  plazaName: z.string(),
  direction: z.string(),
  osmType: z.string(),
  osmId: z.string(),
  osmWayIds: z.array(z.string()),
  lat: z.number(),
  lng: z.number(),
  matchedDatasetId: z.string(),
  matchConfidence: z.number(),
  sourceProvenance: z.string(),
});
export type TollAssetLocationDto = z.infer<typeof tollAssetLocationSchema>;

export const tollOsmGapFindingSchema = z.object({
  datasetId: z.string(),
  corridorRef: z.string(),
  corridorCode: z.string(),
  corridorName: z.string(),
  totalKm: z.number(),
  tollYesKm: z.number(),
  tollNoKm: z.number(),
  tollMissingKm: z.number(),
  missingTagPct: z.number(),
  tollMissingWays: z.number().int(),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  sampleMissingWayIds: z.array(z.string()),
  detectedAt: z.string(),
});
export type TollOsmGapFindingDto = z.infer<typeof tollOsmGapFindingSchema>;

export const liveDataReferenceBundleSchema = z.object({
  requestedDate: z.string(),
  targetCurrency: z.string(),
  fx: z.object({
    source: z.string(),
    freshness: liveDataFreshnessSchema,
    bulletinNo: z.string().nullable(),
    rateDate: z.string().nullable(),
    pairCount: z.number().int(),
    exchange: z.array(z.object({
      date: z.string(),
      from: z.string(),
      to: z.string(),
      rate: z.string(),
      source: z.object({ label: z.string(), evidence: z.enum(['A', 'B', 'C', 'U']) }),
    })),
  }),
  fuel: z.object({
    diesel: z.object({
      priceTry: z.string(),
      effectiveDate: z.string(),
      provider: z.string(),
      freshness: liveDataFreshnessSchema,
      granularity: fuelPriceGranularitySchema,
      provincePlateCode: z.number().int().nullable(),
      provinceName: z.string().nullable(),
      isAuthorizedCommercial: z.boolean(),
      sampleCount: z.number().int().positive().optional(),
      aggregationMethod: z.string().optional(),
    }).nullable(),
    gasoline95: z.object({
      priceTry: z.string(),
      effectiveDate: z.string(),
      provider: z.string(),
      freshness: liveDataFreshnessSchema,
      granularity: fuelPriceGranularitySchema,
      provincePlateCode: z.number().int().nullable(),
      provinceName: z.string().nullable(),
      isAuthorizedCommercial: z.boolean(),
      sampleCount: z.number().int().positive().optional(),
      aggregationMethod: z.string().optional(),
    }).nullable(),
    lpgAutogas: z.object({
      priceTry: z.string(),
      effectiveDate: z.string(),
      provider: z.string(),
      freshness: liveDataFreshnessSchema,
      granularity: fuelPriceGranularitySchema,
      provincePlateCode: z.number().int().nullable(),
      provinceName: z.string().nullable(),
      isAuthorizedCommercial: z.boolean(),
      sampleCount: z.number().int().positive().optional(),
      aggregationMethod: z.string().optional(),
    }).nullable(),
    missingFuelCategories: z.array(z.string()),
  }),
  tolls: z.object({
    provider: z.string(),
    freshness: liveDataFreshnessSchema,
    tariffVersionCount: z.number().int(),
    corridorCount: z.number().int(),
    tariffRowCount: z.number().int(),
    mappedAssetCount: z.number().int(),
    osmGapCorridorCount: z.number().int(),
  }),
  missingComponents: z.array(z.string()),
});
export type LiveDataReferenceBundle = z.infer<typeof liveDataReferenceBundleSchema>;

export const truckParkingFacilitySchema = z.strictObject({
  facilityId: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(200),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  sourceKind: z.enum(['STATIC_OSM', 'LIVE_NAP']),
  availabilityStatus: z.enum(['AVAILABLE', 'FULL', 'UNAVAILABLE']),
  availableSpaces: z.number().int().nonnegative().nullable(),
  totalSpaces: z.number().int().nonnegative().nullable(),
  reservationSupported: z.literal(false),
  hgvSuitable: z.boolean(),
  amenities: z.array(z.enum(['TOILET', 'SHOWER', 'FUEL', 'FOOD', 'SECURITY_FENCE', 'CCTV', 'LIGHTING', 'WIFI'])),
  detourKm: z.number().finite().nonnegative().nullable(),
  observedAtIso: z.iso.datetime(),
  sourceLabel: z.string().trim().min(1).max(200),
});
export type TruckParkingFacility = z.infer<typeof truckParkingFacilitySchema>;

export const borderWaitObservationSchema = z.strictObject({
  gateCode: z.string().trim().min(2).max(40),
  gateName: z.string().trim().min(1).max(120),
  direction: z.enum(['EXIT_TR', 'ENTRY_TR', 'BOTH']),
  waitKind: z.enum(['MEASURED', 'FORECAST', 'UNAVAILABLE']),
  waitMinutes: z.number().int().nonnegative().nullable(),
  observedAtIso: z.iso.datetime(),
  sourceLabel: z.string().trim().min(1).max(200),
});
export type BorderWaitObservation = z.infer<typeof borderWaitObservationSchema>;
