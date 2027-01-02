import { z } from 'zod';
import { idSchema } from './index';

export const financeCurrency = z.enum(['EUR', 'TRY', 'USD', 'GBP']);
export const decimalInput = z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,6})?$/);
export const costCategory = z.enum([
  'FUEL', 'ADBLUE', 'TOLL', 'BRIDGE_TUNNEL', 'FERRY_RAIL', 'MAINT', 'TYRE', 'DRIVER',
  'ALLOWANCE', 'PARK', 'CUSTOMS', 'HANDLING', 'REEFER_PTO', 'WAIT', 'BROKER', 'BANK_FX', 'RISK',
  'TRACTOR_DEPRECIATION', 'TRAILER_DEPRECIATION', 'TRACTOR_LEASE', 'TRAILER_LEASE',
  'INTEREST', 'INSURANCE', 'CASCO', 'TAX', 'INSPECTION', 'PERMITS', 'SOFTWARE', 'OFFICE', 'IDLE_CAPACITY',
]);
export const evidenceClass = z.enum(['A', 'B', 'C', 'U']);
export const lineStatus = z.enum(['MEASURED', 'CERTIFIED', 'QUOTED', 'ESTIMATED', 'MISSING', 'NOT_APPLICABLE']);
export const sourceSchema = z.strictObject({
  label: z.string().trim().min(1).max(120), evidence: evidenceClass,
  validOn: z.iso.date().optional(), expiresOn: z.iso.date().optional(),
}).refine(row => !row.validOn || !row.expiresOn || row.validOn <= row.expiresOn);
export const costInput = z.strictObject({
  category: costCategory, status: lineStatus, quantity: decimalInput.optional(), unitPrice: decimalInput.optional(),
  unit: z.string().trim().min(1).max(32).optional(), currency: financeCurrency.optional(),
  source: sourceSchema.optional(), reason: z.string().trim().min(1).max(200).optional(),
}).superRefine((line, ctx) => {
  const inactive = line.status === 'NOT_APPLICABLE' || line.status === 'MISSING';
  if (inactive ? (!line.reason || line.quantity !== undefined || line.unitPrice !== undefined)
    : (line.quantity === undefined || line.unitPrice === undefined || !line.unit || !line.currency || !line.source)) {
    ctx.addIssue({ code: 'custom', path: ['status'], message: 'Cost line details' });
  }
});
export const exchangeInput = z.strictObject({
  from: financeCurrency, to: financeCurrency, rate: decimalInput.refine(rate => /[1-9]/.test(rate)),
  date: z.iso.date(), source: sourceSchema, kind: z.enum(['MANUAL', 'TEST']),
}).refine(rate => rate.from !== rate.to);
export const energySchema = z.enum(['DIESEL', 'HVO', 'B100', 'LNG', 'CNG', 'ELECTRIC', 'HYDROGEN']);
export const curveSchema = z.strictObject({
  energy: energySchema, unit: z.enum(['L_100KM', 'KG_100KM', 'KWH_100KM']),
  configuration: z.enum(['RIGID', 'TRACTOR_TRAILER', 'TRACTOR_SOLO', 'VAN']),
  basis: z.enum(['PAYLOAD_KG', 'GROSS_KG']),
  includesAdBlue: z.boolean(), includesIdle: z.boolean(), includesAuxiliary: z.boolean(),
  source: sourceSchema,
  points: z.array(z.strictObject({ kg: decimalInput, consumption: decimalInput })).min(2).max(30),
});
export const profileKind = z.enum(['COMPANY', 'VEHICLE', 'DRIVER', 'CONSUMPTION']);
const name = z.string().trim().min(1).max(120);
const header = { name, effectiveOn: z.iso.date() };
export const allocationBasis = z.enum(['COMPANY_KM', 'ASSET_KM', 'ASSET_DAY', 'PER_VEHICLE', 'MANUAL_KM']);
const allocation = z.strictObject({
  basis: allocationBasis, annualUnits: decimalInput, annualAssetKm: decimalInput.optional(),
  reason: z.string().trim().min(3).max(200).optional(),
}).refine(row => row.basis !== 'MANUAL_KM' || row.reason);
const policy = z.strictObject({
  currency: financeCurrency, source: sourceSchema,
  fuelPrice: decimalInput.optional(), adBluePrice: decimalInput.optional(), adBlueRatio: decimalInput.optional(),
  maintenancePerKm: decimalInput.optional(), tyresPerKm: decimalInput.optional(), driverPerHour: decimalInput.optional(),
  allowancePerDay: decimalInput.optional(), commission: decimalInput.optional(), targetMargin: decimalInput.optional(),
  annualKm: decimalInput.optional(), annualDays: decimalInput.optional(),
  fixedAllocation: z.enum(['KM', 'DAY']).default('KM'), taxBasis: z.enum(['NET', 'GROSS']).default('NET'),
  fixed: z.array(z.strictObject({ category: costCategory, amount: decimalInput, period: z.enum(['MONTH', 'YEAR']), allocation: allocation.optional() })).max(18).default([]),
});
export const profileInput = z.discriminatedUnion('kind', [
  z.strictObject({ ...header, kind: z.literal('COMPANY'), configuration: policy }),
  z.strictObject({ ...header, kind: z.literal('DRIVER'), driverId: idSchema,
    configuration: z.strictObject({ currency: financeCurrency, source: sourceSchema, perHour: decimalInput.optional(), perDay: decimalInput.optional(),
      allowancePerDay: decimalInput.optional() }).refine(input => !input.perHour || !input.perDay) }),
  z.strictObject({ ...header, kind: z.literal('VEHICLE'), vehicleId: idSchema,
    configuration: z.strictObject({ currency: financeCurrency, source: sourceSchema, energy: energySchema.optional(),
      maintenancePerKm: decimalInput.optional(), tyresPerKm: decimalInput.optional(), adBlueRatio: decimalInput.optional(),
      purchase: decimalInput.optional(), residual: decimalInput.optional(), lifeYears: decimalInput.optional(),
      leasePerMonth: decimalInput.optional(), insurancePerYear: decimalInput.optional(), allocation: allocation.optional() }) }),
  z.strictObject({ ...header, kind: z.literal('CONSUMPTION'), vehicleId: idSchema.optional(), configuration: curveSchema }),
]);
export const profileView = z.object({
  id: idSchema, kind: profileKind, name, effectiveOn: z.iso.date(), version: z.number().int(),
  vehicleId: idSchema.nullable(), driverId: idSchema.nullable(), configuration: z.unknown().optional(),
});
export const costContext = z.strictObject({
  scope: z.enum(['FULL', 'VARIABLE']).default('FULL'),
  motorOwnership: z.enum(['OWNED', 'LEASED']).optional(),
  trailerOwnership: z.enum(['OWNED', 'LEASED']).optional(),
  ferry: z.boolean().optional(), refrigerated: z.boolean().optional(),
});
export const calculationBase = z.strictObject({
  id: idSchema.optional(), freightId: idSchema.optional(), tripId: idSchema.optional(),
  title: name.default('Temel'), date: z.iso.date(), currency: financeCurrency,
  vehicleId: idSchema.optional(), trailerId: idSchema.optional(), driverId: idSchema.optional(),
  companyProfileId: idSchema.optional(), vehicleProfileId: idSchema.optional(), trailerProfileId: idSchema.optional(),
  driverProfileId: idSchema.optional(), curveProfileId: idSchema.optional(),
  exampleP02: z.boolean().default(false),
  catalogCurveId: idSchema.optional(), emptyCurveProfileId: idSchema.optional(),
  mission: z.enum(['LONG_HAUL', 'REGIONAL', 'URBAN', 'MIXED']).optional(),
  emptyConfiguration: z.enum(['MATCH_LOADED', 'TRACTOR_SOLO']).optional(),
  routeLabel: z.string().trim().min(1).max(500).optional(),
  loadedKm: decimalInput, emptyKm: decimalInput, driveHours: decimalInput, waitHours: decimalInput,
  vehicleDays: decimalInput, loadedGrossKg: decimalInput.optional(), emptyGrossKg: decimalInput.optional(),
  revenue: decimalInput.optional(), fuelPrice: decimalInput.optional(), consumptionMultiplier: decimalInput.optional(),
  electricityPrice: decimalInput.optional(), chargingEfficiency: decimalInput.optional(), auxiliaryKwh: decimalInput.optional(),
  idleLitres: decimalInput.optional(), auxiliaryLitres: decimalInput.optional(),
  commission: decimalInput.optional(), targetMargin: decimalInput.optional(),
  tollIncludesCrossings: z.boolean().default(false),
  costContext: costContext.optional(),
  lines: z.array(costInput).max(32).default([]), exchange: z.array(exchangeInput).max(12).default([]),
});
export const calculationInput = calculationBase.refine(input => Boolean(input.freightId || input.tripId), { path: ['freightId'] });
const amount = z.string();
export const costBehaviorBucketSchema = z.enum(['FIXED_PERIOD', 'SEMI_FIXED_TRIP', 'INCREMENTAL_VARIABLE', 'COMMISSION']);
export const driverCostClassificationSchema = z.enum(['FIXED_DAY_OR_SALARY', 'INCREMENTAL_HOURLY', 'MIXED', 'UNAVAILABLE']);
export const costBehaviorSummarySchema = z.object({
  fixedPeriodTotal: amount.nullable(),
  semiFixedTripTotal: amount.nullable(),
  incrementalVariableTotal: amount.nullable(),
  commissionTotal: amount.nullable(),
  driverClassification: driverCostClassificationSchema,
  missingCategoriesByBucket: z.object({
    fixedPeriod: z.array(z.string()),
    semiFixedTrip: z.array(z.string()),
    incrementalVariable: z.array(z.string()),
  }).optional(),
  isHypothetical: z.literal(true).optional(),
});

