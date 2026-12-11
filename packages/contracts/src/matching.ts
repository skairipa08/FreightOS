import { z } from 'zod';
import { country, idSchema } from './index';
import { decimalInput, evidenceClass, exchangeInput, financeCurrency } from './finance';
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
  'TIMING',
  'LOCATION',
  'ECONOMICS',
  'DATA_CONFIDENCE',
]);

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

export const matchingSearchInputSchema = z.strictObject({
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
  manualEmptyKm: decimalInput.optional(),
  manualLoadedKm: decimalInput.optional(),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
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
  driveHours: decimalInput.optional(),
  waitHours: decimalInput.optional(),
  vehicleDays: decimalInput.optional(),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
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
  baselineEmptyKm: decimalInput.optional(),
  baselineLoadedKm: decimalInput.optional(),
  manualEmptyKm: decimalInput.optional(),
  manualLoadedKm: decimalInput.optional(),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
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
});

export const matchingLocationSchema = z.object({
  vehicleCity: z.string().nullable(),
  vehicleCountry: country.nullable(),
  recordedAt: instant.nullable(),
  source: z.enum(['MANUAL', 'LAST_TRIP_DESTINATION', 'UNAVAILABLE']),
  distanceKind: z.enum(['USER_PROVIDED', 'STRAIGHT_LINE_APPROXIMATE', 'UNAVAILABLE']),
  emptyKm: z.number().nullable(),
  loadedKm: z.number().nullable(),
  corridorMatch: z.enum(['SAME_CITY', 'SAME_COUNTRY', 'PROXIMITY', 'UNKNOWN']),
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

export const matchingSearchResponseSchema = z.object({
  policyVersion: z.string(),
  evaluatedAt: instant,
  sortBy: matchingSortObjectiveSchema,
  currency: financeCurrency,
  totalCandidatesEvaluated: z.number().int(),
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
  currency: financeCurrency,
  revenueWithoutReturn: z.string().nullable(),
  revenueWithReturn: z.string().nullable(),
  costWithoutReturn: z.string().nullable(),
  costWithReturn: z.string().nullable(),
  incrementalRevenue: z.string().nullable(),
  incrementalCost: z.string().nullable(),
  incrementalProfit: z.string().nullable(),
  incrementalFuelLitres: z.string().nullable(),
  incrementalKm: z.string().nullable(),
  incrementalCommission: z.string().nullable(),
  incrementalVehicleDays: z.string().nullable(),
  fullTripProfit: z.string().nullable(),
  missingReasons: z.array(z.string()),
  doubleCountingPrevented: z.literal(true),
});

export const returnLoadCandidateSchema = matchingCandidateSchema.extend({
  returnMatch: z.object({
    corridorAlignment: z.enum(['EXACT_TARGET_CITY', 'TARGET_COUNTRY', 'PROXIMITY_CORRIDOR', 'OPEN_DIRECTION']),
    detourKmApproximate: z.number().nullable(),
    distanceKind: z.enum(['USER_PROVIDED', 'STRAIGHT_LINE_APPROXIMATE', 'UNAVAILABLE']),
    deadheadSavingsClaimed: z.literal(false),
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

export type EligibilityStatus = z.infer<typeof eligibilityStatusSchema>;
export type MatchingSortObjective = z.infer<typeof matchingSortObjectiveSchema>;
export type MatchingReason = z.infer<typeof matchingReasonSchema>;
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
