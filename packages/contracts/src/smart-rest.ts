import { z } from 'zod';
import {
  driverInitialStateInputSchema,
  driverRuleRegimeSchema,
  scheduledRestEventSchema,
} from './routing';

export const REST_AMENITY_CODES = [
  'TOILET',
  'SHOWER',
  'FUEL',
  'FOOD',
  'SECURITY_FENCE',
  'CCTV',
  'LIGHTING',
  'WIFI',
] as const;

export const restAmenityCodeSchema = z.enum(REST_AMENITY_CODES);
export type RestAmenityCode = z.infer<typeof restAmenityCodeSchema>;

export const restFacilityKindSchema = z.enum([
  'TRUCK_PARKING',
  'TRUCK_STOP',
  'HIGHWAY_SERVICES',
  'REST_AREA',
]);
export type RestFacilityKind = z.infer<typeof restFacilityKindSchema>;

export const restHgvSuitabilitySchema = z.enum([
  'VERIFIED_OSM_HGV',
  'HIGHWAY_SERVICES_UNVERIFIED',
  'REST_AREA_UNVERIFIED',
  'UNVERIFIED_NAME_MATCH',
]);
export type RestHgvSuitability = z.infer<typeof restHgvSuitabilitySchema>;

export const trRestFacilityRecordSchema = z.strictObject({
  facilityId: z.string().trim().min(1).max(120),
  osmId: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  countryCode: z.literal('TR'),
  provincePlateCode: z.number().int().min(1).max(81),
  provinceName: z.string().trim().min(1).max(60),
  lat: z.number().finite().min(35.5).max(42.5),
  lng: z.number().finite().min(25.5).max(45.0),
  facilityKind: restFacilityKindSchema,
  hgvSuitable: z.boolean(),
  hgvSuitability: restHgvSuitabilitySchema,
  accessType: z.enum(['PUBLIC', 'CUSTOMERS', 'PERMISSIVE', 'UNKNOWN']),
  fee: z.enum(['YES', 'NO', 'UNKNOWN']),
  operator: z.string().trim().min(1).max(120).nullable(),
  totalSpaces: z.number().int().positive().nullable(),
  capacityScope: z.enum(['HGV', 'TOTAL_PARKING', 'UNKNOWN']),
  availableSpaces: z.null(),
  availabilityStatus: z.literal('UNAVAILABLE'),
  reservationSupported: z.literal(false),
  amenities: z.array(restAmenityCodeSchema),
  sourceKind: z.literal('STATIC_OSM'),
  sourceLabel: z.literal('OSM_TURKEY_LATEST_ODBL'),
  observedAtIso: z.iso.datetime(),
});
export type TrRestFacilityRecord = z.infer<typeof trRestFacilityRecordSchema>;

export const smartRestFacilityDetourSchema = z.strictObject({
  detourKm: z.number().finite().nonnegative().nullable(),
  detourMinutes: z.number().finite().nonnegative().nullable(),
  approachKm: z.number().finite().nonnegative().nullable().optional(),
  approachMinutes: z.number().finite().nonnegative().nullable().optional(),
  source: z.enum(['VALHALLA_ROAD', 'UNAVAILABLE']),
  reason: z.string().max(160).optional(),
});
export type SmartRestFacilityDetour = z.infer<typeof smartRestFacilityDetourSchema>;