export const negotiationBandSchema = z.enum([
  'TARGET_ACHIEVED',
  'ABOVE_BREAK_EVEN',
  'CONDITIONAL_CONTRIBUTION_ONLY',
  'BELOW_INCREMENTAL_FLOOR',
  'UNAVAILABLE',
]);
export const negotiationThresholdsSchema = z.object({
  incrementalFloorRate: amount.nullable(),
  fullCostBreakEvenRate: amount.nullable(),
  targetMarginRate: amount.nullable(),
  offeredRate: amount.nullable(),
  offerGapToBreakEven: amount.nullable(),
  offerGapToTarget: amount.nullable(),
  offerGapToIncrementalFloor: amount.nullable().optional(),
  band: negotiationBandSchema,
  reason: z.string().nullable().optional(),
  isHypothetical: z.literal(true),
  realizedSavingsAllowed: z.literal(false),
});

export const breakEvenStatusSchema = z.enum(['COMPUTED', 'ALREADY_UNPROFITABLE', 'UNAVAILABLE']);
export const breakEvenThresholdsSchema = z.object({
  revenue: z.object({
    value: amount.nullable(),
    status: breakEvenStatusSchema,
    reason: z.string().nullable(),
  }),
  fuelPrice: z.object({
    maxUnitPrice: amount.nullable(),
    currentUnitPrice: amount.nullable(),
    headroomPct: amount.nullable(),
    unit: z.enum(['L', 'KWH']),
    currency: financeCurrency,
    status: breakEvenStatusSchema,
    reason: z.string().nullable(),
  }),
  waitingHours: z.object({
    maxAdditionalHours: amount.nullable(),
    maxTotalHours: amount.nullable(),
    hourlyCost: amount.nullable(),
    operationalCeilingHours: amount.nullable(),
    status: breakEvenStatusSchema,
    reason: z.string().nullable(),
  }),
  detourKm: z.object({
    maxAdditionalKm: amount.nullable(),
    maxTotalEmptyKm: amount.nullable(),
    marginalCostPerKm: amount.nullable(),
    assumption: z.string().nullable().optional(),
    status: breakEvenStatusSchema,
    reason: z.string().nullable(),
  }),
  requiredProfitRecovery: amount.nullable().optional(),
  isHypothetical: z.literal(true),
  realizedSavingsAllowed: z.literal(false),
});

