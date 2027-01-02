import { z } from 'zod';
import { curveSchema, energySchema } from './finance';
import { smartRestLegInputSchema, smartRestVehicleRestrictionsSchema } from './smart-rest';

export const FUEL_TYPE_CODES = [
  'DIESEL',
  'HVO',
  'LNG',
  'CNG',
  'ADBLUE',
  'LPG',
  'GASOLINE',
  'ELECTRIC',
] as const;
export const fuelTypeCodeSchema = z.enum(FUEL_TYPE_CODES);
export type FuelTypeCode = z.infer<typeof fuelTypeCodeSchema>;

export const fuelStationHgvAccessSchema = z.enum([
  'VERIFIED_YES',
  'DESIGNATED',
  'UNKNOWN',
]);
export type FuelStationHgvAccess = z.infer<typeof fuelStationHgvAccessSchema>;

export const trFuelStationRecordSchema = z.strictObject({
  stationId: z.string().trim().min(1).max(120),
  osmId: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().min(1).max(100).nullable(),
  operator: z.string().trim().min(1).max(120).nullable(),
  countryCode: z.literal('TR'),
  provincePlateCode: z.number().int().min(1).max(81),
  provinceName: z.string().trim().min(1).max(60),
  lat: z.number().finite().min(35.5).max(42.5),
  lng: z.number().finite().min(25.5).max(45.0),
  hgvAccess: fuelStationHgvAccessSchema,
  fuelTypes: z.array(fuelTypeCodeSchema),
  openingHours: z.string().trim().max(120).nullable(),
  stationPriceTry: z.null(),
  priceStatus: z.literal('UNAVAILABLE'),
  sourceKind: z.literal('STATIC_OSM'),
  sourceLabel: z.literal('OSM_TURKEY_LATEST_ODBL'),
  observedAtIso: z.iso.datetime(),
});
export type TrFuelStationRecord = z.infer<typeof trFuelStationRecordSchema>;

export const fuelPriceSourceKindSchema = z.enum([
  'AUTHORIZED_COMMERCIAL',
  'EPDK_PROVINCE_MEDIAN',
  'MANUAL_USER',
  'UNAVAILABLE',
]);
export type FuelPriceSourceKind = z.infer<typeof fuelPriceSourceKindSchema>;

export const fuelTaxBasisInputSchema = z.enum(['KDV_INCLUSIVE', 'KDV_EXCLUSIVE', 'INCLUSIVE', 'EXCLUSIVE', 'UNKNOWN']);
export type FuelTaxBasisInput = z.infer<typeof fuelTaxBasisInputSchema>;
export const fuelTaxBasisKdvSchema = z.enum(['KDV_INCLUSIVE', 'KDV_EXCLUSIVE', 'UNKNOWN']);
export type FuelTaxBasisKdv = z.infer<typeof fuelTaxBasisKdvSchema>;
export const canonicalFuelTaxBasisSchema = z.enum(['INCLUSIVE', 'EXCLUSIVE', 'UNKNOWN']);
export type CanonicalFuelTaxBasis = z.infer<typeof canonicalFuelTaxBasisSchema>;

export function normalizeFuelTaxBasis(value: FuelTaxBasisInput | null | undefined): FuelTaxBasisKdv {
  if (value === 'INCLUSIVE' || value === 'KDV_INCLUSIVE') return 'KDV_INCLUSIVE';
  if (value === 'EXCLUSIVE' || value === 'KDV_EXCLUSIVE') return 'KDV_EXCLUSIVE';
  return 'UNKNOWN';
}

export function toCanonicalFuelTaxBasis(value: FuelTaxBasisInput | null | undefined): CanonicalFuelTaxBasis {
  if (value === 'INCLUSIVE' || value === 'KDV_INCLUSIVE') return 'INCLUSIVE';
  if (value === 'EXCLUSIVE' || value === 'KDV_EXCLUSIVE') return 'EXCLUSIVE';
  return 'UNKNOWN';
}

export const fuelPriceObservationInputSchema = z.strictObject({
  stationId: z.string().trim().min(1).max(120).optional(),
  provincePlateCode: z.number().int().min(1).max(81).optional(),
  priceTryPerLitre: z.string().regex(/^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,4})?$/),
  sourceKind: fuelPriceSourceKindSchema.exclude(['UNAVAILABLE']),
  sourceLabel: z.string().trim().min(1).max(160),
  observedAtIso: z.iso.datetime(),
  taxBasis: fuelTaxBasisInputSchema.default('KDV_INCLUSIVE'),
});
export type FuelPriceObservationInput = z.infer<typeof fuelPriceObservationInputSchema>;