export const smartRestStopCandidateSchema = z.object({
  facilityId: z.string(),
  osmId: z.string(),
  name: z.string(),
  provincePlateCode: z.number().int().min(1).max(81),
  provinceName: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  facilityKind: restFacilityKindSchema,
  hgvSuitable: z.boolean(),
  hgvSuitability: restHgvSuitabilitySchema,
  accessType: z.enum(['PUBLIC', 'CUSTOMERS', 'PERMISSIVE', 'UNKNOWN']),
  fee: z.enum(['YES', 'NO', 'UNKNOWN']),
  feeAmountTry: z.null(),
  operator: z.string().nullable(),
  totalSpaces: z.number().int().positive().nullable(),
  capacityScope: z.enum(['HGV', 'TOTAL_PARKING', 'UNKNOWN']),
  availableSpaces: z.null(),
  availabilityStatus: z.literal('UNAVAILABLE'),
  reservationSupported: z.literal(false),
  verifiedAmenities: z.array(restAmenityCodeSchema),
  unknownAmenities: z.array(restAmenityCodeSchema),
  detour: smartRestFacilityDetourSchema,
  routeLegId: z.string().nullable(),
  routeKmAtStop: z.number().nonnegative(),
  suitabilityScore: z.number().int(),
  warnings: z.array(z.string()),
  sourceKind: z.literal('STATIC_OSM'),
  sourceLabel: z.literal('OSM_TURKEY_LATEST_ODBL'),
  observedAtIso: z.iso.datetime(),
});
export type SmartRestStopCandidate = z.infer<typeof smartRestStopCandidateSchema>;

export const smartRestManualOverrideSchema = z.strictObject({
  eventId: z.string().trim().min(1).max(60),
  facilityId: z.string().trim().min(1).max(120).optional(),
  overrideStartOffsetMin: z.number().int().min(-360).max(720).optional(),
  overrideDurationMin: z.number().int().min(0).max(4320).optional(),
  note: z.string().trim().max(240).optional(),
});
export type SmartRestManualOverride = z.infer<typeof smartRestManualOverrideSchema>;

export const smartRestLegInputSchema = z.strictObject({
  legId: z.string().trim().min(1).max(120),
  countryCode: z.string().regex(/^[A-Z]{2}$/).default('TR'),
  distanceKm: z.number().finite().nonnegative().max(10000),
  drivingMinutes: z.number().finite().nonnegative().max(20000),
  trafficDelayMinutes: z.number().finite().nonnegative().max(5000).default(0),
  waitMinutes: z.number().finite().nonnegative().max(10000).default(0),
  geometry: z.array(z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)])).min(2).max(20000),
});
export type SmartRestLegInput = z.infer<typeof smartRestLegInputSchema>;

export const smartRestVehicleRestrictionsSchema = z.strictObject({
  vehicleType: z.enum(['TRACTOR', 'TRUCK', 'RIGID', 'VAN', 'TRAILER', 'OTHER']).optional(),
  heightMm: z.number().int().positive().max(6000).nullable().optional(),
  widthMm: z.number().int().positive().max(4500).nullable().optional(),
  lengthMm: z.number().int().positive().max(30000).nullable().optional(),
  grossKg: z.number().int().positive().max(120000).nullable().optional(),
  totalAxleCount: z.number().int().min(2).max(20).nullable().optional(),
  axleLoadsKg: z.array(z.number().int().positive().max(30000)).min(2).max(20).optional(),
  adrClass: z.string().trim().max(32).nullable().optional(),
  adrTunnelCode: z.enum(['NONE', 'B', 'C', 'D', 'E']).nullable().optional(),
  fuelLPer100Km: z.number().finite().positive().max(120).nullable().optional(),
});
export type SmartRestVehicleRestrictions = z.infer<typeof smartRestVehicleRestrictionsSchema>;

