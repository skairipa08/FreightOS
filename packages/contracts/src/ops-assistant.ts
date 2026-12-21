import { z } from 'zod';

export const operationalExceptionKindSchema = z.enum([
  'MISSING_DOCUMENT',
  'OVERDUE_TASK',
  'DISPATCH_REMINDER',
  'TOLL_OR_FUEL_DATA_GAP',
]);
export type OperationalExceptionKind = z.infer<typeof operationalExceptionKindSchema>;

export const operationalExceptionItemSchema = z.strictObject({
  organizationId: z.string().min(1),
  kind: operationalExceptionKindSchema,
  entityId: z.string().min(1).max(120),
  displayRef: z.string().min(1).max(120).optional(),
  exceptionKey: z.string().min(1).max(240).optional(),
  eventVersion: z.string().min(1).max(120).optional(),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  titleTr: z.string().min(1).max(200),
  actionLabelTr: z.string().min(1).max(120),
  detectedAtIso: z.iso.datetime(),
  dueAtIso: z.iso.datetime().nullable().optional(),
  requiresHumanConfirmation: z.literal(true),
});
export type OperationalExceptionItem = z.infer<typeof operationalExceptionItemSchema>;

export const opsAutomationSummarySchema = z.object({
  organizationId: z.string(),
  totalActiveCount: z.number().int().nonnegative(),
  deduplicatedCount: z.number().int().nonnegative(),
  byKind: z.record(operationalExceptionKindSchema, z.number().int().nonnegative()),
  items: z.array(operationalExceptionItemSchema),
});
export type OpsAutomationSummary = z.infer<typeof opsAutomationSummarySchema>;

export const supportAssistantQuerySchema = z.strictObject({
  question: z.string().trim().min(2).max(500),
});
export type SupportAssistantQuery = z.infer<typeof supportAssistantQuerySchema>;

export const supportAssistantResponseSchema = z.object({
  answerTr: z.string(),
  matchedTopic: z.string().nullable(),
  inferenceMode: z.enum(['OLLAMA_LOCAL', 'RULE_BASED_LOCAL']),
  modelName: z.string().nullable().optional(),
  modelNoteTr: z.string(),
  requiresHumanConfirmation: z.literal(true),
  autonomousActionExecuted: z.literal(false),
  tenantScoped: z.literal(true),
  citations: z.array(z.string()),
});
export type SupportAssistantResponse = z.infer<typeof supportAssistantResponseSchema>;
