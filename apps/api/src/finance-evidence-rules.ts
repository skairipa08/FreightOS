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

export const FINANCIAL_EVIDENCE_CATEGORIES: ReadonlySet<string> = new Set([
  'INVOICE',
  'TRANSPORT_CONTRACT',
  'WAYBILL',
  'FUEL_RECEIPT',
  'TOLL_RECEIPT',
  'OTHER',
]);

export const FINANCIAL_EVIDENCE_ENTITY_KINDS: ReadonlySet<string> = new Set([
  'FREIGHT',
  'BOOKING',
  'TRIP',
  'INVOICE',
  'FINANCE_ENTRY',
  'WAIT_DISPUTE',
]);

const PLACEHOLDER_CARRIER_NAMES = new Set([
  'Taşıyıcı atanmadı',
  'Belirsiz çoklu rezervasyon',
]);

export interface NetPayableResolution {
  amount: Dec | null;
  source:
    | 'ORIGINAL_ACTIVE'
    | 'CREDIT_NOTE_APPLIED'
    | 'REPLACEMENT_APPLIED'
    | 'EXCLUDED_VOIDED_NO_REPLACEMENT'
    | 'NO_INVOICE'
    | 'INVALID_CORRECTION';
  effectiveInvoice: AuthoritativeInvoiceRef | null;
  effectiveDate: Date | null;
  originalAmount: Dec | null;
  creditNoteAmount: Dec | null;
}

/**
 * Single authoritative net-payable calculation for a FinanceShipmentCost across
 * reconciliation, shipper overview/trends/breakdowns/exports, budgets, and Value Ledger.
 * - ACTIVE + no correction => authoritative original allocated amount.
 * - ACTIVE + CREDIT_NOTE => original allocated amount - credit note allocated amount (1,200 - 200 = 1,000).
 * - VOIDED/CANCELLED + valid linked ACTIVE REPLACEMENT_INVOICE => replacement allocated amount.
 * - VOIDED/CANCELLED without valid replacement => null (excluded from actual spending & budgets!).
 */
