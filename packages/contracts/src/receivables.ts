import { z } from 'zod';
import { idSchema } from './index';

export const receivableStatusSchema = z.enum(['OPEN', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED']);
export const paymentMethodSchema = z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD', 'OTHER']);
export const agingBucketSchema = z.enum(['CURRENT', 'D1_30', 'D31_60', 'D61_90', 'D90_PLUS']);
export const complianceAlertSeveritySchema = z.enum(['EXPIRED', 'CRITICAL', 'WARNING', 'INFO']);
export const complianceAlertDeliveryStatusSchema = z.enum(['LOGGED', 'SANDBOX_QUEUED', 'DELIVERY_FAILED']);
export const complianceSubjectKindSchema = z.enum(['VEHICLE_DOC', 'DRIVER_LICENSE', 'DRIVER_DOC', 'RECEIVABLE_OVERDUE']);

const moneyDecimal = z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,4})?$/);
const fxRateDecimal = z.string().regex(/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,8})?$/);
const currencies = new Set<string>(Intl.supportedValuesOf('currency'));
const currencyCode = z.string().refine(code => currencies.has(code));

export const createReceivableSchema = z.strictObject({
  invoiceRef: z.string().trim().min(1).max(64),
  customerId: idSchema.optional(),
  customerName: z.string().trim().min(1).max(160),
  tripId: idSchema.optional(),
  amount: moneyDecimal,
  currency: currencyCode.default('TRY'),
  bookedCurrency: currencyCode.optional(),
  bookedFxRate: fxRateDecimal.optional(),
  bookedFxRateDate: z.iso.date().optional(),
  bookedFxSource: z.string().trim().min(2).max(80).optional(),
  issuedOn: z.iso.date(),
  dueOn: z.iso.date(),
  notes: z.string().trim().max(500).optional(),
});

export const cancelReceivableSchema = z.strictObject({
  reason: z.string().trim().min(3).max(240),
});

export const recordPaymentSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(8).max(160),
  amount: moneyDecimal,
  currency: currencyCode,
  paidOn: z.iso.date(),
  method: paymentMethodSchema.default('BANK_TRANSFER'),
  reference: z.string().trim().max(80).optional(),
  fxRate: fxRateDecimal.optional(),
  fxRateDate: z.iso.date().optional(),
  fxSource: z.string().trim().min(2).max(80).optional(),
  note: z.string().trim().max(240).optional(),
});

export const receivablePaymentViewSchema = z.object({
  id: idSchema,
  receivableId: idSchema,
  amount: z.string(),
  currency: z.string(),
  paidOn: z.iso.date(),
  method: paymentMethodSchema,
  reference: z.string().nullable(),
  fxRate: z.string().nullable(),
  fxRateDate: z.iso.date().nullable(),
  fxSource: z.string().nullable(),
  fxDifference: z.string().nullable(),
  reversedAt: z.iso.datetime().nullable(),
  reversalReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const receivableViewSchema = z.object({
  id: idSchema,
  invoiceRef: z.string(),
  customerId: idSchema.nullable(),
  customerName: z.string(),
  tripId: idSchema.nullable(),
  amount: z.string(),
  currency: z.string(),
  bookedCurrency: z.string().nullable().optional(),
  bookedFxRate: z.string().nullable().optional(),
  bookedFxRateDate: z.iso.date().nullable().optional(),
  bookedFxSource: z.string().nullable().optional(),
  issuedOn: z.iso.date(),
  dueOn: z.iso.date(),
  status: receivableStatusSchema,
  paidTotal: z.string(),
  outstanding: z.string(),
  daysOverdue: z.number().int().nonnegative(),
  agingBucket: agingBucketSchema,
  realizedFxDifference: z.string().nullable(),
  notes: z.string().nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  cancelReason: z.string().nullable(),
  payments: z.array(receivablePaymentViewSchema),
  createdAt: z.iso.datetime(),
});

export const agingCurrencySummarySchema = z.object({
  currency: z.string(),
  current: z.string(),
  d1_30: z.string(),
  d31_60: z.string(),
  d61_90: z.string(),
  d90Plus: z.string(),
  totalOutstanding: z.string(),
  totalOverdue: z.string(),
  expectedNext30Days: z.string(),
  realizedFxDifference: z.string().nullable(),
});

export const customerProfitabilityRowSchema = z.object({
  customerKey: z.string(),
  customerName: z.string(),
  currency: z.string(),
  tripCount: z.number().int().nonnegative(),
  coveredTripCount: z.number().int().nonnegative(),
  missingCostTripCount: z.number().int().nonnegative(),
  costCoverageRatio: z.string().nullable(),
  revenue: z.string(),
  actualCost: z.string(),
  operatingProfit: z.string().nullable(),
  marginRatio: z.string().nullable(),
  costPerTrip: z.string().nullable(),
  waitingMinutes: z.number().int().nonnegative(),
  overdueAmount: z.string(),
  avgCollectionDays: z.number().nullable(),
  segment: z.enum(['PROFITABLE', 'COSTLY', 'LOW_MARGIN', 'MISSING_DATA']),
  segmentLabelTr: z.string(),
});

export const fleetMaintenanceSummarySchema = z.object({
  currency: z.string(),
  maintenanceTotal: z.string(),
  tireTotal: z.string(),
  entryCount: z.number().int().nonnegative(),
  entries: z.array(z.object({
    id: idSchema,
    tripId: idSchema,
    category: z.string(),
    amount: z.string(),
    currency: z.string(),
    transactionOn: z.iso.date(),
    externalRef: z.string().nullable(),
    note: z.string().nullable(),
  })),
});

export const complianceAlertViewSchema = z.object({
  id: idSchema,
  dedupeKey: z.string(),
  subjectKind: complianceSubjectKindSchema,
  subjectId: idSchema,
  title: z.string(),
  dueDate: z.iso.date(),
  daysRemaining: z.number().int(),
  severity: complianceAlertSeveritySchema,
  deliveryStatus: complianceAlertDeliveryStatusSchema,
  deliveryError: z.string().nullable(),
  acknowledgedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export type ReceivableView = z.infer<typeof receivableViewSchema>;
export type AgingCurrencySummary = z.infer<typeof agingCurrencySummarySchema>;
export type CustomerProfitabilityRow = z.infer<typeof customerProfitabilityRowSchema>;
export type ComplianceAlertView = z.infer<typeof complianceAlertViewSchema>;
export type FleetMaintenanceSummary = z.infer<typeof fleetMaintenanceSummarySchema>;

export const bulkAcknowledgeComplianceAlertsInputSchema = z.strictObject({
  alertIds: z.array(idSchema).min(1).max(50),
  idempotencyKey: z.string().trim().min(8).max(160),
});
export type BulkAcknowledgeComplianceAlertsInput = z.infer<typeof bulkAcknowledgeComplianceAlertsInputSchema>;

export const bulkAcknowledgeComplianceAlertsResponseSchema = z.object({
  acknowledgedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  results: z.array(z.object({
    alertId: idSchema,
    status: z.enum(['ACKNOWLEDGED', 'ALREADY_ACKNOWLEDGED', 'NOT_FOUND']),
  })),
});
export type BulkAcknowledgeComplianceAlertsResponse = z.infer<typeof bulkAcknowledgeComplianceAlertsResponseSchema>;