export const sensitivityCaseSchema = z.object({
  label: z.string(),
  assumptions: z.array(z.string()),
  totalCost: amount.nullable(),
  profit: amount.nullable(),
  margin: amount.nullable(),
  isHypothetical: z.literal(true),
});
export const sensitivityDriverSchema = z.object({
  parameter: z.enum(['FUEL_PRICE', 'EMPTY_KM', 'WAIT_HOURS', 'REVENUE', 'TOLL', 'FX_RATE']),
  lowLabel: z.string(),
  highLabel: z.string(),
  profitLow: amount.nullable(),
  profitHigh: amount.nullable(),
  swing: amount.nullable(),
});
export const sensitivityAnalysisSchema = z.object({
  bestCase: sensitivityCaseSchema,
  baseCase: sensitivityCaseSchema,
  worstCase: sensitivityCaseSchema,
  drivers: z.array(sensitivityDriverSchema),
  isHypothetical: z.literal(true),
  realizedSavingsAllowed: z.literal(false),
});

export const scenarioAssumptionSchema = z.object({
  key: z.string(),
  value: z.string(),
  unit: z.string(),
  evidence: evidenceClass,
});
export const riskAdjustedProfitabilitySchema = z.object({
  expectedProfit: amount.nullable(),
  downsideSpread: amount.nullable(),
  worstCaseProfit: amount.nullable(),
  weights: z.object({
    best: amount,
    base: amount,
    worst: amount,
  }),
  assumptionsSource: z.enum(['EXPLICIT_USER_WEIGHTS', 'UNVERIFIED_DEFAULT_WEIGHTS']),
  calibrated: z.literal(false),
  assumptions: z.array(scenarioAssumptionSchema),
  isHypothetical: z.literal(true),
  realizedSavingsAllowed: z.literal(false),
});

