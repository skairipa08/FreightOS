import { z } from 'zod';
import { country, idSchema } from './index';
import { decimalInput, financeCurrency, sourceSchema } from './finance';
import { dataSourceKindSchema } from './routing';

const instant = z.iso.datetime({ offset: true });
const label = z.string().trim().min(1).max(120);

export const pilotCorridorCodeSchema = z.enum(['GEMLIK_GEBZE', 'DUZCE_SAKARYA', 'CUSTOM']);
export const pilotEquipmentScopeSchema = z.enum(['NON_ADR_CURTAINSIDER_FTL']);
export const pilotTaxBasisSchema = z.enum(['NET', 'GROSS']);

export const pilotOfferInputSchema = z.strictObject({
  label,
  pickupCity: label,
  pickupCountry: country,
  deliveryCity: label,
  deliveryCountry: country,
  payloadKg: z.number().int().min(1).max(100000),
  revenue: decimalInput,
  currency: financeCurrency,
  pickupWindowStart: instant,
  deliveryWindowEnd: instant,
  approachRoadKm: decimalInput,
  loadedRoadKm: decimalInput,
  postDeliveryEmptyRoadKm: decimalInput.default('0'),
  driveHours: decimalInput,
  waitHours: decimalInput.default('0'),
  tollAmount: decimalInput.optional(),
  tollSource: sourceSchema.optional(),
  roadSource: sourceSchema.optional(),
  isConfirmedContract: z.boolean().default(false),
  adr: z.boolean().default(false),
});

export const pilotNextConfirmedJobSchema = z.strictObject({
  label,
  originCity: label,
  originCountry: country,
  pickupEarliestAt: instant,
  pickupLatestAt: instant,
  approachFromFinalDestKm: decimalInput.optional(),
  approachDriveHours: decimalInput.optional(),
});

export const pilotDecisionEvaluateInputSchema = z.strictObject({
  id: idSchema.optional(),
  corridorPreset: pilotCorridorCodeSchema.default('GEMLIK_GEBZE'),
  vehicleId: idSchema,
  trailerId: idSchema.nullable().optional(),
  driverId: idSchema.nullable().optional(),
  startingCity: label,
  startingCountry: country,
  finalDestinationCity: label,
  finalDestinationCountry: country,
  horizonStartAt: instant,
  horizonEndAt: instant,
  currency: financeCurrency,
  taxBasis: pilotTaxBasisSchema.default('NET'),
  fuelPrice: decimalInput.optional(),
  fuelPriceSource: sourceSchema.optional(),
  driverHourlyCost: decimalInput.optional(),
  outboundTrip: pilotOfferInputSchema,
  emptyReturnRoadKm: decimalInput,
  emptyReturnDriveHours: decimalInput,
  emptyReturnTollAmount: decimalInput.optional(),
  emptyReturnTollSource: sourceSchema.optional(),
  emptyReturnRoadSource: sourceSchema.optional(),
  returnOffer: pilotOfferInputSchema.optional(),
  alternativeOffer: pilotOfferInputSchema.optional(),
  nextConfirmedJob: pilotNextConfirmedJobSchema.optional(),
  driverHistoryKnown: z.boolean().default(false),
  driverRegime: z.enum(['EU_561_2006', 'AETR']).default('EU_561_2006'),
  driverDailyUsedMinutes: z.number().int().min(0).max(600).default(0),
  evaluationStartedAtMs: z.number().int().nonnegative().optional(),
  userCorrectedFields: z.array(z.string().trim().min(1).max(64)).max(24).default([]),
  persistRecord: z.boolean().default(true),
});

export const pilotNextJobStatusSchema = z.enum([
  'FEASIBLE_VERIFIED',
  'AT_RISK',
  'INFEASIBLE',
  'UNVERIFIED_INPUTS',
]);

export const pilotScenarioKeySchema = z.enum([
  'RETURN_EMPTY',
  'ACCEPT_RETURN_OFFER',
  'ALTERNATIVE_OFFER',
]);

export const pilotScenarioResultSchema = z.object({
  scenarioKey: pilotScenarioKeySchema,
  label: z.string(),
  comparable: z.boolean(),
  economicScope: z.enum(['FULL', 'VARIABLE', 'UNAVAILABLE']),
  dataSourceKind: dataSourceKindSchema,
  totalDistanceKm: z.string(),
  driveAndWaitMinutes: z.number().int().nonnegative().optional(),
  emptyDistanceKm: z.string(),
  loadedDistanceKm: z.string(),
  totalCost: z.string().nullable(),
  knownCost: z.string(),
  revenue: z.string(),
  totalTripProfit: z.string().nullable(),
  incrementalContributionProfit: z.string().nullable(),
  profitPerVehicleDay: z.string().nullable(),
  missingCosts: z.array(z.string()),
  topCostDrivers: z.array(
    z.object({
      category: z.string(),
      amount: z.string(),
      sharePct: z.string(),
    }),
  ),
  nextJobFeasibility: z.object({
    checked: z.boolean(),
    status: pilotNextJobStatusSchema,
    estimatedArrivalAt: z.string().nullable(),
    slackMinutes: z.number().int().nullable(),
    reasons: z.array(z.string()),
  }),
  warnings: z.array(z.string()),
});

