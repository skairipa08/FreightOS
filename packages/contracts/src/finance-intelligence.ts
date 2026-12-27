import { z } from 'zod';
import { idSchema } from './index';
import { costCategory, financeCurrency } from './finance';

export const canonicalCategoryAliases = {
  MAINTENANCE: 'MAINT',
  TIRE: 'TYRE',
  PARKING: 'PARK',
  FERRY: 'FERRY_RAIL',
  DRIVER_WAGE: 'DRIVER',
  FREIGHT_REVENUE: 'FREIGHT',
  ACCESSORIAL_REVENUE: 'EXTRA_REVENUE',
} as const;

export function normalizeFinanceCategory(raw: string): string {
  const upper = raw.trim().toUpperCase();
  return (canonicalCategoryAliases as Record<string, string>)[upper] ?? upper;
}

export function categoryQueryVariants(canonical: 'MAINT' | 'TYRE' | 'PARK' | 'FERRY_RAIL' | 'DRIVER' | 'FREIGHT' | 'EXTRA_REVENUE'): string[] {
  const reverse: Record<string, string[]> = {
    MAINT: ['MAINT', 'MAINTENANCE'],
    TYRE: ['TYRE', 'TIRE'],
    PARK: ['PARK', 'PARKING'],
    FERRY_RAIL: ['FERRY_RAIL', 'FERRY'],
    DRIVER: ['DRIVER', 'DRIVER_WAGE'],
    FREIGHT: ['FREIGHT', 'FREIGHT_REVENUE'],
    EXTRA_REVENUE: ['EXTRA_REVENUE', 'ACCESSORIAL_REVENUE'],
  };
  return reverse[canonical] ?? [canonical];
}

export const periodSchema = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
export const taxBasisSchema = z.enum(['NET', 'GROSS']);
export const moneyAmountSchema = z.string().regex(/^(?:0|[1-9][0-9]{0,13})(?:\.[0-9]{1,4})?$/);
export const signedMoneyAmountSchema = z.string().regex(/^-?(?:0|[1-9][0-9]{0,13})(?:\.[0-9]{1,4})?$/);
export const coverageStatusSchema = z.enum(['FULL', 'PARTIAL', 'MISSING_DATA', 'UNAVAILABLE']);

export const financeContextSchema = z.object({
  organizationId: idSchema,
  organizationName: z.string(),
  currency: financeCurrency,
  timeZone: z.string(),
  activities: z.array(z.enum(['CARRIER', 'SHIPPER', 'FORWARDER'])),
  isCarrier: z.boolean(),
  isShipper: z.boolean(),
  isForwarder: z.boolean(),
  role: z.enum(['OWNER', 'ADMIN', 'DISPATCHER', 'ACCOUNTANT', 'DRIVER', 'VIEWER']),
  canReadFinance: z.boolean(),
  canWriteCost: z.boolean(),
  canWriteRevenue: z.boolean(),
  canWriteProfile: z.boolean(),
  canCorrect: z.boolean(),
  canExport: z.boolean(),
});

export const dateRangeQuerySchema = z.strictObject({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  currency: financeCurrency.optional(),
  taxBasis: taxBasisSchema.optional(),
});

export const cursorPageQuerySchema = z.strictObject({
  cursor: z.string().max(240).optional(),
  limit: z.string().regex(/^(?:[1-9]|[1-9][0-9]|1[0-9]{2}|200)$/).transform(Number).optional().default(50),
});

export const financeInsightSchema = z.object({
  id: z.string(),
  domain: z.enum(['FLEET', 'SHIPPER', 'VALUE_LEDGER', 'CASH_FLOW']),
  severity: z.enum(['CRITICAL', 'WARNING', 'INFO']),
  code: z.string(),
  title: z.string(),
  reason: z.string(),
  evidenceIds: z.array(z.string()),
  financialImpact: z.string().nullable(),
  currency: financeCurrency.nullable(),
  confidence: coverageStatusSchema,
  coverageRatio: z.string().nullable(),
  recommendedAction: z.string(),
});

// ---------------- Fleet Finance ----------------

export const periodFixedCostAllocationSchema = z.enum(['VEHICLE_DIRECT', 'FLEET_KM', 'FLEET_DAY']);