export const smartRestPlanRequestSchema = z.strictObject({
  departureAtUtc: z.iso.datetime(),
  promisedDeliveryAtUtc: z.iso.datetime().nullable().optional(),
  legs: z.array(smartRestLegInputSchema).min(1).max(30),
  driverState: driverInitialStateInputSchema.optional(),
  vehicle: smartRestVehicleRestrictionsSchema.optional(),
  maxDetourKm: z.number().finite().min(1).max(80).default(25),
  maxCorridorSearchDeg: z.number().finite().min(0.05).max(0.5).default(0.2),
  onlyVerifiedHgv: z.boolean().default(false),
  requiredAmenities: z.array(restAmenityCodeSchema).max(8).default([]),
  fuelPriceTryPerLitre: z.number().finite().positive().max(500).nullable().optional(),
  driverCostPerHourTry: z.number().finite().nonnegative().max(10000).nullable().optional(),
  baseDrivingCpieTry: z.number().finite().nonnegative().max(5000000).nullable().optional(),
  baseCpieScope: z.enum(['FULL', 'VARIABLE', 'PARTIAL', 'UNAVAILABLE']).default('UNAVAILABLE'),
  baseCpieIncludesRestTime: z.boolean().default(false),
  baseCpieIncludesDriverCost: z.boolean().default(false),
  parkingFeeKnownTry: z.number().finite().nonnegative().max(100000).nullable().optional(),
  routeObjectives: z.array(z.enum(['FASTEST', 'SHORTEST', 'CHEAPEST', 'LOWEST_ECONOMIC_COST', 'NO_TOLL'])).default(['FASTEST']),
  avoidTolls: z.boolean().default(false),
  avoidFerry: z.boolean().default(false),
  orderedStops: z.array(z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)])).max(30).default([]),
  manualOverrides: z.array(smartRestManualOverrideSchema).max(20).default([]),
  measureRoadDetours: z.boolean().default(true),
  facilityLimitPerStop: z.number().int().min(1).max(8).default(4),
});
export type SmartRestPlanRequest = z.infer<typeof smartRestPlanRequestSchema>;

export const smartRestScheduledStopSchema = z.object({
  event: scheduledRestEventSchema,
  routeLegId: z.string().nullable(),
  routeKmAtStop: z.number().nonnegative(),
  anchorCoord: z.tuple([z.number().finite(), z.number().finite()]),
  recommendedStop: smartRestStopCandidateSchema.nullable(),
  alternativeStops: z.array(smartRestStopCandidateSchema),
  manualOverrideApplied: z.boolean(),
  manualOverrideNote: z.string().nullable(),
  reachabilityStatus: z.enum(['REACHABLE_BEFORE_LIMIT', 'EXCEEDS_DRIVING_LIMIT', 'UNVERIFIED_DETOUR_UNKNOWN']).default('UNVERIFIED_DETOUR_UNKNOWN'),
  triggeredByDetourReplan: z.boolean().default(false),
  complianceWarnings: z.array(z.string()),
  facilitySelectionStatus: z.enum([
    'VERIFIED_HGV_SUGGESTED',
    'UNVERIFIED_FACILITY_SUGGESTED',
    'MANUAL_OVERRIDE_SELECTED',
    'NO_SUITABLE_FACILITY_FOUND',
  ]),
});
export type SmartRestScheduledStop = z.infer<typeof smartRestScheduledStopSchema>;

export const smartRestEconomicsSchema = z.object({
  currency: z.literal('TRY'),
  totalDrivingMinutes: z.number().nonnegative(),
  totalBreakMinutes: z.number().nonnegative(),
  totalDailyRestMinutes: z.number().nonnegative(),
  totalWeeklyRestMinutes: z.number().nonnegative(),
  totalWaitMinutes: z.number().nonnegative(),
  totalVerifiedDetourKm: z.number().nonnegative().nullable(),
  totalVerifiedDetourMinutes: z.number().nonnegative().nullable(),
  detourMeasurementStatus: z.enum(['COMPLETE', 'PARTIAL', 'UNAVAILABLE', 'NOT_APPLICABLE']),
  totalJourneyMinutes: z.number().nonnegative(),
  estimatedArrivalUtc: z.iso.datetime(),
  incrementalDetourFuelTry: z.number().nonnegative().nullable(),
  incrementalBreakRestTimeCostTry: z.number().nonnegative().nullable(),
  incrementalDetourTimeCostTry: z.number().nonnegative().nullable(),
  parkingFeeStatus: z.enum(['KNOWN', 'UNKNOWN_NOT_ASSUMED_ZERO']),
  parkingFeeKnownTry: z.number().nonnegative().nullable().default(null),
  knownSubtotalTry: z.number().nonnegative().nullable().default(null),
  totalKnownIncrementalTry: z.number().nonnegative().nullable(),
  adjustedCpieScope: z.enum(['FULL', 'PARTIAL', 'UNAVAILABLE']).default('UNAVAILABLE'),
  adjustedCpieTotalTry: z.number().nonnegative().nullable(),
  duplicateRestTimePrevented: z.boolean().default(false),
  doubleCountPrevented: z.boolean(),
  warnings: z.array(z.string()),
});
export type SmartRestEconomics = z.infer<typeof smartRestEconomicsSchema>;

