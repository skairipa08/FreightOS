import { z } from 'zod';

export const operationalExceptionKindSchema = z.enum([
  'MISSING_DOCUMENT',
  'OVERDUE_TASK',
  'DISPATCH_REMINDER',
  'TOLL_OR_FUEL_DATA_GAP',
  'DELAYED_LOADING',
  'WAITING_COST_EXPOSURE',
  'OVERLAPPING_ASSIGNMENT',
  'DOCUMENT_EXPIRY',
  'MAINTENANCE_CONFLICT',
  'OVERDUE_RECEIVABLE',
  'UNPROFITABLE_LOAD',
  'STALE_ROUTE_ESTIMATE',
]);
export type OperationalExceptionKind = z.infer<typeof operationalExceptionKindSchema>;

export const exceptionResolutionTargetSchema = z.strictObject({
  view: z.enum([
    'overview',
    'trips',
    'planning',
    'fleet',
    'drivers',
    'documents',
    'finance',
    'routes',
    'freight',
    'marketJobs',
  ]),
  params: z.record(z.string().max(40), z.string().max(160)),
});
export type ExceptionResolutionTarget = z.infer<typeof exceptionResolutionTargetSchema>;

export const operationalExceptionItemSchema = z.strictObject({
  organizationId: z.string().min(1),
  kind: operationalExceptionKindSchema,
  entityId: z.string().min(1).max(120),
  displayRef: z.string().min(1).max(120).optional(),
  exceptionKey: z.string().min(1).max(240).optional(),
  eventVersion: z.string().min(1).max(120).optional(),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  priorityScore: z.number().int().min(0).max(100).optional(),
  titleTr: z.string().min(1).max(200),
  explanationTr: z.string().min(1).max(400).optional(),
  evidenceCodes: z.array(z.string().max(80)).optional(),
  actionLabelTr: z.string().min(1).max(120),
  resolutionTarget: exceptionResolutionTargetSchema.optional(),
  redactedByRole: z.boolean().optional(),
  amountSummary: z.object({ amount: z.string(), currency: z.string() }).nullable().optional(),
  detectedAtIso: z.iso.datetime(),
  dueAtIso: z.iso.datetime().nullable().optional(),
  requiresHumanConfirmation: z.literal(true),
});
export type OperationalExceptionItem = z.infer<typeof operationalExceptionItemSchema>;

export const bulkAcknowledgeExceptionsInputSchema = z.strictObject({
  exceptionKeys: z.array(z.string().min(1).max(240)).min(1).max(50),
  idempotencyKey: z.string().trim().min(8).max(160),
  note: z.string().trim().max(240).optional(),
});
export type BulkAcknowledgeExceptionsInput = z.infer<typeof bulkAcknowledgeExceptionsInputSchema>;

export const bulkAcknowledgeExceptionsResponseSchema = z.object({
  acknowledgedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  results: z.array(z.object({
    exceptionKey: z.string(),
    status: z.enum(['ACKNOWLEDGED', 'ALREADY_ACKNOWLEDGED', 'NOT_FOUND_OR_OUTDATED']),
  })),
});
export type BulkAcknowledgeExceptionsResponse = z.infer<typeof bulkAcknowledgeExceptionsResponseSchema>;

export const opsAutomationSummarySchema = z.object({
  organizationId: z.string(),
  totalActiveCount: z.number().int().nonnegative(),
  deduplicatedCount: z.number().int().nonnegative(),
  byKind: z.record(operationalExceptionKindSchema, z.number().int().nonnegative()),
  items: z.array(operationalExceptionItemSchema),
});
export type OpsAutomationSummary = z.infer<typeof opsAutomationSummarySchema>;

export const ALLOWED_REMOTE_OLLAMA_MODELS = ['qwen3:14b', 'gpt-oss:20b'] as const;
export const remoteOllamaModelSchema = z.enum(ALLOWED_REMOTE_OLLAMA_MODELS);
export type RemoteOllamaModel = z.infer<typeof remoteOllamaModelSchema>;

export const assistantInferenceModeSchema = z.enum([
  'OLLAMA_REMOTE',
  'OLLAMA_LOCAL',
  'RULE_BASED_LOCAL',
]);
export type AssistantInferenceMode = z.infer<typeof assistantInferenceModeSchema>;

export const assistantOutcomeKindSchema = z.enum([
  'REMOTE_MODEL_ANSWER',
  'LOCAL_MODEL_ANSWER',
  'SAFETY_REFUSAL',
  'UNSUPPORTED_ACTION_REFUSAL',
  'FALLBACK_RULE_BASED',
  'RULE_BASED_DIRECT',
]);
export type AssistantOutcomeKind = z.infer<typeof assistantOutcomeKindSchema>;

export const assistantConversationTurnSchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(600),
});
export type AssistantConversationTurn = z.infer<typeof assistantConversationTurnSchema>;

export const assistantRetrievedSourceSchema = z.object({
  id: z.string().min(1),
  topic: z.string().min(1),
  sourcePath: z.string().min(1),
  score: z.number().nonnegative(),
});
export type AssistantRetrievedSource = z.infer<typeof assistantRetrievedSourceSchema>;

export const supportAssistantQuerySchema = z.strictObject({
  question: z.string().trim().min(2).max(500),
  history: z.array(assistantConversationTurnSchema).max(6).optional(),
  preferredMode: z.enum(['AUTO', 'RULE_BASED_LOCAL']).optional(),
  syntheticFixtureId: z.string().trim().min(2).max(80).optional(),
});
export type SupportAssistantQuery = z.infer<typeof supportAssistantQuerySchema>;

export const supportAssistantResponseSchema = z.object({
  answerTr: z.string(),
  matchedTopic: z.string().nullable(),
  inferenceMode: assistantInferenceModeSchema,
  outcomeKind: assistantOutcomeKindSchema.optional(),
  modelName: z.string().nullable().optional(),
  modelNoteTr: z.string(),
  requiresHumanConfirmation: z.literal(true),
  autonomousActionExecuted: z.literal(false),
  tenantScoped: z.literal(true),
  citations: z.array(z.string()),
  fallbackReason: z.string().nullable().optional(),
  guardrailFlags: z.array(z.string()).optional(),
  toolsUsed: z.array(z.string()).optional(),
  deniedTools: z.array(z.string()).optional(),
  retrievedSources: z.array(assistantRetrievedSourceSchema).optional(),
  syntheticDataOnly: z.boolean().optional(),
  latencyMs: z.number().int().nonnegative().optional(),
});
export type SupportAssistantResponse = z.infer<typeof supportAssistantResponseSchema>;

export const supportAssistantStatusSchema = z.object({
  remoteEnabled: z.boolean(),
  remoteConfigured: z.boolean(),
  remoteSyntheticOnly: z.literal(true),
  remoteAllowedModels: z.array(remoteOllamaModelSchema),
  remoteConfiguredModel: remoteOllamaModelSchema.nullable(),
  localConfiguredModel: z.string().nullable(),
  fallbackMode: z.literal('RULE_BASED_LOCAL'),
  productionGateOpen: z.literal(false),
  syntheticDataOnly: z.literal(true),
  autonomousActionsEnabled: z.literal(false),
  maxConcurrency: z.number().int().positive(),
  timeoutMs: z.number().int().positive(),
});
export type SupportAssistantStatus = z.infer<typeof supportAssistantStatusSchema>;
