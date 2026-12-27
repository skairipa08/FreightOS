import type { Prisma } from '@prisma/client';
import { decimal } from './cpie';
import type { Dec } from './finance-intelligence-rules';
import { operationConflict } from './operations-store';

export function normalizeCounterpartyKey(name: string): string {
  return name.trim().toUpperCase().replace(/[^A-Z0-9ĞÜŞİÖÇ]/g, '');
}

export interface InvoiceAllocationEntry {
  allocatedNetAmount: Prisma.Decimal | string | number;
  allocatedGrossAmount: Prisma.Decimal | string | number;
  trip: { freightId: string | null };
}

export interface AuthoritativeInvoiceRef {
  id: string;
  status: string;
  direction: string;
  currency: string;
  taxBasis: string;
  netAmount: Prisma.Decimal;
  grossAmount: Prisma.Decimal;
  bookingId: string | null;
  carrierOrgId: string | null;
  issuerNormalized: string;
  originalInvoiceId: string | null;
  isCreditNote: boolean;
  invoiceDate: Date;
  allocations: readonly InvoiceAllocationEntry[];
}

/**
 * Resolves the authoritative invoice amount for a specific freightId.
 * CRITICAL: If allocations exist on the invoice, an explicit allocation for
 * the target freightId MUST exist — NEVER fall back to the full invoice amount!
 */
export function resolveAuthoritativeInvoiceAmountForFreight(
  inv: Pick<AuthoritativeInvoiceRef, 'taxBasis' | 'netAmount' | 'grossAmount' | 'allocations'>,
  freightId: string,
): Dec {
  if (inv.allocations.length > 0) {
    const freightAllocs = inv.allocations.filter(a => a.trip.freightId === freightId);
    if (freightAllocs.length === 0) {
      operationConflict(
        'INVOICE_ALLOCATION_MISSING_FOR_FREIGHT',
        'Fatura tahsis (InvoiceTripAllocation) kayıtları içeriyor ancak bu yüke ait açık tahsis bulunamadı; tam fatura tutarı kullanılamaz.',
      );
    }
    return freightAllocs.reduce(
      (sum, a) => sum.add((inv.taxBasis === 'GROSS' ? a.allocatedGrossAmount : a.allocatedNetAmount).toString()),
      decimal(0),
    );
  }
  return decimal((inv.taxBasis === 'GROSS' ? inv.grossAmount : inv.netAmount).toString());
}

/**
 * Enforces strict booking, carrier/counterparty, and direction consistency
 * identically across upsertShipmentCost, reconcileShipmentCost, correctShipmentCost,
 * and Value Ledger verification (INVOICE / BOOKING / MANUAL_EVIDENCE).
 */
export function validateInvoiceCounterpartyAndBooking(
  inv: Pick<AuthoritativeInvoiceRef, 'direction' | 'bookingId' | 'carrierOrgId' | 'issuerNormalized'>,
  target: {
    bookingId: string | null;
    carrierOrgId: string | null;
    carrierName?: string | null;
  },
) {
  if (inv.direction !== 'PAYABLE') {
    operationConflict('INVOICE_DIRECTION_MISMATCH', 'Gönderici taşıma maliyeti/tasarruf doğrulaması yalnızca PAYABLE faturalar için geçerlidir.');
  }
  // Exact booking association: missing bookingId on either side when the other has one is rejected.
  if (target.bookingId) {
    if (!inv.bookingId || inv.bookingId !== target.bookingId) {
      operationConflict('INVOICE_BOOKING_MISMATCH', 'Fatura bu rezervasyona (bookingId) açık ve birebir bağlı olmalıdır.');
    }
  } else if (inv.bookingId) {
    operationConflict('INVOICE_BOOKING_MISMATCH', 'Fatura bir rezervasyona bağlı; bookingId açıkça eşleşmelidir.');
  }
  // Exact carrier/counterparty consistency.
  if (target.carrierOrgId) {
    if (!inv.carrierOrgId || inv.carrierOrgId !== target.carrierOrgId) {
      operationConflict('INVOICE_CARRIER_MISMATCH', 'Fatura taşıyıcı kimliği (carrierOrgId) gönderi/rezervasyon taşıyıcısıyla eşleşmiyor.');
    }
  } else if (inv.carrierOrgId) {
    operationConflict('INVOICE_CARRIER_MISMATCH', 'Fatura farklı bir taşıyıcı organizasyona bağlı.');
  } else if (target.carrierName && target.carrierName.trim() && target.carrierName.trim() !== 'Taşıyıcı atanmadı') {
    const normTarget = normalizeCounterpartyKey(target.carrierName);
    if (normTarget && inv.issuerNormalized !== normTarget) {
      operationConflict('INVOICE_COUNTERPARTY_MISMATCH', 'Fatura tedarikçisi gönderinin taşıyıcı/karşı taraf adıyla eşleşmiyor.');
    }
  }
}

/**
 * Validates that a baseline or correction Document is ACTIVE, VERIFIED,
 * bound to at least one transaction entity via DocumentLink, and carries
 * matching verifiedAmount, verifiedCurrency, and verifiedTaxBasis.
 */
