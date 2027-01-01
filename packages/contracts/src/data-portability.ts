import { z } from 'zod';
import { idSchema } from './index';

export const importDatasetKindSchema = z.enum([
  'VEHICLES',
  'DRIVERS',
  'TRIPS',
  'FREIGHT',
  'CUSTOMERS',
  'FINANCE',
]);

export const importJobStatusSchema = z.enum(['PREVIEWED', 'COMMITTED', 'FAILED']);
export const exportJobStatusSchema = z.enum(['QUEUED', 'PROCESSING', 'READY', 'FAILED', 'EXPIRED']);

export const importRowPreviewStatusSchema = z.enum(['VALID', 'DUPLICATE', 'ERROR']);
export type ImportRowPreviewStatus = z.infer<typeof importRowPreviewStatusSchema>;

export const commitImportInputSchema = z.strictObject({
  expectedFileHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  confirmCommit: z.literal(true).optional(),
});
export type CommitImportInput = z.infer<typeof commitImportInputSchema>;

export const importRowErrorSchema = z.object({
  row: z.number().int().positive(),
  column: z.string().nullable(),
  code: z.string(),
  message: z.string(),
});

export const importPreviewRequestSchema = z.strictObject({
  dataset: importDatasetKindSchema,
  fileName: z.string().trim().min(1).max(160),
  base64Content: z.string().min(4).max(8_000_000),
  idempotencyKey: z.string().trim().min(8).max(160),
  mapping: z.record(z.string().max(80), z.string().max(80)).optional(),
});

export const dataImportJobViewSchema = z.object({
  id: idSchema,
  dataset: importDatasetKindSchema,
  status: importJobStatusSchema,
  fileName: z.string(),
  fileHash: z.string(),
  totalRows: z.number().int().nonnegative(),
  validRows: z.number().int().nonnegative(),
  duplicateRows: z.number().int().nonnegative(),
  errorRows: z.number().int().nonnegative(),
  committedRows: z.number().int().nonnegative(),
  errors: z.array(importRowErrorSchema),
  sampleRows: z.array(z.record(z.string(), z.unknown())),
  mapping: z.record(z.string(), z.string()),
  previewDetails: z.array(z.object({
    row: z.number().int().positive(),
    status: importRowPreviewStatusSchema,
    reason: z.string().nullable().optional(),
  })).optional(),
  committedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const createDataExportJobSchema = z.strictObject({
  trustRequestId: idSchema.optional(),
  includeDocuments: z.boolean().default(true),
  ttlHours: z.number().int().min(1).max(168).default(24),
});

export const dataExportManifestSchema = z.object({
  version: z.literal('1.0'),
  organizationId: idSchema,
  exportedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  files: z.array(z.object({
    path: z.string(),
    sha256: z.string(),
    sizeBytes: z.number().int().nonnegative(),
    rowCount: z.number().int().nonnegative().optional(),
  })),
  excludedDocuments: z.array(z.object({
    documentId: idSchema,
    reason: z.string(),
  })),
  notices: z.array(z.string()),
});

export const dataExportJobViewSchema = z.object({
  id: idSchema,
  organizationId: idSchema,
  trustRequestId: idSchema.nullable(),
  status: exportJobStatusSchema,
  fileName: z.string().nullable(),
  sizeBytes: z.number().int().nullable(),
  contentHash: z.string().nullable(),
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
  errorDetail: z.string().nullable(),
  expiresAt: z.iso.datetime(),
  readyAt: z.iso.datetime().nullable(),
  downloadedAt: z.iso.datetime().nullable(),
  downloadCount: z.number().int(),
  manifest: dataExportManifestSchema.nullable(),
  createdAt: z.iso.datetime(),
});

export const customerRecordViewSchema = z.object({
  id: idSchema,
  name: z.string(),
  taxNumber: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  contactName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  notes: z.string().nullable(),
  externalCode: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export type ImportDatasetKind = z.infer<typeof importDatasetKindSchema>;
export type ImportJobStatus = z.infer<typeof importJobStatusSchema>;
export type ExportJobStatus = z.infer<typeof exportJobStatusSchema>;
export type ImportRowError = z.infer<typeof importRowErrorSchema>;
export type DataImportJobView = z.infer<typeof dataImportJobViewSchema>;
export type DataExportManifest = z.infer<typeof dataExportManifestSchema>;
export type DataExportJobView = z.infer<typeof dataExportJobViewSchema>;
export type CustomerRecordView = z.infer<typeof customerRecordViewSchema>;
