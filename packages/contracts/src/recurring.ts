import { z } from 'zod';

export const recurrenceFrequencySchema = z.enum(['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY']);
export type RecurrenceFrequency = z.infer<typeof recurrenceFrequencySchema>;

export const recurringTemplateKindSchema = z.enum(['LOAD', 'ROUTE']);
export type RecurringTemplateKind = z.infer<typeof recurringTemplateKindSchema>;

export const recurringTemplateStatusSchema = z.enum(['ACTIVE', 'PAUSED', 'CANCELLED']);
export type RecurringTemplateStatus = z.infer<typeof recurringTemplateStatusSchema>;

export const recurringPublicationModeSchema = z.enum(['DRAFT_ONLY', 'REQUIRES_APPROVAL']);
export type RecurringPublicationMode = z.infer<typeof recurringPublicationModeSchema>;

export const dstAdjustmentSchema = z.enum(['NONE', 'SHIFTED_FORWARD_GAP', 'FIRST_OVERLAP_OCCURRENCE']);
export type DstAdjustment = z.infer<typeof dstAdjustmentSchema>;

export const recurringRouteWaypointSchema = z.strictObject({
  city: z.string().trim().min(1).max(120),
  country: z.string().regex(/^[A-Z]{2}$/),
  lat: z.number().finite().min(-90).max(90).nullable().optional(),
  lng: z.number().finite().min(-180).max(180).nullable().optional(),
  stopKind: z.enum(['PICKUP', 'DELIVERY', 'STOP']).default('STOP'),
  dwellMinutes: z.number().int().min(0).max(2880).default(0),
});
export type RecurringRouteWaypoint = z.infer<typeof recurringRouteWaypointSchema>;

