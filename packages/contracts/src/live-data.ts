import { z } from 'zod';

export const liveDataProviderIdSchema = z.enum([
  'TCMB_FX',
  'EPDK_FUEL_PETROL',
  'EPDK_FUEL_LPG',
  'KGM_TOLLS',
  'GEOFABRIK_OSM',
  'VALHALLA_ROUTING',
  'OPEN_METEO',
  'MET_NORWAY',
  'HERE_ROUTING',
  'PTV_ROUTING',
]);
export type LiveDataProviderId = z.infer<typeof liveDataProviderIdSchema>;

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
  category: z.enum(['fx', 'fuel', 'tolls', 'osm_routing', 'weather']),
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
  providers: z.array(liveDataProviderIdSchema).min(1).max(10).optional(),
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
  entryPlaza: z.string(),
  exitPlaza: z.string(),
  vehicleClass: z.number().int().min(1).max(6),
  vehicleClassLabel: z.string(),
  amountTry: z.string(),
  currency: z.string(),
  effectiveYear: z.number().int(),
  isBotConcession: z.boolean(),
  verificationLevel: liveDataVerificationLevelSchema,
  sourceSha256: z.string().nullable(),
  fetchedAt: z.string(),
  freshness: liveDataFreshnessSchema,
});

export const kgmTariffEntryImportSchema = z.object({
  sourceDocument: z.string().min(1),
  sourceUrl: z.url(),
  sourceLastModified: z.string().nullable().optional(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  corridorName: z.string().min(1),
  entryPlaza: z.string().min(1),
  exitPlaza: z.string().min(1),
  vehicleClass: z.number().int().min(1).max(6),
  vehicleClassLabel: z.string().min(1),
  amountTry: z.number().positive(),
  effectiveYear: z.number().int().min(2020).max(2035),
  effectiveFrom: z.string().nullable().optional(),
  isBotConcession: z.boolean().default(false),
  verificationLevel: liveDataVerificationLevelSchema.default('OFFICIAL_PDF_PARSED'),
});
export type KgmTariffEntryImport = z.infer<typeof kgmTariffEntryImportSchema>;