export const pilotDecisionEvaluateResponseSchema = z.object({
  decisionId: idSchema.nullable(),
  evaluatedAt: instant,
  corridorPreset: pilotCorridorCodeSchema,
  equipmentScope: pilotEquipmentScopeSchema,
  equipmentScopeNotice: z.string(),
  currency: financeCurrency,
  taxBasis: pilotTaxBasisSchema,
  sharedContext: z.object({
    vehiclePlate: z.string(),
    trailerPlate: z.string().nullable(),
    startingCity: z.string(),
    finalDestinationCity: z.string(),
    horizonStartAt: instant,
    horizonEndAt: instant,
  }),
  scenarios: z.array(pilotScenarioResultSchema),
  decisionChangingCosts: z.array(
    z.object({
      category: z.string(),
      deltaAmount: z.string(),
      betweenScenarios: z.string(),
      note: z.string(),
    }),
  ),
  missingInformation: z.array(z.string()),
  recommendationStatus: z.enum([
    'CLEAR_ECONOMIC_LEADER',
    'VERIFICATION_REQUIRED',
    'INCOMPLETE_DATA_WITHHELD',
  ]),
  recommendedScenarioKey: pilotScenarioKeySchema.nullable(),
  unbookedFutureRevenueExcluded: z.literal(true),
  redactedByRole: z.boolean().default(false),
});

export const pilotDecisionOutcomeSchema = z.enum([
  'RETURN_EMPTY',
  'ACCEPTED_RETURN',
  'ACCEPTED_ALTERNATIVE',
  'REJECTED_ALL',
  'DEFERRED',
]);

export const pilotDecisionOutcomeInputSchema = z.strictObject({
  outcome: pilotDecisionOutcomeSchema,
  reason: z.string().trim().min(3).max(300),
  userCorrectedFields: z.array(z.string().trim().min(1).max(64)).max(24).optional(),
  linkedTripId: idSchema.optional(),
  falsePositiveFlagged: z.boolean().optional(),
});

export const pilotDecisionRecordViewSchema = z.object({
  id: idSchema,
  corridorPreset: pilotCorridorCodeSchema,
  currency: financeCurrency,
  taxBasis: pilotTaxBasisSchema,
  recommendationStatus: z.string(),
  recommendedScenarioKey: z.string().nullable(),
  outcome: pilotDecisionOutcomeSchema.nullable(),
  outcomeReason: z.string().nullable(),
  economicCoveragePct: z.number(),
  evaluationDurationMs: z.number().int().nullable(),
  userCorrectedFields: z.array(z.string()),
  falsePositiveFlagged: z.boolean(),
  createdAt: instant,
});

export const varianceErrorCategorySchema = z.enum([
  'DISTANCE_VARIANCE',
  'TOLL_VARIANCE',
  'FUEL_PRICE_VARIANCE',
  'FUEL_CONSUMPTION_VARIANCE',
  'WAIT_DELAY_VARIANCE',
  'OTHER_EXPENSE_VARIANCE',
  'REVENUE_VARIANCE',
  'MISSING_MEASURED_CONSUMPTION',
  'UNRECONCILED_TRIP',
]);

export const tripActualComparisonSchema = z.object({
  tripId: idSchema,
  tripReference: z.string(),
  tripStatus: z.string(),
  currency: financeCurrency,
  hasReconciledActuals: z.boolean(),
  hasRealData: z.boolean(),
  distance: z.object({
    estimatedKm: z.string().nullable(),
    actualKm: z.string().nullable(),
    varianceKm: z.string().nullable(),
    source: z.string(),
  }),
  consumption: z.object({
    estimatedLitres: z.string().nullable(),
    estimatedL100Km: z.string().nullable(),
    measuredConsumptionLitres: z.string().nullable(),
    measuredL100Km: z.string().nullable(),
    fuelPurchasedLitres: z.string().nullable(),
    fuelAverageUnitPrice: z.string().nullable(),
    fuelPurchaseIsNotConsumption: z.literal(true),
  }),
  toll: z.object({
    estimatedAmount: z.string().nullable(),
    actualAmount: z.string().nullable(),
    varianceAmount: z.string().nullable(),
  }),
  timing: z.object({
    estimatedDriveHours: z.string().nullable(),
    estimatedWaitHours: z.string().nullable(),
    actualTripHours: z.string().nullable(),
    recordedWaitHours: z.string().nullable(),
  }),
  totals: z.object({
    estimatedCost: z.string().nullable(),
    actualCost: z.string().nullable(),
    costVariance: z.string().nullable(),
    estimatedProfit: z.string().nullable(),
    actualProfit: z.string().nullable(),
    profitVariance: z.string().nullable(),
  }),
  unselectedReturnProfitExcluded: z.literal(true),
  snapshotMutated: z.literal(false),
  errorCategories: z.array(varianceErrorCategorySchema),
  redactedByRole: z.boolean().default(false),
});

