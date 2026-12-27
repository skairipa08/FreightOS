'use client';

import { apiFetch } from '@/lib/api-fetch';
import {
  allowedDocumentMimeTypeSchema,
  cmrDocumentViewSchema,
  createCmrFromTripInputSchema,
  createCmrInputSchema,
  createCustomerTrackingLinkInputSchema,
  createDocumentInputSchema,
  createDocumentInvoiceInputSchema,
  createDocumentShareInputSchema,
  createDocumentVersionInputSchema,
  createEpodInputSchema,
  createRequirementRuleInputSchema,
  createWaitDisputeInputSchema,
  customerTrackingCreateResponseSchema,
  customerTrackingLinkViewSchema,
  customerTrackingPublicViewSchema,
  documentCreateResponseSchema,
  documentDownloadTokenResponseSchema,
  documentExtractionJobViewSchema,
  documentInvoicePaymentViewSchema,
  documentInvoiceViewSchema,
  documentLinkViewSchema,
  documentRequirementRuleViewSchema,
  documentRetentionPolicyViewSchema,
  documentShareViewSchema,
  documentUploadResponseSchema,
  documentVersionViewSchema,
  documentViewSchema,
  epodRecordViewSchema,
  errorSchema,
  estimatedVsActualComparisonSchema,
  requirementsEvaluationResultSchema,
  waitDisputeCaseViewSchema,
  type AddWaitDisputeEventInput,
  type AllowedDocumentMimeType,
  type AmendCmrInput,
  type AnonymizeDocumentInput,
  type ApproveExtractionInput,
  type CancelCmrInput,
  type CreateCmrFromTripInput,
  type CreateCmrInput,
  type CreateCustomerTrackingLinkInput,
  type CreateDocumentInput,
  type CreateDocumentInvoiceInput,
  type CreateDocumentShareInput,
  type CreateDocumentVersionInput,
  type CreateEpodInput,
  type CreateRequirementRuleInput,
  type CreateWaitDisputeInput,
  type DocumentLinkInput,
  type DocumentRetentionPolicyInput,
  type DocumentVerificationInput,
  type EvaluateRequirementsInput,
  type IssueCmrInput,
  type QuarantineReleaseInput,
  type ReconcileInvoiceInput,
  type RecordInvoicePaymentInput,
  type ReverseInvoicePaymentInput,
  type SignCmrInput,
  type StartExtractionInput,
  type UpdateWaitDisputeStatusInput,
  type VerifyEpodInput,
  type VoidInvoiceInput,
} from '@freightos/contracts';
import {
  MAX_DOCUMENT_UPLOAD_BYTES,
  validateFileMagicBytes,
} from '@freightos/documents';
import { z } from 'zod';
import { ApiError } from './api-client';
import type { WorkspaceRequest } from './workspace-request';