export const recommendationActionSchema = z.enum([
  'ACCEPT',
  'COUNTER_OFFER',
  'WAIT_CONDITIONAL',
  'REJECT_OR_RETURN_EMPTY',
  'HOLD_MISSING_DATA',
]);
export const recommendationConfidenceSchema = z.enum(['HIGH', 'MEDIUM', 'LOW', 'WITHHELD']);
export const recommendationOwnerRoleSchema = z.enum(['OWNER', 'ADMIN', 'DISPATCHER', 'ACCOUNTANT']);
export const supportingFactSchema = z.object({
  code: z.string(),
  value: z.string(),
  unit: z.string().optional(),
  evidence: evidenceClass,
});
export const missingInputResolutionSchema = z.object({
  field: z.string(),
  category: z.string(),
  blocking: z.boolean(),
  impact: z.string(),
  resolutionPath: z.string(),
  ownerRole: recommendationOwnerRoleSchema,
});
export const explainableRecommendationSchema = z.object({
  action: recommendationActionSchema,
  headlineCode: z.string(),
  confidence: recommendationConfidenceSchema,
  evidenceClass: evidenceClass,
  supportingFacts: z.array(supportingFactSchema),
  missingInputResolutions: z.array(missingInputResolutionSchema),
  requiresHumanApproval: z.literal(true),
  isHypothetical: z.literal(true),
  realizedSavingsAllowed: z.literal(false),
});

