import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type {
  ApproveExtractionInput,
  CreateDocumentInvoiceInput,
  DocumentExtractionFieldView,
  DocumentExtractionJobView,
  DocumentInvoicePaymentRefundView,
  DocumentInvoiceView,
  EstimatedVsActualComparison,
  InvoiceAllocationInput,
  InvoiceTripAllocationView,
  RecordInvoicePaymentInput,
  RecordInvoicePaymentRefundInput,
  ReconcileInvoiceInput,
  ResolveLegacyPaymentInput,
  StartExtractionInput,
  VoidInvoiceInput,
} from '@freightos/contracts';
import {
  buildBoundedInvoiceExternalRef,
  computeInvoicePaymentStatus,
  normalizeInvoicePartyOrNumber,
  resolveFinanceEntryKindForInvoice,
  validateInvoiceAllocations,
  validateInvoiceTotals,
  sha256Hex, validateFileMagicBytes,
} from '@freightos/documents';
import {
  Prisma,
  type DocumentExtractionField,
  type DocumentExtractionJob,
  type DocumentInvoice,
  type DocumentInvoicePaymentRefund,
  type InvoiceTripAllocation,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import { permits } from './authorization';
import { CONFIG, type Config } from './config';
import { decimal } from './cpie';
import { isViewerRestrictedDocument } from './documents';
import { DocumentExtractionProvider } from './extraction-provider';
import {
  computeCorrectedInvoiceBalance,
  reverseValueLedgerEventsForInvoice,
  validateCorrectionAllocations,
} from './finance-evidence-rules';
import { FinanceFxResolver } from './finance-fx';
import { postLedgerEntryInTx, reverseLedgerEntryInTx } from './finance-ledger';
import type { ApiRequest } from './http';
import { operationConflict, OperationsStore } from './operations-store';
import { LocalPrivateStorageProvider } from './storage-provider';

function serializeExtractionField(row: DocumentExtractionField): DocumentExtractionFieldView {
  return {
    id: row.id,
    jobId: row.jobId,
    fieldKey: row.fieldKey,
    rawText: row.rawText,
    normalizedValue: row.normalizedValue,
    pageNumber: row.pageNumber,
    sourceRegion: row.sourceRegion,
    extractionMethod: row.extractionMethod,
    engineConfidence: row.engineConfidence,
    approvalStatus: row.approvalStatus as DocumentExtractionFieldView['approvalStatus'],
    correctedValue: row.correctedValue,
    reviewedById: row.reviewedById,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}

function serializeExtractionJob(
  row: DocumentExtractionJob & { fields?: DocumentExtractionField[] },
): DocumentExtractionJobView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    documentId: row.documentId,
    versionId: row.versionId,
    contentHash: row.contentHash,
    providerId: row.providerId,
    modelVersion: row.modelVersion,
    status: row.status,
    detectedCategory: row.detectedCategory,
    rawText: row.rawText,
    pageCount: row.pageCount,
    errorCode: row.errorCode,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.fields ? { fields: row.fields.map(serializeExtractionField) } : {}),
  };
}

function serializeAllocation(row: InvoiceTripAllocation): InvoiceTripAllocationView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    invoiceId: row.invoiceId,
    tripId: row.tripId,
    financeEntryId: row.financeEntryId,
    postedToLedger: row.postedToLedger,
    category: row.category,
    allocatedNetAmount: row.allocatedNetAmount.toFixed(2),
    allocatedTaxAmount: row.allocatedTaxAmount.toFixed(2),
    allocatedGrossAmount: row.allocatedGrossAmount.toFixed(2),
    currency: row.currency as InvoiceTripAllocationView['currency'],
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeRefund(row: DocumentInvoicePaymentRefund): DocumentInvoicePaymentRefundView {
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    paymentId: row.paymentId,
    amount: row.amount.toFixed(2),
    currency: row.currency as DocumentInvoicePaymentRefundView['currency'],
    refundedOn: row.refundedOn.toISOString().slice(0, 10),
    reason: row.reason,
    proofDocumentId: row.proofDocumentId,
    recordedById: row.recordedById,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeInvoice(
  row: DocumentInvoice & { allocations?: InvoiceTripAllocation[] },
  balance?: { creditedGross: ReturnType<typeof decimal>; effectiveGross: ReturnType<typeof decimal>; outstanding: ReturnType<typeof decimal> },
  legacyUndatedPaid?: ReturnType<typeof decimal>,
): DocumentInvoiceView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    documentId: row.documentId,
    status: row.status,
    direction: row.direction,
    issuerName: row.issuerName,
    issuerNormalized: row.issuerNormalized,
    invoiceNumber: row.invoiceNumber,
    invoiceNumberNormalized: row.invoiceNumberNormalized,
    invoiceDate: row.invoiceDate.toISOString().slice(0, 10),
    dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
    currency: row.currency as DocumentInvoiceView['currency'],
    taxBasis: row.taxBasis as DocumentInvoiceView['taxBasis'],
    netAmount: row.netAmount.toFixed(2),
    taxAmount: row.taxAmount.toFixed(2),
    grossAmount: row.grossAmount.toFixed(2),
    fxRateDate: row.fxRateDate ? row.fxRateDate.toISOString().slice(0, 10) : null,
    fxRate: row.fxRate ? row.fxRate.toString() : null,
    paymentStatus: row.paymentStatus,
    paidAmount: row.paidAmount.toFixed(2),
    ...(legacyUndatedPaid !== undefined ? { legacyUndatedPaidAmount: legacyUndatedPaid.toFixed(2) } : {}),
    creditedAmount: balance ? balance.creditedGross.toFixed(2) : undefined,
    netPayableGrossAmount: balance ? balance.effectiveGross.toFixed(2) : undefined,
    outstandingAmount: balance ? balance.outstanding.toFixed(2) : undefined,
    originalInvoiceId: row.originalInvoiceId,
    isCreditNote: row.isCreditNote,
    bookingId: row.bookingId,
    carrierOrgId: row.carrierOrgId,
    paymentProofDocumentId: row.paymentProofDocumentId,
    contentHash: row.contentHash,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.allocations ? { allocations: row.allocations.map(serializeAllocation) } : {}),
  };
}