export function resolveNetPayableForShipmentCost(
  origInv: AuthoritativeInvoiceRef | null,
  correctionInv: AuthoritativeInvoiceRef | null,
  correctionType: string | null,
  freightId: string,
  options: { strict?: boolean } = {},
): NetPayableResolution {
  const empty: NetPayableResolution = {
    amount: null,
    source: 'NO_INVOICE',
    effectiveInvoice: null,
    effectiveDate: null,
    originalAmount: null,
    creditNoteAmount: null,
  };
  if (!origInv) return empty;

  const tryResolve = (inv: AuthoritativeInvoiceRef): Dec | null => {
    try {
      return resolveAuthoritativeInvoiceAmountForFreight(inv, freightId);
    } catch (err) {
      if (options.strict) throw err;
      return null;
    }
  };

  if (origInv.status === 'VOIDED' || origInv.status === 'CANCELLED') {
    const validAllocMode =
      correctionInv !== null &&
      ((origInv.allocations.length > 0) === (correctionInv.allocations.length > 0));
    const validReplacement =
      correctionType === 'REPLACEMENT_INVOICE' &&
      correctionInv !== null &&
      correctionInv.status === 'ACTIVE' &&
      correctionInv.direction === 'PAYABLE' &&
      !correctionInv.isCreditNote &&
      correctionInv.originalInvoiceId === origInv.id &&
      correctionInv.currency === origInv.currency &&
      correctionInv.taxBasis === origInv.taxBasis &&
      correctionInv.issuerNormalized === origInv.issuerNormalized &&
      (correctionInv.carrierOrgId ?? null) === (origInv.carrierOrgId ?? null) &&
      (correctionInv.bookingId ?? null) === (origInv.bookingId ?? null) &&
      validAllocMode;

    if (!validReplacement || !correctionInv) {
      return { ...empty, source: 'EXCLUDED_VOIDED_NO_REPLACEMENT' };
    }
    const replAmt = tryResolve(correctionInv);
    if (replAmt === null) return { ...empty, source: 'INVALID_CORRECTION' };
    const origAmt = tryResolve(origInv);
    return {
      amount: replAmt,
      source: 'REPLACEMENT_APPLIED',
      effectiveInvoice: correctionInv,
      effectiveDate: correctionInv.invoiceDate,
      originalAmount: origAmt,
      creditNoteAmount: null,
    };
  }

  if (origInv.status !== 'ACTIVE') {
    return { ...empty, source: 'EXCLUDED_VOIDED_NO_REPLACEMENT' };
  }

  const origAmt = tryResolve(origInv);
  if (origAmt === null) return { ...empty, source: 'INVALID_CORRECTION' };

  if (correctionType === 'CREDIT_NOTE' && correctionInv) {
    const validAllocMode = (origInv.allocations.length > 0) === (correctionInv.allocations.length > 0);
    const validCn =
      correctionInv.status === 'ACTIVE' &&
      correctionInv.direction === 'PAYABLE' &&
      correctionInv.isCreditNote &&
      correctionInv.originalInvoiceId === origInv.id &&
      correctionInv.currency === origInv.currency &&
      correctionInv.taxBasis === origInv.taxBasis &&
      correctionInv.issuerNormalized === origInv.issuerNormalized &&
      (correctionInv.carrierOrgId ?? null) === (origInv.carrierOrgId ?? null) &&
      (correctionInv.bookingId ?? null) === (origInv.bookingId ?? null) &&
      validAllocMode;

    if (!validCn) {
      if (options.strict) {
        operationConflict('VERIFICATION_CORRECTION_INVALID', 'Alacak dekontu (CREDIT_NOTE) orijinal fatura ile tutarlı değil.');
      }
      return {
        amount: null,
        source: 'INVALID_CORRECTION',
        effectiveInvoice: null,
        effectiveDate: null,
        originalAmount: origAmt,
        creditNoteAmount: null,
      };
    }
    const cnAmt = tryResolve(correctionInv);
    if (cnAmt === null) return { ...empty, source: 'INVALID_CORRECTION', originalAmount: origAmt };
    const net = origAmt.sub(cnAmt);
    if (cnAmt.lte(0) || net.lt(0)) {
      if (options.strict) {
        operationConflict('VERIFICATION_CORRECTION_INVALID', 'Alacak dekontu tutarı geçersiz veya orijinal faturayı aşıyor.');
      }
      return {
        amount: null,
        source: 'INVALID_CORRECTION',
        effectiveInvoice: null,
        effectiveDate: null,
        originalAmount: origAmt,
        creditNoteAmount: cnAmt,
      };
    }
    return {
      amount: net,
      source: 'CREDIT_NOTE_APPLIED',
      effectiveInvoice: origInv,
      effectiveDate: correctionInv.invoiceDate,
      originalAmount: origAmt,
      creditNoteAmount: cnAmt,
    };
  }

  return {
    amount: origAmt,
    source: 'ORIGINAL_ACTIVE',
    effectiveInvoice: origInv,
    effectiveDate: origInv.invoiceDate,
    originalAmount: origAmt,
    creditNoteAmount: null,
  };
}