export const appliedCalibrationSchema = z.object({
  proposalId: idSchema,
  versionNumber: z.number().int().positive(),
  targetScope: z.enum(['CONSUMPTION_MULTIPLIER', 'TOLL_FACTOR', 'WAIT_BASELINE']),
  value: z.string(),
  vehicleId: idSchema.nullable(),
});

export const decisionIntelligenceSummarySchema = z.object({
  decisionIntelligenceVersion: z.literal('0.2.0'),
  costBehavior: costBehaviorSummarySchema,
  negotiationThresholds: negotiationThresholdsSchema,
  breakEvenThresholds: breakEvenThresholdsSchema,
  recommendations: explainableRecommendationSchema,
  isHypothetical: z.literal(true),
  realizedSavingsAllowed: z.literal(false),
});

export const calculationLine = z.object({
  category: costCategory, status: lineStatus, quantity: amount.nullable(), unit: z.string().nullable(),
  unitPrice: amount.nullable(), currency: financeCurrency, amount: amount.nullable(),
  source: sourceSchema.nullable(), reason: z.string().nullable(), method: z.string(),
});
export const calculationResult = z.object({
  engineVersion: z.string(), currency: financeCurrency, distanceKm: amount, emptyRatio: amount.nullable(), fuelLitres: amount.nullable(),
  revenue: amount, commission: amount.nullable(), knownCost: amount, totalCost: amount.nullable(), profit: amount.nullable(),
  margin: amount.nullable(), breakEven: amount.nullable(), targetRevenue: amount.nullable(),
  costPerKm: amount.nullable(), profitPerKm: amount.nullable(), profitPerDay: amount.nullable(),
  contribution: amount.nullable(), marginGap: amount.nullable(), evidence: evidenceClass,
  lines: z.array(calculationLine), explanations: z.array(z.string()),
  coverage: z.enum(['FULL', 'PARTIAL', 'VARIABLE']).optional(),
  inheritedRevenue: z.object({ amount, currency: z.string() }).optional(),
  curveSelection: z.object({
    name: z.string().nullable(), revision: z.string().nullable(), sourceVersion: z.string().nullable(),
    catalogVersion: z.string().nullable().optional(), catalogVariantName: z.string().nullable().optional(),
    evidence: evidenceClass.nullable(), reason: z.string(), assumptions: z.array(z.string()),
  }).optional(),
  purchasedKwh: amount.optional(),
  fuelLegs: z.array(z.object({ stage: z.enum(['LOADED', 'EMPTY']), litres: amount, cost: amount.nullable() })).optional(),
  decisionIntelligence: decisionIntelligenceSummarySchema.nullable().optional(),
  appliedCalibrations: z.array(appliedCalibrationSchema).optional(),
});
export const calculationAnalyzeInputSchema = calculationBase.extend({
  sensitivityOptions: z.strictObject({
    fuelPriceDeltaPct: decimalInput.optional(),
    emptyKmDeltaPct: decimalInput.optional(),
    waitHoursDeltaPct: decimalInput.optional(),
    waitHoursWorstExtra: decimalInput.optional(),
    consumptionDeltaPct: decimalInput.optional(),
    revenueDeltaPct: decimalInput.optional(),
    tollDeltaPct: decimalInput.optional(),
    fxDeltaPct: decimalInput.optional(),
  }).optional(),
  riskWeights: z.strictObject({
    best: decimalInput,
    base: decimalInput,
    worst: decimalInput,
  }).optional(),
  applyCalibration: z.boolean().default(true),
}).refine(input => Boolean(input.freightId || input.tripId), { path: ['freightId'] });
export const calculationAnalysisResultSchema = z.object({
  result: calculationResult,
  decisionIntelligence: decisionIntelligenceSummarySchema.nullable(),
  sensitivity: sensitivityAnalysisSchema.nullable(),
  riskAdjusted: riskAdjustedProfitabilitySchema.nullable(),
  appliedCalibrations: z.array(appliedCalibrationSchema),
  redactedByRole: z.boolean().default(false),
  isHypothetical: z.literal(true),
  realizedSavingsAllowed: z.literal(false),
});
export const estimateView = z.object({
  id: idSchema, title: name, freightId: idSchema, tripId: idSchema.nullable(), createdAt: z.iso.datetime(),
  result: calculationResult, snapshot: z.unknown(),
});
export const scenariosInput = z.strictObject({ scenarios: z.array(calculationInput).length(3) });
export const scenariosView = z.array(z.object({ title: name, result: calculationResult }));
export const amountBasis = z.enum(['MEASURED','ALLOCATED','ESTIMATED']);
export const entryInput = z.strictObject({
  basis: amountBasis.optional(),
  origin: z.enum(['MANUAL','FUEL_RECEIPT','INVOICE','HGS']).optional(),
  waitingLocation: name.optional(),
  allocationRule: name.optional(),
  taxBasis:z.enum(['NET','GROSS']).optional(),
  id: idSchema, category: z.union([costCategory, z.enum(['FREIGHT', 'EXTRA_REVENUE'])]),
  currency: financeCurrency, quantity: decimalInput, unitPrice: decimalInput,
  unit: z.string().trim().min(1).max(32), description: name, transactionOn: z.iso.date(),
  tax: decimalInput.optional(), externalRef: z.string().trim().min(1).max(120).optional(),
  vehicleId: idSchema.optional(), source: sourceSchema, collection: z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional(),
  agreed: decimalInput.optional(), classification: z.enum(['ECONOMIC', 'ACCOUNTING', 'CASH_ONLY']).default('ECONOMIC'),
});
export const reversalInput = z.strictObject({ reason: z.string().trim().min(3).max(240) });
export const entryView = z.object({
  id: idSchema, tripId: idSchema, kind: z.enum(['COST', 'REVENUE']), category: z.string(),
  currency: financeCurrency, amount, transactionOn: z.iso.date(), details: entryInput,
  reversedAt: z.iso.datetime().nullable(), reversalReason: z.string().nullable(),
});
export const actualSummary = z.object({
  currency: financeCurrency, knownCosts: amount, knownRevenue: amount, cost: amount.nullable(), profit: amount.nullable(),
  missing: z.array(z.string()), entries: z.array(entryView),
});
export const tripEconomics = z.object({
  margin: amount.nullable(), profitPerKm: amount.nullable(), emptyKm: amount.nullable(),
  emptyShare: amount.nullable(), allocatedEmptyCost: amount.nullable(),
});
export const fleetResult = z.object({
  tripId: idSchema, reference: z.string(), vehicleId: idSchema, vehicle: z.string(), route: z.string().nullable(),
  customer: z.string().nullable(), currency: financeCurrency, profit: amount, revenue: amount, cost: amount,
  waiting: z.array(z.object({ location:z.string().nullable(), cost:amount })),
  basis: z.enum(['NET','GROSS']), economics: tripEconomics,
});
export const financeOverviewQuerySchema = z.strictObject({
  fleetPage: z.coerce.number().int().min(1).max(10_000).default(1),
  fleetLimit: z.coerce.number().int().min(1).max(100).default(100),
});
export const financeOverview = z.object({
  fleet: fleetResult.array().optional(),
  fleetPagination: z.object({
    page: z.number().int().min(1),
    limit: z.number().int().min(1),
    totalCount: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    hasMore: z.boolean(),
  }).optional(),
  costs: z.array(entryView), revenue: z.array(entryView), incompleteTrips: z.number(), completeTrips: z.number(),
  totals: z.array(z.object({ basis:z.enum(['NET','GROSS']).optional(), currency: financeCurrency, revenue: amount, cost: amount, profit: amount,
    margin: amount.nullable(), costPerKm: amount.nullable(), withDistance: z.number(), profitable: z.number(), loss: z.number() })),
});
export const finalizeInput = z.strictObject({
  customer: name.optional(), pickupOdometer: z.number().int().nonnegative().optional(),
  currency: financeCurrency, estimateId: idSchema, exchange: z.array(exchangeInput).max(12).default([]), reason: name });