@Injectable()
export class DocumentReconciliationService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    private readonly storage: LocalPrivateStorageProvider,
    private readonly extractionProvider: DocumentExtractionProvider,
    @Optional() @Inject(CONFIG) private readonly config?: Config,
  ) {}

  async startExtraction(request: ApiRequest, documentId: string, input: StartExtractionInput) {
    const scope = request.scope!;
    const doc = await this.store.db.document.findUnique({
      where: { organizationId_id: { organizationId: scope.organizationId, id: documentId } },
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
        links: true,
      },
    });
    if (!doc) {
      await this.audit.denied(request, documentId);
      throw new NotFoundException();
    }
    if (doc.status === 'PENDING_UPLOAD' || doc.status === 'CANCELLED' || doc.status === 'ANONYMIZED') {
      operationConflict('DOCUMENT_UNAVAILABLE_FOR_EXTRACTION', 'Bu belge üzerinde metin çıkarımı başlatılamaz.');
    }

    const version = input.versionId
      ? doc.versions.find(v => v.id === input.versionId)
      : doc.versions[0];
    if (!version || version.storageKey.startsWith('pending/') || version.storageKey.startsWith('PURGED_ANONYMIZED:')) {
      throw new NotFoundException();
    }
    const isProd = this.config?.nodeEnv === 'production' || process.env.NODE_ENV === 'production';
    if (
      version.scanStatus !== 'CLEAN' || version.quarantined
    ) {
      await this.audit.denied(request, documentId);
      throw new ForbiddenException({
        code: 'QUARANTINE_BLOCKED',
        message: isProd && version.scanStatus !== 'CLEAN'
          ? 'Üretim ortamında taraması CLEAN olmayan veya karantinadaki belge üzerinde OCR/metin ayrıştırma yapılamaz.'
          : 'Karantinadaki veya virüslü işaretlenen dosya üzerinde metin çıkarımı yapılamaz.',
      });
    }

    const bytes = await this.storage.get(version.storageKey);
    if (sha256Hex(bytes) !== version.contentHash || !validateFileMagicBytes(bytes, version.mimeType).valid) {
      await this.audit.denied(request, documentId);
      throw new ForbiddenException({ code: 'DOCUMENT_INTEGRITY_FAILED' });
    }
    const outcome = await this.extractionProvider.extract({
      bytes: new Uint8Array(bytes),
      mimeType: version.mimeType,
      categoryHint: doc.category,
      input,
    });

    return this.store.write(request, 'write', async (tx, organizationId) => {
      const cached = await tx.documentExtractionJob.findUnique({
        where: {
          organizationId_contentHash_providerId_modelVersion: {
            organizationId,
            contentHash: version.contentHash,
            providerId: outcome.providerId,
            modelVersion: outcome.modelVersion,
          },
        },
        include: { fields: { orderBy: { pageNumber: 'asc' } } },
      });
      if (cached) {
        return serializeExtractionJob(cached);
      }

      const job = await tx.documentExtractionJob.create({
        data: {
          id: randomUUID(),
          organizationId,
          documentId: doc.id,
          versionId: version.id,
          contentHash: version.contentHash,
          providerId: outcome.providerId,
          modelVersion: outcome.modelVersion,
          status: outcome.status,
          detectedCategory: outcome.detectedCategory,
          rawText: outcome.rawText,
          pageCount: outcome.pageCount,
          errorCode: outcome.errorCode,
          createdById: scope.userId,
          ...(outcome.fields.length > 0
            ? {
                fields: {
                  create: outcome.fields.map(f => ({
                    id: randomUUID(),
                    fieldKey: f.fieldKey,
                    rawText: f.rawText,
                    normalizedValue: f.normalizedValue,
                    pageNumber: f.pageNumber,
                    sourceRegion: f.sourceRegion,
                    extractionMethod: f.extractionMethod,
                    engineConfidence: f.engineConfidence,
                    approvalStatus: 'PENDING',
                  })),
                },
              }
            : {}),
        },
        include: { fields: { orderBy: { pageNumber: 'asc' } } },
      });

      await this.audit.record(request, 'EXTRACTION_COMPLETED', { resourceId: job.id }, tx);
      return serializeExtractionJob(job);
    });
  }

  async getExtractionsForDocument(request: ApiRequest, documentId: string) {
    const scope = request.scope!;
    const doc = await this.store.db.document.findUnique({
      where: { organizationId_id: { organizationId: scope.organizationId, id: documentId } },
      include: { links: true },
    });
    if (!doc) {
      await this.audit.denied(request, documentId);
      throw new NotFoundException();
    }
    if (scope.role === 'VIEWER' && isViewerRestrictedDocument(doc.category, doc.links)) {
      await this.audit.denied(request, documentId);
      throw new ForbiddenException();
    }

    const jobs = await this.store.db.documentExtractionJob.findMany({
      where: { organizationId: scope.organizationId, documentId: doc.id },
      orderBy: [{ createdAt: 'desc' }],
      include: { fields: { orderBy: { pageNumber: 'asc' } } },
    });
    return jobs.map(serializeExtractionJob);
  }

  async approveExtraction(request: ApiRequest, jobId: string, input: ApproveExtractionInput) {
    return this.store.write(request, 'write', async (tx, organizationId) => {
      const job = await tx.documentExtractionJob.findUnique({
        where: { organizationId_id: { organizationId, id: jobId } },
        include: { fields: true },
      });
      if (!job) throw new NotFoundException();

      const now = new Date();
      for (const item of input.fields) {
        const field = job.fields.find(f => f.id === item.fieldId);
        if (!field) throw new NotFoundException();
        await tx.documentExtractionField.update({
          where: { id: field.id },
          data: {
            approvalStatus: item.approvalStatus,
            correctedValue: item.approvalStatus === 'CORRECTED' ? (item.correctedValue ?? null) : null,
            reviewedById: request.scope!.userId,
            reviewedAt: now,
          },
        });
      }

      const refreshedFields = await tx.documentExtractionField.findMany({
        where: { jobId: job.id },
        orderBy: { pageNumber: 'asc' },
      });
      const allReviewed = refreshedFields.every(f => f.approvalStatus !== 'PENDING');
      const anyAccepted = refreshedFields.some(f => f.approvalStatus === 'APPROVED' || f.approvalStatus === 'CORRECTED');
      const nextStatus = allReviewed ? (anyAccepted ? 'APPROVED' : 'REJECTED') : 'NEEDS_REVIEW';

      const updated = await tx.documentExtractionJob.update({
        where: { id: job.id },
        data: { status: nextStatus },
        include: { fields: { orderBy: { pageNumber: 'asc' } } },
      });

      await this.audit.record(request, 'EXTRACTION_APPROVED', { resourceId: updated.id }, tx);
      // NEVER automatically creates DocumentInvoice or FinanceEntry here!
      return serializeExtractionJob(updated);
    });
  }

  async listInvoices(request: ApiRequest) {
    const scope = request.scope!;
    const [rows, activeCreditNotes, activePayments] = await Promise.all([
      this.store.db.documentInvoice.findMany({
        where: this.store.scoped(request),
        orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
        take: 200,
        include: { allocations: true },
      }),
      this.store.db.documentInvoice.findMany({
        where: { organizationId: scope.organizationId, status: 'ACTIVE', isCreditNote: true },
        select: { originalInvoiceId: true, status: true, direction: true, currency: true, grossAmount: true, isCreditNote: true },
      }),
      this.store.db.documentInvoicePayment.findMany({
        where: { organizationId: scope.organizationId, reversedAt: null },
        select: { invoiceId: true, amount: true, refunds: { select: { amount: true } } },
      }),
    ]);
    const netDatedByInvoice = new Map<string, ReturnType<typeof decimal>>();
    for (const p of activePayments) {
      const refunded = p.refunds.reduce((s, rf) => s.add(rf.amount.toString()), decimal(0));
      const net = decimal(p.amount.toString()).sub(refunded);
      netDatedByInvoice.set(p.invoiceId, (netDatedByInvoice.get(p.invoiceId) ?? decimal(0)).add(net));
    }
    return rows.map(row => {
      const netDated = netDatedByInvoice.get(row.id) ?? decimal(0);
      const storedPaid = decimal(row.paidAmount.toString());
      const legacyUndated = row.isCreditNote ? decimal(0) : storedPaid.gt(netDated) ? storedPaid.sub(netDated) : decimal(0);
      const bal = computeCorrectedInvoiceBalance(row, activeCreditNotes, netDated);
      return serializeInvoice(row, bal, legacyUndated);
    });
  }

  private assertInvoiceWritePermissions(
    request: ApiRequest,
    direction: 'PAYABLE' | 'RECEIVABLE',
    allocations: readonly InvoiceAllocationInput[],
  ) {
    const role = request.scope!.role;
    const needsRevenue =
      direction === 'RECEIVABLE'
      || allocations.some(a => a.category === 'FREIGHT' || a.category === 'EXTRA_REVENUE');
    const needsCost =
      direction === 'PAYABLE'
      || allocations.some(a => a.category !== 'FREIGHT' && a.category !== 'EXTRA_REVENUE');
    if ((needsRevenue && !permits(role, 'finance-revenue')) || (needsCost && !permits(role, 'finance-cost'))) {
      throw new ForbiddenException();
    }
  }

  private async persistAllocations(params: {
    tx: Prisma.TransactionClient;
    request: ApiRequest;
    organizationId: string;
    invoice: DocumentInvoice;
    allocations: readonly InvoiceAllocationInput[];
    requestKey: string;
  }) {
    const { tx, request, organizationId, invoice, allocations, requestKey } = params;
    const existingAllocs = await tx.invoiceTripAllocation.findMany({
      where: { invoiceId: invoice.id, organizationId },
    });

    const check = validateInvoiceAllocations({
      invoiceNet: invoice.netAmount.toFixed(4),
      invoiceTax: invoice.taxAmount.toFixed(4),
      invoiceGross: invoice.grossAmount.toFixed(4),
      existingAllocations: existingAllocs.map(a => ({
        tripId: a.tripId,
        category: a.category,
        allocatedNetAmount: a.allocatedNetAmount.toFixed(4),
        allocatedTaxAmount: a.allocatedTaxAmount.toFixed(4),
        allocatedGrossAmount: a.allocatedGrossAmount.toFixed(4),
      })),
      newAllocations: allocations,
    });
    if (!check.valid) {
      operationConflict(check.errors[0], 'Fatura sefer dağıtım tutarları geçersiz veya fatura toplamını aşıyor.');
    }

    const issuerNormalized = invoice.issuerNormalized;
    const invoiceNumberNormalized = invoice.invoiceNumberNormalized;
    const collectionStatus =
      invoice.paymentStatus === 'PAID'
        ? 'PAID'
        : invoice.paymentStatus === 'PARTIALLY_PAID'
          ? 'PARTIAL'
          : 'UNPAID';

    const created: InvoiceTripAllocation[] = [];
    for (let idx = 0; idx < allocations.length; idx += 1) {
      const alloc = allocations[idx];
      const trip = await tx.trip.findUnique({
        where: { organizationId_id: { organizationId, id: alloc.tripId } },
      });
      if (!trip) throw new NotFoundException();

      let financeEntryId: string | null = null;
      if (alloc.postToLedger) {
        const entryKind = resolveFinanceEntryKindForInvoice(invoice.direction, alloc.category);
        const netNum = decimal(alloc.allocatedNetAmount).toDecimalPlaces(2).toFixed(2);
        const taxNum = decimal(alloc.allocatedTaxAmount).toDecimalPlaces(2).toFixed(2);
        const externalRef = buildBoundedInvoiceExternalRef({
          invoiceId: invoice.id,
          issuerNormalized,
          invoiceNumberNormalized,
          currency: invoice.currency,
          tripId: alloc.tripId,
          category: alloc.category,
        });
        const txDate = alloc.transactionOn ?? invoice.invoiceDate.toISOString().slice(0, 10);
        const entry = await postLedgerEntryInTx({
          tx,
          audit: this.audit,
          request,
          organizationId,
          tripId: alloc.tripId,
          kind: entryKind,
          input: {
            id: randomUUID(),
            category: alloc.category,
            currency: invoice.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
            quantity: '1',
            unitPrice: netNum,
            unit: 'invoice',
            description: (alloc.description ?? `${invoice.issuerName} ${invoice.invoiceNumber}`).slice(0, 120),
            transactionOn: txDate,
            tax: taxNum,
            origin: 'INVOICE',
            taxBasis: invoice.taxBasis === 'GROSS' ? 'GROSS' : 'NET',
            ...(invoice.netAmount.eq(netNum) && invoice.taxAmount.eq(taxNum)
              ? {basis:'MEASURED' as const}
              : {basis:'ALLOCATED' as const, allocationRule: 'Fatura satırı / sefer payı'}),
            externalRef,
            source: {
              label: `INVOICE:${invoice.invoiceNumber}`.slice(0, 120),
              evidence: 'A',
            },
            classification: 'ECONOMIC',
            ...(entryKind === 'REVENUE' ? { collection: collectionStatus } : {}),
          },
        });
        financeEntryId = entry.id;
      }

      const row = await tx.invoiceTripAllocation.create({
        data: {
          id: randomUUID(),
          organizationId,
          invoiceId: invoice.id,
          tripId: alloc.tripId,
          requestKey: allocations.length === 1 && existingAllocs.length === 0 ? requestKey : null,
          financeEntryId,
          postedToLedger: alloc.postToLedger,
          category: alloc.category,
          allocatedNetAmount: decimal(alloc.allocatedNetAmount).toFixed(4),
          allocatedTaxAmount: decimal(alloc.allocatedTaxAmount).toFixed(4),
          allocatedGrossAmount: decimal(alloc.allocatedGrossAmount).toFixed(4),
          currency: invoice.currency,
          createdById: request.scope!.userId,
        },
      });
      created.push(row);
    }
    return created;
  }

  async createAndReconcileInvoice(request: ApiRequest, input: CreateDocumentInvoiceInput) {
    this.assertInvoiceWritePermissions(request, input.direction, input.allocations);

    const totalsCheck = validateInvoiceTotals({
      netAmount: input.netAmount,
      taxAmount: input.taxAmount,
      grossAmount: input.grossAmount,
    });
    if (!totalsCheck.valid) {
      operationConflict(totalsCheck.errors[0], 'Fatura net + vergi = brüt toplamı doğrulanamadı.');
    }

    const issuerNormalized = normalizeInvoicePartyOrNumber(input.issuerName);
    const invoiceNumberNormalized = normalizeInvoicePartyOrNumber(input.invoiceNumber);
    if (!issuerNormalized || !invoiceNumberNormalized) {
      operationConflict('INVALID_INVOICE_IDENTITY', 'Fatura düzenleyen ve fatura numarası geçerli olmalıdır.');
    }

    const primaryPermission = input.direction === 'RECEIVABLE' ? 'finance-revenue' : 'finance-cost';

    try {
      return await this.store.write(request, primaryPermission, async (tx, organizationId) => {
        const existingIdem = await tx.documentInvoice.findUnique({
          where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
          include: { allocations: true },
        });
        if (existingIdem) {
          return serializeInvoice(existingIdem);
        }

        const doc = await tx.document.findUnique({
          where: { organizationId_id: { organizationId, id: input.documentId } },
          include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
        });
        if (!doc) throw new NotFoundException();
        const latestVersion = doc.versions[0];
        if (!latestVersion || doc.status !== 'ACTIVE' || latestVersion.storageKey.startsWith('pending/')) {
          operationConflict('INVOICE_DOCUMENT_NOT_READY', 'Fatura belgesi yüklenmiş ve aktif olmalıdır.');
        }

        const activeDup = await tx.documentInvoice.findFirst({
          where: {
            organizationId,
            status: { notIn: ['VOIDED', 'CANCELLED'] },
            OR: [
              {
                issuerNormalized,
                invoiceNumberNormalized,
                currency: input.currency,
              },
              {
                contentHash: latestVersion.contentHash,
              },
            ],
          },
          select: { id: true },
        });
        if (activeDup) {
          operationConflict('DUPLICATE_INVOICE', 'Aynı fatura numarası veya belge özetiyle aktif bir fatura zaten kayıtlı.');
        }

        // Validate optional bookingId (strict tenant ownership — shipper or carrier party only).
        const validatedBookingId: string | null = input.bookingId ?? null;
        let validatedCarrierOrgId: string | null = input.carrierOrgId ?? null;
        if (validatedBookingId) {
          const booking = await tx.transportBooking.findFirst({
            where: {
              id: validatedBookingId,
              OR: [{ carrierId: organizationId }, { listing: { organizationId } }],
            },
            select: { id: true, carrierId: true },
          });
          if (!booking) throw new NotFoundException();
          if (validatedCarrierOrgId && validatedCarrierOrgId !== booking.carrierId) {
            operationConflict('INVOICE_CARRIER_MISMATCH', 'Fatura taşıyıcı kimliği rezervasyon taşıyıcısıyla eşleşmiyor.');
          }
          if (!validatedCarrierOrgId && input.direction === 'PAYABLE') {
            validatedCarrierOrgId = booking.carrierId;
          }
        }

        // Validate correction invoice relationships (CREDIT_NOTE or REPLACEMENT_INVOICE).
        let origInvoiceToRefresh: (DocumentInvoice & { allocations: InvoiceTripAllocation[] }) | null = null;
        let effectiveOriginalGrossAfterCn: ReturnType<typeof decimal> | null = null;
        const isCreditNote = Boolean(input.isCreditNote);
        const originalInvoiceId = input.originalInvoiceId ?? null;

        if (isCreditNote && !originalInvoiceId) {
          operationConflict('CREDIT_NOTE_REQUIRES_ORIGINAL', 'Alacak dekontu (isCreditNote) için orijinal fatura (originalInvoiceId) zorunludur.');
        }
        if (originalInvoiceId) {
          const lockedOrig = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "DocumentInvoice"
            WHERE "id" = ${originalInvoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
            FOR UPDATE
          `;
          if (lockedOrig.length === 0) throw new NotFoundException();
          const orig = await tx.documentInvoice.findUnique({
            where: { organizationId_id: { organizationId, id: originalInvoiceId } },
            include: { allocations: true },
          });
          if (!orig) throw new NotFoundException();

          // Reject correction cycles & credit notes masquerading as replacements.
          if (orig.isCreditNote || orig.originalInvoiceId !== null) {
            operationConflict('CORRECTION_CYCLE_NOT_ALLOWED', 'Düzeltme veya alacak dekontuna bağlı ikinci bir zincirleme düzeltme/dekont oluşturulamaz.');
          }
          if (orig.direction !== input.direction) {
            operationConflict('CORRECTION_DIRECTION_MISMATCH', 'Düzeltme/alacak dekontu yönü orijinal faturayla eşleşmelidir.');
          }
          if (orig.issuerNormalized !== issuerNormalized) {
            operationConflict('CORRECTION_COUNTERPARTY_MISMATCH', 'Düzeltme/alacak dekontu tedarikçisi orijinal faturayla eşleşmiyor.');
          }
          if (orig.currency !== input.currency || orig.taxBasis !== input.taxBasis) {
            operationConflict('CORRECTION_CURRENCY_MISMATCH', 'Düzeltme/alacak dekontu para birimi veya vergi bazı orijinal faturayla eşleşmiyor.');
          }
          if ((orig.bookingId ?? null) !== validatedBookingId) {
            operationConflict('CORRECTION_BOOKING_MISMATCH', 'Düzeltme/alacak dekontu rezervasyon kimliği orijinal faturayla eşleşmiyor.');
          }
          if ((orig.carrierOrgId ?? null) !== validatedCarrierOrgId) {
            operationConflict('CORRECTION_CARRIER_MISMATCH', 'Düzeltme/alacak dekontu taşıyıcı kimliği orijinal faturayla eşleşmiyor.');
          }

          if (isCreditNote) {
            if (orig.status !== 'ACTIVE') {
              operationConflict('CREDIT_NOTE_REQUIRES_ACTIVE_ORIGINAL', 'Alacak dekontu yalnızca ACTIVE durumundaki orijinal fatura için oluşturulabilir.');
            }
            if (decimal(input.grossAmount).lte(0)) {
              operationConflict('INVALID_CREDIT_NOTE_AMOUNT', 'Alacak dekontu tutarı sıfırdan büyük olmalıdır.');
            }
            if (input.allocations.some(a => a.postToLedger)) {
              operationConflict('CREDIT_NOTE_NO_LEDGER_COST', 'Alacak dekontu deftere yeni pozitif gider/gelir olarak yazılamaz; orijinal fatura borcunu düşürür.');
            }
            // Enforce cumulative credit note limit across all active credit notes.
            const existingCredits = await tx.documentInvoice.findMany({
              where: { organizationId, originalInvoiceId: orig.id, isCreditNote: true, status: 'ACTIVE' },
              select: { grossAmount: true },
            });
            const priorCredited = existingCredits.reduce((s, c) => s.add(c.grossAmount.toString()), decimal(0));
            const newCreditedTotal = priorCredited.add(input.grossAmount);
            const origGross = decimal(orig.grossAmount.toString());
            if (newCreditedTotal.gt(origGross)) {
              operationConflict('CREDIT_NOTE_EXCEEDS_ORIGINAL', 'Kümülatif alacak dekontu toplamı orijinal fatura brüt tutarını aşamaz.');
            }
            effectiveOriginalGrossAfterCn = origGross.sub(newCreditedTotal);
            if (effectiveOriginalGrossAfterCn.lt(decimal(orig.paidAmount.toString()))) {
              operationConflict('CREDIT_NOTE_BELOW_PAID_AMOUNT', 'Alacak dekontu sonrası net tutar ödenen nakit tutarın altına düşemez; önce gerçek iade/ters kayıt işlemi gerekir.');
            }
            // Validate symmetric allocation-mode consistency, matching trip/freight ownership,
            // allocation total reconciliation, and cumulative per-trip credit note limits!
            await validateCorrectionAllocations(
              tx,
              organizationId,
              orig,
              {
                isCreditNote: true,
                netAmount: input.netAmount,
                taxAmount: input.taxAmount,
                grossAmount: input.grossAmount,
              },
              input.allocations,
            );
            origInvoiceToRefresh = orig;
          } else {
            // REPLACEMENT_INVOICE rules (strict fail-closed accounting lifecycle!):
            if (orig.status !== 'VOIDED') {
              operationConflict('REPLACEMENT_REQUIRES_VOIDED_ORIGINAL', 'Yenileme faturası yalnızca VOIDED durumundaki orijinal fatura için oluşturulabilir.');
            }
            const activeCreditNotesOnOrig = await tx.documentInvoice.findMany({
              where: { organizationId, originalInvoiceId: orig.id, isCreditNote: true, status: 'ACTIVE' },
              select: { id: true },
            });
            if (activeCreditNotesOnOrig.length > 0) {
              operationConflict(
                'ORIGINAL_HAS_ACTIVE_CREDIT_NOTES',
                'Orijinal faturada aktif alacak dekontu (CREDIT_NOTE) varken yenileme faturası oluşturulamaz; önce bağlı alacak dekontlarını iptal edin.',
              );
            }
            const activePaymentsOnOrig = await tx.documentInvoicePayment.findMany({
              where: { organizationId, invoiceId: orig.id, reversedAt: null },
              select: { id: true, amount: true, refunds: { select: { amount: true } } },
            });
            const netActivePaymentsSum = activePaymentsOnOrig.reduce((s, p) => {
              const refunded = p.refunds.reduce((rs, rf) => rs.add(rf.amount.toString()), decimal(0));
              return s.add(decimal(p.amount.toString()).sub(refunded));
            }, decimal(0));
            const origPaid = decimal(orig.paidAmount.toString());
            const legacyUndatedPaid = origPaid.gt(netActivePaymentsSum) ? origPaid.sub(netActivePaymentsSum) : decimal(0);
            if (legacyUndatedPaid.gt(0)) {
              operationConflict(
                'ORIGINAL_INVOICE_HAS_LEGACY_UNDATED_PAYMENTS',
                'Orijinal faturada tarihi/kanıtı eksik geçmiş ödeme bakiyesi mevcut. Yenileme öncesi POST /api/v1/finance/invoices/:id/legacy-payments/resolve ile gerçek tarih ve kanıt belgesiyle çözümleyin.',
              );
            }
            if (origPaid.gt(0) || netActivePaymentsSum.gt(0)) {
              operationConflict(
                'ORIGINAL_INVOICE_HAS_PAYMENTS',
                'Ödemesi tam iade edilmemiş iptal faturası yenileme faturası ile değiştirilemez (kısmi iade yetersizdir; tam nakit iadesi veya hatalı kayıt ters kaydı gerekir).',
              );
            }
            const existingRepl = await tx.documentInvoice.findFirst({
              where: { organizationId, originalInvoiceId: orig.id, isCreditNote: false, status: 'ACTIVE' },
              select: { id: true },
            });
            if (existingRepl) {
              operationConflict('ACTIVE_REPLACEMENT_EXISTS', 'Bu iptal edilmiş fatura için zaten aktif bir yenileme faturası mevcut.');
            }
            // Enforce identical allocation-mode consistency, trip/freight ownership & total reconciliation on replacements!
            await validateCorrectionAllocations(
              tx,
              organizationId,
              orig,
              {
                isCreditNote: false,
                netAmount: input.netAmount,
                taxAmount: input.taxAmount,
                grossAmount: input.grossAmount,
              },
              input.allocations,
            );
          }
        }

        const todayUtc = new Date().toISOString().slice(0, 10);
        const paymentStatus = isCreditNote
          ? 'UNPAID'
          : computeInvoicePaymentStatus({
              grossAmount: input.grossAmount,
              paidAmount: '0',
              dueDate: input.dueDate ?? null,
              todayUtc,
            });

        const invoiceId = randomUUID();
        const invoice = await tx.documentInvoice.create({
          data: {
            id: invoiceId,
            organizationId,
            documentId: doc.id,
            status: 'ACTIVE',
            requestKey: input.requestKey,
            direction: input.direction,
            issuerName: input.issuerName,
            issuerNormalized,
            invoiceNumber: input.invoiceNumber,
            invoiceNumberNormalized,
            invoiceDate: new Date(input.invoiceDate),
            dueDate: input.dueDate ? new Date(input.dueDate) : null,
            currency: input.currency,
            taxBasis: input.taxBasis,
            netAmount: decimal(input.netAmount).toFixed(4),
            taxAmount: decimal(input.taxAmount).toFixed(4),
            grossAmount: decimal(input.grossAmount).toFixed(4),
            fxRateDate: input.fxRateDate ? new Date(input.fxRateDate) : null,
            fxRate: input.fxRate ? decimal(input.fxRate).toFixed(8) : null,
            paymentStatus,
            paidAmount: '0.0000',
            originalInvoiceId,
            isCreditNote,
            bookingId: validatedBookingId,
            carrierOrgId: validatedCarrierOrgId,
            contentHash: latestVersion.contentHash,
            createdById: request.scope!.userId,
          },
        });

        // Recompute original invoice paymentStatus after credit note reduces net liability (e.g. 1,200 - 200 = 1,000!).
        if (origInvoiceToRefresh && effectiveOriginalGrossAfterCn !== null) {
          const nextOrigStatus = computeInvoicePaymentStatus({
            grossAmount: effectiveOriginalGrossAfterCn.toFixed(4),
            paidAmount: decimal(origInvoiceToRefresh.paidAmount.toString()).toFixed(4),
            dueDate: origInvoiceToRefresh.dueDate ? origInvoiceToRefresh.dueDate.toISOString().slice(0, 10) : null,
            todayUtc,
          });
          await tx.documentInvoice.update({
            where: { id: origInvoiceToRefresh.id },
            data: { paymentStatus: nextOrigStatus },
          });
        }

        // Ensure DocumentLink(INVOICE) exists so VIEWER restrictions apply cleanly
        await tx.documentLink.upsert({
          where: {
            organizationId_documentId_entityKind_entityId_stopKey: {
              organizationId,
              documentId: doc.id,
              entityKind: 'INVOICE',
              entityId: invoice.id,
              stopKey: 0,
            },
          },
          create: {
            id: randomUUID(),
            organizationId,
            documentId: doc.id,
            entityKind: 'INVOICE',
            entityId: invoice.id,
            stopKey: 0,
          },
          update: {},
        });

        if (input.allocations.length > 0) {
          await this.persistAllocations({
            tx,
            request,
            organizationId,
            invoice,
            allocations: input.allocations,
            requestKey: input.requestKey,
          });
        }

        const full = await tx.documentInvoice.findUniqueOrThrow({
          where: { id: invoice.id },
          include: { allocations: true },
        });
        await this.audit.record(request, 'INVOICE_RECONCILED', { resourceId: full.id }, tx);
        return serializeInvoice(full);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingIdem = await this.store.db.documentInvoice.findUnique({
          where: {
            organizationId_requestKey: {
              organizationId: request.scope!.organizationId,
              requestKey: input.requestKey,
            },
          },
          include: { allocations: true },
        });
        if (existingIdem) {
          return serializeInvoice(existingIdem);
        }
        operationConflict('DUPLICATE_INVOICE', 'Mükerrer fatura veya eşleştirme isteği engellendi.');
      }
      throw error;
    }
  }

  async reconcileExistingInvoice(request: ApiRequest, invoiceId: string, input: ReconcileInvoiceInput) {
    const orgId = request.scope!.organizationId;
    try {
      return await this.store.write(request, 'finance-cost', async (tx, organizationId) => {
        const existingIdemKey = await tx.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId,
              scope: 'INVOICE_RECONCILE',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingIdemKey) {
          if (existingIdemKey.resourceId !== invoiceId) {
            operationConflict('INVOICE_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir faturada kullanıldı.');
          }
          const inv = await tx.documentInvoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: { allocations: true },
          });
          return serializeInvoice(inv);
        }

        const existingByReq = await tx.invoiceTripAllocation.findUnique({
          where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
        });
        if (existingByReq) {
          if (existingByReq.invoiceId !== invoiceId) {
            operationConflict('INVOICE_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir faturada kullanıldı.');
          }
          const inv = await tx.documentInvoice.findUniqueOrThrow({
            where: { id: existingByReq.invoiceId },
            include: { allocations: true },
          });
          return serializeInvoice(inv);
        }

        const invoice = await tx.documentInvoice.findUnique({
          where: { organizationId_id: { organizationId, id: invoiceId } },
          include: { allocations: true },
        });
        if (!invoice) throw new NotFoundException();
        if (invoice.status !== 'ACTIVE') {
          operationConflict('INVOICE_NOT_ACTIVE', 'Yalnızca aktif faturalar seferlere dağıtılabilir.');
        }
        if (invoice.isCreditNote && input.allocations.some(a => a.postToLedger)) {
          operationConflict('CREDIT_NOTE_NO_LEDGER_COST', 'Alacak dekontu deftere yeni pozitif gider/gelir olarak yazılamaz; orijinal fatura borcunu düşürür.');
        }
        if (invoice.originalInvoiceId) {
          await tx.$queryRaw`
            SELECT "id" FROM "DocumentInvoice"
            WHERE "id" = ${invoice.originalInvoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
            FOR UPDATE
          `;
          const orig = await tx.documentInvoice.findUnique({
            where: { organizationId_id: { organizationId, id: invoice.originalInvoiceId } },
            include: { allocations: true },
          });
          if (!orig) throw new NotFoundException();
          const combined = [
            ...invoice.allocations.map(a => ({
              tripId: a.tripId,
              allocatedNetAmount: a.allocatedNetAmount,
              allocatedTaxAmount: a.allocatedTaxAmount,
              allocatedGrossAmount: a.allocatedGrossAmount,
            })),
            ...input.allocations,
          ];
          await validateCorrectionAllocations(tx, organizationId, orig, invoice, combined);
        }
        this.assertInvoiceWritePermissions(request, invoice.direction, input.allocations);

        await tx.documentIdempotencyKey.create({
          data: {
            id: randomUUID(),
            organizationId,
            scope: 'INVOICE_RECONCILE',
            requestKey: input.requestKey,
            resourceId: invoice.id,
          },
        });

        await this.persistAllocations({
          tx,
          request,
          organizationId,
          invoice,
          allocations: input.allocations,
          requestKey: input.requestKey,
        });

        const full = await tx.documentInvoice.findUniqueOrThrow({
          where: { id: invoice.id },
          include: { allocations: true },
        });
        await this.audit.record(request, 'INVOICE_RECONCILED', { resourceId: full.id }, tx);
        return serializeInvoice(full);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingIdemKey = await this.store.db.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId: orgId,
              scope: 'INVOICE_RECONCILE',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingIdemKey) {
          if (existingIdemKey.resourceId !== invoiceId) {
            operationConflict('INVOICE_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir faturada kullanıldı.');
          }
          const inv = await this.store.db.documentInvoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: { allocations: true },
          });
          return serializeInvoice(inv);
        }
        operationConflict('DUPLICATE_INVOICE', 'Mükerrer sefer dağıtım isteği engellendi.');
      }
      throw error;
    }
  }

  async recordPayment(request: ApiRequest, invoiceId: string, input: RecordInvoicePaymentInput) {
    const orgId = request.scope!.organizationId;
    try {
      return await this.store.write(request, 'finance-cost', async (tx, organizationId) => {
        const existingPaymentKey = await tx.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId,
              scope: 'INVOICE_PAYMENT',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingPaymentKey) {
          if (existingPaymentKey.resourceId !== invoiceId) {
            operationConflict('PAYMENT_REQUEST_KEY_MISMATCH', 'Ödeme istek anahtarı başka bir faturada kullanıldı.');
          }
          const existingInv = await tx.documentInvoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: { allocations: true },
          });
          return serializeInvoice(existingInv);
        }

        // Serialize concurrent payment mutations on this invoice to prevent overpayment races.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "DocumentInvoice"
          WHERE "id" = ${invoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (locked.length === 0) throw new NotFoundException();

        const invoice = await tx.documentInvoice.findUnique({
          where: { organizationId_id: { organizationId, id: invoiceId } },
          include: { allocations: true },
        });
        if (!invoice) throw new NotFoundException();
        this.assertInvoiceWritePermissions(request, invoice.direction, []);
        if (invoice.status !== 'ACTIVE') {
          operationConflict('INVOICE_NOT_ACTIVE', 'İptal edilmiş faturaya ödeme kaydedilemez.');
        }
        if (invoice.isCreditNote) {
          operationConflict('CREDIT_NOTE_CANNOT_BE_PAID', 'Alacak dekontuna ödeme kaydedilemez; ödeme orijinal faturanın düzeltilmiş bakiyesine yapılır.');
        }

        if (input.paymentProofDocumentId) {
          const proofDoc = await tx.document.findUnique({
            where: { organizationId_id: { organizationId, id: input.paymentProofDocumentId } },
            select: { id: true, status: true },
          });
          if (!proofDoc) throw new NotFoundException();
          if (proofDoc.status !== 'ACTIVE') {
            operationConflict('PAYMENT_PROOF_NOT_ACTIVE', 'Ödeme kanıt belgesi aktif değil.');
          }
        }

        const payDec = decimal(input.paymentAmount);
        if (payDec.lte(0)) {
          operationConflict('INVALID_PAYMENT_AMOUNT', 'Ödeme tutarı sıfırdan büyük olmalıdır.');
        }

        // Preserve any historical pre-ledger paidAmount honestly without fabricating a payment date.
        const [existingPaymentRows, activeCreditNotes] = await Promise.all([
          tx.documentInvoicePayment.findMany({
            where: { organizationId, invoiceId: invoice.id, reversedAt: null },
            select: { amount: true, refunds: { select: { amount: true } } },
          }),
          tx.documentInvoice.findMany({
            where: { organizationId, originalInvoiceId: invoice.id, isCreditNote: true, status: 'ACTIVE' },
            select: { originalInvoiceId: true, status: true, direction: true, currency: true, grossAmount: true, isCreditNote: true },
          }),
        ]);
        const ledgerSumBefore = existingPaymentRows.reduce((sum, row) => {
          const refunded = row.refunds.reduce((rs, rf) => rs.add(rf.amount.toString()), decimal(0));
          return sum.add(decimal(row.amount.toString()).sub(refunded));
        }, decimal(0));
        const legacyUndatedPaid = decimal(invoice.paidAmount.toString()).gt(ledgerSumBefore)
          ? decimal(invoice.paidAmount.toString()).sub(ledgerSumBefore)
          : decimal(0);

        const balanceBefore = computeCorrectedInvoiceBalance(invoice, activeCreditNotes, ledgerSumBefore);
        const nextPaid = legacyUndatedPaid.add(ledgerSumBefore).add(payDec);
        if (nextPaid.gt(balanceBefore.effectiveGross)) {
          operationConflict('PAYMENT_EXCEEDS_INVOICE_GROSS', 'Ödenen toplam tutar alacak dekontu düşülmüş fatura brüt tutarını aşamaz.');
        }

        const paidOnStr = input.paidOn ?? new Date().toISOString().slice(0, 10);

        await tx.documentIdempotencyKey.create({
          data: {
            id: randomUUID(),
            organizationId,
            scope: 'INVOICE_PAYMENT',
            requestKey: input.requestKey,
            resourceId: invoice.id,
          },
        });

        await tx.documentInvoicePayment.create({
          data: {
            id: randomUUID(),
            organizationId,
            invoiceId: invoice.id,
            requestKey: input.requestKey,
            amount: payDec.toFixed(4),
            currency: invoice.currency,
            paidOn: new Date(`${paidOnStr}T00:00:00Z`),
            proofDocumentId: input.paymentProofDocumentId ?? null,
            note: input.note?.slice(0, 240) ?? null,
            recordedById: request.scope!.userId,
          },
        });

        const nextStatus = computeInvoicePaymentStatus({
          grossAmount: balanceBefore.effectiveGross.toFixed(4),
          paidAmount: nextPaid.toFixed(4),
          dueDate: invoice.dueDate ? invoice.dueDate.toISOString().slice(0, 10) : null,
          todayUtc: paidOnStr,
        });

        const updated = await tx.documentInvoice.update({
          where: { id: invoice.id },
          data: {
            paidAmount: nextPaid.toFixed(4),
            paymentStatus: nextStatus,
            ...(input.paymentProofDocumentId !== undefined
              ? { paymentProofDocumentId: input.paymentProofDocumentId }
              : {}),
          },
          include: { allocations: true },
        });

        await this.audit.record(request, 'INVOICE_PAYMENT_RECORDED', { resourceId: updated.id }, tx);
        const balAfter = computeCorrectedInvoiceBalance(updated, activeCreditNotes, nextPaid);
        return serializeInvoice(updated, balAfter);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingPaymentKey = await this.store.db.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId: orgId,
              scope: 'INVOICE_PAYMENT',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingPaymentKey) {
          if (existingPaymentKey.resourceId !== invoiceId) {
            operationConflict('PAYMENT_REQUEST_KEY_MISMATCH', 'Ödeme istek anahtarı başka bir faturada kullanıldı.');
          }
          const existingInv = await this.store.db.documentInvoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: { allocations: true },
          });
          return serializeInvoice(existingInv);
        }
      }
      throw error;
    }
  }

  async listInvoicePayments(request: ApiRequest, invoiceId: string) {
    const scope = request.scope!;
    const invoice = await this.store.db.documentInvoice.findUnique({
      where: { organizationId_id: { organizationId: scope.organizationId, id: invoiceId } },
      select: { id: true },
    });
    if (!invoice) throw new NotFoundException();
    const rows = await this.store.db.documentInvoicePayment.findMany({
      where: { organizationId: scope.organizationId, invoiceId },
      include: { refunds: { orderBy: [{ refundedOn: 'desc' }, { createdAt: 'desc' }] } },
      orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(r => {
      const refunded = r.refunds.reduce((s, rf) => s.add(rf.amount.toString()), decimal(0));
      const netPaid = r.reversedAt ? decimal(0) : decimal(r.amount.toString()).sub(refunded);
      return {
        id: r.id,
        invoiceId: r.invoiceId,
        amount: r.amount.toFixed(2),
        currency: r.currency,
        paidOn: r.paidOn.toISOString().slice(0, 10),
        proofDocumentId: r.proofDocumentId,
        note: r.note,
        sourceKind: r.sourceKind as 'PAYMENT' | 'LEGACY_RESOLVED',
        refundedAmount: refunded.toFixed(2),
        netPaidAmount: netPaid.toFixed(2),
        refunds: r.refunds.map(serializeRefund),
        reversedAt: r.reversedAt?.toISOString() ?? null,
        reversalReason: r.reversalReason,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listPaymentRefunds(request: ApiRequest, invoiceId: string, paymentId: string) {
    const scope = request.scope!;
    const payment = await this.store.db.documentInvoicePayment.findFirst({
      where: { organizationId: scope.organizationId, invoiceId, id: paymentId },
      select: { id: true },
    });
    if (!payment) throw new NotFoundException();
    const rows = await this.store.db.documentInvoicePaymentRefund.findMany({
      where: { organizationId: scope.organizationId, invoiceId, paymentId },
      orderBy: [{ refundedOn: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(serializeRefund);
  }

  async recordPaymentRefund(
    request: ApiRequest,
    invoiceId: string,
    paymentId: string,
    input: RecordInvoicePaymentRefundInput,
  ) {
    const orgId = request.scope!.organizationId;
    try {
      return await this.store.write(request, 'finance-correct', async (tx, organizationId) => {
        const existingKey = await tx.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId,
              scope: 'INVOICE_PAYMENT_REFUND',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingKey) {
          if (existingKey.resourceId !== paymentId) {
            operationConflict('REFUND_REQUEST_KEY_MISMATCH', 'İade istek anahtarı başka bir ödemede kullanıldı.');
          }
          const existingRefund = await tx.documentInvoicePaymentRefund.findUniqueOrThrow({
            where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
          });
          return serializeRefund(existingRefund);
        }

        // Serialize concurrent refund/reversal/payment mutations on the same invoice.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "DocumentInvoice"
          WHERE "id" = ${invoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (locked.length === 0) throw new NotFoundException();

        const invoice = await tx.documentInvoice.findUnique({
          where: { organizationId_id: { organizationId, id: invoiceId } },
        });
        if (!invoice) throw new NotFoundException();
        this.assertInvoiceWritePermissions(request, invoice.direction, []);
        if (invoice.isCreditNote) {
          operationConflict('CREDIT_NOTE_CANNOT_BE_REFUNDED', 'Alacak dekontuna doğrudan nakit iadesi kaydedilemez.');
        }

        const payment = await tx.documentInvoicePayment.findFirst({
          where: { organizationId, invoiceId, id: paymentId },
          include: { refunds: true },
        });
        if (!payment) throw new NotFoundException();
        if (payment.reversedAt) {
          operationConflict('PAYMENT_ALREADY_REVERSED', 'Hatalı kayıt olarak terslenmiş ödemeye nakit iadesi kaydedilemez.');
        }
        if (input.currency && input.currency !== payment.currency) {
          operationConflict('REFUND_CURRENCY_MISMATCH', 'İade para birimi orijinal ödeme para birimiyle birebir eşleşmelidir.');
        }

        const refundAmt = decimal(input.amount);
        if (refundAmt.lte(0)) {
          operationConflict('INVALID_REFUND_AMOUNT', 'İade tutarı sıfırdan büyük olmalıdır.');
        }
        if (input.proofDocumentId) {
          const proofDoc = await tx.document.findUnique({
            where: { organizationId_id: { organizationId, id: input.proofDocumentId } },
            select: { id: true, status: true },
          });
          if (!proofDoc) throw new NotFoundException();
          if (proofDoc.status !== 'ACTIVE') {
            operationConflict('REFUND_PROOF_NOT_ACTIVE', 'İade kanıt belgesi aktif değil.');
          }
        }

        const priorRefundedOnPayment = payment.refunds.reduce((s, r) => s.add(r.amount.toString()), decimal(0));
        if (priorRefundedOnPayment.add(refundAmt).gt(decimal(payment.amount.toString()))) {
          operationConflict('REFUND_EXCEEDS_PAYMENT', 'Kümülatif iade tutarı orijinal ödeme tutarını aşamaz.');
        }

        const [allActivePayments, activeCreditNotes] = await Promise.all([
          tx.documentInvoicePayment.findMany({
            where: { organizationId, invoiceId, reversedAt: null },
            select: { amount: true, refunds: { select: { amount: true } } },
          }),
          tx.documentInvoice.findMany({
            where: { organizationId, originalInvoiceId: invoice.id, isCreditNote: true, status: 'ACTIVE' },
            select: { originalInvoiceId: true, status: true, direction: true, currency: true, grossAmount: true, isCreditNote: true },
          }),
        ]);
        const netDatedBefore = allActivePayments.reduce((s, p) => {
          const rfSum = p.refunds.reduce((rs, rf) => rs.add(rf.amount.toString()), decimal(0));
          return s.add(decimal(p.amount.toString()).sub(rfSum));
        }, decimal(0));
        const storedPaid = decimal(invoice.paidAmount.toString());
        const legacyUndatedPaid = storedPaid.gt(netDatedBefore) ? storedPaid.sub(netDatedBefore) : decimal(0);

        await tx.documentIdempotencyKey.create({
          data: {
            id: randomUUID(),
            organizationId,
            scope: 'INVOICE_PAYMENT_REFUND',
            requestKey: input.requestKey,
            resourceId: payment.id,
          },
        });

        const refund = await tx.documentInvoicePaymentRefund.create({
          data: {
            id: randomUUID(),
            organizationId,
            invoiceId: invoice.id,
            paymentId: payment.id,
            requestKey: input.requestKey,
            amount: refundAmt.toFixed(4),
            currency: payment.currency,
            refundedOn: new Date(`${input.refundedOn}T00:00:00Z`),
            reason: input.reason.slice(0, 240),
            proofDocumentId: input.proofDocumentId ?? null,
            recordedById: request.scope!.userId,
          },
        });

        // Update unreimbursed paidAmount while keeping the original DocumentInvoicePayment untouched!
        const nextNetPaid = legacyUndatedPaid.add(netDatedBefore.sub(refundAmt));
        const bal = computeCorrectedInvoiceBalance(invoice, activeCreditNotes, nextNetPaid);
        const nextStatus = computeInvoicePaymentStatus({
          grossAmount: bal.effectiveGross.toFixed(4),
          paidAmount: nextNetPaid.toFixed(4),
          dueDate: invoice.dueDate ? invoice.dueDate.toISOString().slice(0, 10) : null,
          todayUtc: input.refundedOn,
        });
        await tx.documentInvoice.update({
          where: { id: invoice.id },
          data: {
            paidAmount: nextNetPaid.toFixed(4),
            paymentStatus: nextStatus,
          },
        });
        await this.audit.record(request, 'INVOICE_PAYMENT_REFUNDED', { resourceId: refund.id }, tx);
        return serializeRefund(refund);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingKey = await this.store.db.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId: orgId,
              scope: 'INVOICE_PAYMENT_REFUND',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingKey) {
          if (existingKey.resourceId !== paymentId) {
            operationConflict('REFUND_REQUEST_KEY_MISMATCH', 'İade istek anahtarı başka bir ödemede kullanıldı.');
          }
          const existingRefund = await this.store.db.documentInvoicePaymentRefund.findUniqueOrThrow({
            where: { organizationId_requestKey: { organizationId: orgId, requestKey: input.requestKey } },
          });
          return serializeRefund(existingRefund);
        }
      }
      throw error;
    }
  }

  async resolveLegacyPayment(request: ApiRequest, invoiceId: string, input: ResolveLegacyPaymentInput) {
    const orgId = request.scope!.organizationId;
    try {
      return await this.store.write(request, 'finance-correct', async (tx, organizationId) => {
        const existingKey = await tx.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId,
              scope: 'INVOICE_LEGACY_RESOLVE',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingKey) {
          if (existingKey.resourceId !== invoiceId) {
            operationConflict('LEGACY_RESOLVE_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir faturada kullanıldı.');
          }
          const existingInv = await tx.documentInvoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: { allocations: true },
          });
          return serializeInvoice(existingInv);
        }

        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "DocumentInvoice"
          WHERE "id" = ${invoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (locked.length === 0) throw new NotFoundException();

        const invoice = await tx.documentInvoice.findUnique({
          where: { organizationId_id: { organizationId, id: invoiceId } },
          include: { allocations: true },
        });
        if (!invoice) throw new NotFoundException();
        this.assertInvoiceWritePermissions(request, invoice.direction, []);
        if (invoice.isCreditNote) {
          operationConflict('CREDIT_NOTE_NO_LEGACY_PAYMENT', 'Alacak dekontunda geçmiş ödeme çözümlemesi yapılamaz.');
        }

        const proofDoc = await tx.document.findUnique({
          where: { organizationId_id: { organizationId, id: input.proofDocumentId } },
          select: { id: true, status: true },
        });
        if (!proofDoc) throw new NotFoundException();
        if (proofDoc.status !== 'ACTIVE') {
          operationConflict('LEGACY_PAYMENT_PROOF_NOT_ACTIVE', 'Geçmiş ödeme çözümlemesi için aktif bir kanıt belgesi zorunludur.');
        }

        const amt = decimal(input.amount);
        if (amt.lte(0)) {
          operationConflict('INVALID_PAYMENT_AMOUNT', 'Çözümlenen ödeme tutarı sıfırdan büyük olmalıdır.');
        }

        const [activePayments, activeCreditNotes] = await Promise.all([
          tx.documentInvoicePayment.findMany({
            where: { organizationId, invoiceId, reversedAt: null },
            select: { amount: true, refunds: { select: { amount: true } } },
          }),
          tx.documentInvoice.findMany({
            where: { organizationId, originalInvoiceId: invoice.id, isCreditNote: true, status: 'ACTIVE' },
            select: { originalInvoiceId: true, status: true, direction: true, currency: true, grossAmount: true, isCreditNote: true },
          }),
        ]);
        const netDated = activePayments.reduce((s, p) => {
          const rfSum = p.refunds.reduce((rs, rf) => rs.add(rf.amount.toString()), decimal(0));
          return s.add(decimal(p.amount.toString()).sub(rfSum));
        }, decimal(0));
        const storedPaid = decimal(invoice.paidAmount.toString());
        const legacyUndatedPaid = storedPaid.gt(netDated) ? storedPaid.sub(netDated) : decimal(0);
        if (legacyUndatedPaid.lte(0)) {
          operationConflict('NO_LEGACY_UNDATED_PAYMENT', 'Bu faturada tarihi eksik geçmiş ödeme bakiyesi bulunmuyor.');
        }
        if (amt.gt(legacyUndatedPaid)) {
          operationConflict('LEGACY_RESOLUTION_EXCEEDS_UNDATED', 'Çözümlenen tutar mevcut tarihsiz geçmiş ödeme bakiyesini aşamaz.');
        }

        await tx.documentIdempotencyKey.create({
          data: {
            id: randomUUID(),
            organizationId,
            scope: 'INVOICE_LEGACY_RESOLVE',
            requestKey: input.requestKey,
            resourceId: invoice.id,
          },
        });

        // Insert a dated, evidenced DocumentInvoicePayment WITHOUT resetting or altering invoice.paidAmount!
        await tx.documentInvoicePayment.create({
          data: {
            id: randomUUID(),
            organizationId,
            invoiceId: invoice.id,
            requestKey: input.requestKey,
            amount: amt.toFixed(4),
            currency: invoice.currency,
            paidOn: new Date(`${input.paidOn}T00:00:00Z`),
            proofDocumentId: input.proofDocumentId,
            note: input.note.slice(0, 240),
            sourceKind: 'LEGACY_RESOLVED',
            recordedById: request.scope!.userId,
          },
        });

        await this.audit.record(request, 'INVOICE_LEGACY_PAYMENT_RESOLVED', { resourceId: invoice.id }, tx);
        const remainingLegacy = legacyUndatedPaid.sub(amt);
        const bal = computeCorrectedInvoiceBalance(invoice, activeCreditNotes, netDated.add(amt));
        return serializeInvoice(invoice, bal, remainingLegacy);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingKey = await this.store.db.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId: orgId,
              scope: 'INVOICE_LEGACY_RESOLVE',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingKey) {
          if (existingKey.resourceId !== invoiceId) {
            operationConflict('LEGACY_RESOLVE_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir faturada kullanıldı.');
          }
          const existingInv = await this.store.db.documentInvoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: { allocations: true },
          });
          return serializeInvoice(existingInv);
        }
      }
      throw error;
    }
  }

  async reversePayment(request: ApiRequest, invoiceId: string, paymentId: string, reason: string) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "DocumentInvoice"
        WHERE "id" = ${invoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException();

      const invoice = await tx.documentInvoice.findUnique({
        where: { organizationId_id: { organizationId, id: invoiceId } },
        include: { allocations: true },
      });
      if (!invoice) throw new NotFoundException();
      const payment = await tx.documentInvoicePayment.findFirst({
        where: { organizationId, invoiceId, id: paymentId },
        include: { refunds: { select: { id: true } } },
      });
      if (!payment) throw new NotFoundException();
      if (payment.reversedAt) return serializeInvoice(invoice);
      if (payment.refunds.length > 0) {
        operationConflict(
          'PAYMENT_HAS_REFUNDS',
          'Gerçek nakit iadesi kaydedilmiş bir ödeme hatalı kayıt olarak terslenemez; orijinal nakit çıkışı ve iade girişi birlikte korunmalıdır.',
        );
      }

      const allActiveBefore = await tx.documentInvoicePayment.findMany({
        where: { organizationId, invoiceId, reversedAt: null },
        select: { id: true, amount: true, refunds: { select: { amount: true } } },
      });
      const netSumBefore = allActiveBefore.reduce((s, r) => {
        const rfSum = r.refunds.reduce((rs, rf) => rs.add(rf.amount.toString()), decimal(0));
        return s.add(decimal(r.amount.toString()).sub(rfSum));
      }, decimal(0));
      const storedPaidBefore = decimal(invoice.paidAmount.toString());
      const legacyUndatedPaid = storedPaidBefore.gt(netSumBefore) ? storedPaidBefore.sub(netSumBefore) : decimal(0);

      await tx.documentInvoicePayment.update({
        where: { id: payment.id },
        data: { reversedAt: new Date(), reversalReason: reason.slice(0, 240), reversedBy: request.scope!.userId },
      });

      const activeCreditNotes = await tx.documentInvoice.findMany({
        where: { organizationId, originalInvoiceId: invoice.id, isCreditNote: true, status: 'ACTIVE' },
        select: { originalInvoiceId: true, status: true, direction: true, currency: true, grossAmount: true, isCreditNote: true },
      });
      const activeAfter = allActiveBefore.filter(r => r.id !== payment.id);
      const netSumAfter = activeAfter.reduce((s, r) => {
        const rfSum = r.refunds.reduce((rs, rf) => rs.add(rf.amount.toString()), decimal(0));
        return s.add(decimal(r.amount.toString()).sub(rfSum));
      }, decimal(0));
      // Reversing a LEGACY_RESOLVED entry must NEVER silently wipe historical paidAmount —
      // it restores the amount back to legacyUndatedPaid until resolved with accurate date & proof!
      const nextPaid = payment.sourceKind === 'LEGACY_RESOLVED'
        ? storedPaidBefore
        : legacyUndatedPaid.add(netSumAfter);
      const nextLegacy = nextPaid.gt(netSumAfter) ? nextPaid.sub(netSumAfter) : decimal(0);
      const bal = computeCorrectedInvoiceBalance(invoice, activeCreditNotes, netSumAfter);
      const nextStatus = computeInvoicePaymentStatus({
        grossAmount: bal.effectiveGross.toFixed(4),
        paidAmount: nextPaid.toFixed(4),
        dueDate: invoice.dueDate ? invoice.dueDate.toISOString().slice(0, 10) : null,
        todayUtc: new Date().toISOString().slice(0, 10),
      });

      const updated = await tx.documentInvoice.update({
        where: { id: invoice.id },
        data: { paidAmount: nextPaid.toFixed(4), paymentStatus: nextStatus },
        include: { allocations: true },
      });
      await this.audit.record(request, 'INVOICE_PAYMENT_REVERSED', { resourceId: payment.id }, tx);
      return serializeInvoice(updated, computeCorrectedInvoiceBalance(updated, activeCreditNotes, netSumAfter), nextLegacy);
    });
  }

  async voidInvoice(request: ApiRequest, invoiceId: string, input: VoidInvoiceInput) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "DocumentInvoice"
        WHERE "id" = ${invoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException();

      const invoice = await tx.documentInvoice.findUnique({
        where: { organizationId_id: { organizationId, id: invoiceId } },
        include: { allocations: true },
      });
      if (!invoice) throw new NotFoundException();
      if (invoice.status === 'VOIDED') {
        if (invoice.voidReason === input.reason) return serializeInvoice(invoice);
        operationConflict('INVOICE_ALREADY_VOIDED', 'Fatura daha önce iptal edildi.');
      }

      for (const alloc of invoice.allocations) {
        if (alloc.financeEntryId) {
          await reverseLedgerEntryInTx({
            tx,
            audit: this.audit,
            request,
            organizationId,
            entryId: alloc.financeEntryId,
            reason: `INVOICE_VOIDED: ${input.reason}`.slice(0, 240),
          });
        }
      }

      const updated = await tx.documentInvoice.update({
        where: { id: invoice.id },
        data: {
          status: 'VOIDED',
          voidedAt: new Date(),
          voidReason: input.reason,
        },
        include: { allocations: true },
      });

      // Preserve actual historical DocumentInvoicePayment rows untouched!
      // If a CREDIT_NOTE is voided, lock and recompute its original invoice's paymentStatus.
      if (invoice.isCreditNote && invoice.originalInvoiceId) {
        await tx.$queryRaw`
          SELECT "id" FROM "DocumentInvoice"
          WHERE "id" = ${invoice.originalInvoiceId}::uuid AND "organizationId" = ${organizationId}::uuid
          FOR UPDATE
        `;
        const origInv = await tx.documentInvoice.findUnique({ where: { id: invoice.originalInvoiceId } });
        if (origInv && origInv.status === 'ACTIVE') {
          const remainingCredits = await tx.documentInvoice.findMany({
            where: { organizationId, originalInvoiceId: origInv.id, isCreditNote: true, status: 'ACTIVE' },
            select: { originalInvoiceId: true, status: true, direction: true, currency: true, grossAmount: true, isCreditNote: true },
          });
          const bal = computeCorrectedInvoiceBalance(origInv, remainingCredits);
          const nextOrigStatus = computeInvoicePaymentStatus({
            grossAmount: bal.effectiveGross.toFixed(4),
            paidAmount: decimal(origInv.paidAmount.toString()).toFixed(4),
            dueDate: origInv.dueDate ? origInv.dueDate.toISOString().slice(0, 10) : null,
            todayUtc: new Date().toISOString().slice(0, 10),
          });
          await tx.documentInvoice.update({ where: { id: origInv.id }, data: { paymentStatus: nextOrigStatus } });
        }
      }

      // Atomically invalidate/reverse affected VERIFIED Value Ledger events (immutable audit trail preserved).
      await reverseValueLedgerEventsForInvoice(
        tx,
        organizationId,
        updated.id,
        updated.originalInvoiceId,
        request.scope!.userId,
        `INVOICE_VOIDED: ${input.reason}`,
        async evId => {
          await this.audit.record(request, 'VALUE_EVENT_REVERSED', { resourceId: evId }, tx);
        },
      );

      await this.audit.record(request, 'INVOICE_VOIDED', { resourceId: updated.id }, tx);
      return serializeInvoice(updated);
    });
  }

  async getTripEstimatedVsActual(request: ApiRequest, tripId: string): Promise<EstimatedVsActualComparison> {
    const scope = request.scope!;
    return this.store.db.$transaction(async tx => {
      const trip = await tx.trip.findUnique({
        where: { organizationId_id: { organizationId: scope.organizationId, id: tripId } },
      });
      if (!trip) throw new NotFoundException();

      const [estimate, activeEntries, activeAllocations] = await Promise.all([
        tx.financialEstimate.findFirst({
          where: { organizationId: scope.organizationId, tripId },
          orderBy: [{ createdAt: 'desc' }],
          include: { lines: true },
        }),
        tx.financeEntry.findMany({
          where: { organizationId: scope.organizationId, tripId, reversedAt: null, kind: 'COST' },
        }),
        tx.invoiceTripAllocation.findMany({
          where: {
            organizationId: scope.organizationId,
            tripId,
            invoice: { status: 'ACTIVE', direction: 'PAYABLE' },
          },
          include: { invoice: { select: { isCreditNote: true } } },
        }),
      ]);

      const currency = (estimate?.currency ?? activeEntries[0]?.currency ?? 'EUR') as EstimatedVsActualComparison['currency'];
      const estimatedTotalCost = estimate?.totalCost ? decimal(estimate.totalCost.toString()).toFixed(2) : null;
      const fuelLine = estimate?.lines.find(l => l.category === 'FUEL');
      const estimatedFuelCost = fuelLine?.amount ? decimal(fuelLine.amount.toString()).toFixed(2) : null;

      // Strict currency-safe aggregation using dated FxRateRecord (never silently mix currencies!)
      const dates = activeEntries.map(e => e.transactionOn.toISOString().slice(0, 10)).sort();
      const fx = await FinanceFxResolver.load(tx, dates[0], dates[dates.length - 1]);
      const unconvertedCurrencies = new Set<string>();

      let actualPostedSum = decimal(0);
      for (const e of activeEntries) {
        const day = e.transactionOn.toISOString().slice(0, 10);
        const conv = fx.convert(e.amount, e.currency, currency, day);
        if (!conv) {
          unconvertedCurrencies.add(e.currency);
        } else {
          actualPostedSum = actualPostedSum.add(conv.value);
        }
      }

      let actualInvoicedSum = decimal(0);
      for (const a of activeAllocations) {
        const day = a.createdAt.toISOString().slice(0, 10);
        const conv = fx.convert(a.allocatedNetAmount, a.currency, currency, day);
        if (!conv) {
          unconvertedCurrencies.add(a.currency);
        } else {
          // Credit notes REDUCE invoiced cost (never add extra payable cost!).
          actualInvoicedSum = a.invoice.isCreditNote
            ? actualInvoicedSum.sub(conv.value)
            : actualInvoicedSum.add(conv.value);
        }
      }

      const currencyMismatch = unconvertedCurrencies.size > 0;
      const varianceAmount =
        !currencyMismatch && estimatedTotalCost !== null
          ? actualPostedSum.sub(estimatedTotalCost).toFixed(2)
          : null;
      const coverageStatus: EstimatedVsActualComparison['coverageStatus'] =
        currencyMismatch ? 'FX_MISSING' : estimatedTotalCost === null ? 'NO_ESTIMATE' : 'FULL';

      return {
        tripId,
        currency,
        estimatedTotalCost,
        estimatedFuelCost,
        actualPostedCost: actualPostedSum.toFixed(2),
        actualInvoicedCost: actualInvoicedSum.toFixed(2),
        varianceAmount,
        doubleCountGuardPassed: true,
        currencyMismatch,
        coverageStatus,
        unconvertedCurrencies: [...unconvertedCurrencies].sort(),
      };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