/**
 * Enforces strict booking, carrier/counterparty, and direction consistency
 * identically across upsertShipmentCost, reconcileShipmentCost, correctShipmentCost,
 * and Value Ledger verification (INVOICE / BOOKING / MANUAL_EVIDENCE).
 * FAIL CLOSED when carrier/counterparty identity is absent or a placeholder!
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
  // Exact carrier/counterparty consistency (FAIL CLOSED when missing or placeholder).
  if (target.carrierOrgId) {
    if (!inv.carrierOrgId || inv.carrierOrgId !== target.carrierOrgId) {
      operationConflict('INVOICE_CARRIER_MISMATCH', 'Fatura taşıyıcı kimliği (carrierOrgId) gönderi/rezervasyon taşıyıcısıyla eşleşmiyor.');
    }
  } else if (inv.carrierOrgId) {
    operationConflict('INVOICE_CARRIER_MISMATCH', 'Fatura farklı bir taşıyıcı organizasyona bağlı.');
  } else {
    const rawName = target.carrierName?.trim() ?? '';
    const normTarget = rawName && !PLACEHOLDER_CARRIER_NAMES.has(rawName) ? normalizeCounterpartyKey(rawName) : '';
    if (!normTarget) {
      operationConflict(
        'INVOICE_COUNTERPARTY_REQUIRED',
        'Fatura ilişkilendirmesi için doğrulanabilir taşıyıcı/karşı taraf kimliği (carrierOrgId veya geçerli carrierName) zorunludur.',
      );
    }
    if (inv.issuerNormalized !== normTarget) {
      operationConflict('INVOICE_COUNTERPARTY_MISMATCH', 'Fatura tedarikçisi gönderinin taşıyıcı/karşı taraf adıyla eşleşmiyor.');
    }
  }
}

/**
 * Validates that a baseline or correction Document is ACTIVE, VERIFIED with valid
 * reviewer provenance, belongs to an eligible financial evidence category, is bound
 * to at least one transaction entity via DocumentLink, and carries matching
 * verifiedAmount, verifiedCurrency, and verifiedTaxBasis.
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
      category: true,
      status: true,
      verificationStatus: true,
      verificationSourceLevel: true,
      verifiedById: true,
      verifiedAt: true,
      verifiedAmount: true,
      verifiedCurrency: true,
      verifiedTaxBasis: true,
      links: { select: { entityKind: true, entityId: true } },
    },
  });
  if (!doc || doc.status !== 'ACTIVE' || doc.verificationStatus !== 'VERIFIED') {
    operationConflict('BENCHMARK_EVIDENCE_REQUIRED', `${expected.label} belgesi aktif ve VERIFIED durumunda olmalıdır.`);
  }
  if (!FINANCIAL_EVIDENCE_CATEGORIES.has(doc.category)) {
    operationConflict('INVALID_FINANCIAL_EVIDENCE_CATEGORY', `${expected.label} belgesinin kategorisi (${doc.category}) finansal kanıt olarak kullanılamaz.`);
  }
  if (doc.verificationSourceLevel === 'NONE' || !doc.verifiedById || !doc.verifiedAt) {
    operationConflict('INVALID_VERIFICATION_PROVENANCE', `${expected.label} belgesinde geçerli doğrulama kaynağı/doğrulayan bilgisi (verificationSourceLevel/verifiedById/verifiedAt) eksik.`);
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
  const hasValidLink = doc.links.some(
    l => FINANCIAL_EVIDENCE_ENTITY_KINDS.has(l.entityKind) && expected.allowedEntityIds.includes(l.entityId),
  );
  if (!hasValidLink) {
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
  if (correctionType === 'REPLACEMENT_INVOICE' && corr.isCreditNote) {
    operationConflict('VERIFICATION_CORRECTION_INVALID', 'Alacak dekontu (isCreditNote=true) yenileme faturası olarak kullanılamaz.');
  }
  if (correctionType === 'REPLACEMENT_INVOICE' && origInv.status !== 'VOIDED') {
    operationConflict('VERIFICATION_CORRECTION_INVALID', 'REPLACEMENT_INVOICE yalnızca VOIDED durumundaki orijinal faturalar için geçerlidir.');
  }
  // Symmetric allocation-mode consistency (never allow unallocated correction against allocated original!).
  if ((origInv.allocations.length > 0) !== (corr.allocations.length > 0)) {
    operationConflict(
      origInv.allocations.length > 0 ? 'CORRECTION_ALLOCATION_REQUIRED' : 'CORRECTION_ALLOCATION_MODE_MISMATCH',
      'Düzeltme/alacak dekontunun tahsis modu orijinal faturayla birebir aynı olmalıdır.',
    );
  }
  const correctionAmount = resolveAuthoritativeInvoiceAmountForFreight(corr, freightId);
  return { correctionInvoice: corr, correctionAmount };
}

/**
 * Symmetric correction allocation integrity check shared by createAndReconcileInvoice
 * and reconcileExistingInvoice for BOTH CREDIT_NOTE and REPLACEMENT_INVOICE.
 * - Enforces allocation-mode consistency (allocated <-> allocated, unallocated <-> unallocated).
 * - Enforces matching tripId and freightId ownership within the tenant.
 * - Reconciles allocation totals strictly against the correction invoice net/tax/gross amounts.
 * - Enforces cumulative per-trip net and gross limits across all active credit notes.
 */