export const calibrationTargetScopeSchema = z.enum([
  'CONSUMPTION_MULTIPLIER',
  'TOLL_FACTOR',
  'WAIT_BASELINE',
]);

export const minimumCalibrationTrips = 3;
export const createCalibrationProposalInputSchema = z.strictObject({
  vehicleId: idSchema.optional(),
  targetScope: calibrationTargetScopeSchema,
  tripIds: z.array(idSchema).min(1).max(50),
  rationale: z.string().trim().min(5).max(500),
});

export const reviewCalibrationProposalInputSchema = z.strictObject({
  decision: z.enum(['APPROVED', 'REJECTED', 'ROLLBACK']),
  reviewNote: z.string().trim().min(3).max(400),
});

export const cpieCalibrationProposalViewSchema = z.object({
  id: idSchema,
  versionNumber: z.number().int().positive(),
  status: z.enum(['PROPOSED', 'APPROVED', 'REJECTED', 'ROLLED_BACK']),
  vehicleId: idSchema.nullable().optional(), active: z.boolean().optional(),
  rollback: z.object({actorId:idSchema, at:instant, reason:z.string()}).optional(),
  targetScope: calibrationTargetScopeSchema,
  proposedValue: z.string(),
  unit: z.string(),
  evidenceTripIds: z.array(idSchema),
  evidenceCount: z.number().int().nonnegative(),
  errorCategories: z.array(varianceErrorCategorySchema),
  rationale: z.string(),
  createdById: idSchema,
  createdAt: instant,
  reviewedById: idSchema.nullable(),
  reviewedAt: instant.nullable(),
  reviewNote: z.string().nullable(),
});

export const pilotTargetStatusSchema = z.enum([
  'NOT_ACHIEVED_NO_REAL_DATA',
  'IN_PROGRESS',
  'MET',
]);

export const pilotMetricsSummarySchema = z.object({
  measured: z.object({
    independentDecisionMakers: z.number().int().nonnegative(),
    totalDecisions: z.number().int().nonnegative(),
    comparableDecisions: z.number().int().nonnegative(),
    verifiableActualExpenseTrips: z.number().int().nonnegative(),
    verifiableCostCoveragePct: z.number(),
    falsePositiveCount: z.number().int().nonnegative(),
    medianEvaluationDurationMs: z.number().nullable(),
    repeatUsersCount: z.number().int().nonnegative(),
    topOutcomes: z.array(z.object({ outcome: z.string(), count: z.number().int() })),
    topCorrectedFields: z.array(z.object({ field: z.string(), count: z.number().int() })),
  }),
  targets: z.array(
    z.object({
      key: z.string(),
      targetLabel: z.string(),
      currentValue: z.string(),
      status: pilotTargetStatusSchema,
    }),
  ),
  hasRealCustomerData: z.boolean(),
});

export const pilotSecurityReadinessSchema = z.object({
  economicPhaseReady: z.boolean(),
  operationalDocumentsReady: z.boolean(),
  malwareScannerMode: z.enum(['UNCONFIGURED', 'CLAMAV_LOCAL', 'CLAMAV_DAEMON']),
  storageProvider: z.string(),
  checks: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      status: z.enum(['READY', 'BLOCKED', 'PARTIAL']),
      detail: z.string(),
    }),
  ),
});

export type PilotDecisionEvaluateInput = z.infer<typeof pilotDecisionEvaluateInputSchema>;
export type PilotDecisionEvaluateResponse = z.infer<typeof pilotDecisionEvaluateResponseSchema>;
export type PilotDecisionOutcomeInput = z.infer<typeof pilotDecisionOutcomeInputSchema>;
export type PilotDecisionRecordView = z.infer<typeof pilotDecisionRecordViewSchema>;
export type TripActualComparison = z.infer<typeof tripActualComparisonSchema>;
export type CpieCalibrationProposalView = z.infer<typeof cpieCalibrationProposalViewSchema>;
export type PilotMetricsSummary = z.infer<typeof pilotMetricsSummarySchema>;
export type PilotSecurityReadiness = z.infer<typeof pilotSecurityReadinessSchema>;
