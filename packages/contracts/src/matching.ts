import { z } from 'zod';
import { country, idSchema } from './index';
import {
  appliedCalibrationSchema,
  breakEvenThresholdsSchema,
  costBehaviorSummarySchema,
  decimalInput,
  evidenceClass,
  exchangeInput,
  explainableRecommendationSchema,
  financeCurrency,
  negotiationThresholdsSchema,
} from './finance';
import { marketListing } from './marketplace';
import { locationSourceSchema, vehicleTypeSchema } from './vehicles';

const instant = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().min(1).max(max);

export const eligibilityStatusSchema = z.enum(['ELIGIBLE', 'CONDITIONAL', 'INELIGIBLE']);
export const matchingSortObjectiveSchema = z.enum([
  'operational_fit',
  'total_profit',
  'profit_per_day',
  'empty_km',
  'profit_margin',
  'upcoming_pickup',
]);
export const matchingReasonSeveritySchema = z.enum(['HARD_FAIL', 'MISSING_DATA', 'PASS', 'INFO']);
export const matchingReasonDimensionSchema = z.enum([
  'ACCESS',
  'LISTING_STATUS',
  'VEHICLE_TYPE',
  'TRAILER',
  'CAPACITY',
  'EQUIPMENT',
  'TEMPERATURE',
  'ADR',
  'AVAILABILITY',
  'DRIVER_COMPLIANCE',
  'TIMING',
  'LOCATION',
  'ECONOMICS',
  'DATA_CONFIDENCE',
]);

export const matchingDistanceKindSchema = z.enum(['USER_PROVIDED', 'PROVIDER_TRUCK_ROUTE', 'UNAVAILABLE']);
export const economicScopeSchema = z.enum(['FULL', 'VARIABLE', 'UNAVAILABLE']);
export const routeConfidenceSchema = z.enum(['VERIFIED_TRUCK_ROUTE', 'USER_ROAD_DISTANCE', 'UNAVAILABLE']);