export async function validateCorrectionAllocations(
  tx: Prisma.TransactionClient,
  organizationId: string,
  orig: {
    id: string;
    netAmount: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    grossAmount: Prisma.Decimal;
    allocations: ReadonlyArray<{
      tripId: string;
      allocatedNetAmount: Prisma.Decimal;
      allocatedTaxAmount: Prisma.Decimal;
      allocatedGrossAmount: Prisma.Decimal;
    }>;
  },
  correction: {
    id?: string;
    isCreditNote: boolean;
    netAmount: Prisma.Decimal | string;
    taxAmount: Prisma.Decimal | string;
    grossAmount: Prisma.Decimal | string;
  },
  candidateAllocations: ReadonlyArray<{
    tripId: string;
    allocatedNetAmount: Prisma.Decimal | string;
    allocatedTaxAmount: Prisma.Decimal | string;
    allocatedGrossAmount: Prisma.Decimal | string;
  }>,
) {
  const origHasAllocs = orig.allocations.length > 0;
  const corrHasAllocs = candidateAllocations.length > 0;

  if (origHasAllocs && !corrHasAllocs) {
    operationConflict(
      'CORRECTION_ALLOCATION_REQUIRED',
      'Orijinal fatura seferlere tahsis edildiği için düzeltme/alacak dekontu da sefer bazlı tahsis içermelidir; tam fatura tutarına düşülemez.',
    );
  }
  if (!origHasAllocs && corrHasAllocs) {
    operationConflict(
      'CORRECTION_ALLOCATION_MODE_MISMATCH',
      'Orijinal fatura seferlere tahsis edilmediği için düzeltme/alacak dekontu tahsisli oluşturulamaz.',
    );
  }
  if (!origHasAllocs && !corrHasAllocs) return;

  // Validate allocation totals strictly match correction invoice net/tax/gross.
  const sumNet = candidateAllocations.reduce((s, a) => s.add(a.allocatedNetAmount.toString()), decimal(0));
  const sumTax = candidateAllocations.reduce((s, a) => s.add(a.allocatedTaxAmount.toString()), decimal(0));
  const sumGross = candidateAllocations.reduce((s, a) => s.add(a.allocatedGrossAmount.toString()), decimal(0));
  if (
    sumNet.sub(correction.netAmount.toString()).abs().gt('0.0001') ||
    sumTax.sub(correction.taxAmount.toString()).abs().gt('0.0001') ||
    sumGross.sub(correction.grossAmount.toString()).abs().gt('0.0001')
  ) {
    operationConflict(
      'CORRECTION_ALLOCATION_TOTAL_MISMATCH',
      'Düzeltme/alacak dekontu tahsis toplamları fatura net/vergi/brüt tutarlarıyla birebir eşit olmalıdır.',
    );
  }

  // Verify tenant-owned trips & exact freightId/tripId matching with original invoice.
  const allTripIds = [...new Set([...orig.allocations.map(a => a.tripId), ...candidateAllocations.map(a => a.tripId)])];
  const trips = await tx.trip.findMany({
    where: { organizationId, id: { in: allTripIds } },
    select: { id: true, freightId: true },
  });
  const tripFreightById = new Map(trips.map(t => [t.id, t.freightId]));

  const origTripNet = new Map<string, Dec>();
  const origTripGross = new Map<string, Dec>();
  for (const a of orig.allocations) {
    origTripNet.set(a.tripId, (origTripNet.get(a.tripId) ?? decimal(0)).add(a.allocatedNetAmount.toString()));
    origTripGross.set(a.tripId, (origTripGross.get(a.tripId) ?? decimal(0)).add(a.allocatedGrossAmount.toString()));
  }

  const newTripNet = new Map<string, Dec>();
  const newTripGross = new Map<string, Dec>();
  for (const a of candidateAllocations) {
    if (!tripFreightById.has(a.tripId)) {
      operationConflict('CORRECTION_TRIP_MISMATCH', 'Tahsis edilen sefer bu organizasyonda bulunamadı.');
    }
    if (!origTripGross.has(a.tripId)) {
      operationConflict('CORRECTION_TRIP_MISMATCH', 'Düzeltme/alacak dekontu yalnızca orijinal faturanın tahsis edildiği seferlere bağlanabilir.');
    }
    newTripNet.set(a.tripId, (newTripNet.get(a.tripId) ?? decimal(0)).add(a.allocatedNetAmount.toString()));
    newTripGross.set(a.tripId, (newTripGross.get(a.tripId) ?? decimal(0)).add(a.allocatedGrossAmount.toString()));
  }

  // Ensure freight ownership consistency across replacement/credit note trips.
  const origFreightSet = new Set(orig.allocations.map(a => tripFreightById.get(a.tripId)).filter((x): x is string => Boolean(x)));
  for (const a of candidateAllocations) {
    const fId = tripFreightById.get(a.tripId);
    if (fId && origFreightSet.size > 0 && !origFreightSet.has(fId)) {
      operationConflict('CORRECTION_FREIGHT_MISMATCH', 'Düzeltme/alacak dekontu tahsisinin yük (freightId) kimliği orijinal faturayla eşleşmiyor.');
    }
  }

  // Enforce cumulative per-trip credit note limits across ALL active credit notes on this original invoice.
  if (correction.isCreditNote) {
    const priorCnAllocs = await tx.invoiceTripAllocation.findMany({
      where: {
        organizationId,
        invoice: {
          originalInvoiceId: orig.id,
          isCreditNote: true,
          status: 'ACTIVE',
          ...(correction.id ? { id: { not: correction.id } } : {}),
        },
      },
      select: { tripId: true, allocatedNetAmount: true, allocatedGrossAmount: true },
    });
    const priorTripNet = new Map<string, Dec>();
    const priorTripGross = new Map<string, Dec>();
    for (const pa of priorCnAllocs) {
      priorTripNet.set(pa.tripId, (priorTripNet.get(pa.tripId) ?? decimal(0)).add(pa.allocatedNetAmount.toString()));
      priorTripGross.set(pa.tripId, (priorTripGross.get(pa.tripId) ?? decimal(0)).add(pa.allocatedGrossAmount.toString()));
    }
    for (const [tripId, addGross] of newTripGross.entries()) {
      const addNet = newTripNet.get(tripId) ?? decimal(0);
      const cumGross = (priorTripGross.get(tripId) ?? decimal(0)).add(addGross);
      const cumNet = (priorTripNet.get(tripId) ?? decimal(0)).add(addNet);
      const maxGross = origTripGross.get(tripId)!;
      const maxNet = origTripNet.get(tripId)!;
      if (cumGross.gt(maxGross) || cumNet.gt(maxNet)) {
        operationConflict(
          'CREDIT_NOTE_TRIP_LIMIT_EXCEEDED',
          'Bu sefere kesilen kümülatif alacak dekontu tahsis toplamı orijinal fatura tahsis limitini aşıyor.',
        );
      }
    }
  }
}