export const fuelConsumptionInputSchema = z.strictObject({
  baseLPer100Km: z.number().finite().positive().max(120).nullable(),
  consumptionSource: z.enum(['CPIE_MODEL', 'VEHICLE_SPEC', 'CALIBRATED_FULL_TO_FULL', 'UNAVAILABLE']).default('VEHICLE_SPEC'),
  payloadKg: z.number().finite().nonnegative().max(100000).default(0),
  avgSpeedKmh: z.number().finite().positive().max(130).nullable().optional(),
  elevationGainM: z.number().finite().nonnegative().max(30000).nullable().optional(),
  ambientTempC: z.number().finite().min(-45).max(55).nullable().optional(),
  headwindKmh: z.number().finite().min(-150).max(150).nullable().optional(),
  fuelEnergyType: energySchema.optional(),
  adBlueRatio: z.number().finite().min(0).max(0.2).optional(),
  consumptionCurve: curveSchema.optional(),
});
export type FuelConsumptionInput = z.infer<typeof fuelConsumptionInputSchema>;

export const fuelTankStateSchema = z.strictObject({
  tankCapacityLitres: z.number().finite().positive().max(2500),
  currentFuelLitres: z.number().finite().nonnegative().max(2500),
  reserveFuelLitres: z.number().finite().nonnegative().max(500).default(60),
  adBlueTankCapacityLitres: z.number().finite().positive().max(400).optional(),
  currentAdBlueLitres: z.number().finite().nonnegative().max(400).optional(),
  adBlueReserveLitres: z.number().finite().nonnegative().max(100).optional(),
});
export type FuelTankState = z.infer<typeof fuelTankStateSchema>;

export const scheduledRestAnchorSchema = z.strictObject({
  eventId: z.string().trim().min(1).max(80),
  routeKmAtStop: z.number().finite().nonnegative(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  durationMinutes: z.number().int().nonnegative(),
  facilityId: z.string().nullable().optional(),
  restDetourAlreadyCounted: z.boolean().optional(),
});

export const fuelPlanRequestSchema = z.strictObject({
  departureAtUtc: z.iso.datetime(),
  legs: z.array(smartRestLegInputSchema).min(1).max(30),
  vehicle: smartRestVehicleRestrictionsSchema.optional(),
  consumption: fuelConsumptionInputSchema,
  tank: fuelTankStateSchema,
  priceObservations: z.array(fuelPriceObservationInputSchema).max(100).default([]),
  baselinePriceTryPerLitre: z.string().regex(/^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,4})?$/).nullable().optional(),
  maxPriceAgeDays: z.number().int().min(1).max(30).default(7),
  driverCostPerHourTry: z.number().finite().nonnegative().max(10000).nullable().optional(),
  vehicleOperatingCostPerKmTry: z.number().finite().nonnegative().max(500).nullable().optional(),
  maxDetourKm: z.number().finite().min(1).max(50).default(15),
  onlyVerifiedHgvAccess: z.boolean().default(false),
  restStops: z.array(scheduledRestAnchorSchema).max(30).default([]),
  measureRoadDetours: z.boolean().default(true),
  maxStops: z.number().int().min(1).max(10).default(5),
  avoidTolls: z.boolean().default(false),
  avoidFerry: z.boolean().default(false),
  routeObjectives: z.array(z.enum(['FASTEST', 'SHORTEST', 'CHEAPEST', 'LOWEST_ECONOMIC_COST', 'NO_TOLL'])).default(['FASTEST']),
  useServerReferenceFuelPrices: z.boolean().optional(),
  redactFinancials: z.boolean().default(false),
});
export type FuelPlanRequest = z.infer<typeof fuelPlanRequestSchema>;

export const fuelStopPlanItemSchema = z.object({
  sequence: z.number().int().positive(),
  stationId: z.string(),
  osmId: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  provincePlateCode: z.number().int().min(1).max(81),
  provinceName: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  hgvAccess: fuelStationHgvAccessSchema,
  verifiedFuelTypes: z.array(fuelTypeCodeSchema),
  routeKmAtStop: z.number().nonnegative(),
  fuelBeforeArrivalLitres: z.number(),
  fuelDeficitLitres: z.number().nonnegative().optional(),
  fillLitres: z.number().nonnegative(),
  fuelAfterDepartureLitres: z.number().nonnegative(),
  reachableWithReserve: z.boolean(),
  combinedWithRestEventId: z.string().nullable(),
  colocationEvidence: z.enum(['EXACT_FACILITY_ID', 'OSM_SAME_SERVICE_AREA', 'PROXIMITY_220M', 'NONE']).optional(),
  restDetourDeduplicated: z.boolean().optional(),
  priceTryPerLitre: z.string().nullable(),
  priceSourceKind: fuelPriceSourceKindSchema,
  priceSourceLabel: z.string().nullable(),
  priceObservedAtIso: z.string().nullable(),
  priceFreshness: z.enum(['FRESH', 'STALE', 'FUTURE_REJECTED', 'UNAVAILABLE']),
  taxBasis: fuelTaxBasisKdvSchema.optional(),
  detour: z.object({
    detourKm: z.number().nonnegative().nullable(),
    detourMinutes: z.number().nonnegative().nullable(),
    approachMinutes: z.number().nonnegative().nullable(),
    source: z.enum(['VALHALLA_ROAD', 'UNAVAILABLE']),
    reason: z.string().optional(),
  }),
  grossFuelSavingTry: z.string().nullable(),
  detourFuelCostTry: z.string().nullable(),
  detourTimeCostTry: z.string().nullable(),
  detourTollCostTry: z.string().nullable(),
  detourVehicleOpCostTry: z.string().nullable(),
  netSavingTry: z.string().nullable(),
  netSavingStatus: z.enum(['VERIFIED_SAVING', 'NET_LOSS', 'INCOMPLETE_COSTS', 'NO_PRICE_DATA']),
  estimatedFuelCostTry: z.string().nullable(),
  warnings: z.array(z.string()),
});
export type FuelStopPlanItem = z.infer<typeof fuelStopPlanItemSchema>;