export const createPeriodFixedCostSchema = z.strictObject({
  requestKey: idSchema.optional(),
  vehicleId: idSchema.optional(),
  category: costCategory,
  period: periodSchema,
  currency: financeCurrency,
  taxBasis: taxBasisSchema.default('NET'),
  amount: moneyAmountSchema,
  allocationBasis: periodFixedCostAllocationSchema,
  externalRef: z.string().trim().min(1).max(120).optional(),
  sourceLabel: z.string().trim().min(2).max(160),
  note: z.string().trim().max(500).optional(),
}).refine(v => v.allocationBasis !== 'VEHICLE_DIRECT' || Boolean(v.vehicleId), {
  path: ['vehicleId'],
  message: 'VEHICLE_DIRECT için araç seçilmelidir.',
});

export const revisePeriodFixedCostSchema = z.strictObject({
  requestKey: idSchema.optional(),
  amount: moneyAmountSchema,
  sourceLabel: z.string().trim().min(2).max(160),
  note: z.string().trim().max(500).optional(),
  reason: z.string().trim().min(3).max(240),
});

export const reverseFinanceRecordSchema = z.strictObject({
  reason: z.string().trim().min(3).max(240),
});

export const periodFixedCostViewSchema = z.object({
  id: idSchema,
  vehicleId: idSchema.nullable(),
  vehiclePlate: z.string().nullable(),
  category: z.string(),
  period: periodSchema,
  currency: financeCurrency,
  taxBasis: taxBasisSchema,
  amount: z.string(),
  allocationBasis: periodFixedCostAllocationSchema,
  externalRef: z.string().nullable(),
  sourceLabel: z.string(),
  note: z.string().nullable(),
  supersedesId: idSchema.nullable(),
  version: z.number().int(),
  reversedAt: z.iso.datetime().nullable(),
  reversalReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const profitabilityGroupBySchema = z.enum(['vehicle', 'driver', 'customer', 'route', 'trip']);

export const profitabilityQuerySchema = dateRangeQuerySchema.extend({
  groupBy: profitabilityGroupBySchema.default('vehicle'),
  vehicleId: idSchema.optional(),
  customerId: idSchema.optional(),
  cursor: z.string().max(240).optional(),
  limit: z.string().regex(/^(?:[1-9]|[1-9][0-9]|1[0-9]{2}|200)$/).transform(Number).optional().default(50),
});

export const profitabilityGroupRowSchema = z.object({
  key: z.string(),
  label: z.string(),
  subLabel: z.string().nullable(),
  currency: financeCurrency,
  taxBasis: taxBasisSchema,
  tripCount: z.number().int(),
  coveredTripCount: z.number().int(),
  missingTripCount: z.number().int(),
  coverageRatio: z.string().nullable(),
  coverageStatus: coverageStatusSchema,
  revenue: z.string(),
  variableCost: z.string(),
  directFixedCost: z.string(),
  allocatedPeriodFixedCost: z.string(),
  knownTotalCost: z.string(),
  totalCost: z.string().nullable(),
  contributionMargin: z.string().nullable(),
  operatingProfit: z.string().nullable(),
  marginPct: z.string().nullable(),
  loadedKm: z.string().nullable(),
  emptyKm: z.string().nullable(),
  totalKm: z.string().nullable(),
  emptySharePct: z.string().nullable(),
  costPerKm: z.string().nullable(),
  revenuePerKm: z.string().nullable(),
  profitPerKm: z.string().nullable(),
  waitingMinutes: z.number().int(),
  overdueReceivableAmount: z.string(),
  avgCollectionDays: z.number().nullable(),
  revenueSharePct: z.string().nullable(),
  categoryBreakdown: z.record(z.string(), z.string()),
  comparisonCaveat: z.string().nullable(),
});

export const profitabilityPageSchema = z.object({
  groupBy: profitabilityGroupBySchema,
  currency: financeCurrency,
  taxBasis: taxBasisSchema,
  totalGroups: z.number().int(),
  nextCursor: z.string().nullable(),
  warnings: z.array(z.string()),
  items: z.array(profitabilityGroupRowSchema),
});

export const monthlyTrendPointSchema = z.object({
  period: periodSchema,
  currency: financeCurrency,
  revenue: z.string(),
  variableCost: z.string(),
  fixedCost: z.string(),
  knownCost: z.string(),
  operatingProfit: z.string().nullable(),
  cashIn: z.string(),
  cashOut: z.string(),
  tripCount: z.number().int(),
  coveredTripCount: z.number().int(),
  coverageStatus: coverageStatusSchema,
});

export const fleetOverviewResponseSchema = z.object({
  currency: financeCurrency,
  taxBasis: taxBasisSchema,
  periodFrom: z.iso.date(),
  periodTo: z.iso.date(),
  tripCount: z.number().int(),
  coveredTripCount: z.number().int(),
  missingTripCount: z.number().int(),
  coverageRatio: z.string().nullable(),
  coverageStatus: coverageStatusSchema,
  revenue: z.string(),
  variableCost: z.string(),
  directFixedCost: z.string(),
  periodFixedCostPool: z.string(),
  allocatedPeriodFixedCost: z.string().optional(),
  unallocatedPeriodFixedCost: z.string().optional(),
  skippedDuplicatePeriodFixedCost: z.string().optional(),
  undatedHistoricalCashPaid: z.string().optional(),
  undatedHistoricalCashCollected: z.string().optional(),
  knownTotalCost: z.string(),
  totalCost: z.string().nullable(),
  contributionMargin: z.string().nullable(),
  operatingProfit: z.string().nullable(),
  marginPct: z.string().nullable(),
  cashCollected: z.string(),
  cashPaid: z.string(),
  outstandingReceivables: z.string(),
  outstandingPayables: z.string(),
  lossTripCount: z.number().int(),
  lossVehicleCount: z.number().int(),
  fxFallbackCount: z.number().int(),
  warnings: z.array(z.string()),
  unconvertedCurrencies: z.array(z.string()),
  monthlyTrend: z.array(monthlyTrendPointSchema),
  insights: z.array(financeInsightSchema),
});

export const utilizationRowSchema = z.object({
  vehicleId: idSchema,
  plate: z.string(),
  type: z.string(),
  tripCount: z.number().int(),
  activeHours: z.string(),
  calendarHours: z.string(),
  timeUtilizationPct: z.string().nullable(),
  idleHours: z.string(),
  loadedKm: z.string().nullable(),
  emptyKm: z.string().nullable(),
  totalKm: z.string().nullable(),
  distanceUtilizationPct: z.string().nullable(),
  dataStatus: coverageStatusSchema,
});

export const cashFlowResponseSchema = z.object({
  currency: financeCurrency,
  periodFrom: z.iso.date(),
  periodTo: z.iso.date(),
  disclaimer: z.string(),
  totalCollected: z.string(),
  totalPaid: z.string(),
  totalRefundsReceived: z.string().optional(),
  totalRefundsPaid: z.string().optional(),
  netCashFlow: z.string(),
  undatedHistoricalCashCollected: z.string().optional(),
  undatedHistoricalCashPaid: z.string().optional(),
  undatedHistoricalByCurrency: z.array(z.object({
    currency: financeCurrency,
    direction: z.enum(['RECEIVABLE', 'PAYABLE']),
    amount: z.string(),
  })).optional(),
  unresolvedHistoricalCount: z.number().int().optional(),
  missingDueDateCount: z.number().int().optional(),
  expectedInflowNext30Days: z.string(),
  scheduledOutflowNext30Days: z.string(),
  projected30DayNet: z.string(),
  receivableAging: z.object({
    current: z.string(),
    d1_30: z.string(),
    d31_60: z.string(),
    d61_90: z.string(),
    d90Plus: z.string(),
    totalOutstanding: z.string(),
    totalOverdue: z.string(),
  }),
  payableAging: z.object({
    current: z.string(),
    d1_30: z.string(),
    d31_60: z.string(),
    d61_90: z.string(),
    d90Plus: z.string(),
    totalOutstanding: z.string(),
    totalOverdue: z.string(),
  }),
  monthlySeries: z.array(z.object({
    period: periodSchema,
    cashIn: z.string(),
    cashOut: z.string(),
    net: z.string(),
    cumulative: z.string(),
  })),
  overdueItems: z.array(z.object({
    id: idSchema,
    direction: z.enum(['RECEIVABLE', 'PAYABLE']),
    reference: z.string(),
    counterparty: z.string(),
    dueOn: z.iso.date(),
    daysOverdue: z.number().int(),
    outstanding: z.string(),
    currency: financeCurrency,
  })),
  unconvertedCurrencies: z.array(z.string()),
  warnings: z.array(z.string()),
});

// ---------------- Shipper Finance ----------------

export const budgetScopeKindSchema = z.enum(['SHIPPER_FREIGHT', 'CARRIER_OPEX', 'CORRIDOR', 'CARRIER']);

export const createBudgetSchema = z.strictObject({
  requestKey: idSchema.optional(),
  scopeKind: budgetScopeKindSchema,
  period: periodSchema,
  corridorKey: z.string().trim().max(120).optional().default(''),
  carrierOrgKey: z.string().trim().max(64).optional().default(''),
  currency: financeCurrency,
  taxBasis: taxBasisSchema.default('NET'),
  budgetAmount: moneyAmountSchema,
  alertThresholdPct: z.number().int().min(1).max(200).default(90),
  note: z.string().trim().max(500).optional(),
}).refine(v => v.scopeKind !== 'CORRIDOR' || v.corridorKey.length > 0, {
  path: ['corridorKey'],
  message: 'CORRIDOR bütçesi için koridor gereklidir.',
}).refine(v => v.scopeKind !== 'CARRIER' || v.carrierOrgKey.length > 0, {
  path: ['carrierOrgKey'],
  message: 'CARRIER bütçesi için taşıyıcı anahtarı gereklidir.',
});

export const updateBudgetSchema = z.strictObject({
  budgetAmount: moneyAmountSchema.optional(),
  alertThresholdPct: z.number().int().min(1).max(200).optional(),
  note: z.string().trim().max(500).nullable().optional(),
  archive: z.boolean().optional(),
}).refine(v => Object.keys(v).length > 0);

export const budgetViewSchema = z.object({
  id: idSchema,
  scopeKind: budgetScopeKindSchema,
  period: periodSchema,
  corridorKey: z.string(),
  carrierOrgKey: z.string(),
  currency: financeCurrency,
  taxBasis: taxBasisSchema,
  budgetAmount: z.string(),
  actualAmount: z.string().nullable(),
  committedAmount: z.string().optional(),
  plannedOpportunityAmount: z.string().optional(),
  totalExposureAmount: z.string().nullable().optional(),
  varianceAmount: z.string().nullable(),
  variancePct: z.string().nullable(),
  utilizationPct: z.string().nullable(),
  status: z.enum(['UNDER_BUDGET', 'NEAR_LIMIT', 'OVER_BUDGET', 'NO_DATA']),
  coverageStatus: coverageStatusSchema.optional(),
  unconvertedCurrencies: z.array(z.string()).optional(),
  alertThresholdPct: z.number().int(),
  note: z.string().nullable(),
  version: z.number().int(),
  archivedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const shipmentBenchmarkSourceSchema = z.strictObject({
  evidenceDocumentId: idSchema.optional(),
  contractRef: z.string().trim().min(1).max(120).optional(),
  note: z.string().trim().max(240).optional(),
});

export const upsertShipmentCostSchema = z.strictObject({
  requestKey: idSchema.optional(),
  freightId: idSchema,
  bookingId: idSchema.optional(),
  invoiceId: idSchema.optional(),
  carrierName: z.string().trim().min(1).max(160).optional(),
  facilityLabel: z.string().trim().max(120).optional(),
  cargoCategory: z.string().trim().max(80).optional(),
  palletCount: z.number().int().nonnegative().max(10000).optional(),
  agreedAmount: moneyAmountSchema.optional(),
  contractedBenchmarkAmount: moneyAmountSchema.optional(),
  baselineSource: shipmentBenchmarkSourceSchema.optional(),
  invoicedAmount: moneyAmountSchema.optional(),
  additionalChargesAmount: moneyAmountSchema.optional(),
  authorizedRevenueAmount: moneyAmountSchema.optional(),
  goodsValue: moneyAmountSchema.optional(),
  currency: financeCurrency.optional(),
  taxBasis: taxBasisSchema.default('NET'),
  // RECONCILED is strictly forbidden on ordinary upserts; use POST /finance/shipper/shipments/:id/reconcile
  status: z.enum(['CONTRACTED', 'INVOICED', 'DISPUTED']).optional(),
  note: z.string().trim().max(500).optional(),
});

export const shipmentCorrectionTypeSchema = z.enum(['CREDIT_NOTE', 'REPLACEMENT_INVOICE', 'SETTLED_RECONCILIATION']);

export const reconcileShipmentCostSchema = z.strictObject({
  invoiceId: idSchema,
  correctionType: shipmentCorrectionTypeSchema.optional(),
  correctionInvoiceId: idSchema.optional(),
  correctionDocumentId: idSchema.optional(),
  note: z.string().trim().max(500).optional(),
});

export const correctShipmentCostSchema = z.strictObject({
  reason: z.string().trim().min(5).max(240),
  invoiceId: idSchema.nullable().optional(),
  agreedAmount: moneyAmountSchema.optional(),
  contractedBenchmarkAmount: moneyAmountSchema.nullable().optional(),
  baselineSource: shipmentBenchmarkSourceSchema.nullable().optional(),
  additionalChargesAmount: moneyAmountSchema.optional(),
  note: z.string().trim().max(500).optional(),
});

export const shipperShipmentRowSchema = z.object({
  id: idSchema,
  freightId: idSchema,
  bookingId: idSchema.nullable(),
  invoiceId: idSchema.nullable(),
  carrierOrgId: idSchema.nullable(),
  carrierName: z.string(),
  corridorKey: z.string(),
  facilityLabel: z.string().nullable(),
  cargoCategory: z.string().nullable(),
  pickupDate: z.iso.date(),
  weightKg: z.number().int(),
  palletCount: z.number().int().nullable(),
  currency: financeCurrency,
  taxBasis: taxBasisSchema,
  agreedAmount: z.string(),
  contractedBenchmarkAmount: z.string().nullable(),
  invoicedAmount: z.string().nullable(),
  additionalChargesAmount: z.string().nullable(),
  totalCarrierCost: z.string(),
  discrepancyAmount: z.string().nullable(),
  goodsValue: z.string().nullable(),
  authorizedRevenueAmount: z.string().nullable(),
  shipmentMargin: z.string().nullable(),
  shipmentMarginStatus: z.enum(['AVAILABLE', 'UNAVAILABLE_NO_REVENUE']),
  costStatus: z.enum(['FULL', 'PARTIAL', 'FX_MISSING', 'AMBIGUOUS_BOOKING', 'TAX_BASIS_MISMATCH']).optional(),
  commitmentStatus: z.enum(['ACTUAL_INVOICED', 'COMMITTED', 'PLANNED_OPPORTUNITY']).optional(),
  fxMissing: z.boolean().optional(),
  costPerTonne: z.string().nullable(),
  costPerPallet: z.string().nullable(),
  status: z.string(),
  paymentStatus: z.string().nullable(),
  note: z.string().nullable(),
});

export const shipperOverviewResponseSchema = z.object({
  currency: financeCurrency,
  taxBasis: taxBasisSchema,
  periodFrom: z.iso.date(),
  periodTo: z.iso.date(),
  totalSpending: z.string(),
  actualSpending: z.string(),
  committedSpending: z.string(),
  plannedOpportunityTotal: z.string().optional(),
  totalExposure: z.string(),
  agreedTotal: z.string(),
  invoicedTotal: z.string(),
  uninvoicedAgreedTotal: z.string().optional(),
  discrepancyTotal: z.string(),
  monthlyBudgetTotal: z.string().nullable(),
  budgetVariance: z.string().nullable(),
  budgetUtilizationPct: z.string().nullable(),
  projectedVariance: z.string().nullable().optional(),
  shipmentCount: z.number().int(),
  invoicedShipmentCount: z.number().int(),
  committedShipmentCount: z.number().int().optional(),
  plannedShipmentCount: z.number().int().optional(),
  excludedRowCount: z.number().int().optional(),
  coverageRatio: z.string().nullable(),
  coverageStatus: coverageStatusSchema,
  costPerShipment: z.string().nullable(),
  costPerTonne: z.string().nullable(),
  costPerPallet: z.string().nullable(),
  exposurePerShipment: z.string().nullable().optional(),
  verifiedSavings: z.string(),
  estimatedSavings: z.string(),
  warnings: z.array(z.string()),
  unconvertedCurrencies: z.array(z.string()),
  carrierBreakdown: z.array(z.object({
    carrierKey: z.string(),
    carrierName: z.string(),
    shipmentCount: z.number().int(),
    invoicedShipmentCount: z.number().int().optional(),
    agreedTotal: z.string(),
    invoicedTotal: z.string(),
    committedTotal: z.string().optional(),
    exposureTotal: z.string().optional(),
    discrepancyTotal: z.string(),
    sharePct: z.string().nullable(),
  })),
  corridorBreakdown: z.array(z.object({
    corridorKey: z.string(),
    shipmentCount: z.number().int(),
    invoicedShipmentCount: z.number().int().optional(),
    totalSpending: z.string(),
    committedSpending: z.string().optional(),
    totalExposure: z.string().optional(),
    avgCostPerShipment: z.string().nullable(),
    avgCostPerTonne: z.string().nullable(),
  })),
  monthlyTrend: z.array(z.object({
    period: periodSchema,
    spending: z.string(),
    committed: z.string().optional(),
    planned: z.string().optional(),
    exposure: z.string().optional(),
    budget: z.string().nullable(),
    shipmentCount: z.number().int(),
    invoicedShipmentCount: z.number().int().optional(),
  })),
  insights: z.array(financeInsightSchema),
});

export const shipperCarrierComparisonRowSchema = z.object({
  carrierKey: z.string(),
  carrierName: z.string(),
  currency: financeCurrency,
  shipmentCount: z.number().int(),
  invoicedShipmentCount: z.number().int().optional(),
  corridors: z.array(z.string()),
  contractedAvg: z.string().nullable(),
  agreedTotal: z.string(),
  invoicedTotal: z.string(),
  committedTotal: z.string().optional(),
  exposureTotal: z.string().optional(),
  discrepancyTotal: z.string(),
  discrepancyRatePct: z.string().nullable(),
  avgCostPerShipment: z.string().nullable(),
  avgCostPerTonne: z.string().nullable(),
  disputedCount: z.number().int(),
  privacyNotice: z.string(),
});

// ---------------- Value Ledger ----------------

export const valueEventKindSchema = z.enum(['VERIFIED_SAVING', 'ESTIMATED_IMPACT', 'AVOIDED_COST', 'PLATFORM_FEE_COST']);
export const valueEventCategorySchema = z.enum([
  'ROUTE_TOLL', 'FUEL_OPTIMIZATION', 'EMPTY_KM_REDUCTION', 'CONSOLIDATION',
  'BID_NEGOTIATION', 'WAIT_RECOVERY', 'INVOICE_ERROR_CAUGHT', 'PLATFORM_FEE',
]);
export const valueSourceKindSchema = z.enum([
  'ROUTE_SNAPSHOT', 'MATCHING_SNAPSHOT', 'PILOT_DECISION', 'INVOICE',
  'WAIT_DISPUTE', 'BOOKING', 'BILLING_ENTRY', 'MANUAL_EVIDENCE',
]);
export const valueConfidenceSchema = z.enum(['VERIFIED', 'ESTIMATED', 'UNAVAILABLE']);

export const createValueLedgerEventSchema = z.strictObject({
  requestKey: idSchema.optional(),
  eventKind: valueEventKindSchema,
  category: valueEventCategorySchema,
  sourceKind: valueSourceKindSchema,
  sourceId: idSchema,
  dedupeKey: z.string().trim().min(4).max(180).optional(),
  currency: financeCurrency,
  baselineAmount: moneyAmountSchema.optional(),
  actualOrSelectedAmount: moneyAmountSchema.optional(),
  impactAmount: signedMoneyAmountSchema.optional(),
  confidence: valueConfidenceSchema,
  methodologyVersion: z.string().trim().min(1).max(32).default('vl-1.0'),
  baselineSource: z.record(z.string(), z.unknown()),
  period: periodSchema,
  occurredOn: z.iso.date(),
  note: z.string().trim().max(500).optional(),
});

export const verifyValueLedgerEventSchema = z.strictObject({
  note: z.string().trim().max(500).optional(),
});

export const valueLedgerEventViewSchema = z.object({
  id: idSchema,
  eventKind: valueEventKindSchema,
  category: valueEventCategorySchema,
  sourceKind: valueSourceKindSchema,
  sourceId: idSchema,
  dedupeKey: z.string(),
  currency: financeCurrency,
  baselineAmount: z.string().nullable(),
  actualOrSelectedAmount: z.string().nullable(),
  impactAmount: z.string().nullable(),
  confidence: valueConfidenceSchema,
  methodologyVersion: z.string(),
  baselineSource: z.unknown(),
  period: periodSchema,
  occurredOn: z.iso.date(),
  note: z.string().nullable(),
  verifiedById: idSchema.nullable(),
  verifiedAt: z.iso.datetime().nullable(),
  reversedAt: z.iso.datetime().nullable(),
  reversalReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const valueLedgerCandidateSchema = z.object({
  dedupeKey: z.string(),
  eventKind: valueEventKindSchema,
  category: valueEventCategorySchema,
  sourceKind: valueSourceKindSchema,
  sourceId: idSchema,
  currency: financeCurrency,
  baselineAmount: z.string().nullable(),
  actualOrSelectedAmount: z.string().nullable(),
  impactAmount: z.string().nullable(),
  confidence: valueConfidenceSchema,
  period: periodSchema,
  occurredOn: z.iso.date(),
  summary: z.string(),
  baselineSource: z.record(z.string(), z.unknown()),
  alreadyRecorded: z.boolean(),
});

export const monthlyRoiSeriesPointSchema = z.object({
    period: periodSchema,
    verifiedSavings: z.string(),
    estimatedImpact: z.string(),
    platformFees: z.string(),
    verifiedNetBenefit: z.string(),
    roiPct: z.string().nullable(),
    roiStatus: z.enum(['CALCULATED', 'NO_PLATFORM_FEE', 'FX_UNAVAILABLE']).optional(),
    unconvertedCurrencies: z.array(z.string()).optional(),
});

export const monthlyRoiResponseSchema = z.object({
  currency: financeCurrency,
  period: periodSchema,
  verifiedSavings: z.string(),
  avoidedCosts: z.string(),
  estimatedImpact: z.string(),
  platformFees: z.string(),
  platformFeeSource: z.enum(['VALUE_LEDGER_AND_BILLING', 'VALUE_LEDGER', 'BILLING', 'NONE']),
  verifiedNetBenefit: z.string(),
  verifiedRoiRatio: z.string().nullable(),
  verifiedRoiPct: z.string().nullable(),
  estimatedPotentialRatio: z.string().nullable(),
  roiStatus: z.enum(['CALCULATED', 'NO_PLATFORM_FEE', 'FX_UNAVAILABLE']),
  byCategory: z.array(z.object({
    category: valueEventCategorySchema,
    verified: z.string(),
    estimated: z.string(),
    avoided: z.string(),
    eventCount: z.number().int(),
  })),
  monthlySeries: z.array(monthlyRoiSeriesPointSchema),
  unconvertedCurrencies: z.array(z.string()).optional(),
  warnings: z.array(z.string()),
});

export type FinanceContext = z.infer<typeof financeContextSchema>;
export type FinanceInsight = z.infer<typeof financeInsightSchema>;
export type PeriodFixedCostView = z.infer<typeof periodFixedCostViewSchema>;
export type ProfitabilityGroupRow = z.infer<typeof profitabilityGroupRowSchema>;
export type FleetOverviewResponse = z.infer<typeof fleetOverviewResponseSchema>;
export type CashFlowResponse = z.infer<typeof cashFlowResponseSchema>;
export type BudgetView = z.infer<typeof budgetViewSchema>;
export type ShipperOverviewResponse = z.infer<typeof shipperOverviewResponseSchema>;
export type ShipperShipmentRow = z.infer<typeof shipperShipmentRowSchema>;
export type ShipperCarrierComparisonRow = z.infer<typeof shipperCarrierComparisonRowSchema>;
export type ValueLedgerEventView = z.infer<typeof valueLedgerEventViewSchema>;
export type ValueLedgerCandidate = z.infer<typeof valueLedgerCandidateSchema>;
export type MonthlyRoiResponse = z.infer<typeof monthlyRoiResponseSchema>;