export interface CorrectedInvoiceBalance {
  isCreditNote: boolean;
  originalGross: Dec;
  creditedGross: Dec;
  effectiveGross: Dec;
  paidAmount: Dec;
  outstanding: Dec;
}

/**
 * Single authoritative payable/receivable balance calculation shared across
 * DocumentReconciliationService (payment cap, status, list) and FinanceFleetService
 * (cash flow, aging, forecasts, executive totals).
 * - Credit notes NEVER create independent payable/receivable balances (outstanding = 0).
 * - Active credit notes linked via originalInvoiceId reduce the original invoice liability:
 *   e.g. 1,200 original - 200 credit note = 1,000 outstanding; after 450 payment = 550 outstanding.
 * - Credit notes are NEVER cash refunds without an actual refund transaction.
 */
export function computeCorrectedInvoiceBalance(
  inv: {
    id: string;
    status: string;
    direction: string;
    currency: string;
    grossAmount: Prisma.Decimal | string | number;
    paidAmount: Prisma.Decimal | string | number;
    isCreditNote: boolean;
  },
  activeCreditNotes: ReadonlyArray<{
    originalInvoiceId: string | null;
    status: string;
    direction: string;
    currency: string;
    grossAmount: Prisma.Decimal | string | number;
    isCreditNote: boolean;
  }>,
  activePaymentsSum?: Dec,
): CorrectedInvoiceBalance {
  const originalGross = decimal(inv.grossAmount.toString());
  const storedPaid = decimal(inv.paidAmount.toString());
  const paidAmount = activePaymentsSum && activePaymentsSum.gt(storedPaid) ? activePaymentsSum : storedPaid;

  if (inv.isCreditNote) {
    return {
      isCreditNote: true,
      originalGross,
      creditedGross: decimal(0),
      effectiveGross: decimal(0),
      paidAmount: decimal(0),
      outstanding: decimal(0),
    };
  }

  const creditedGross = activeCreditNotes
    .filter(
      cn =>
        cn.status === 'ACTIVE' &&
        cn.isCreditNote &&
        cn.originalInvoiceId === inv.id &&
        cn.direction === inv.direction &&
        cn.currency === inv.currency,
    )
    .reduce((sum, cn) => sum.add(cn.grossAmount.toString()), decimal(0));

  const effectiveGrossRaw = originalGross.sub(creditedGross);
  const effectiveGross = effectiveGrossRaw.lt(0) ? decimal(0) : effectiveGrossRaw;

  if (inv.status !== 'ACTIVE') {
    return {
      isCreditNote: false,
      originalGross,
      creditedGross,
      effectiveGross: decimal(0),
      paidAmount,
      outstanding: decimal(0),
    };
  }

  const outstandingRaw = effectiveGross.sub(paidAmount);
  const outstanding = outstandingRaw.lt(0) ? decimal(0) : outstandingRaw;

  return {
    isCreditNote: false,
    originalGross,
    creditedGross,
    effectiveGross,
    paidAmount,
    outstanding,
  };
}

