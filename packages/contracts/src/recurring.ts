import { z } from 'zod';

export const recurrenceFrequencySchema = z.enum(['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY']);
export type RecurrenceFrequency = z.infer<typeof recurrenceFrequencySchema>;

export const recurringTemplateStatusSchema = z.enum(['ACTIVE', 'PAUSED', 'CANCELLED']);
export type RecurringTemplateStatus = z.infer<typeof recurringTemplateStatusSchema>;

export const recurringPublicationModeSchema = z.enum(['DRAFT_ONLY', 'REQUIRES_APPROVAL']);
export type RecurringPublicationMode = z.infer<typeof recurringPublicationModeSchema>;

export const recurringScheduleRuleSchema = z.strictObject({
  frequency: recurrenceFrequencySchema,
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  dayOfMonth: z.number().int().min(1).max(28).optional(),
  pickupTimeHm: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  timeZone: z.string().trim().min(1).max(64).default('Europe/Istanbul'),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable().default(null),
  excludedDates: z.array(z.iso.date()).max(366).default([]),
}).refine(
  rule => !rule.endDate || rule.endDate >= rule.startDate,
  { message: 'endDate must be on or after startDate' },
);
export type RecurringScheduleRule = z.infer<typeof recurringScheduleRuleSchema>;

export const recurringLoadTemplateInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  originCity: z.string().trim().min(1).max(120),
  originCountry: z.string().regex(/^[A-Z]{2}$/),
  destinationCity: z.string().trim().min(1).max(120),
  destinationCountry: z.string().regex(/^[A-Z]{2}$/),
  cargoLabel: z.string().trim().min(1).max(120),
  weightKg: z.number().int().positive().max(100000),
  routeCorridorCode: z.string().trim().max(80).nullable().optional(),
  publicationMode: recurringPublicationModeSchema.default('DRAFT_ONLY'),
  schedule: recurringScheduleRuleSchema,
});
export type RecurringLoadTemplateInput = z.infer<typeof recurringLoadTemplateInputSchema>;

export interface RecurringLoadTemplate extends RecurringLoadTemplateInput {
  id: string;
  organizationId: string;
  status: RecurringTemplateStatus;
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

export interface GeneratedOccurrenceRecord {
  id?: string;
  idempotencyKey: string;
  templateId: string;
  organizationId: string;
  localDate: string;
  localTimeHm: string;
  timeZone: string;
  pickupAtUtcIso: string;
  publicationState: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED';
  requiresFreshCpieEvaluation: true;
  linkedFreightId?: string | null;
  originCity: string;
  originCountry: string;
  destinationCity: string;
  destinationCountry: string;
  weightKg: number;
  createdAtIso: string;
}

export const approveOccurrenceFreightInputSchema = z.strictObject({
  rateAmount: z.string().regex(/^(?:[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  distanceKm: z.number().int().positive().max(25000).nullable().optional(),
});
export type ApproveOccurrenceFreightInput = z.infer<typeof approveOccurrenceFreightInputSchema>;
