import { z } from 'zod';
import { breakEvenThresholdsSchema, costBehaviorSummarySchema } from './finance';

export const routeEconomicsRankingModeSchema = z.enum(['TIME', 'COST', 'PROFIT', 'BALANCED']);
export type RouteEconomicsRankingMode = z.infer<typeof routeEconomicsRankingModeSchema>;

export const routeEconomicsScopeSchema = z.enum(['FULL', 'PARTIAL', 'UNAVAILABLE']);
export type RouteEconomicsScope = z.infer<typeof routeEconomicsScopeSchema>;

export const turkishTariffValidityStatusSchema = z.enum([
  'VALID',
  'EXPIRED_AFTER_CHECKED_UNTIL',
  'NOT_YET_EFFECTIVE',
  'UNKNOWN',
]);
export type TurkishTariffValidityStatus = z.infer<typeof turkishTariffValidityStatusSchema>;

export const turkishTollTaxBasisSchema = z.enum(['KDV_INCLUSIVE', 'KDV_EXCLUSIVE', 'UNKNOWN']);
export type TurkishTollTaxBasis = z.infer<typeof turkishTollTaxBasisSchema>;

export const turkishAuthorizedTariffSourceSchema = z.object({
  sourceId: z.number().int().positive(),
  sourceDocument: z.string(),
  sourceUrl: z.string().url(),
  sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
  operatorCode: z.string(),
  tariffVersion: z.string(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkedUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  verifiedAtUtc: z.iso.datetime().nullable().optional(),
  matrixIngested: z.boolean().optional(),
  taxBasis: turkishTollTaxBasisSchema,
  isBot: z.boolean(),
});
export type TurkishAuthorizedTariffSource = z.infer<typeof turkishAuthorizedTariffSourceSchema>;

export const tollCrossingEventSchema = z.object({
  crossingAtIso: z.iso.datetime({ offset: true }),
  tariffVersion: z.string().min(1).nullable(),
  sourceDocument: z.string().min(1).nullable().optional(),
});
export type TollCrossingEvent = z.infer<typeof tollCrossingEventSchema>;

export const routeEconomicsLegKindSchema = z.enum(['EMPTY', 'LOADED', 'DEADHEAD', 'RETURN_LOADED', 'MULTI_STOP']);

const nonNegativeDecimalString = z.string().trim().regex(/^\d+(?:\.\d+)?$/);

export const routeEconomicsAlternativeInputSchema = z.strictObject({
  alternativeId: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(160),
  isTollFree: z.boolean(),
  tollFreeEvidence: z.enum(['VERIFIED_ZERO_TOLL', 'HAS_TOLL_EVENTS', 'UNVERIFIED_MISSING_DATA']).default('UNVERIFIED_MISSING_DATA'),
  hasFerry: z.boolean().default(false),
  objectivesMatched: z.array(z.string()).default([]),
  actualDistanceKm: z.number().finite().nonnegative(),
  emptyKm: z.number().finite().nonnegative().default(0),
  loadedKm: z.number().finite().nonnegative().default(0),
  drivingMinutes: z.number().finite().nonnegative(),
  trafficDelayMinutes: z.number().finite().nonnegative().default(0),
  waitMinutes: z.number().finite().nonnegative().default(0),
  restAndBreakMinutes: z.number().finite().nonnegative().default(0),
  detourMinutes: z.number().finite().nonnegative().default(0),
  fuelCostTry: nonNegativeDecimalString.nullable(),
  tollCostTry: nonNegativeDecimalString.nullable(),
  tollTariffValidity: turkishTariffValidityStatusSchema.default('UNKNOWN'),
  tollCrossingTimesIso: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/)).max(50).optional(),
  tollTaxBasis: turkishTollTaxBasisSchema.default('KDV_INCLUSIVE'),
  tollOsmGapCount: z.number().int().nonnegative().default(0),
  ferryCostTry: nonNegativeDecimalString.nullable(),
  driverCostTry: nonNegativeDecimalString.nullable(),
  vehicleOperatingCostTry: nonNegativeDecimalString.nullable(),
  restIncrementalCostTry: nonNegativeDecimalString.nullable().default(null),
  baseIncludesRestTime: z.boolean().default(false),
  fuelDetourMinutes: z.number().finite().nonnegative().default(0),
  fuelDetourCostTry: nonNegativeDecimalString.nullable().default(null),
  baseIncludesFuelDetour: z.boolean().default(false),
  parkingFeeStatus: z.enum(['KNOWN', 'UNKNOWN_NOT_ASSUMED_ZERO']).default('UNKNOWN_NOT_ASSUMED_ZERO'),
  revenueTry: nonNegativeDecimalString.nullable().default(null),
  legCount: z.number().int().positive().default(1),
  multiStop: z.boolean().default(false),
  dataSourceKind: z.enum(['LIVE_PROVIDER', 'FIXTURE_SYNTHETIC', 'UNAVAILABLE']).default('UNAVAILABLE'),
  tariffVersion: z.string().nullable().default(null),
  tollCrossingEvents: z.array(tollCrossingEventSchema).max(50).optional(),
  vatRate: z.string().regex(/^0\.\d{1,4}$/).default('0.20'),
});
export type RouteEconomicsAlternativeInput = z.infer<typeof routeEconomicsAlternativeInputSchema>;