/**
 * Reverses active ValueLedgerEvent rows backed by a specific Document (baselineDocumentId,
 * correctionDocumentId, or baselineSource.evidenceDocumentId), preserving immutable history.
 */
export async function reverseValueLedgerEventsForDocument(
  tx: Prisma.TransactionClient,
  organizationId: string,
  documentId: string,
  userId: string,
  reason: string,
  onReversed?: (eventId: string) => Promise<void>,
): Promise<number> {
  const linkedCosts = await tx.financeShipmentCost.findMany({
    where: {
      organizationId,
      OR: [{ baselineDocumentId: documentId }, { correctionDocumentId: documentId }],
    },
    select: { invoiceId: true, correctionInvoiceId: true, bookingId: true },
  });
  const conds: Prisma.ValueLedgerEventWhereInput[] = [
    { baselineSource: { path: ['evidenceDocumentId'], equals: documentId } },
    { baselineSource: { path: ['correctionDocumentId'], equals: documentId } },
  ];
  for (const sc of linkedCosts) {
    if (sc.invoiceId) {
      conds.push({ sourceKind: 'INVOICE', sourceId: sc.invoiceId });
      conds.push({ sourceKind: 'MANUAL_EVIDENCE', sourceId: sc.invoiceId });
      conds.push({ baselineSource: { path: ['evidenceInvoiceId'], equals: sc.invoiceId } });
    }
    if (sc.correctionInvoiceId) {
      conds.push({ sourceKind: 'INVOICE', sourceId: sc.correctionInvoiceId });
      conds.push({ baselineSource: { path: ['correctionInvoiceId'], equals: sc.correctionInvoiceId } });
    }
    if (sc.bookingId) {
      conds.push({ sourceKind: 'BOOKING', sourceId: sc.bookingId });
    }
  }
  const active = await tx.valueLedgerEvent.findMany({
    where: { organizationId, reversedAt: null, OR: conds },
    select: { id: true },
  });
  if (active.length === 0) return 0;
  const now = new Date();
  const safeReason = reason.slice(0, 240);
  for (const ev of active) {
    await tx.valueLedgerEvent.update({
      where: { id: ev.id },
      data: { reversedAt: now, reversalReason: safeReason, reversedBy: userId },
    });
    if (onReversed) await onReversed(ev.id);
  }
  return active.length;
}

/**
 * Reverses active ValueLedgerEvent rows backed by a voided/invalidated DocumentInvoice
 * (direct source, manual evidence link, correction invoice link, or booking cost link).
 */
export async function reverseValueLedgerEventsForInvoice(
  tx: Prisma.TransactionClient,
  organizationId: string,
  invoiceId: string,
  originalInvoiceId: string | null,
  userId: string,
  reason: string,
  onReversed?: (eventId: string) => Promise<void>,
): Promise<number> {
  const targetInvIds = [invoiceId, ...(originalInvoiceId ? [originalInvoiceId] : [])];
  const linkedCosts = await tx.financeShipmentCost.findMany({
    where: {
      organizationId,
      OR: [{ invoiceId: { in: targetInvIds } }, { correctionInvoiceId: { in: targetInvIds } }],
    },
    select: { bookingId: true },
  });
  const conds: Prisma.ValueLedgerEventWhereInput[] = [];
  for (const tid of targetInvIds) {
    conds.push({ sourceKind: 'INVOICE', sourceId: tid });
    conds.push({ sourceKind: 'MANUAL_EVIDENCE', sourceId: tid });
    conds.push({ baselineSource: { path: ['evidenceInvoiceId'], equals: tid } });
    conds.push({ baselineSource: { path: ['correctionInvoiceId'], equals: tid } });
  }
  for (const sc of linkedCosts) {
    if (sc.bookingId) {
      conds.push({ sourceKind: 'BOOKING', sourceId: sc.bookingId });
    }
  }
  const active = await tx.valueLedgerEvent.findMany({
    where: { organizationId, reversedAt: null, OR: conds },
    select: { id: true },
  });
  if (active.length === 0) return 0;
  const now = new Date();
  const safeReason = reason.slice(0, 240);
  for (const ev of active) {
    await tx.valueLedgerEvent.update({
      where: { id: ev.id },
      data: { reversedAt: now, reversalReason: safeReason, reversedBy: userId },
    });
    if (onReversed) await onReversed(ev.id);
  }
  return active.length;
}
