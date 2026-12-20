import Decimal from 'decimal.js';
import type { InvoiceDirection, InvoicePaymentStatus } from '@freightos/contracts';
import { sha256Hex } from './hash';

export function normalizeInvoicePartyOrNumber(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[^a-zA-Z0-9\p{L}]/gu, '')
    .toUpperCase();
}

export function buildBoundedInvoiceExternalRef(params: {
  invoiceId?: string;
  issuerNormalized: string;
  invoiceNumberNormalized: string;
  currency: string;
  tripId: string;
  category: string;
}): string {
  const digest = sha256Hex(
    `${params.invoiceId ? `${params.invoiceId}|` : ''}${params.issuerNormalized}|${params.invoiceNumberNormalized}|${params.currency.toUpperCase()}`,
  ).slice(0, 24);
  return `INV:${digest}:${params.tripId}:${params.category}`;
}

export interface InvoiceAmountsValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateInvoiceTotals(params: {
  netAmount: string;
  taxAmount: string;
  grossAmount: string;
  paidAmount?: string;
}): InvoiceAmountsValidationResult {
  const errors: string[] = [];
  const net = new Decimal(params.netAmount);
  const tax = new Decimal(params.taxAmount);
  const gross = new Decimal(params.grossAmount);
  const paid = new Decimal(params.paidAmount ?? '0');

  if (net.isNegative() || tax.isNegative() || gross.isNegative()) {
    errors.push('INVOICE_AMOUNTS_MUST_BE_NON_NEGATIVE');
  }
  if (!net.add(tax).eq(gross)) {
    errors.push('INVOICE_NET_PLUS_TAX_MUST_EQUAL_GROSS');
  }
  if (paid.isNegative() || paid.gt(gross)) {
    errors.push('INVOICE_PAID_AMOUNT_OUT_OF_RANGE');
  }

  return { valid: errors.length === 0, errors };
}

export function computeInvoicePaymentStatus(params: {
  grossAmount: string;
  paidAmount: string;
  dueDate: string | null;
  todayUtc: string;
  isDisputed?: boolean;
}): InvoicePaymentStatus {
  if (params.isDisputed) return 'DISPUTED';
  const gross = new Decimal(params.grossAmount);
  const paid = new Decimal(params.paidAmount);
  if (paid.gte(gross) && gross.gt(0)) return 'PAID';
  if (paid.gt(0) && paid.lt(gross)) {
    if (params.dueDate && params.dueDate < params.todayUtc) return 'OVERDUE';
    return 'PARTIALLY_PAID';
  }
  if (params.dueDate && params.dueDate < params.todayUtc) return 'OVERDUE';
  return 'UNPAID';
}

export interface AllocationAmountItem {
  tripId: string;
  category: string;
  allocatedNetAmount: string;
  allocatedTaxAmount: string;
  allocatedGrossAmount: string;
}

export function validateInvoiceAllocations(params: {
  invoiceNet: string;
  invoiceTax: string;
  invoiceGross: string;
  existingAllocations: readonly AllocationAmountItem[];
  newAllocations: readonly AllocationAmountItem[];
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const seenKeys = new Set<string>(
    params.existingAllocations.map(a => `${a.tripId}:${a.category}`),
  );

  let sumNet = params.existingAllocations.reduce((acc, a) => acc.add(a.allocatedNetAmount), new Decimal(0));
  let sumTax = params.existingAllocations.reduce((acc, a) => acc.add(a.allocatedTaxAmount), new Decimal(0));
  let sumGross = params.existingAllocations.reduce((acc, a) => acc.add(a.allocatedGrossAmount), new Decimal(0));

  for (const alloc of params.newAllocations) {
    const net = new Decimal(alloc.allocatedNetAmount);
    const tax = new Decimal(alloc.allocatedTaxAmount);
    const gross = new Decimal(alloc.allocatedGrossAmount);
    if (net.isNegative() || tax.isNegative() || gross.isNegative() || gross.lte(0)) {
      errors.push(`ALLOCATION_NON_POSITIVE:${alloc.tripId}:${alloc.category}`);
    }
    if (!net.add(tax).eq(gross)) {
      errors.push(`ALLOCATION_NET_PLUS_TAX_MISMATCH:${alloc.tripId}:${alloc.category}`);
    }
    const key = `${alloc.tripId}:${alloc.category}`;
    if (seenKeys.has(key)) {
      errors.push(`DUPLICATE_INVOICE_TRIP_CATEGORY_ALLOCATION:${key}`);
    }
    seenKeys.add(key);
    sumNet = sumNet.add(net);
    sumTax = sumTax.add(tax);
    sumGross = sumGross.add(gross);
  }

  if (sumNet.gt(new Decimal(params.invoiceNet))) {
    errors.push('ALLOCATIONS_EXCEED_INVOICE_NET');
  }
  if (sumTax.gt(new Decimal(params.invoiceTax))) {
    errors.push('ALLOCATIONS_EXCEED_INVOICE_TAX');
  }
  if (sumGross.gt(new Decimal(params.invoiceGross))) {
    errors.push('ALLOCATIONS_EXCEED_INVOICE_GROSS');
  }

  return { valid: errors.length === 0, errors };
}

export function resolveFinanceEntryKindForInvoice(
  direction: InvoiceDirection,
  category: string,
): 'COST' | 'REVENUE' {
  if (direction === 'RECEIVABLE' || category === 'FREIGHT' || category === 'EXTRA_REVENUE') {
    return 'REVENUE';
  }
  return 'COST';
}