export const routeEconomicsComparisonRowSchema = z.object({
  alternativeId: z.string(),
  label: z.string(),
  tags: z.array(z.enum(['FASTEST', 'SHORTEST', 'NO_TOLL', 'LOWEST_ECONOMIC_COST', 'HIGHEST_PROFIT', 'BALANCED_TOP'])),
  rank: z.number().int().positive(),
  isTollFree: z.boolean(),
  tollFreeEvidence: z.enum(['VERIFIED_ZERO_TOLL', 'HAS_TOLL_EVENTS', 'UNVERIFIED_MISSING_DATA']).default('UNVERIFIED_MISSING_DATA'),
  hasFerry: z.boolean(),
  tollAvoidanceIsCheaper: z.boolean().nullable(),
  actualDistanceKm: z.number(),
  emptyKm: z.number(),
  loadedKm: z.number(),
  drivingMinutes: z.number(),
  trafficDelayMinutes: z.number(),
  waitMinutes: z.number(),
  restAndBreakMinutes: z.number(),
  detourMinutes: z.number(),
  fuelDetourMinutes: z.number().optional(),
  totalJourneyMinutes: z.number(),
  costs: z.object({
    currency: z.literal('TRY'),
    fuelCostTry: z.string().nullable(),
    tollCostGrossTry: z.string().nullable(),
    tollCostNetExVatTry: z.string().nullable(),
    tollVatTry: z.string().nullable(),
    tollTaxBasis: turkishTollTaxBasisSchema,
    tollTariffValidity: turkishTariffValidityStatusSchema,
    checkedTariffDatesIso: z.array(z.string()).optional(),
    tariffMatrixPending: z.boolean().optional(),
    ferryCostTry: z.string().nullable(),
    driverCostTry: z.string().nullable(),
    vehicleOperatingCostTry: z.string().nullable(),
    restIncrementalCostTry: z.string().nullable(),
    fuelDetourCostTry: z.string().nullable().optional(),
    duplicateRestTimePrevented: z.boolean(),
    duplicateFuelDetourPrevented: z.boolean().optional(),
    knownSubtotalTry: z.string().nullable(),
    verifiedTotalCostTry: z.string().nullable(),
    revenueTry: z.string().nullable(),
    netProfitTry: z.string().nullable(),
    marginPct: z.string().nullable(),
    economicScope: routeEconomicsScopeSchema,
    unknownComponents: z.array(z.string()),
  }),
  deltasVsBaseline: z.object({
    baselineAlternativeId: z.string(),
    deltaTry: z.string().nullable(),
    deltaKm: z.number(),
    deltaMinutes: z.number(),
    costPerHourSavedTry: z.string().nullable(),
    costPerHourSavedReason: z.enum([
      'COMPUTED',
      'NO_TIME_SAVED',
      'INCOMPLETE_COST',
      'TIME_AND_COST_DOMINATED',
      'IS_BASELINE',
    ]),
  }),
  warnings: z.array(z.string()),
  score: z.number().nullable(),
  tariffVersion: z.string().nullable(),
  tollCrossingEvents: z.array(tollCrossingEventSchema).max(50).optional(),
  dataSourceKind: z.enum(['LIVE_PROVIDER', 'FIXTURE_SYNTHETIC', 'UNAVAILABLE']),
  multiStop: z.boolean(),
  legCount: z.number().int().positive(),
  costBehavior: costBehaviorSummarySchema.nullable().optional(),
  breakEvenSummary: breakEvenThresholdsSchema.nullable().optional(),
  isHypothetical: z.literal(true).optional(),
});
export type RouteEconomicsComparisonRow = z.infer<typeof routeEconomicsComparisonRowSchema>;

export const routeEconomicsCompareRequestSchema = z.strictObject({
  rankingMode: routeEconomicsRankingModeSchema.default('BALANCED'),
  baselineAlternativeId: z.string().trim().min(1).max(120).optional(),
  snapshotId: z.string().uuid().optional(),
  alternatives: z.array(routeEconomicsAlternativeInputSchema).min(1).max(20),
  effectiveDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  departureAtIso: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/).optional(),
  redactFinancials: z.boolean().default(false),
});
export type RouteEconomicsCompareRequest = z.infer<typeof routeEconomicsCompareRequestSchema>;

export const routeEconomicsCompareResponseSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  countryScope: z.literal('TR'),
  currency: z.literal('TRY'),
  rankingMode: routeEconomicsRankingModeSchema,
  baselineAlternativeId: z.string(),
  effectiveDateIso: z.string(),
  effectiveDateSource: z.enum(['DEPARTURE_INSTANT', 'EXPLICIT_DATE', 'SERVER_CLOCK_TR']).optional(),
  tariffSourcesVerifiedUntil: z.string(),
  tariff2027VerifiedEffectiveFrom: z.string().optional(),
  published2027Status: z.enum(['SOURCES_VERIFIED_MATRIX_PENDING', 'INGESTED', 'UNAVAILABLE']).optional(),
  financialsRedacted: z.boolean(),
  tollFreeMatchesCheapest: z.boolean().nullable(),
  rows: z.array(routeEconomicsComparisonRowSchema),
  excludedUnverifiedCount: z.number().int().nonnegative().default(0),
  warnings: z.array(z.string()),
});
export type RouteEconomicsCompareResponse = z.infer<typeof routeEconomicsCompareResponseSchema>;