export const documentPageSchema = z.object({
  items: z.array(documentViewSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
});

export type DocumentPage = z.infer<typeof documentPageSchema>;

export function useDocumentsApi(request: WorkspaceRequest) {
  return {
    listDocuments: (
      organizationId: string,
      filters: Record<string, string | number | undefined>,
      signal?: AbortSignal,
    ) => {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) {
        if (v !== undefined && v !== '') qs.set(k, String(v));
      }
      const suffix = qs.toString();
      return request(`/documents${suffix ? '?' + suffix : ''}`, documentPageSchema, {
        organizationId,
        signal,
      });
    },

    getDocument: (organizationId: string, id: string, signal?: AbortSignal) =>
      request(`/documents/${id}`, documentViewSchema, { organizationId, signal }),

    createDocument: (organizationId: string, body: CreateDocumentInput) =>
      request('/documents', documentCreateResponseSchema, {
        method: 'POST',
        organizationId,
        body: createDocumentInputSchema.parse(body),
      }),

    createVersion: (organizationId: string, id: string, body: CreateDocumentVersionInput) =>
      request(`/documents/${id}/versions`, documentCreateResponseSchema, {
        method: 'POST',
        organizationId,
        body: createDocumentVersionInputSchema.parse(body),
      }),

    verifyDocument: (organizationId: string, id: string, body: DocumentVerificationInput) =>
      request(`/documents/${id}/verify`, documentViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    releaseQuarantine: (
      organizationId: string,
      id: string,
      versionId: string,
      body: QuarantineReleaseInput,
    ) =>
      request(`/documents/${id}/versions/${versionId}/quarantine-release`, documentVersionViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    addLink: (organizationId: string, id: string, body: DocumentLinkInput) =>
      request(`/documents/${id}/links`, documentLinkViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    createShare: (organizationId: string, id: string, body: CreateDocumentShareInput) =>
      request(`/documents/${id}/shares`, documentShareViewSchema, {
        method: 'POST',
        organizationId,
        body: createDocumentShareInputSchema.parse(body),
      }),

    revokeShare: (organizationId: string, id: string, shareId: string) =>
      request(`/documents/${id}/shares/${shareId}/revoke`, documentShareViewSchema, {
        method: 'POST',
        organizationId,
        body: {},
      }),

    issueDownloadToken: (organizationId: string, id: string, versionId?: string) =>
      request(`/documents/${id}/download-token`, documentDownloadTokenResponseSchema, {
        method: 'POST',
        organizationId,
        body: versionId ? { versionId } : {},
      }),

    anonymizeDocument: (organizationId: string, id: string, body: AnonymizeDocumentInput) =>
      request(`/documents/${id}/anonymize`, documentViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    listRetentionPolicies: (organizationId: string, signal?: AbortSignal) =>
      request('/documents/retention-policies', z.array(documentRetentionPolicyViewSchema), {
        organizationId,
        signal,
      }),

    upsertRetentionPolicy: (organizationId: string, body: DocumentRetentionPolicyInput) =>
      request('/documents/retention-policies', documentRetentionPolicyViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    startExtraction: (organizationId: string, id: string, body: StartExtractionInput) =>
      request(`/documents/${id}/extract`, documentExtractionJobViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    getExtractions: (organizationId: string, id: string, signal?: AbortSignal) =>
      request(`/documents/${id}/extractions`, z.array(documentExtractionJobViewSchema), {
        organizationId,
        signal,
      }),

    approveExtraction: (organizationId: string, jobId: string, body: ApproveExtractionInput) =>
      request(`/documents/extractions/${jobId}/approve`, documentExtractionJobViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    // CMR / e-CMR
    listCmrs: (organizationId: string, tripId?: string, signal?: AbortSignal) =>
      request(`/cmr${tripId ? `?tripId=${encodeURIComponent(tripId)}` : ''}`, z.array(cmrDocumentViewSchema), {
        organizationId,
        signal,
      }),

    getCmr: (organizationId: string, id: string, signal?: AbortSignal) =>
      request(`/cmr/${id}`, cmrDocumentViewSchema, { organizationId, signal }),

    createCmr: (organizationId: string, body: CreateCmrInput) =>
      request('/cmr', cmrDocumentViewSchema, {
        method: 'POST',
        organizationId,
        body: createCmrInputSchema.parse(body),
      }),

    createCmrFromTrip: (organizationId: string, tripId: string, body: CreateCmrFromTripInput) =>
      request(`/cmr/from-trip/${tripId}`, cmrDocumentViewSchema, {
        method: 'POST',
        organizationId,
        body: createCmrFromTripInputSchema.parse(body),
      }),

    issueCmr: (organizationId: string, id: string, body: IssueCmrInput) =>
      request(`/cmr/${id}/issue`, cmrDocumentViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    amendCmr: (organizationId: string, id: string, body: AmendCmrInput) =>
      request(`/cmr/${id}/amend`, cmrDocumentViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    cancelCmr: (organizationId: string, id: string, body: CancelCmrInput) =>
      request(`/cmr/${id}/cancel`, cmrDocumentViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    signCmr: (organizationId: string, id: string, body: SignCmrInput) =>
      request(`/cmr/${id}/sign`, cmrDocumentViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    // ePOD
    listTripEpods: (organizationId: string, tripId: string, signal?: AbortSignal) =>
      request(`/trips/${tripId}/epod`, z.array(epodRecordViewSchema), { organizationId, signal }),

    recordEpod: (organizationId: string, tripId: string, body: CreateEpodInput) =>
      request(`/trips/${tripId}/epod`, epodRecordViewSchema, {
        method: 'POST',
        organizationId,
        body: createEpodInputSchema.parse(body),
      }),

    verifyEpod: (organizationId: string, tripId: string, epodId: string, body: VerifyEpodInput) =>
      request(`/trips/${tripId}/epod/${epodId}/verify`, epodRecordViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    // Document requirements
    listRequirementRules: (organizationId: string, signal?: AbortSignal) =>
      request('/document-requirements/rules', z.array(documentRequirementRuleViewSchema), {
        organizationId,
        signal,
      }),

    createRequirementRule: (organizationId: string, body: CreateRequirementRuleInput) =>
      request('/document-requirements/rules', documentRequirementRuleViewSchema, {
        method: 'POST',
        organizationId,
        body: createRequirementRuleInputSchema.parse(body),
      }),

    evaluateRequirements: (organizationId: string, body: EvaluateRequirementsInput) =>
      request('/document-requirements/evaluate', requirementsEvaluationResultSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    // Finance Invoices & CPIE Reconciliation
    listInvoices: (organizationId: string, signal?: AbortSignal) =>
      request('/finance/invoices', z.array(documentInvoiceViewSchema), { organizationId, signal }),

    createAndReconcileInvoice: (organizationId: string, body: CreateDocumentInvoiceInput) =>
      request('/finance/invoices/reconcile', documentInvoiceViewSchema, {
        method: 'POST',
        organizationId,
        body: createDocumentInvoiceInputSchema.parse(body),
      }),

    reconcileInvoice: (organizationId: string, id: string, body: ReconcileInvoiceInput) =>
      request(`/finance/invoices/${id}/reconcile`, documentInvoiceViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    listInvoicePayments: (organizationId: string, id: string, signal?: AbortSignal) =>
      request(`/finance/invoices/${id}/payments`, z.array(documentInvoicePaymentViewSchema), {
        organizationId,
        signal,
      }),

    recordInvoicePayment: (organizationId: string, id: string, body: RecordInvoicePaymentInput) =>
      request(`/finance/invoices/${id}/payments`, documentInvoiceViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    reverseInvoicePayment: (organizationId: string, id: string, paymentId: string, body: ReverseInvoicePaymentInput) =>
      request(`/finance/invoices/${id}/payments/${paymentId}/reversal`, documentInvoiceViewSchema, {
        method: 'PATCH',
        organizationId,
        body,
      }),

    voidInvoice: (organizationId: string, id: string, body: VoidInvoiceInput) =>
      request(`/finance/invoices/${id}/void`, documentInvoiceViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    getTripComparison: (organizationId: string, tripId: string, signal?: AbortSignal) =>
      request(`/finance/invoices/trips/${tripId}/comparison`, estimatedVsActualComparisonSchema, {
        organizationId,
        signal,
      }),

    // Wait-Time Disputes
    listWaitDisputes: (organizationId: string, tripId?: string, signal?: AbortSignal) =>
      request(`/wait-disputes${tripId ? `?tripId=${encodeURIComponent(tripId)}` : ''}`, z.array(waitDisputeCaseViewSchema), {
        organizationId,
        signal,
      }),

    getWaitDispute: (organizationId: string, id: string, signal?: AbortSignal) =>
      request(`/wait-disputes/${id}`, waitDisputeCaseViewSchema, { organizationId, signal }),

    createWaitDispute: (organizationId: string, body: CreateWaitDisputeInput) =>
      request('/wait-disputes', waitDisputeCaseViewSchema, {
        method: 'POST',
        organizationId,
        body: createWaitDisputeInputSchema.parse(body),
      }),

    addWaitDisputeEvent: (organizationId: string, id: string, body: AddWaitDisputeEventInput) =>
      request(`/wait-disputes/${id}/events`, waitDisputeCaseViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    updateWaitDisputeStatus: (organizationId: string, id: string, body: UpdateWaitDisputeStatusInput) =>
      request(`/wait-disputes/${id}/status`, waitDisputeCaseViewSchema, {
        method: 'PATCH',
        organizationId,
        body,
      }),

    postWaitDisputeFee: (
      organizationId: string,
      id: string,
      body: { direction?: 'RECEIVABLE' | 'PAYABLE'; transactionOn?: string } = {},
    ) =>
      request(`/wait-disputes/${id}/post-fee`, waitDisputeCaseViewSchema, {
        method: 'POST',
        organizationId,
        body,
      }),

    // Customer Tracking Links
    listTrackingLinks: (organizationId: string, tripId?: string, signal?: AbortSignal) =>
      request(`/tracking-links${tripId ? `?tripId=${encodeURIComponent(tripId)}` : ''}`, z.array(customerTrackingLinkViewSchema), {
        organizationId,
        signal,
      }),

    createTrackingLink: (organizationId: string, body: CreateCustomerTrackingLinkInput) =>
      request('/tracking', customerTrackingCreateResponseSchema, {
        method: 'POST',
        organizationId,
        body: createCustomerTrackingLinkInputSchema.parse(body),
      }),

    revokeTrackingLink: (organizationId: string, id: string) =>
      request(`/tracking/${id}/revoke`, customerTrackingLinkViewSchema, {
        method: 'POST',
        organizationId,
        body: {},
      }),
  };
}

export function preflightUploadFile(
  bytes: Uint8Array,
  declaredMimeType: string,
): { ok: true; mimeType: AllowedDocumentMimeType } | { ok: false; code: 'SIZE' | 'MAGIC' } {
  const mimeParsed = allowedDocumentMimeTypeSchema.safeParse(declaredMimeType);
  if (!mimeParsed.success) {
    return { ok: false, code: 'MAGIC' };
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOCUMENT_UPLOAD_BYTES) {
    return { ok: false, code: 'SIZE' };
  }
  const magic = validateFileMagicBytes(bytes, mimeParsed.data);
  if (!magic.valid) {
    return { ok: false, code: 'MAGIC' };
  }
  return { ok: true, mimeType: mimeParsed.data };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function uploadDocumentBytes(params: {
  demo?: boolean;
  organizationId: string;
  uploadPath: string;
  bytes: Uint8Array;
  mimeType: AllowedDocumentMimeType;
  request: WorkspaceRequest;
}) {
  const { demo, organizationId, uploadPath, bytes, mimeType, request } = params;
  if (demo) {
    const cleanPath = uploadPath.startsWith('/api/v1') ? uploadPath.slice('/api/v1'.length) : uploadPath;
    return request(cleanPath, documentUploadResponseSchema, {
      method: 'POST',
      organizationId,
      body: {
        base64: uint8ToBase64(bytes),
        mimeType,
        sizeBytes: bytes.byteLength,
      },
    });
  }

  const targetUrl = uploadPath.startsWith('/api/v1') ? uploadPath : `/api/v1${uploadPath}`;
  const arrayCopy = new Uint8Array(bytes.byteLength);
  arrayCopy.set(bytes);
  const response = await apiFetch(targetUrl, {
    method: 'POST',
    headers: {
      'Content-Type': mimeType,
      'X-Organization-Id': organizationId,
    },
    credentials: 'same-origin',
    cache: 'no-store',
    body: new Blob([arrayCopy], { type: mimeType }),
  });

  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsedErr = errorSchema.safeParse(data);
    throw new ApiError(
      response.status,
      parsedErr.success ? parsedErr.data.message : 'Upload failed',
      parsedErr.success ? parsedErr.data.fields : undefined,
      parsedErr.success ? parsedErr.data.code : undefined,
    );
  }
  const parsed = documentUploadResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(response.status, 'Invalid upload response');
  }
  return parsed.data;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadDocumentByToken(params: {
  demo?: boolean;
  downloadUrl: string;
  fileName: string;
  demoContent?: string;
}) {
  if (params.demo) {
    const text = params.demoContent ?? `FreightOS Demo Document\nFile: ${params.fileName}\nDownload URL: ${params.downloadUrl}`;
    triggerBlobDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), params.fileName);
    return;
  }

  const response = await apiFetch(params.downloadUrl, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => undefined);
    const parsedErr = errorSchema.safeParse(data);
    throw new ApiError(
      response.status,
      parsedErr.success ? parsedErr.data.message : 'Download blocked or unavailable',
      parsedErr.success ? parsedErr.data.fields : undefined,
      parsedErr.success ? parsedErr.data.code : undefined,
    );
  }
  const blob = await response.blob();
  triggerBlobDownload(blob, params.fileName);
}

export async function downloadCmrPdf(params: {
  demo?: boolean;
  organizationId: string;
  cmrId: string;
  cmrNumber: string;
  demoSummary?: string;
}) {
  const fileName = `${params.cmrNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;
  if (params.demo) {
    const body = [
      '%PDF-1.4',
      `% FreightOS Demo Synthetic CMR (${params.cmrNumber})`,
      params.demoSummary ?? 'Demo CMR preview (non-binding fictional fixture).',
    ].join('\n');
    triggerBlobDownload(new Blob([body], { type: 'application/pdf' }), fileName);
    return;
  }

  const response = await apiFetch(`/api/v1/cmr/${encodeURIComponent(params.cmrId)}/pdf`, {
    method: 'GET',
    headers: {
      'X-Organization-Id': params.organizationId,
    },
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => undefined);
    const parsedErr = errorSchema.safeParse(data);
    throw new ApiError(
      response.status,
      parsedErr.success ? parsedErr.data.message : 'CMR PDF export failed',
      parsedErr.success ? parsedErr.data.fields : undefined,
      parsedErr.success ? parsedErr.data.code : undefined,
    );
  }
  const blob = await response.blob();
  triggerBlobDownload(blob, fileName);
}

export async function fetchPublicTracking(token: string, signal?: AbortSignal) {
  const response = await apiFetch('/api/v1/tracking/view', {
    method: 'POST', credentials: 'omit', referrerPolicy: 'origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
    cache: 'no-store',
    signal,
  });
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsedErr = errorSchema.safeParse(data);
    throw new ApiError(
      response.status,
      parsedErr.success ? parsedErr.data.message : 'Tracking link unavailable',
      parsedErr.success ? parsedErr.data.fields : undefined,
      parsedErr.success ? parsedErr.data.code : undefined,
    );
  }
  const parsed = customerTrackingPublicViewSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(500, 'Invalid tracking payload');
  }
  return parsed.data;
}

export function inferAllowedMimeType(file: File): AllowedDocumentMimeType | null {
  if (file.type && allowedDocumentMimeTypeSchema.safeParse(file.type).success) {
    return file.type as AllowedDocumentMimeType;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.txt')) return 'text/plain';
  return null;
}

export function makeRequestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0').slice(-12);
}