export const smartRestPlanResponseSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  countryScope: z.literal('TR'),
  regime: driverRuleRegimeSchema,
  ruleVersion: z.string(),
  legalAdvice: z.literal(false),
  parkingGuaranteed: z.literal(false),
  driverComplianceGuaranteed: z.literal(false),
  liveParkingFeedAvailable: z.literal(false),
  datasetAttribution: z.object({
    sourceDataset: z.string(),
    sourceDatasetMd5: z.string(),
    snapshotAtIso: z.iso.datetime(),
    license: z.literal('ODbL-1.0'),
    attribution: z.string(),
    totalCatalogFacilities: z.number().int().nonnegative(),
  }),
  planStatus: z.enum([
    'COMPLIANT_PLAN_NO_PARKING_GUARANTEE',
    'COMPLIANT_WITH_WARNINGS',
    'UNVERIFIED_MISSING_DRIVER_HISTORY',
    'NON_COMPLIANT_WINDOW',
    'NON_COMPLIANT_MANUAL_OVERRIDE',
    'NO_REST_REQUIRED',
  ]),
  historyKnown: z.boolean(),
  departureAtUtc: z.iso.datetime(),
  estimatedArrivalUtc: z.iso.datetime(),
  deliveryWindow: z.object({
    promisedByUtc: z.iso.datetime().nullable(),
    estimatedArrivalUtc: z.iso.datetime(),
    status: z.enum(['MEETS_WINDOW', 'MISSES_WINDOW', 'UNVERIFIED_MISSING_HISTORY', 'NO_WINDOW_SPECIFIED']),
    slackMinutes: z.number().nullable(),
  }),
  remainingDriving: z.object({
    beforeNextBreakMinutes: z.number().int().nonnegative(),
    dailyMinutes: z.number().int().nonnegative(),
    weeklyMinutes: z.number().int().nonnegative(),
    fortnightlyMinutes: z.number().int().nonnegative(),
  }),
  scheduledStops: z.array(smartRestScheduledStopSchema),
  replanIterations: z.number().int().min(0).max(5).default(1),
  additionalStopsTriggeredByDetour: z.number().int().nonnegative().default(0),
  economics: smartRestEconomicsSchema,
  warnings: z.array(z.string()),
  detourGatewayStatus: z.enum(['USED', 'UNAVAILABLE', 'SKIPPED']),
  detourProvenance: z.object({
    datasetId: z.string().nullable(),
    datasetVersion: z.string().nullable(),
    artifactSha256: z.string().nullable(),
    cacheHits: z.number().int().nonnegative(),
    quotaBlocked: z.boolean(),
    verified: z.boolean(),
  }).optional(),
});
export type SmartRestPlanResponse = z.infer<typeof smartRestPlanResponseSchema>;

export const restFacilityQuerySchema = z.strictObject({
  provincePlateCode: z.coerce.number().int().min(1).max(81).optional(),
  kind: restFacilityKindSchema.optional(),
  onlyVerifiedHgv: z.coerce.boolean().optional(),
  search: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type RestFacilityQuery = z.infer<typeof restFacilityQuerySchema>;