export const varianceView = z.object({
  economics: tripEconomics.optional(),
  quote: z.object({engine:z.string(), rates:z.string().nullable(),route:z.string().nullable(),loadedKm:amount.nullable(),emptyKm:amount.nullable()}).nullable().optional(),
  approval: z.object({ at:z.iso.datetime(), actorId:idSchema, reason:z.string(), basis:z.enum(['NET','GROSS']), customer:z.string().nullable() }).nullable().optional(),
  adjustments: z.array(z.object({id:idSchema, at:z.iso.datetime(), reason:z.string(), approvedBy:idSchema, estimateId:idSchema})).optional(),
  actual: actualSummary, estimate: estimateView.nullable(),
  operations: z.object({ warnings: z.array(z.string()), hours: z.number().nullable(), km: z.number().nullable() }),
  delta: amount.nullable(), deltaRatio: amount.nullable(), revenueEffect: amount.nullable(), costEffect: amount.nullable(), categories: z.array(z.object({ category: z.string(),
    bases: amountBasis.array().optional(), reasons: z.string().array().optional(),
    estimated: amount.nullable(), actual: amount.nullable(), difference: amount.nullable(), ratio: amount.nullable() })),
});
export type FinanceProfileInput = z.infer<typeof profileInput>;
export type CalculationInput = z.infer<typeof calculationInput>;
export type CalculationResult = z.infer<typeof calculationResult>;
export type CostInput = z.infer<typeof costInput>;
export type Source = z.infer<typeof sourceSchema>;
export type Curve = z.infer<typeof curveSchema>;
export type Exchange = z.infer<typeof exchangeInput>;
export type FinanceOverviewQuery = z.infer<typeof financeOverviewQuerySchema>;
export type EntryInput = z.infer<typeof entryInput>;
export type CostBehaviorSummary = z.infer<typeof costBehaviorSummarySchema>;
export type NegotiationThresholds = z.infer<typeof negotiationThresholdsSchema>;
export type BreakEvenThresholds = z.infer<typeof breakEvenThresholdsSchema>;
export type SensitivityDriver = z.infer<typeof sensitivityDriverSchema>;
export type SensitivityAnalysis = z.infer<typeof sensitivityAnalysisSchema>;
export type ScenarioAssumption = z.infer<typeof scenarioAssumptionSchema>;
export type RiskAdjustedProfitability = z.infer<typeof riskAdjustedProfitabilitySchema>;
export type SupportingFact = z.infer<typeof supportingFactSchema>;
export type MissingInputResolution = z.infer<typeof missingInputResolutionSchema>;
export type ExplainableRecommendation = z.infer<typeof explainableRecommendationSchema>;
export type AppliedCalibration = z.infer<typeof appliedCalibrationSchema>;
export type DecisionIntelligenceSummary = z.infer<typeof decisionIntelligenceSummarySchema>;
export type CalculationAnalyzeInput = z.infer<typeof calculationAnalyzeInputSchema>;
export type CalculationAnalysisResult = z.infer<typeof calculationAnalysisResultSchema>;

/** Tool and provider boundaries for later integrations. This contract does not invoke a provider. */
export type CpieToolRequest =
  | { tool: 'estimate_trip'; input: CalculationInput }
  | { tool: 'compare_scenarios'; input: z.infer<typeof scenariosInput> }
  | { tool: 'compare_routes'; input: { tripId: string; alternatives: string[] } }
  | { tool: 'quote_floor' | 'explain_cost'; input: { estimateId: string } };
export type CpieRouteEvidence = {
  provider: string; tripId: string; routeReference: string; asOf: string; source: Source;
  loadedKm: string; emptyKm: string; durationHours: string;
  crossingCosts: CostInput[];
};