export const recurringScheduleRuleSchema = z.strictObject({
  frequency: recurrenceFrequencySchema,
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  dayOfMonth: z.number().int().min(1).max(28).optional(),
  pickupTimeHm: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  timeZone: z.string().trim().min(1).max(64).refine(timeZone => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid schedule time zone').default('Europe/Istanbul'),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable().default(null),
  excludedDates: z.array(z.iso.date()).max(366).default([]),
}).refine(
  rule => !rule.endDate || rule.endDate >= rule.startDate,
  { message: 'endDate must be on or after startDate' },
);
export type RecurringScheduleRule = z.infer<typeof recurringScheduleRuleSchema>;

export const explicitPositiveRateSchema = z.string().regex(/^(?:[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/);

export const recurringLoadTemplateInputSchema = z.strictObject({
  templateKind: recurringTemplateKindSchema.default('LOAD'),
  title: z.string().trim().min(1).max(120),
  originCity: z.string().trim().min(1).max(120),
  originCountry: z.string().regex(/^[A-Z]{2}$/),
  originLat: z.number().finite().min(-90).max(90).nullable().optional(),
  originLng: z.number().finite().min(-180).max(180).nullable().optional(),
  destinationCity: z.string().trim().min(1).max(120),
  destinationCountry: z.string().regex(/^[A-Z]{2}$/),
  destinationLat: z.number().finite().min(-90).max(90).nullable().optional(),
  destinationLng: z.number().finite().min(-180).max(180).nullable().optional(),
  vehicleType: z.enum(['TRACTOR', 'RIGID', 'TRAILER', 'VAN']).nullable().optional(),
  waypoints: z.array(recurringRouteWaypointSchema).max(20).default([]),
  cargoLabel: z.string().trim().min(1).max(120),
  weightKg: z.number().int().positive().max(100000),
  defaultRateAmount: explicitPositiveRateSchema.nullable().optional(),
  defaultCurrency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
  routeCorridorCode: z.string().trim().max(80).nullable().optional(),
  publicationMode: recurringPublicationModeSchema.default('DRAFT_ONLY'),
  schedule: recurringScheduleRuleSchema,
});
export type RecurringLoadTemplateInput = z.infer<typeof recurringLoadTemplateInputSchema>;

export const recurringLoadTemplatePatchSchema = z.strictObject({
  version: z.number().int().positive(),
  title: z.string().trim().min(1).max(120).optional(),
  cargoLabel: z.string().trim().min(1).max(120).optional(),
  weightKg: z.number().int().positive().max(100000).optional(),
  originCity: z.string().trim().min(1).max(120).optional(),
  originCountry: z.string().regex(/^[A-Z]{2}$/).optional(),
  destinationCity: z.string().trim().min(1).max(120).optional(),
  destinationCountry: z.string().regex(/^[A-Z]{2}$/).optional(),
  waypoints: z.array(recurringRouteWaypointSchema).max(20).optional(),
  vehicleType: z.enum(['TRACTOR', 'RIGID', 'TRAILER', 'VAN']).nullable().optional(),
  defaultRateAmount: explicitPositiveRateSchema.nullable().optional(),
  defaultCurrency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
  routeCorridorCode: z.string().trim().max(80).nullable().optional(),
  publicationMode: recurringPublicationModeSchema.optional(),
  schedule: recurringScheduleRuleSchema.optional(),
});
export type RecurringLoadTemplatePatch = z.infer<typeof recurringLoadTemplatePatchSchema>;

export interface RecurringLoadTemplate extends RecurringLoadTemplateInput {
  id: string;
  organizationId: string;
  status: RecurringTemplateStatus;
  version: number;
  schedulerLastRunAtIso?: string | null;
  schedulerLastWindowEnd?: string | null;
  createdByUserId: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export const generateOccurrencesInputSchema = z.strictObject({
  windowStartDate: z.iso.date(),
  windowEndDate: z.iso.date(),
}).refine(
  w => w.windowEndDate >= w.windowStartDate,
  { message: 'windowEndDate must be on or after windowStartDate' },
);
export type GenerateOccurrencesInput = z.infer<typeof generateOccurrencesInputSchema>;

export const runSchedulerTickInputSchema = z.strictObject({
  nowIso: z.iso.datetime().optional(),
  lookaheadDays: z.number().int().min(1).max(30).default(14),
  maxCatchUpDays: z.number().int().min(0).max(30).default(7),
});
export type RunSchedulerTickInput = z.infer<typeof runSchedulerTickInputSchema>;

export interface GeneratedOccurrenceRecord {
  id?: string;
  idempotencyKey: string;
  templateId: string;
  organizationId: string;
  localDate: string;
  localTimeHm: string;
  timeZone: string;
  pickupAtUtcIso: string;
  dstAdjustment?: DstAdjustment;
  publicationState: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'PUBLISHED' | 'CANCELLED';
  requiresFreshCpieEvaluation: boolean;
  cpieSnapshotId?: string | null;
  cpieEvaluationStatus?: 'PENDING' | 'VALID' | 'INVALID' | 'UNAVAILABLE';
  cpieValidatedAtIso?: string | null;
  explicitRateAmount?: string | null;
  explicitCurrency?: string | null;
  linkedFreightId?: string | null;
  approvedAtIso?: string | null;
  publishedAtIso?: string | null;
  originCity: string;
  originCountry: string;
  destinationCity: string;
  destinationCountry: string;
  weightKg: number;
  createdAtIso: string;
}

export const approveOccurrenceFreightInputSchema = z.strictObject({
  rateAmount: explicitPositiveRateSchema,
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  distanceKm: z.number().int().positive().max(25000).nullable().optional(),
  cpieSnapshotId: z.uuid().nullable().optional(),
});
export type ApproveOccurrenceFreightInput = z.infer<typeof approveOccurrenceFreightInputSchema>;

export const publishOccurrenceFreightInputSchema = z.strictObject({
  cpieSnapshotId: z.uuid(),
  confirmExplicitPublication: z.literal(true),
});
export type PublishOccurrenceFreightInput = z.infer<typeof publishOccurrenceFreightInputSchema>;

export const bulkApproveOccurrencesSchema = z.strictObject({
  occurrenceIds: z.array(z.uuid()).min(1).max(50),
  rateAmount: explicitPositiveRateSchema,
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  idempotencyKey: z.string().trim().min(8).max(160),
});
export type BulkApproveOccurrencesInput = z.infer<typeof bulkApproveOccurrencesSchema>;