export const fuelPlanResponseSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  countryScope: z.literal('TR'),
  currency: z.literal('TRY'),
  datasetAttribution: z.object({
    sourceDataset: z.string(),
    sourceDatasetMd5: z.string(),
    snapshotAtIso: z.iso.datetime(),
    license: z.literal('ODbL-1.0'),
    attribution: z.string(),
    totalCatalogStations: z.number().int().nonnegative(),
  }),
  consumption: z.object({
    effectiveLPer100Km: z.number().positive().nullable(),
    baseLPer100Km: z.number().positive().nullable(),
    loadAdjustmentPct: z.number(),
    elevationAdjustmentPct: z.number(),
    environmentAdjustmentPct: z.number(),
    source: z.enum(['CPIE_MODEL', 'VEHICLE_SPEC', 'CALIBRATED_FULL_TO_FULL', 'UNAVAILABLE']),
    accuracyGuaranteed: z.literal(false),
  }),
  tankSummary: z.object({
    tankCapacityLitres: z.number(),
    initialFuelLitres: z.number(),
    reserveFuelLitres: z.number(),
    estimatedTripConsumptionLitres: z.number().nullable(),
    finalFuelLitres: z.number().nullable(),
    reachesDestinationWithReserve: z.boolean().nullable(),
    initialRangeKm: z.number().nullable(),
  }),
  stops: z.array(fuelStopPlanItemSchema),
  totalPlannedFillLitres: z.number().nonnegative(),
  totalPlannedFuelSpendTry: z.string().nullable(),
  totalVerifiedNetSavingsTry: z.string().nullable(),
  savingsStatus: z.enum(['COMPLETE', 'PARTIAL', 'UNAVAILABLE']),
  spendCoverageStatus: z.enum(['COMPLETE', 'PARTIAL', 'UNAVAILABLE']).optional(),
  totalVerifiedDetourKm: z.number().nonnegative().nullable().optional(),
  totalVerifiedDetourMinutes: z.number().nonnegative().nullable().optional(),
  totalVerifiedDetourCostTry: z.string().nullable().optional(),
  totalJourneyFuelAndDetourCostTry: z.string().nullable().optional(),
  fuelDeficitWarning: z.boolean().optional(),
  detourGatewayStatus: z.enum(['USED', 'UNAVAILABLE', 'SKIPPED']),
  financialsRedacted: z.boolean(),
  warnings: z.array(z.string()),
});
export type FuelPlanResponse = z.infer<typeof fuelPlanResponseSchema>;

export const fuelExpenseEntrySchema = z.strictObject({
  stationId: z.string().trim().max(120).optional(),
  litres: z.string().regex(/^(?:0|[1-9][0-9]{0,4})(?:\.[0-9]{1,3})?$/),
  totalAmountTry: z.string().regex(/^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,2})?$/),
  receiptRef: z.string().trim().max(80).optional(),
  occurredAtIso: z.iso.datetime(),
});

export const fuelReconcileRequestSchema = z.strictObject({
  plannedLitres: z.string().regex(/^(?:0|[1-9][0-9]{0,4})(?:\.[0-9]{1,3})?$/).nullable(),
  plannedTotalTry: z.string().regex(/^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,2})?$/).nullable(),
  actualEntries: z.array(fuelExpenseEntrySchema).max(50),
});
export type FuelReconcileRequest = z.infer<typeof fuelReconcileRequestSchema>;

export const fuelReconcileResponseSchema = z.object({
  currency: z.literal('TRY'),
  plannedLitres: z.string().nullable(),
  plannedTotalTry: z.string().nullable(),
  actualLitres: z.string(),
  actualTotalTry: z.string(),
  effectivePriceTryPerLitre: z.string().nullable(),
  varianceLitres: z.string().nullable(),
  varianceTry: z.string().nullable(),
  variancePct: z.string().nullable(),
  reconciliationStatus: z.enum(['MATCHED', 'OVER_BUDGET', 'UNDER_BUDGET', 'MISSING_PLAN', 'MISSING_ACTUALS']),
  entryCount: z.number().int().nonnegative(),
});
export type FuelReconcileResponse = z.infer<typeof fuelReconcileResponseSchema>;

export const fuelStationQuerySchema = z.strictObject({
  provincePlateCode: z.coerce.number().int().min(1).max(81).optional(),
  brand: z.string().trim().min(1).max(60).optional(),
  onlyVerifiedHgv: z.coerce.boolean().optional(),
  fuelType: fuelTypeCodeSchema.optional(),
  search: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type FuelStationQuery = z.infer<typeof fuelStationQuerySchema>;