export async function validateTrustedEvidenceDocument(
  tx: Prisma.TransactionClient,
  organizationId: string,
  docId: string,
  expected: {
    amount: Dec;
    currency: string;
    taxBasis: string;
    allowedEntityIds: readonly string[];
    label: string;
  },
) {
  const doc = await tx.document.findFirst({
    where: { organizationId, id: docId },
    select: {
      id: true,
      status: true,
      verificationStatus: true,
      verifiedAmount: true,
      verifiedCurrency: true,
      verifiedTaxBasis: true,
      links: { select: { entityId: true } },
    },
  });
  if (!doc || doc.status !== 'ACTIVE' || doc.verificationStatus !== 'VERIFIED') {
    operationConflict('BENCHMARK_EVIDENCE_REQUIRED', `${expected.label} belgesi aktif ve VERIFIED durumunda olmalıdır.`);
  }
  if (doc.verifiedAmount === null || !doc.verifiedCurrency || !doc.verifiedTaxBasis) {
    operationConflict(
      'BASELINE_AMOUNT_UNVERIFIED',
      `${expected.label} belgesinde doğrulanmış tutar, para birimi ve vergi bazı (verifiedAmount/Currency/TaxBasis) bulunmalıdır.`,
    );
  }
  if (doc.verifiedCurrency !== expected.currency || doc.verifiedTaxBasis !== expected.taxBasis) {
    operationConflict(
      'VERIFICATION_CURRENCY_MISMATCH',
      `${expected.label} belgesinin para birimi veya vergi bazı işlemle eşleşmiyor.`,
    );
  }
  if (decimal(doc.verifiedAmount.toString()).sub(expected.amount).abs().gt('0.01')) {
    operationConflict(
      'VERIFICATION_AMOUNT_MISMATCH',
      `${expected.label} belgesinin doğrulanmış tutarı belirtilen tutarla eşleşmiyor.`,
    );
  }
  const linkedIds = new Set(doc.links.map(l => l.entityId));
  if (!expected.allowedEntityIds.some(eid => linkedIds.has(eid))) {
    operationConflict(
      'EVIDENCE_NOT_LINKED_TO_TRANSACTION',
      `${expected.label} belgesi DocumentLink ile bu gönderi/rezervasyon/faturaya açıkça bağlanmamış.`,
    );
  }
  return doc;
}

/**
 * Validates that a correction invoice (CREDIT_NOTE or REPLACEMENT_INVOICE) is explicitly
 * linked to the original invoice via originalInvoiceId and matches supplier, carrier,
 * booking, direction, currency, taxBasis, and freight allocation ownership.
 */
export async function validateInvoiceCorrectionRelationship(
  tx: Prisma.TransactionClient,
  organizationId: string,
  origInv: AuthoritativeInvoiceRef,
  freightId: string,
  correctionInvoiceId: string,
  correctionType: 'CREDIT_NOTE' | 'REPLACEMENT_INVOICE',
): Promise<{ correctionInvoice: AuthoritativeInvoiceRef; correctionAmount: Dec }> {
  if (correctionInvoiceId === origInv.id) {
    operationConflict('VERIFICATION_CORRECTION_INVALID', 'Düzeltme faturası/alacak dekontu orijinal faturanın kendisi olamaz.');
  }
  const corr = await tx.documentInvoice.findFirst({
    where: { organizationId, id: correctionInvoiceId },
    include: { allocations: { include: { trip: { select: { freightId: true } } } } },
  });
  if (!corr || corr.status !== 'ACTIVE' || corr.direction !== 'PAYABLE') {
    operationConflict('VERIFICATION_CORRECTION_INVALID', 'Düzeltme faturası/alacak dekontu aktif ve PAYABLE olmalıdır.');
  }
  if (corr.originalInvoiceId !== origInv.id) {
    operationConflict('VERIFICATION_CORRECTION_UNLINKED', 'Düzeltme faturası/alacak dekontu orijinal faturaya (originalInvoiceId) bağlı değildir.');
  }
  if (corr.currency !== origInv.currency || corr.taxBasis !== origInv.taxBasis) {
    operationConflict('VERIFICATION_CURRENCY_MISMATCH', 'Düzeltme faturası para birimi veya vergi bazı orijinal faturayla eşleşmiyor.');
  }
  if (
    corr.issuerNormalized !== origInv.issuerNormalized ||
    (corr.carrierOrgId ?? null) !== (origInv.carrierOrgId ?? null) ||
    (corr.bookingId ?? null) !== (origInv.bookingId ?? null)
  ) {
    operationConflict('VERIFICATION_COUNTERPARTY_MISMATCH', 'Düzeltme faturası tedarikçi, taşıyıcı veya rezervasyon kimliği orijinal faturayla eşleşmiyor.');
  }
  if (correctionType === 'CREDIT_NOTE' && !corr.isCreditNote) {
    operationConflict('VERIFICATION_CORRECTION_INVALID', 'CREDIT_NOTE doğrulaması için belgenin isCreditNote=true olması zorunludur.');
  }
  if (correctionType === 'REPLACEMENT_INVOICE' && origInv.status !== 'VOIDED') {
    operationConflict('VERIFICATION_CORRECTION_INVALID', 'REPLACEMENT_INVOICE yalnızca VOIDED durumundaki orijinal faturalar için geçerlidir.');
  }
  const correctionAmount = resolveAuthoritativeInvoiceAmountForFreight(corr, freightId);
  return { correctionInvoice: corr, correctionAmount };
}