export const matchingReasonSchema = z.object({
  code: z.string(),
  severity: matchingReasonSeveritySchema,
  dimension: matchingReasonDimensionSchema,
  message: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export const recordedLocationInputSchema = z.strictObject({
  city: text(120),
  country,
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  recordedAt: instant.nullable().optional(),
  source: locationSourceSchema.default('MANUAL'),
});

export const candidateRoadDistanceInputSchema = z.strictObject({
  listingId: idSchema,
  listingVersion: z.number().int().positive().max(2147483647),
  vehicleId: idSchema.optional(),
  trailerId: idSchema.nullable().optional(),
  originCity: text(120).optional(),
  pickupCity: text(120).optional(),
  deliveryCity: text(120).optional(),
  loadedKm: decimalInput,
  emptyKm: decimalInput,
  postEmptyKm: decimalInput.optional(),
  source: z.enum(['USER_PROVIDED', 'PROVIDER_TRUCK_ROUTE']).default('USER_PROVIDED'),
});

export const syntheticScenarioDistanceSchema = z.strictObject({
  loadedKm: decimalInput,
  emptyKm: decimalInput,
  label: text(120).default('SYNTHETIC_SCENARIO'),
});

export const matchingSearchInputSchema = z.strictObject({
  gps: z.strictObject({
    lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
    recordedAt: z.iso.datetime(), accuracy: z.number().positive().max(200),
  }).optional(),
  vehicleId: idSchema.optional(),
  trailerId: idSchema.nullable().optional(),
  driverId: idSchema.optional(),
  originCountry: country.optional(),
  destinationCountry: country.optional(),
  originCity: text(120).optional(),
  destinationCity: text(120).optional(),
  pickupFrom: instant.optional(),
  pickupTo: instant.optional(),
  currency: financeCurrency.default('EUR'),
  sortBy: matchingSortObjectiveSchema.default('operational_fit'),
  includeConditional: z.boolean().default(true),
  includeIneligible: z.boolean().default(false),
  includeAlternatives: z.boolean().default(true),
  manualLocation: recordedLocationInputSchema.optional(),
  candidateDistances: z.array(candidateRoadDistanceInputSchema).max(500).default([]),
  syntheticScenarioDistance: syntheticScenarioDistanceSchema.optional(),
  manualEmptyKm: decimalInput.optional(),
  manualLoadedKm: decimalInput.optional(),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
  variableOnly: z.boolean().default(false),
  useTruckRouting: z.boolean().optional(),
  routeBudget: z.number().int().min(0).max(100).optional(),
  page: z.number().int().min(1).max(1000).default(1),
  limit: z.number().int().min(1).max(50).default(20),
});

export const matchingEvaluateInputSchema = z.strictObject({
  listingId: idSchema,
  listingVersion: z.number().int().positive().max(2147483647).optional(),
  vehicleId: idSchema,
  trailerId: idSchema.nullable().optional(),
  driverId: idSchema.optional(),
  currency: financeCurrency.default('EUR'),
  manualLocation: recordedLocationInputSchema.optional(),
  manualEmptyKm: decimalInput.optional(),
  manualLoadedKm: decimalInput.optional(),
  distanceSource: z.enum(['USER_PROVIDED', 'PROVIDER_TRUCK_ROUTE']).optional(),
  driveHours: decimalInput.optional(),
  waitHours: decimalInput.optional(),
  vehicleDays: decimalInput.optional(),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
  variableOnly: z.boolean().default(false),
  includeAlternatives: z.boolean().default(true),
  persistSnapshot: z.boolean().default(false),
});

export const returnLoadSearchInputSchema = z.strictObject({
  tripId: idSchema.optional(),
  vehicleId: idSchema.optional(),
  trailerId: idSchema.nullable().optional(),
  driverId: idSchema.optional(),
  availableFrom: instant.optional(),
  originCity: text(120).optional(),
  originCountry: country.optional(),
  originLat: z.number().min(-90).max(90).nullable().optional(),
  originLng: z.number().min(-180).max(180).nullable().optional(),
  returnTargetCity: text(120).optional(),
  returnTargetCountry: country.optional(),
  returnTargetLat: z.number().min(-90).max(90).nullable().optional(),
  returnTargetLng: z.number().min(-180).max(180).nullable().optional(),
  maxDetourKm: z.number().int().min(0).max(5000).optional(),
  pickupFrom: instant.optional(),
  pickupTo: instant.optional(),
  currency: financeCurrency.default('EUR'),
  baselinePayloadKg: z.number().int().positive().max(100_000).optional(),
  baselineEmptyKm: decimalInput.optional(),
  baselineLoadedKm: decimalInput.optional(),
  baselineEmptyReturnKm: decimalInput.optional(),
  baselineTollAmount: decimalInput.optional(),
  returnPostEmptyKm: decimalInput.optional(),
  returnTollAmount: decimalInput.optional(),
  candidateDistances: z.array(candidateRoadDistanceInputSchema).max(500).default([]),
  syntheticScenarioDistance: syntheticScenarioDistanceSchema.optional(),
  manualEmptyKm: decimalInput.optional(),
  manualLoadedKm: decimalInput.optional(),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
  useTruckRouting: z.boolean().optional(),
  routeBudget: z.number().int().min(0).max(100).optional(),
  page: z.number().int().min(1).max(1000).default(1),
  limit: z.number().int().min(1).max(50).default(20),
});

export const operationalBreakdownSchema = z.object({
  vehicleCapacityScore: z.number().min(0).max(1),
  timingAvailabilityScore: z.number().min(0).max(1),
  locationCorridorScore: z.number().min(0).max(1),
  dataCompletenessScore: z.number().min(0).max(1),
  weights: z.object({
    vehicleCapacity: z.number(),
    timingAvailability: z.number(),
    locationCorridor: z.number(),
    dataCompleteness: z.number(),
  }),
});

export const matchingAlternativeSchema = z.object({
  approachCity: z.string().nullable().optional(),
  approachKm: z.number().nonnegative().nullable().optional(),
  vehicleId: idSchema,
  vehiclePlate: z.string(),
  vehicleType: vehicleTypeSchema,
  trailerId: idSchema.nullable(),
  trailerPlate: z.string().nullable(),
  driverId: idSchema.nullable(),
  driverName: z.string().nullable(),
  eligibilityStatus: eligibilityStatusSchema,
  operationalFitScore: z.number().min(0).max(100),
  reasons: z.array(matchingReasonSchema),
});

export const matchingEconomicSchema = z.object({
  comparable: z.boolean(),
  economicScope: economicScopeSchema,
  syntheticDistanceUsed: z.boolean(),
  routeConfidence: routeConfidenceSchema,
  currency: financeCurrency,
  listingCurrency: financeCurrency,
  revenue: z.string().nullable(),
  fuelLitres: z.string().nullable(),
  knownCost: z.string().nullable(),
  totalCost: z.string().nullable(),
  profit: z.string().nullable(),
  margin: z.string().nullable(),
  breakEven: z.string().nullable(),
  targetRevenue: z.string().nullable(),
  costPerKm: z.string().nullable(),
  profitPerKm: z.string().nullable(),
  profitPerDay: z.string().nullable(),
  vehicleDays: z.string().nullable(),
  coverage: z.enum(['FULL', 'PARTIAL', 'VARIABLE', 'UNAVAILABLE']),
  evidence: evidenceClass,
  missingCategories: z.array(z.string()),
  estimateId: idSchema.nullable(),
  estimateFresh: z.boolean(),
  explanations: z.array(z.string()),
  decisionIntelligenceVersion: z.literal('0.2.0').optional(),
  costBehavior: costBehaviorSummarySchema.nullable().optional(),
  negotiationThresholds: negotiationThresholdsSchema.nullable().optional(),
  breakEvenThresholds: breakEvenThresholdsSchema.nullable().optional(),
  recommendations: explainableRecommendationSchema.nullable().optional(),
  appliedCalibrations: z.array(appliedCalibrationSchema).optional(),
});

export const matchingLocationSchema = z.object({
  vehicleCity: z.string().nullable(),
  vehicleCountry: country.nullable(),
  recordedAt: instant.nullable(),
  source: z.enum(['MANUAL', 'LAST_TRIP_DESTINATION', 'UNAVAILABLE']),
  distanceKind: matchingDistanceKindSchema,
  emptyKm: z.number().nullable(),
  emptyKmExplicitZero: z.boolean(),
  loadedKm: z.number().nullable(),
  corridorMatch: z.enum(['SAME_CITY', 'SAME_COUNTRY', 'ROAD_DISTANCE_KNOWN', 'UNKNOWN']),
  timingVerified: z.literal(false),
});

export const matchingCandidateSchema = z.object({
  listing: marketListing,
  listingVersion: z.number().int().positive(),
  vehicleId: idSchema,
  vehiclePlate: z.string(),
  trailerId: idSchema.nullable(),
  trailerPlate: z.string().nullable(),
  driverId: idSchema.nullable(),
  driverName: z.string().nullable(),
  eligibility: z.object({
    status: eligibilityStatusSchema,
    legalComplianceDisclaimer: z.literal('NOT_FULL_LEGAL_COMPLIANCE'),
    reasons: z.array(matchingReasonSchema),
  }),
  operationalFit: z.object({
    score0To100: z.number().min(0).max(100),
    isAiProbability: z.literal(false),
    policyVersion: z.string(),
    weightsExperimental: z.literal(true),
    breakdown: operationalBreakdownSchema,
  }),
  economic: matchingEconomicSchema,
  location: matchingLocationSchema,
  dataConfidence: z.object({
    evidence: evidenceClass,
    completenessRatio: z.number().min(0).max(1),
    missingFields: z.array(z.string()),
  }),
  urgency: z.object({
    urgent: z.boolean(),
    reason: z.enum(['DEADLINE_SOON', 'PICKUP_SOON']).nullable(),
    hoursToDeadline: z.number().nullable(),
    hoursToPickup: z.number().nullable(),
  }),
  alternatives: z.array(matchingAlternativeSchema),
  recommendationOnly: z.literal(true),
});

export const matchingScanScopeSchema = z.object({
  totalMatchingListings: z.number().int(),
  scannedListings: z.number().int(),
  economicallyEvaluatedListings: z.number().int(),
  partialScan: z.boolean(),
  budgetExhausted: z.boolean(),
  eligibleCandidates: z.number().int().optional(),
  routedCandidates: z.number().int().optional(),
  routeCacheHits: z.number().int().optional(),
  routeCacheMisses: z.number().int().optional(),
  providerCalls: z.number().int().optional(),
  routeBudget: z.number().int().optional(),
  remainingQuota: z.number().int().optional(),
  routeBudgetExhausted: z.boolean().optional(),
  providerErrorCount: z.number().int().optional(),
});

export const matchingSearchResponseSchema = z.object({
  policyVersion: z.string(),
  evaluatedAt: instant,
  sortBy: matchingSortObjectiveSchema,
  currency: financeCurrency,
  totalCandidatesEvaluated: z.number().int(),
  scanScope: matchingScanScopeSchema,
  counts: z.object({
    eligible: z.number().int(),
    conditional: z.number().int(),
    ineligible: z.number().int(),
  }),
  items: z.array(matchingCandidateSchema),
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  timingsMs: z.object({
    candidateQueryMs: z.number(),
    eligibilityMs: z.number(),
    cpieMs: z.number(),
    alternativesMs: z.number().optional(),
    rankingMs: z.number().optional(),
    totalMs: z.number(),
  }).optional(),
});

export const matchingEvaluateResponseSchema = z.object({
  policyVersion: z.string(),
  evaluatedAt: instant,
  snapshotId: idSchema.nullable(),
  staleListingWarning: z.boolean(),
  candidate: matchingCandidateSchema,
});

export const returnEconomicsSchema = z.object({
  comparable: z.boolean(),
  economicScope: economicScopeSchema,
  currency: financeCurrency,
  revenueWithoutReturn: z.string().nullable(),
  revenueWithReturn: z.string().nullable(),
  costWithoutReturn: z.string().nullable(),
  costWithReturn: z.string().nullable(),
  outboundLegCost: z.string().nullable(),
  emptyReturnLegCost: z.string().nullable(),
  returnLoadedLegCost: z.string().nullable(),
  incrementalRevenue: z.string().nullable(),
  incrementalCost: z.string().nullable(),
  incrementalProfit: z.string().nullable(),
  incrementalFuelLitres: z.string().nullable(),
  incrementalKm: z.string().nullable(),
  savedEmptyKm: z.string().nullable(),
  incrementalCommission: z.string().nullable(),
  incrementalVehicleDays: z.string().nullable(),
  fullTripProfit: z.string().nullable(),
  missingReasons: z.array(z.string()),
  doubleCountingChecked: z.boolean(),
  breakEvenDetourKm: z.string().nullable().optional(),
  breakEvenFuelPrice: z.string().nullable().optional(),
  incrementalFloorRate: z.string().nullable().optional(),
  costBehavior: costBehaviorSummarySchema.nullable().optional(),
  negotiationThresholds: negotiationThresholdsSchema.nullable().optional(),
  breakEvenThresholds: breakEvenThresholdsSchema.nullable().optional(),
  isHypothetical: z.literal(true).optional(),
  realizedSavingsAllowed: z.literal(false).optional(),
});

export const returnLoadCandidateSchema = matchingCandidateSchema.extend({
  returnMatch: z.object({
    corridorAlignment: z.enum(['EXACT_TARGET_CITY', 'TARGET_COUNTRY', 'ROAD_CORRIDOR', 'OPEN_DIRECTION']),
    detourKmRoad: z.number().nullable(),
    distanceKind: matchingDistanceKindSchema,
    deadheadSavingsClaimed: z.boolean(),
    availableAfterTripAt: instant.nullable(),
  }),
  returnEconomics: returnEconomicsSchema,
});

export const returnLoadResponseSchema = z.object({
  policyVersion: z.string(),
  evaluatedAt: instant,
  tripId: idSchema.nullable(),
  baselineOriginCity: z.string().nullable(),
  baselineOriginCountry: country.nullable(),
  returnTargetCity: z.string().nullable(),
  returnTargetCountry: country.nullable(),
  availableFrom: instant,
  currency: financeCurrency,
  scanScope: matchingScanScopeSchema.optional(),
  items: z.array(returnLoadCandidateSchema),
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
});

// Architectural placeholder for Feature 22: multi-load consolidation on the same route.
export const consolidationContractSchema = z.object({
  status: z.literal('PLANNED_ARCHITECTURAL_ONLY'),
  vehicleId: idSchema,
  trailerId: idSchema.nullable(),
  listingIds: z.array(idSchema).min(2),
  totalWeightKg: z.number().int().positive(),
  totalVolumeM3: z.number().positive().nullable(),
  totalPallets: z.number().int().positive().nullable(),
  stopOrderVerified: z.literal(false),
});

// Provider-agnostic contract for Sprint 09 Truck Routing & Automatic Tolls (PTV / HERE / CUSTOM / FIXTURE).
export const routeProviderContractSchema = z.object({
  status: z.enum(['PLANNED_SPRINT_09', 'ACTIVE', 'UNAVAILABLE']),
  provider: z.enum(['PTV_LOGISTICS', 'HERE', 'CUSTOM', 'FIXTURE']),
  loadedLegKm: decimalInput,
  emptyApproachKm: decimalInput,
  emptyReturnKm: decimalInput.nullable(),
  durationMinutes: z.number().int().nonnegative(),
  routeObjective: z.enum(['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST']),
  tollAmount: decimalInput.nullable(),
  tollCurrency: financeCurrency.nullable(),
  vehicleRestrictionsChecked: z.boolean(),
  alternativeRouteCount: z.number().int().nonnegative(),
  tollCoverageStatus: z.enum(['VERIFIED_PRICED', 'VERIFIED_FREE_ROAD', 'PARTIAL', 'UNAVAILABLE']).optional(),
  dataSourceKind: z.enum(['LIVE_PROVIDER', 'FIXTURE_SYNTHETIC', 'USER_PROVIDED', 'UNAVAILABLE']).optional(),
  snapshotId: idSchema.nullable().optional(),
  selectedAlternativeId: z.string().nullable().optional(),
});

export type EligibilityStatus = z.infer<typeof eligibilityStatusSchema>;
export type MatchingSortObjective = z.infer<typeof matchingSortObjectiveSchema>;
export type MatchingReason = z.infer<typeof matchingReasonSchema>;
export type CandidateRoadDistanceInput = z.infer<typeof candidateRoadDistanceInputSchema>;
export type MatchingSearchInput = z.infer<typeof matchingSearchInputSchema>;
export type MatchingEvaluateInput = z.infer<typeof matchingEvaluateInputSchema>;
export type ReturnLoadSearchInput = z.infer<typeof returnLoadSearchInputSchema>;
export type MatchingCandidate = z.infer<typeof matchingCandidateSchema>;
export type MatchingSearchResponse = z.infer<typeof matchingSearchResponseSchema>;
export type MatchingEvaluateResponse = z.infer<typeof matchingEvaluateResponseSchema>;
export type ReturnLoadCandidate = z.infer<typeof returnLoadCandidateSchema>;
export type ReturnLoadResponse = z.infer<typeof returnLoadResponseSchema>;
export type MatchingAlternative = z.infer<typeof matchingAlternativeSchema>;
export type ConsolidationContract = z.infer<typeof consolidationContractSchema>;
export type RouteProviderContract = z.infer<typeof routeProviderContractSchema>;
