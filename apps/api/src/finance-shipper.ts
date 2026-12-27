import {
  Body,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  budgetScopeKindSchema,
  budgetViewSchema,
  correctShipmentCostSchema,
  createBudgetSchema,
  dateRangeQuerySchema,
  financeCurrency,
  idSchema,
  periodSchema,
  reconcileShipmentCostSchema,
  shipperCarrierComparisonRowSchema,
  shipperOverviewResponseSchema,
  shipperShipmentRowSchema,
  updateBudgetSchema,
  upsertShipmentCostSchema,
} from '@freightos/contracts';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { OrganizationAccess } from './authorization';
import { decimal, money } from './cpie';
import { buildFinanceExcelBuffer, buildFinancePdfBuffer } from './finance-export';
import {
  resolveAuthoritativeInvoiceAmountForFreight,
  resolveNetPayableForShipmentCost,
  validateInvoiceCorrectionRelationship,
  validateInvoiceCounterpartyAndBooking,
  validateTrustedEvidenceDocument,
} from './finance-evidence-rules';
import { FinanceFxResolver } from './finance-fx';
import {
  buildShipperInsights,
  classifyCostBucket,
  decodeIndexCursor,
  defaultDateRange,
  D_ZERO,
  encodeIndexCursor,
  listPeriodsBetween,
  safeDiv,
  safePct,
  type Dec,
} from './finance-intelligence-rules';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore } from './operations-store';

const scoped = { auth: true, scoped: true, errors: [409] };
const Id = () => Param('id', new SchemaPipe(idSchema));
type Currency = z.infer<typeof financeCurrency>;

const budgetQuerySchema = z.strictObject({
  period: periodSchema.optional(),
  scopeKind: budgetScopeKindSchema.optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
});

const shipmentsQuerySchema = dateRangeQuerySchema.extend({
  carrierName: z.string().trim().max(120).optional(),
  corridorKey: z.string().trim().max(120).optional(),
  status: z.enum(['CONTRACTED', 'INVOICED', 'RECONCILED', 'DISPUTED']).optional(),
  cursor: z.string().max(240).optional(),
  limit: z.string().regex(/^(?:[1-9]|[1-9][0-9]|1[0-9]{2}|200)$/).transform(Number).optional().default(50),
});

const exportQuerySchema = dateRangeQuerySchema.extend({
  format: z.enum(['xlsx', 'pdf']).default('xlsx'),
});

@Injectable()
export class FinanceShipperService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
  ) {}

  private async resolveTargetCurrency(organizationId: string, requested?: Currency): Promise<Currency> {
    if (requested) return requested;
    const org = await this.store.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } });
    const parsed = financeCurrency.safeParse(org?.currency);
    return parsed.success ? parsed.data : 'EUR';
  }

  /**
   * Loads shipper-side shipments strictly from the shipper's OWN records:
   * FreightListing, MarketplaceListing/TransportBooking, FinanceShipmentCost, DocumentInvoice.
   * NEVER queries another carrier's FinanceEntry, FinancialEstimate, or private cost tables!
   */
  private async loadShipments(organizationId: string, fromDate: string, toDate: string, targetCurrency: Currency, taxBasis: 'NET' | 'GROSS') {
    const fromUtc = new Date(`${fromDate}T00:00:00Z`);
    const toUtc = new Date(`${toDate}T23:59:59.999Z`);
    const periods = listPeriodsBetween(fromDate, toDate);

    const [freights, persistedCosts, valueEvents, budgets, fx] = await Promise.all([
      this.store.db.freightListing.findMany({
        where: { organizationId, pickupDate: { gte: fromUtc, lte: toUtc }, status: { not: 'ARCHIVED' } },
        select: {
          id: true,
          originCity: true,
          destinationCity: true,
          cargo: true,
          pickupDate: true,
          weightKg: true,
          rateAmount: true,
          currency: true,
          marketListings: { where: { organizationId },
            select: {
              id: true,
              bookings: {
                where: { status: 'CONFIRMED' },
                select: {
                  id: true,
                  status: true,
                  carrierId: true,
                  carrier: { select: { id: true, name: true } },
                  snapshot: true,
                },
              },
            },
          },
        },
      }),
      this.store.db.financeShipmentCost.findMany({
        where: { organizationId },
        include: {
          booking: {
            select: {
              id: true,
              status: true,
              carrierId: true,
              carrier: { select: { id: true, name: true } },
              snapshot: true,
            },
          },
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              status: true,
              direction: true,
              currency: true,
              taxBasis: true,
              netAmount: true,
              grossAmount: true,
              bookingId: true,
              carrierOrgId: true,
              issuerNormalized: true,
              originalInvoiceId: true,
              isCreditNote: true,
              invoiceDate: true,
              paymentStatus: true,
              allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } },
            },
          },
          correctionInvoice: {
            select: {
              id: true,
              invoiceNumber: true,
              status: true,
              direction: true,
              currency: true,
              taxBasis: true,
              netAmount: true,
              grossAmount: true,
              bookingId: true,
              carrierOrgId: true,
              issuerNormalized: true,
              originalInvoiceId: true,
              isCreditNote: true,
              invoiceDate: true,
              paymentStatus: true,
              allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } },
            },
          },
        },
      }),
      this.store.db.valueLedgerEvent.findMany({
        where: { organizationId, reversedAt: null, period: { in: periods } },
        select: { eventKind: true, confidence: true, impactAmount: true, currency: true, period: true, occurredOn: true },
      }),
      this.store.db.financeBudget.findMany({
        where: { organizationId, archivedAt: null, period: { in: periods } },
      }),
      FinanceFxResolver.load(this.store.db, fromDate, toDate),
    ]);

    // Deterministic freightId + bookingId mapping (never overwrite multiple bookings!).
    const costsByFreight = new Map<string, (typeof persistedCosts)[number][]>();
    for (const c of persistedCosts) {
      const list = costsByFreight.get(c.freightId) ?? [];
      list.push(c);
      costsByFreight.set(c.freightId, list);
    }

    const unconvertedCurrencies = new Set<string>();
    const warnings = new Set<string>();

    const rows = [];
    for (const f of freights) {
      const savedList = costsByFreight.get(f.id) ?? [];
      const confirmedBookings = f.marketListings.flatMap(listing => listing.bookings);
      const pickupDate = f.pickupDate.toISOString().slice(0, 10);

      // If multiple confirmed bookings exist without explicit FinanceShipmentCost rows, emit them individually or flag AMBIGUOUS_BOOKING.
      const entriesToBuild: Array<{ saved?: (typeof persistedCosts)[number]; booking?: (typeof confirmedBookings)[number]; ambiguous: boolean }> =
        savedList.length > 0
          ? savedList.map(saved => ({
              saved,
              booking: saved.bookingId
                ? (confirmedBookings.find(b => b.id === saved.bookingId) ?? saved.booking ?? undefined)
                : (confirmedBookings.length === 1 ? confirmedBookings[0] : undefined),
              ambiguous: !saved.bookingId && confirmedBookings.length > 1,
            }))
          : confirmedBookings.length > 1
            ? [{ saved: undefined, booking: undefined, ambiguous: true }]
            : [{ saved: undefined, booking: confirmedBookings[0], ambiguous: false }];

      for (const { saved, booking, ambiguous } of entriesToBuild) {
        if (ambiguous) warnings.add('AMBIGUOUS_BOOKING_SELECTION');
        const corridorKey = saved?.corridorKey || `${f.originCity} → ${f.destinationCity}`;
        const srcCurrency = saved?.currency ?? f.currency;
        const agreedSourceCurrency = saved ? saved.currency : f.currency;
        const effectiveTaxBasis = (saved?.taxBasis as 'NET' | 'GROSS' | undefined) ?? taxBasis;
        const taxBasisMismatch = effectiveTaxBasis !== taxBasis;
        if (taxBasisMismatch) warnings.add('TAX_BASIS_MISMATCH_EXCLUDED');

        let fxMissing = false;
        const agreedRaw = saved ? decimal(saved.agreedAmount.toString()) : decimal(f.rateAmount.toString());
        const agreedConv = fx.convert(agreedRaw, agreedSourceCurrency, targetCurrency, pickupDate);
        if (!agreedConv) {
          unconvertedCurrencies.add(agreedSourceCurrency);
          fxMissing = true;
        }
        const agreed = agreedConv ? agreedConv.value.toDecimalPlaces(4) : agreedRaw;

        let invoiced: Dec | null = null;
        let effectivePaymentStatus: string | null = null;
        const netPayable = saved?.invoice
          ? resolveNetPayableForShipmentCost(
              saved.invoice,
              saved.correctionInvoice ?? null,
              saved.correctionType ?? null,
              f.id,
              { strict: false },
            )
          : null;
        if (netPayable?.source === 'EXCLUDED_VOIDED_NO_REPLACEMENT') {
          warnings.add('VOIDED_INVOICE_EXCLUDED');
        } else if (netPayable?.source === 'INVALID_CORRECTION') {
          warnings.add('INVALID_INVOICE_CORRECTION_EXCLUDED');
        }
        const effectiveInv = netPayable?.effectiveInvoice ?? null;
        if (effectiveInv && effectiveInv.bookingId && saved?.bookingId && effectiveInv.bookingId !== saved.bookingId) {
          warnings.add('INVOICE_BOOKING_MISMATCH');
        }
        if (netPayable?.amount !== null && netPayable?.amount !== undefined && effectiveInv) {
          const invCur = effectiveInv.currency;
          const conv = fx.convert(netPayable.amount, invCur, targetCurrency, pickupDate);
          if (!conv) {
            unconvertedCurrencies.add(invCur);
            fxMissing = true;
          } else {
            invoiced = conv.value.toDecimalPlaces(4);
          }
          effectivePaymentStatus =
            netPayable.source === 'REPLACEMENT_APPLIED'
              ? (saved?.correctionInvoice?.paymentStatus ?? null)
              : (saved?.invoice?.paymentStatus ?? null);
        }

        let addCharges = D_ZERO;
        if (saved?.additionalChargesAmount && decimal(saved.additionalChargesAmount.toString()).gt(0)) {
          const conv = fx.convert(saved.additionalChargesAmount, srcCurrency, targetCurrency, pickupDate);
          if (!conv) {
            unconvertedCurrencies.add(srcCurrency);
            fxMissing = true;
          } else {
            addCharges = conv.value.toDecimalPlaces(4);
          }
        }

        const totalCarrierCost = (invoiced ?? agreed).add(addCharges);
        const discrepancy = (!fxMissing && invoiced !== null) ? invoiced.add(addCharges).sub(agreed) : null;

        // CRITICAL: goodsValue is NEVER treated as shipment revenue or profit!
        const goodsValue = saved?.goodsValue
          ? fx.convert(saved.goodsValue, srcCurrency, targetCurrency, pickupDate)?.value.toDecimalPlaces(4) ?? null
          : null;
        const authorizedRevenue = saved?.authorizedRevenueAmount
          ? fx.convert(saved.authorizedRevenueAmount, srcCurrency, targetCurrency, pickupDate)?.value.toDecimalPlaces(4) ?? null
          : null;
        const shipmentMargin = (!fxMissing && authorizedRevenue !== null) ? authorizedRevenue.sub(totalCarrierCost) : null;

        const benchmark = saved?.contractedBenchmarkAmount
          ? fx.convert(saved.contractedBenchmarkAmount, srcCurrency, targetCurrency, pickupDate)?.value.toDecimalPlaces(4) ?? null
          : null;

        const weightTonnes = decimal(f.weightKg).div(1000);
        const palletCount = saved?.palletCount ?? null;
        const costStatus: 'FULL' | 'PARTIAL' | 'FX_MISSING' | 'AMBIGUOUS_BOOKING' | 'TAX_BASIS_MISMATCH' =
          taxBasisMismatch ? 'TAX_BASIS_MISMATCH'
          : fxMissing ? 'FX_MISSING'
          : ambiguous ? 'AMBIGUOUS_BOOKING'
          : invoiced !== null ? 'FULL'
          : 'PARTIAL';
        // CRITICAL: An unbooked FreightListing asking price (no confirmed booking, no saved cost, no invoice)
        // is PLANNED_OPPORTUNITY — NEVER a contractual commitment or actual spending!
        const commitmentStatus: 'ACTUAL_INVOICED' | 'COMMITTED' | 'PLANNED_OPPORTUNITY' =
          invoiced !== null ? 'ACTUAL_INVOICED'
          : (saved || booking) ? 'COMMITTED'
          : 'PLANNED_OPPORTUNITY';

        rows.push({
          id: saved?.id ?? (booking ? `${f.id}:${booking.id}` : f.id),
          freightId: f.id,
          bookingId: saved?.bookingId ?? booking?.id ?? null,
          invoiceId: saved?.invoiceId ?? null,
          carrierOrgId: saved?.carrierOrgId ?? booking?.carrierId ?? null,
          carrierName: saved?.carrierName ?? booking?.carrier.name ?? (ambiguous ? 'Belirsiz çoklu rezervasyon' : 'Taşıyıcı atanmadı'),
          corridorKey,
          facilityLabel: saved?.facilityLabel ?? null,
          cargoCategory: saved?.cargoCategory ?? f.cargo,
          pickupDate,
          weightKg: f.weightKg,
          palletCount,
          currency: fxMissing ? (srcCurrency as Currency) : targetCurrency,
          taxBasis: effectiveTaxBasis,
          agreedAmount: money(agreed),
          contractedBenchmarkAmount: benchmark === null ? null : money(benchmark),
          invoicedAmount: invoiced === null ? null : money(invoiced),
          additionalChargesAmount: addCharges.gt(0) ? money(addCharges) : null,
          totalCarrierCost: money(totalCarrierCost),
          discrepancyAmount: discrepancy === null ? null : money(discrepancy),
          goodsValue: goodsValue === null ? null : money(goodsValue),
          authorizedRevenueAmount: authorizedRevenue === null ? null : money(authorizedRevenue),
          shipmentMargin: shipmentMargin === null ? null : money(shipmentMargin),
          shipmentMarginStatus: (shipmentMargin !== null ? 'AVAILABLE' : 'UNAVAILABLE_NO_REVENUE') as 'AVAILABLE' | 'UNAVAILABLE_NO_REVENUE',
          costStatus,
          commitmentStatus,
          fxMissing,
          costPerTonne: (!fxMissing && weightTonnes.gt(0)) ? money(totalCarrierCost.div(weightTonnes)) : null,
          costPerPallet: (!fxMissing && palletCount && palletCount > 0) ? money(totalCarrierCost.div(palletCount)) : null,
          status: netPayable?.source === 'EXCLUDED_VOIDED_NO_REPLACEMENT' && saved?.status === 'INVOICED'
            ? 'CONTRACTED'
            : (saved?.status ?? (invoiced !== null ? 'INVOICED' : booking ? 'CONTRACTED' : 'PLANNED')),
          paymentStatus: effectivePaymentStatus,
          note: saved?.note ?? null,
        });
      }
    }

    let verifiedSavings = D_ZERO;
    let estimatedSavings = D_ZERO;
    for (const ve of valueEvents) {
      if (!ve.impactAmount) continue;
      const conv = fx.convert(ve.impactAmount, ve.currency, targetCurrency, ve.occurredOn.toISOString().slice(0, 10));
      if (!conv) { unconvertedCurrencies.add(ve.currency); continue; }
      if (ve.eventKind === 'VERIFIED_SAVING' && ve.confidence === 'VERIFIED') verifiedSavings = verifiedSavings.add(conv.value);
      else if (ve.confidence === 'ESTIMATED') estimatedSavings = estimatedSavings.add(conv.value);
    }

    if (unconvertedCurrencies.size > 0) warnings.add('FX_MISSING_EXCLUDED_ITEMS');

    return {
      periods,
      rows,
      budgets,
      verifiedSavings,
      estimatedSavings,
      unconvertedCurrencies: [...unconvertedCurrencies].sort(),
      warnings: [...warnings],
      fx,
    };
  }

  async overview(request: ApiRequest, query: z.infer<typeof dateRangeQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const taxBasis = query.taxBasis ?? 'NET';

    const ds = await this.loadShipments(organizationId, from, to, currency, taxBasis);
    // Single canonical eligibility policy across ALL headline totals, breakdowns, trends, insights and comparisons!
    const comparableRows = ds.rows.filter(r => !r.fxMissing && r.costStatus !== 'TAX_BASIS_MISMATCH' && r.costStatus !== 'AMBIGUOUS_BOOKING');
    const excludedRowCount = ds.rows.length - comparableRows.length;
    const agreedRows = comparableRows.filter(r => r.commitmentStatus !== 'PLANNED_OPPORTUNITY');
    const agreedTotal = agreedRows.reduce((s, r) => s.add(r.agreedAmount), D_ZERO);
    const invoicedRows = comparableRows.filter(r => r.commitmentStatus === 'ACTUAL_INVOICED');
    const committedRows = comparableRows.filter(r => r.commitmentStatus === 'COMMITTED');
    const plannedRows = comparableRows.filter(r => r.commitmentStatus === 'PLANNED_OPPORTUNITY');
    // Strict separation:
    // - actualSpending = ONLY authoritative invoiced freight + additional charges on invoiced shipments.
    // - committedSpending = ONLY confirmed bookings / explicit FinanceShipmentCost without invoice.
    // - plannedOpportunityTotal = unbooked listing asking prices (EXCLUDED from committedSpending & totalExposure!).
    // - totalExposure = actualSpending + committedSpending.
    const invoicedTotal = invoicedRows.reduce((s, r) => s.add(r.invoicedAmount!), D_ZERO);
    const actualSpending = invoicedRows.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);
    const committedSpending = committedRows.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);
    const plannedOpportunityTotal = plannedRows.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);
    const uninvoicedAgreedTotal = committedRows.reduce((s, r) => s.add(r.agreedAmount), D_ZERO);
    const totalExposure = actualSpending.add(committedSpending);
    const totalSpending = actualSpending; // Backward-compat alias: actual spending NEVER includes commitments or unbooked listings!
    const discrepancyTotal = invoicedRows.reduce((s, r) => s.add(r.discrepancyAmount ?? '0'), D_ZERO);
    const invoicedTonnes = invoicedRows.reduce((s, r) => s.add(decimal(r.weightKg).div(1000)), D_ZERO);
    const invoicedPalletRows = invoicedRows.filter(r => r.palletCount && r.palletCount > 0);
    const totalInvoicedPallets = invoicedPalletRows.reduce((s, r) => s + (r.palletCount ?? 0), 0);
    const invoicedPalletSpend = invoicedPalletRows.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);

    const shipperBudgets = ds.budgets.filter(b => b.scopeKind === 'SHIPPER_FREIGHT' && b.currency === currency && b.taxBasis === taxBasis);
    const monthlyBudgetTotal = shipperBudgets.length > 0
      ? shipperBudgets.reduce((s, b) => s.add(b.budgetAmount.toString()), D_ZERO)
      : null;
    const budgetVariance = monthlyBudgetTotal !== null ? actualSpending.sub(monthlyBudgetTotal) : null;
    const budgetUtilizationPct = monthlyBudgetTotal !== null ? safePct(actualSpending, monthlyBudgetTotal) : null;
    const projectedVariance = monthlyBudgetTotal !== null ? totalExposure.sub(monthlyBudgetTotal) : null;

    // Carrier breakdown (strictly ACTUAL_INVOICED + COMMITTED -> reconciles with headline actual/committed/exposure!)
    const carrierMap = new Map<string, { name: string; count: number; invCount: number; agreed: Dec; invoiced: Dec; actual: Dec; committed: Dec; disc: Dec }>();
    for (const r of agreedRows) {
      const ck = r.carrierOrgId ?? r.carrierName.toLowerCase();
      const g = carrierMap.get(ck) ?? { name: r.carrierName, count: 0, invCount: 0, agreed: D_ZERO, invoiced: D_ZERO, actual: D_ZERO, committed: D_ZERO, disc: D_ZERO };
      g.count += 1;
      g.agreed = g.agreed.add(r.agreedAmount);
      if (r.commitmentStatus === 'ACTUAL_INVOICED') {
        g.invCount += 1;
        g.invoiced = g.invoiced.add(r.invoicedAmount!);
        g.actual = g.actual.add(r.totalCarrierCost);
      } else {
        g.committed = g.committed.add(r.totalCarrierCost);
      }
      if (r.discrepancyAmount) g.disc = g.disc.add(r.discrepancyAmount);
      carrierMap.set(ck, g);
    }

    // Corridor breakdown (strictly ACTUAL_INVOICED + COMMITTED -> sum(actual) === actualSpending, sum(committed) === committedSpending!)
    const corMap = new Map<string, { count: number; invCount: number; actual: Dec; committed: Dec; invTonnes: Dec }>();
    for (const r of agreedRows) {
      const g = corMap.get(r.corridorKey) ?? { count: 0, invCount: 0, actual: D_ZERO, committed: D_ZERO, invTonnes: D_ZERO };
      g.count += 1;
      if (r.commitmentStatus === 'ACTUAL_INVOICED') {
        g.invCount += 1;
        g.actual = g.actual.add(r.totalCarrierCost);
        g.invTonnes = g.invTonnes.add(decimal(r.weightKg).div(1000));
      } else {
        g.committed = g.committed.add(r.totalCarrierCost);
      }
      corMap.set(r.corridorKey, g);
    }

    const monthlyTrend = ds.periods.map(period => {
      const pr = comparableRows.filter(r => r.pickupDate.startsWith(period));
      const invPr = pr.filter(r => r.commitmentStatus === 'ACTUAL_INVOICED');
      const comPr = pr.filter(r => r.commitmentStatus === 'COMMITTED');
      const planPr = pr.filter(r => r.commitmentStatus === 'PLANNED_OPPORTUNITY');
      const spend = invPr.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);
      const committed = comPr.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);
      const planned = planPr.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);
      const exposure = spend.add(committed);
      const pb = shipperBudgets.find(b => b.period === period);
      return {
        period,
        spending: money(spend),
        committed: money(committed),
        planned: money(planned),
        exposure: money(exposure),
        budget: pb ? money(pb.budgetAmount) : null,
        shipmentCount: invPr.length + comPr.length,
        invoicedShipmentCount: invPr.length,
      };
    });

    const overspentBudgets = shipperBudgets
      .map(b => {
        const pr = comparableRows.filter(r => r.pickupDate.startsWith(b.period) && r.commitmentStatus === 'ACTUAL_INVOICED');
        const actual = pr.reduce((s, r) => s.add(r.totalCarrierCost), D_ZERO);
        const budget = decimal(b.budgetAmount.toString());
        return { id: b.id, label: `${b.period} (${b.scopeKind})`, variance: actual.sub(budget), pct: safePct(actual, budget), over: actual.gt(budget) };
      })
      .filter(b => b.over);

    const discrepancyShipments = comparableRows
      .filter(r => r.discrepancyAmount !== null && !decimal(r.discrepancyAmount).isZero())
      .map(r => ({ id: r.id, label: `${r.corridorKey} · ${r.carrierName}`, discrepancy: decimal(r.discrepancyAmount!) }));

    const missingRevenueCount = ds.rows.filter(r => r.shipmentMarginStatus === 'UNAVAILABLE_NO_REVENUE').length;

    const insights = buildShipperInsights({
      currency,
      overspentBudgets,
      discrepancyShipments,
      missingRevenueCount,
    });

    return shipperOverviewResponseSchema.parse({
      currency,
      taxBasis,
      periodFrom: from,
      periodTo: to,
      totalSpending: money(totalSpending),
      actualSpending: money(actualSpending),
      committedSpending: money(committedSpending),
      plannedOpportunityTotal: money(plannedOpportunityTotal),
      totalExposure: money(totalExposure),
      agreedTotal: money(agreedTotal),
      invoicedTotal: money(invoicedTotal),
      uninvoicedAgreedTotal: money(uninvoicedAgreedTotal),
      discrepancyTotal: money(discrepancyTotal),
      monthlyBudgetTotal: monthlyBudgetTotal === null ? null : money(monthlyBudgetTotal),
      budgetVariance: budgetVariance === null ? null : money(budgetVariance),
      budgetUtilizationPct,
      projectedVariance: projectedVariance === null ? null : money(projectedVariance),
      shipmentCount: ds.rows.length,
      invoicedShipmentCount: invoicedRows.length,
      committedShipmentCount: committedRows.length,
      plannedShipmentCount: plannedRows.length,
      excludedRowCount,
      coverageRatio: agreedRows.length > 0 ? safeDiv(decimal(invoicedRows.length), decimal(agreedRows.length), 4) : null,
      coverageStatus: ds.rows.length === 0 ? 'MISSING_DATA' : (excludedRowCount === 0 && agreedRows.length > 0 && invoicedRows.length === agreedRows.length) ? 'FULL' : (invoicedRows.length > 0 || committedRows.length > 0 || excludedRowCount > 0) ? 'PARTIAL' : 'MISSING_DATA',
      costPerShipment: invoicedRows.length > 0 ? money(actualSpending.div(invoicedRows.length)) : null,
      costPerTonne: invoicedTonnes.gt(0) ? money(actualSpending.div(invoicedTonnes)) : null,
      costPerPallet: totalInvoicedPallets > 0 ? money(invoicedPalletSpend.div(totalInvoicedPallets)) : null,
      exposurePerShipment: agreedRows.length > 0 ? money(totalExposure.div(agreedRows.length)) : null,
      verifiedSavings: money(ds.verifiedSavings),
      estimatedSavings: money(ds.estimatedSavings),
      warnings: ds.warnings,
      unconvertedCurrencies: ds.unconvertedCurrencies,
      carrierBreakdown: [...carrierMap.entries()].map(([carrierKey, v]) => {
        const exp = v.actual.add(v.committed);
        return {
          carrierKey,
          carrierName: v.name,
          shipmentCount: v.count,
          invoicedShipmentCount: v.invCount,
          agreedTotal: money(v.agreed),
          invoicedTotal: money(v.invoiced),
          committedTotal: money(v.committed),
          exposureTotal: money(exp),
          discrepancyTotal: money(v.disc),
          sharePct: totalExposure.gt(0) ? safePct(exp, totalExposure) : null,
        };
      }).sort((a, b) => Number(b.exposureTotal ?? b.agreedTotal) - Number(a.exposureTotal ?? a.agreedTotal)),
      corridorBreakdown: [...corMap.entries()].map(([corridorKey, v]) => ({
        corridorKey,
        shipmentCount: v.count,
        invoicedShipmentCount: v.invCount,
        totalSpending: money(v.actual),
        committedSpending: money(v.committed),
        totalExposure: money(v.actual.add(v.committed)),
        avgCostPerShipment: v.invCount > 0 ? money(v.actual.div(v.invCount)) : null,
        avgCostPerTonne: v.invTonnes.gt(0) ? money(v.actual.div(v.invTonnes)) : null,
      })).sort((a, b) => Number(b.totalExposure ?? b.totalSpending) - Number(a.totalExposure ?? a.totalSpending)),
      monthlyTrend,
      insights,
    });
  }

  async listShipments(request: ApiRequest, query: z.infer<typeof shipmentsQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const taxBasis = query.taxBasis ?? 'NET';
    const ds = await this.loadShipments(organizationId, from, to, currency, taxBasis);

    const filtered = ds.rows.filter(r => {
      if (query.carrierName && !r.carrierName.toLowerCase().includes(query.carrierName.toLowerCase())) return false;
      if (query.corridorKey && !r.corridorKey.toLowerCase().includes(query.corridorKey.toLowerCase())) return false;
      if (query.status && r.status !== query.status) return false;
      return true;
    });

    const offset = decodeIndexCursor(query.cursor);
    const items = filtered.slice(offset, offset + query.limit).map(r => shipperShipmentRowSchema.parse(r));
    return {
      currency,
      taxBasis,
      total: filtered.length,
      nextCursor: offset + query.limit < filtered.length ? encodeIndexCursor(offset + query.limit) : null,
      warnings: ds.warnings,
      items,
    };
  }

  async carrierComparison(request: ApiRequest, query: z.infer<typeof dateRangeQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const ds = await this.loadShipments(organizationId, from, to, currency, query.taxBasis ?? 'NET');

    const comparableRows = ds.rows.filter(
      r => !r.fxMissing && r.costStatus !== 'TAX_BASIS_MISMATCH' && r.costStatus !== 'AMBIGUOUS_BOOKING' && r.commitmentStatus !== 'PLANNED_OPPORTUNITY',
    );
    const map = new Map<string, { name: string; count: number; invCount: number; corridors: Set<string>; agreed: Dec; invoiced: Dec; actual: Dec; committed: Dec; disc: Dec; benchSum: Dec; benchCount: number; invTonnes: Dec; disputed: number }>();
    for (const r of comparableRows) {
      const ck = r.carrierOrgId ?? r.carrierName.toLowerCase();
      const g = map.get(ck) ?? { name: r.carrierName, count: 0, invCount: 0, corridors: new Set(), agreed: D_ZERO, invoiced: D_ZERO, actual: D_ZERO, committed: D_ZERO, disc: D_ZERO, benchSum: D_ZERO, benchCount: 0, invTonnes: D_ZERO, disputed: 0 };
      g.count++;
      g.corridors.add(r.corridorKey);
      g.agreed = g.agreed.add(r.agreedAmount);
      if (r.commitmentStatus === 'ACTUAL_INVOICED') {
        g.invCount++;
        g.invoiced = g.invoiced.add(r.invoicedAmount!);
        g.actual = g.actual.add(r.totalCarrierCost);
        g.invTonnes = g.invTonnes.add(decimal(r.weightKg).div(1000));
      } else {
        g.committed = g.committed.add(r.totalCarrierCost);
      }
      if (r.discrepancyAmount) g.disc = g.disc.add(r.discrepancyAmount);
      if (r.contractedBenchmarkAmount) { g.benchSum = g.benchSum.add(r.contractedBenchmarkAmount); g.benchCount++; }
      if (r.status === 'DISPUTED') g.disputed++;
      map.set(ck, g);
    }

    return [...map.entries()].map(([carrierKey, v]) => shipperCarrierComparisonRowSchema.parse({
      carrierKey,
      carrierName: v.name,
      currency,
      shipmentCount: v.count,
      invoicedShipmentCount: v.invCount,
      corridors: [...v.corridors].sort(),
      contractedAvg: v.benchCount > 0 ? money(v.benchSum.div(v.benchCount)) : null,
      agreedTotal: money(v.agreed),
      invoicedTotal: money(v.invoiced),
      committedTotal: money(v.committed),
      exposureTotal: money(v.actual.add(v.committed)),
      discrepancyTotal: money(v.disc),
      discrepancyRatePct: v.agreed.gt(0) && v.invCount > 0 ? safePct(v.disc, v.agreed) : null,
      // Denominator is STRICTLY invoicedShipmentCount / invTonnes (NEVER total shipmentCount!)
      avgCostPerShipment: v.invCount > 0 ? money(v.actual.div(v.invCount)) : null,
      avgCostPerTonne: v.invTonnes.gt(0) ? money(v.actual.div(v.invTonnes)) : null,
      disputedCount: v.disputed,
      privacyNotice: 'Taşıyıcının özel CPIE verileri, iç maliyetleri ve kâr marjları göndericiyle paylaşılmaz.',
    }));
  }

  async upsertShipmentCost(request: ApiRequest, input: z.infer<typeof upsertShipmentCostSchema>) {
    return this.store.write(request, 'finance-cost', async (tx, organizationId) => {
      const freight = await tx.freightListing.findFirst({
        where: { organizationId, id: input.freightId },
        include: {
          marketListings: { where: { organizationId },
            select: {
              id: true,
              bookings: {
                where: { status: 'CONFIRMED' },
                select: { id: true, status: true, carrierId: true, carrier: { select: { name: true } }, snapshot: true, bid: { select: { terms: true } } },
              },
            },
          },
        },
      });
      if (!freight) throw new NotFoundException();

      const confirmedBookings = freight.marketListings.flatMap(listing => listing.bookings);
      const persistedForFreight = await tx.financeShipmentCost.findMany({
        where: { organizationId, freightId: freight.id },
      });
      let selectedBooking: (typeof confirmedBookings)[number] | undefined;
      let existingRow: (typeof persistedForFreight)[number] | null = null;

      if (input.bookingId) {
        const b = await tx.transportBooking.findFirst({
          where: { id: input.bookingId, listing: { organizationId } },
          select: { id: true, status: true, carrierId: true, snapshot: true, bid: { select: { terms: true } }, listing: { select: { freightId: true } }, carrier: { select: { name: true } } },
        });
        if (!b) throw new NotFoundException();
        if (b.listing.freightId !== freight.id) {
          operationConflict('BOOKING_FREIGHT_MISMATCH', 'Belirtilen rezervasyon bu yük ilanına ait değil.');
        }
        // Always resolve any existing persisted FinanceShipmentCost by bookingId regardless of booking status!
        existingRow =
          persistedForFreight.find(r => r.bookingId === b.id || r.bookingKey === b.id) ?? null;
        if (!existingRow && b.status !== 'CONFIRMED') {
          operationConflict('BOOKING_NOT_CONFIRMED', 'Yalnızca CONFIRMED durumundaki rezervasyon için yeni maliyet kaydı oluşturulabilir.');
        }
        selectedBooking = { id: b.id, status: b.status, carrierId: b.carrierId, carrier: b.carrier, snapshot: b.snapshot, bid: b.bid };
      } else if (confirmedBookings.length > 1) {
        operationConflict('AMBIGUOUS_BOOKING', 'Bu yükte birden fazla CONFIRMED rezervasyon var; bookingId açıkça belirtilmelidir.');
      } else if (confirmedBookings.length === 1) {
        selectedBooking = confirmedBookings[0];
        existingRow =
          persistedForFreight.find(r => r.bookingId === selectedBooking!.id || r.bookingKey === selectedBooking!.id) ?? null;
      } else if (persistedForFreight.length > 1) {
        operationConflict('AMBIGUOUS_BOOKING', 'Bu yükte birden fazla mevcut gönderi maliyeti kaydı var; bookingId açıkça belirtilmelidir.');
      } else if (persistedForFreight.length === 1) {
        // Preserve persisted booking identity even if the booking is no longer CONFIRMED (never create a duplicate '' row!).
        existingRow = persistedForFreight[0];
        if (existingRow.bookingId) {
          const b = await tx.transportBooking.findFirst({
            where: { id: existingRow.bookingId, listing: { organizationId } },
            select: { id: true, status: true, carrierId: true, snapshot: true, bid: { select: { terms: true } }, carrier: { select: { name: true } } },
          });
          if (b) {
            selectedBooking = { id: b.id, status: b.status, carrierId: b.carrierId, carrier: b.carrier, snapshot: b.snapshot, bid: b.bid };
          }
        }
      }

      const bookingKey = existingRow?.bookingKey ?? selectedBooking?.id ?? '';
      if (!existingRow) {
        existingRow = await tx.financeShipmentCost.findUnique({
          where: { organizationId_freightId_bookingKey: { organizationId, freightId: freight.id, bookingKey } },
        });
      }
      if (existingRow) {
        if (input.currency && input.currency !== existingRow.currency) {
          operationConflict('IMMUTABLE_CURRENCY_OR_TAX_BASIS', 'Mevcut gönderi maliyeti kaydının para birimi değiştirilemez.');
        }
        if (input.taxBasis && input.taxBasis !== existingRow.taxBasis) {
          operationConflict('IMMUTABLE_CURRENCY_OR_TAX_BASIS', 'Mevcut gönderi maliyeti kaydının vergi bazı (NET/GROSS) değiştirilemez.');
        }
        // P0 Reconciled Record Immutability: ordinary upsert CANNOT mutate financial OR carrier identity fields after RECONCILED!
        if (existingRow.status === 'RECONCILED') {
          const mutatesFinancialOrIdentity =
            input.agreedAmount !== undefined ||
            input.contractedBenchmarkAmount !== undefined ||
            input.baselineSource !== undefined ||
            input.invoiceId !== undefined ||
            input.invoicedAmount !== undefined ||
            input.additionalChargesAmount !== undefined ||
            input.currency !== undefined ||
            input.taxBasis !== undefined ||
            input.status !== undefined ||
            input.bookingId !== undefined ||
            input.carrierName !== undefined;
          if (mutatesFinancialOrIdentity) {
            operationConflict(
              'RECONCILED_IMMUTABLE',
              'RECONCILED durumundaki gönderi maliyetinin finansal alanları ve taşıyıcı kimliği değiştirilemez; açık /correct düzeltme akışını kullanın.',
            );
          }
        }
      }

      const targetCurrency = existingRow?.currency ?? input.currency ?? freight.currency;
      let agreedAmountDec: Dec;
      if (input.agreedAmount !== undefined) {
        agreedAmountDec = decimal(input.agreedAmount);
      } else if (existingRow) {
        agreedAmountDec = decimal(existingRow.agreedAmount.toString());
      } else if (selectedBooking) {
        // Prefer confirmed booking's bid/snapshot price over unrelated listing asking price!
        const bidTerms = (selectedBooking.bid?.terms ?? {}) as Record<string, unknown>;
        const snap = (selectedBooking.snapshot ?? {}) as Record<string, unknown>;
        const rawAmt = bidTerms.amount ?? snap.price ?? snap.agreedAmount;
        const rawCur = typeof bidTerms.currency === 'string' ? bidTerms.currency : (typeof snap.currency === 'string' ? snap.currency : freight.currency);
        if (rawAmt !== undefined && rawAmt !== null && /^\d+(?:\.\d{1,4})?$/.test(String(rawAmt))) {
          const bAmt = decimal(String(rawAmt));
          if (rawCur === targetCurrency) agreedAmountDec = bAmt;
          else {
            const pickupStr = freight.pickupDate.toISOString().slice(0, 10);
            const fx = await FinanceFxResolver.load(tx as unknown as typeof this.store.db, pickupStr, pickupStr);
            const conv = fx.convert(bAmt, rawCur, targetCurrency, pickupStr);
            if (!conv) operationConflict('CURRENCY_MISMATCH_FX_UNAVAILABLE', `Rezervasyon para birimi (${rawCur}) için ${targetCurrency} dönüşüm kuru bulunamadı.`);
            agreedAmountDec = conv.value.toDecimalPlaces(4);
          }
        } else if (targetCurrency === freight.currency) {
          agreedAmountDec = decimal(freight.rateAmount.toString());
        } else {
          operationConflict('CURRENCY_MISMATCH_FX_UNAVAILABLE', `Yük para birimi (${freight.currency}) için ${targetCurrency} dönüşüm kuru bulunamadı.`);
        }
      } else if (targetCurrency === freight.currency) {
        agreedAmountDec = decimal(freight.rateAmount.toString());
      } else {
        const pickupStr = freight.pickupDate.toISOString().slice(0, 10);
        const fx = await FinanceFxResolver.load(tx as unknown as typeof this.store.db, pickupStr, pickupStr);
        const conv = fx.convert(freight.rateAmount, freight.currency, targetCurrency, pickupStr);
        if (!conv) {
          operationConflict('CURRENCY_MISMATCH_FX_UNAVAILABLE', `Yük para birimi (${freight.currency}) için ${targetCurrency} dönüşüm kuru bulunamadı; tutarı açıkça girin veya aynı para birimini seçin.`);
        }
        agreedAmountDec = conv.value.toDecimalPlaces(4);
      }

      const effectiveTaxBasis = existingRow?.taxBasis ?? input.taxBasis;
      let derivedInvoiced: Dec | null = existingRow?.invoicedAmount ? decimal(existingRow.invoicedAmount.toString()) : null;
      let validatedBaselineDocId: string | null | undefined = undefined;

      if (input.baselineSource?.evidenceDocumentId) {
        const expectedBench = input.contractedBenchmarkAmount !== undefined
          ? decimal(input.contractedBenchmarkAmount)
          : existingRow?.contractedBenchmarkAmount
            ? decimal(existingRow.contractedBenchmarkAmount.toString())
            : null;
        if (!expectedBench) {
          operationConflict('BENCHMARK_AMOUNT_REQUIRED', 'Referans belgesi bağlanırken contractedBenchmarkAmount zorunludur.');
        }
        const allowedEntities = [freight.id, ...(selectedBooking ? [selectedBooking.id] : [])];
        const bDoc = await validateTrustedEvidenceDocument(tx, organizationId, input.baselineSource.evidenceDocumentId, {
          amount: expectedBench,
          currency: targetCurrency,
          taxBasis: effectiveTaxBasis,
          allowedEntityIds: allowedEntities,
          label: 'Sözleşme referansı',
        });
        validatedBaselineDocId = bDoc.id;
      } else if (input.contractedBenchmarkAmount !== undefined) {
        // Without a verified, amount-matched, linked document, keep baselineDocumentId null so it stays strictly ESTIMATED.
        validatedBaselineDocId = null;
      }

      if (input.invoiceId) {
        const inv = await tx.documentInvoice.findFirst({
          where: { organizationId, id: input.invoiceId },
          include: {
            allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } },
            shipmentCosts: { select: { id: true, freightId: true } },
          },
        });
        if (!inv) throw new NotFoundException();
        if (inv.status !== 'ACTIVE') {
          operationConflict('INVOICE_NOT_ACTIVE', 'İptal edilmiş fatura gönderi maliyetine bağlanamaz.');
        }
        validateInvoiceCounterpartyAndBooking(inv, {
          bookingId: selectedBooking?.id ?? null,
          carrierOrgId: selectedBooking?.carrierId ?? null,
          carrierName: selectedBooking?.carrier.name ?? input.carrierName ?? existingRow?.carrierName ?? null,
        });
        const otherLinked = inv.shipmentCosts.filter(sc => sc.id !== existingRow?.id);
        if (otherLinked.length > 0 && inv.allocations.length === 0) {
          operationConflict('INVOICE_ALREADY_LINKED', 'Aynı fatura çoklu gönderiye tahsis (InvoiceTripAllocation) olmadan ikinci kez bağlanamaz.');
        }
        // NO bypass when input.invoicedAmount is supplied manually!
        if (inv.currency !== targetCurrency) {
          operationConflict('INVOICE_CURRENCY_MISMATCH', `Fatura para birimi (${inv.currency}) gönderi para birimiyle (${targetCurrency}) eşleşmiyor.`);
        }
        if (inv.taxBasis !== effectiveTaxBasis) {
          operationConflict('INVOICE_TAX_BASIS_MISMATCH', `Fatura vergi bazı (${inv.taxBasis}) gönderi maliyeti vergi bazıyla (${effectiveTaxBasis}) eşleşmiyor.`);
        }
        derivedInvoiced = resolveAuthoritativeInvoiceAmountForFreight(inv, freight.id);
        if (input.invoicedAmount !== undefined && decimal(input.invoicedAmount).sub(derivedInvoiced).abs().gt('0.01')) {
          operationConflict('INVOICE_AMOUNT_MISMATCH', 'Girilen fatura tutarı bağlı DocumentInvoice/tahsis tutarıyla eşleşmiyor.');
        }
      } else if (input.invoicedAmount !== undefined && !existingRow?.invoiceId) {
        operationConflict('INVOICED_AMOUNT_REQUIRES_INVOICE', 'Fatura tutarı (invoicedAmount) yalnızca aktif PAYABLE DocumentInvoice bağlantısıyla türetilebilir; manuel fatura tutarı kabul edilmez.');
      } else if (input.invoicedAmount !== undefined && existingRow?.invoiceId) {
        const linked = await tx.documentInvoice.findFirst({
          where: { organizationId, id: existingRow.invoiceId, status: 'ACTIVE', direction: 'PAYABLE' },
          include: { allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } } },
        });
        if (!linked || linked.currency !== targetCurrency || linked.taxBasis !== effectiveTaxBasis) {
          operationConflict('INVOICE_AMOUNT_MISMATCH', 'Bağlı fatura aktif PAYABLE değil veya para birimi/vergi bazı eşleşmiyor.');
        }
        const expected = resolveAuthoritativeInvoiceAmountForFreight(linked, freight.id);
        if (decimal(input.invoicedAmount).sub(expected).abs().gt('0.01')) {
          operationConflict('INVOICE_AMOUNT_MISMATCH', 'Girilen fatura tutarı bağlı DocumentInvoice tutarıyla eşleşmiyor.');
        }
        derivedInvoiced = expected;
      }

      if ((input.status as string | undefined) === 'RECONCILED') {
        operationConflict('RECONCILE_ENDPOINT_REQUIRED', 'RECONCILED durumu sıradan kayıt/güncelleme ile verilemez; doğrulamalı /reconcile uç noktasını kullanın.');
      }

      const agreedAmount = agreedAmountDec.toFixed(4);
      const effectiveInvoiced = derivedInvoiced;
      const effectiveAddCharges = input.additionalChargesAmount !== undefined
        ? decimal(input.additionalChargesAmount)
        : existingRow?.additionalChargesAmount
          ? decimal(existingRow.additionalChargesAmount.toString())
          : D_ZERO;
      const discrepancy = effectiveInvoiced !== null
        ? effectiveInvoiced.add(effectiveAddCharges).sub(agreedAmountDec).toFixed(4)
        : null;
      const hasAuthoritativeInvoice = Boolean(input.invoiceId ?? existingRow?.invoiceId);
      const nextStatus = input.status ?? (hasAuthoritativeInvoice && effectiveInvoiced ? 'INVOICED' : 'CONTRACTED');

      const row = await tx.financeShipmentCost.upsert({
        where: { organizationId_freightId_bookingKey: { organizationId, freightId: freight.id, bookingKey } },
        create: {
          id: randomUUID(),
          organizationId,
          freightId: freight.id,
          bookingKey,
          bookingId: selectedBooking?.id ?? null,
          invoiceId: input.invoiceId ?? null,
          carrierOrgId: selectedBooking?.carrierId ?? null,
          carrierName: selectedBooking?.carrier.name ?? input.carrierName ?? 'Taşıyıcı atanmadı',
          corridorKey: `${freight.originCity} → ${freight.destinationCity}`,
          facilityLabel: input.facilityLabel ?? null,
          cargoCategory: input.cargoCategory ?? freight.cargo,
          palletCount: input.palletCount ?? null,
          weightKg: freight.weightKg,
          agreedAmount,
          contractedBenchmarkAmount: input.contractedBenchmarkAmount ? decimal(input.contractedBenchmarkAmount).toFixed(4) : null,
          ...(input.baselineSource ? { baselineSource: input.baselineSource as Prisma.InputJsonValue } : {}),
          baselineDocumentId: validatedBaselineDocId ?? null,
          invoicedAmount: effectiveInvoiced ? effectiveInvoiced.toFixed(4) : null,
          additionalChargesAmount: effectiveAddCharges.gt(0) ? effectiveAddCharges.toFixed(4) : null,
          authorizedRevenueAmount: input.authorizedRevenueAmount ? decimal(input.authorizedRevenueAmount).toFixed(4) : null,
          goodsValue: input.goodsValue ? decimal(input.goodsValue).toFixed(4) : null,
          discrepancyAmount: discrepancy,
          currency: targetCurrency,
          taxBasis: input.taxBasis,
          status: nextStatus,
          note: input.note ?? null,
          requestKey: input.requestKey ?? null,
          createdById: request.scope!.userId,
        },
        update: {
          ...(input.invoiceId !== undefined ? { invoiceId: input.invoiceId } : {}),
          ...(!selectedBooking && !existingRow?.bookingId && input.carrierName !== undefined ? { carrierName: input.carrierName } : {}),
          ...(input.facilityLabel !== undefined ? { facilityLabel: input.facilityLabel } : {}),
          ...(input.cargoCategory !== undefined ? { cargoCategory: input.cargoCategory } : {}),
          ...(input.palletCount !== undefined ? { palletCount: input.palletCount } : {}),
          agreedAmount,
          ...(input.contractedBenchmarkAmount !== undefined ? { contractedBenchmarkAmount: decimal(input.contractedBenchmarkAmount).toFixed(4) } : {}),
          ...(input.baselineSource !== undefined ? { baselineSource: input.baselineSource as Prisma.InputJsonValue } : {}),
          ...(validatedBaselineDocId !== undefined ? { baselineDocumentId: validatedBaselineDocId } : {}),
          ...(effectiveInvoiced !== null ? { invoicedAmount: effectiveInvoiced.toFixed(4) } : {}),
          ...(input.additionalChargesAmount !== undefined ? { additionalChargesAmount: effectiveAddCharges.toFixed(4) } : {}),
          discrepancyAmount: discrepancy,
          ...(input.authorizedRevenueAmount !== undefined ? { authorizedRevenueAmount: decimal(input.authorizedRevenueAmount).toFixed(4) } : {}),
          ...(input.goodsValue !== undefined ? { goodsValue: decimal(input.goodsValue).toFixed(4) } : {}),
          ...(input.status !== undefined ? { status: input.status } : (hasAuthoritativeInvoice && existingRow?.status !== 'RECONCILED' ? { status: 'INVOICED' } : {})),
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });
      await this.audit.record(request, 'SHIPMENT_COST_UPSERTED', { resourceId: row.id }, tx);
      return { id: row.id, freightId: row.freightId, status: row.status, discrepancyAmount: row.discrepancyAmount ? money(row.discrepancyAmount) : null };
    });
  }

  /**
   * Validated reconciliation workflow — the ONLY path permitted to transition
   * a FinanceShipmentCost record to RECONCILED status.
   */
  async reconcileShipmentCost(request: ApiRequest, id: string, input: z.infer<typeof reconcileShipmentCostSchema>) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "FinanceShipmentCost"
        WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException();
      const sc = await tx.financeShipmentCost.findFirstOrThrow({ where: { organizationId, id } });
      if (sc.status === 'RECONCILED') {
        operationConflict('RECONCILED_IMMUTABLE', 'Kayıt zaten RECONCILED durumunda; düzeltme için /correct uç noktasını kullanın.');
      }
      const inv = await tx.documentInvoice.findFirst({
        where: { organizationId, id: input.invoiceId },
        include: {
          allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } },
          shipmentCosts: { select: { id: true } },
        },
      });
      if (!inv) throw new NotFoundException();
      const isReplacementFlow = input.correctionType === 'REPLACEMENT_INVOICE' && Boolean(input.correctionInvoiceId);
      if (inv.status === 'VOIDED') {
        if (!isReplacementFlow) {
          operationConflict('INVOICE_NOT_ACTIVE', 'VOIDED durumundaki fatura yalnızca bağlı bir REPLACEMENT_INVOICE ile mutabakata kapatılabilir.');
        }
      } else if (inv.status !== 'ACTIVE') {
        operationConflict('INVOICE_NOT_ACTIVE', 'Mutabakat yalnızca aktif PAYABLE fatura (veya yenileme faturalı VOIDED fatura) ile kapatılabilir.');
      }
      if (inv.currency !== sc.currency || inv.taxBasis !== sc.taxBasis) {
        operationConflict('INVOICE_CURRENCY_MISMATCH', 'Fatura para birimi veya vergi bazı gönderi maliyetiyle eşleşmiyor.');
      }
      validateInvoiceCounterpartyAndBooking(inv, {
        bookingId: sc.bookingId,
        carrierOrgId: sc.carrierOrgId,
        carrierName: sc.carrierName,
      });
      const otherLinked = inv.shipmentCosts.filter(o => o.id !== sc.id);
      if (otherLinked.length > 0 && inv.allocations.length === 0) {
        operationConflict('INVOICE_ALREADY_LINKED', 'Çoklu gönderi faturasında InvoiceTripAllocation zorunludur.');
      }

      let persistedCorrDocId: string | null = null;
      let persistedCorrInvId: string | null = null;
      let persistedCorrType: string | null = input.correctionType ?? null;
      let corrInvoiceRef = null;
      let corrDeltaDec: Dec | null = null;

      if (input.correctionInvoiceId) {
        const corrType = input.correctionType === 'REPLACEMENT_INVOICE' ? 'REPLACEMENT_INVOICE' : 'CREDIT_NOTE';
        const { correctionInvoice, correctionAmount } = await validateInvoiceCorrectionRelationship(
          tx,
          organizationId,
          inv,
          sc.freightId,
          input.correctionInvoiceId,
          corrType,
        );
        corrInvoiceRef = correctionInvoice;
        corrDeltaDec = correctionAmount;
        persistedCorrInvId = correctionInvoice.id;
        persistedCorrType = corrType;
      }

      // Single authoritative net-payable calculation (applies CREDIT_NOTE reduction & REPLACEMENT_INVOICE amount!)
      const netRes = resolveNetPayableForShipmentCost(inv, corrInvoiceRef, persistedCorrType, sc.freightId, { strict: true });
      if (netRes.amount === null) {
        operationConflict('VERIFICATION_CORRECTION_INVALID', 'Fatura için geçerli net ödenecek tutar hesaplanamadı.');
      }
      const invDerived = netRes.amount;
      const addCharges = sc.additionalChargesAmount ? decimal(sc.additionalChargesAmount.toString()) : D_ZERO;
      const discrepancy = invDerived.add(addCharges).sub(sc.agreedAmount.toString());

      if (input.correctionDocumentId) {
        const expectedCorrAmt =
          persistedCorrType === 'CREDIT_NOTE' && corrDeltaDec && corrDeltaDec.gt(0)
            ? corrDeltaDec
            : persistedCorrType === 'REPLACEMENT_INVOICE' && netRes.originalAmount && netRes.originalAmount.sub(invDerived).abs().gt(0)
              ? netRes.originalAmount.sub(invDerived).abs()
              : discrepancy.abs().gt(0) ? discrepancy.abs() : invDerived;
        const cDoc = await validateTrustedEvidenceDocument(tx, organizationId, input.correctionDocumentId, {
          amount: expectedCorrAmt,
          currency: sc.currency,
          taxBasis: sc.taxBasis,
          allowedEntityIds: [sc.freightId, inv.id, ...(persistedCorrInvId ? [persistedCorrInvId] : []), ...(sc.bookingId ? [sc.bookingId] : [])],
          label: 'Düzeltme',
        });
        persistedCorrDocId = cDoc.id;
        if (!persistedCorrType) persistedCorrType = 'SETTLED_RECONCILIATION';
      }

      const updated = await tx.financeShipmentCost.update({
        where: { id: sc.id },
        data: {
          invoiceId: inv.id,
          invoicedAmount: invDerived.toFixed(4),
          discrepancyAmount: discrepancy.toFixed(4),
          correctionDocumentId: persistedCorrDocId,
          correctionInvoiceId: persistedCorrInvId,
          correctionType: persistedCorrType,
          reconciledAt: new Date(),
          reconciledById: request.scope!.userId,
          status: 'RECONCILED',
          ...(input.note ? { note: input.note } : {}),
        },
      });
      await this.audit.record(request, 'FINANCE_RECONCILED', { resourceId: updated.id }, tx);
      return {
        id: updated.id,
        freightId: updated.freightId,
        invoiceId: inv.id,
        correctionDocumentId: updated.correctionDocumentId,
        correctionInvoiceId: updated.correctionInvoiceId,
        correctionType: updated.correctionType,
        status: updated.status,
        invoicedAmount: money(invDerived),
        discrepancyAmount: money(discrepancy),
      };
    });
  }

  /**
   * Explicit authorized correction workflow for a RECONCILED FinanceShipmentCost.
   * Atomically locks the row, reverses any active ValueLedgerEvent rows derived from
   * its invoice/booking (preserving immutable history & audit evidence), validates any
   * new links, and resets status to INVOICED / CONTRACTED for re-reconciliation.
   */
  async correctShipmentCost(request: ApiRequest, id: string, input: z.infer<typeof correctShipmentCostSchema>) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "FinanceShipmentCost"
        WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException();
      const sc = await tx.financeShipmentCost.findFirstOrThrow({ where: { organizationId, id } });
      if (sc.status !== 'RECONCILED') {
        operationConflict('NOT_RECONCILED', 'Yalnızca RECONCILED durumundaki kayıtlar /correct akışıyla düzeltilebilir.');
      }

      // Atomically reverse affected active Value Ledger events (preserving full audit trail!)
      const affectedConds: Prisma.ValueLedgerEventWhereInput[] = [];
      if (sc.invoiceId) {
        affectedConds.push({ sourceKind: 'INVOICE', sourceId: sc.invoiceId });
        affectedConds.push({ sourceKind: 'MANUAL_EVIDENCE', sourceId: sc.invoiceId });
        affectedConds.push({ sourceKind: 'MANUAL_EVIDENCE', baselineSource: { path: ['evidenceInvoiceId'], equals: sc.invoiceId } });
      }
      if (sc.correctionInvoiceId) {
        affectedConds.push({ sourceKind: 'INVOICE', sourceId: sc.correctionInvoiceId });
        affectedConds.push({ sourceKind: 'MANUAL_EVIDENCE', sourceId: sc.correctionInvoiceId });
      }
      if (sc.bookingId) {
        affectedConds.push({ sourceKind: 'BOOKING', sourceId: sc.bookingId });
      }
      let reversedEventCount = 0;
      if (affectedConds.length > 0) {
        const affected = await tx.valueLedgerEvent.findMany({
          where: { organizationId, reversedAt: null, OR: affectedConds },
          select: { id: true },
        });
        const now = new Date();
        for (const ev of affected) {
          await tx.valueLedgerEvent.update({
            where: { id: ev.id },
            data: {
              reversedAt: now,
              reversalReason: `SHIPMENT_COST_CORRECTED: ${input.reason}`.slice(0, 240),
              reversedBy: request.scope!.userId,
            },
          });
          await this.audit.record(request, 'VALUE_EVENT_REVERSED', { resourceId: ev.id }, tx);
          reversedEventCount++;
        }
      }

      const nextInvoiceId = input.invoiceId === undefined ? sc.invoiceId : input.invoiceId;
      let nextInvoicedDec: Dec | null = null;
      if (nextInvoiceId) {
        const inv = await tx.documentInvoice.findFirst({
          where: { organizationId, id: nextInvoiceId, status: 'ACTIVE' },
          include: {
            allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } },
            shipmentCosts: { select: { id: true } },
          },
        });
        if (!inv) operationConflict('INVOICE_NOT_ACTIVE', 'Düzeltme için belirtilen fatura aktif değil veya bulunamadı.');
        if (inv.currency !== sc.currency || inv.taxBasis !== sc.taxBasis) {
          operationConflict('INVOICE_CURRENCY_MISMATCH', 'Düzeltme faturası para birimi/vergi bazı eşleşmiyor.');
        }
        validateInvoiceCounterpartyAndBooking(inv, {
          bookingId: sc.bookingId,
          carrierOrgId: sc.carrierOrgId,
          carrierName: sc.carrierName,
        });
        const otherLinked = inv.shipmentCosts.filter(o => o.id !== sc.id);
        if (otherLinked.length > 0 && inv.allocations.length === 0) {
          operationConflict('INVOICE_ALREADY_LINKED', 'Çoklu gönderi faturasında InvoiceTripAllocation zorunludur.');
        }
        nextInvoicedDec = resolveAuthoritativeInvoiceAmountForFreight(inv, sc.freightId);
      }

      const nextAgreed = input.agreedAmount !== undefined ? decimal(input.agreedAmount) : decimal(sc.agreedAmount.toString());
      const nextAdd = input.additionalChargesAmount !== undefined ? decimal(input.additionalChargesAmount) : (sc.additionalChargesAmount ? decimal(sc.additionalChargesAmount.toString()) : D_ZERO);
      const nextBench = input.contractedBenchmarkAmount === undefined
        ? (sc.contractedBenchmarkAmount ? decimal(sc.contractedBenchmarkAmount.toString()) : null)
        : (input.contractedBenchmarkAmount === null ? null : decimal(input.contractedBenchmarkAmount));

      let nextBaselineDocId = sc.baselineDocumentId;
      if (input.baselineSource === null) {
        nextBaselineDocId = null;
      } else if (input.baselineSource?.evidenceDocumentId) {
        if (!nextBench) operationConflict('BENCHMARK_AMOUNT_REQUIRED', 'Referans belgesi için contractedBenchmarkAmount zorunludur.');
        const bDoc = await validateTrustedEvidenceDocument(tx, organizationId, input.baselineSource.evidenceDocumentId, {
          amount: nextBench,
          currency: sc.currency,
          taxBasis: sc.taxBasis,
          allowedEntityIds: [sc.freightId, ...(sc.bookingId ? [sc.bookingId] : [])],
          label: 'Sözleşme referansı',
        });
        nextBaselineDocId = bDoc.id;
      } else if (input.contractedBenchmarkAmount !== undefined && input.baselineSource === undefined) {
        // Changing benchmark amount invalidates the previously bound baseline document.
        nextBaselineDocId = null;
      }

      const nextDiscrepancy = nextInvoicedDec !== null ? nextInvoicedDec.add(nextAdd).sub(nextAgreed).toFixed(4) : null;
      const updated = await tx.financeShipmentCost.update({
        where: { id: sc.id },
        data: {
          invoiceId: nextInvoiceId,
          agreedAmount: nextAgreed.toFixed(4),
          contractedBenchmarkAmount: nextBench !== null ? nextBench.toFixed(4) : null,
          ...(input.baselineSource !== undefined ? { baselineSource: input.baselineSource === null ? Prisma.JsonNull : (input.baselineSource as Prisma.InputJsonValue) } : {}),
          baselineDocumentId: nextBaselineDocId,
          invoicedAmount: nextInvoicedDec !== null ? nextInvoicedDec.toFixed(4) : null,
          additionalChargesAmount: nextAdd.gt(0) ? nextAdd.toFixed(4) : null,
          discrepancyAmount: nextDiscrepancy,
          correctionDocumentId: null,
          correctionInvoiceId: null,
          correctionType: null,
          reconciledAt: null,
          reconciledById: null,
          status: nextInvoicedDec !== null ? 'INVOICED' : 'CONTRACTED',
          note: (input.note ?? `DÜZELTME: ${input.reason}`).slice(0, 500),
        },
      });
      await this.audit.record(request, 'SHIPMENT_COST_UPSERTED', { resourceId: updated.id }, tx);
      return {
        id: updated.id,
        freightId: updated.freightId,
        status: updated.status,
        reversedValueLedgerEvents: reversedEventCount,
        discrepancyAmount: updated.discrepancyAmount ? money(updated.discrepancyAmount) : null,
      };
    });
  }

  async listBudgets(request: ApiRequest, query: z.infer<typeof budgetQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const rows = await this.store.db.financeBudget.findMany({
      where: {
        organizationId,
        ...(query.period ? { period: query.period } : {}),
        ...(query.scopeKind ? { scopeKind: query.scopeKind } : {}),
        ...(query.includeArchived === 'true' ? {} : { archivedAt: null }),
      },
      orderBy: [{ period: 'desc' }, { scopeKind: 'asc' }],
    });

    // Compute actuals per budget period using real calendar month-end (incl. 29/30/31!), FX conversion,
    // and CARRIER_OPEX strictly from fleet operating expenses (FinanceEntry COST + PeriodFixedCost), NEVER FreightListing!
    const periods = [...new Set(rows.map(r => r.period))].sort();
    const minFrom = periods.length ? `${periods[0]}-01` : defaultDateRange().from;
    const maxEnd = periods.length
      ? (() => {
          const [ly, lm] = periods[periods.length - 1].split('-').map(Number);
          const lastDay = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
          return `${periods[periods.length - 1]}-${String(lastDay).padStart(2, '0')}`;
        })()
      : defaultDateRange().to;

    const [actualFreights, fleetEntries, fleetFixedCosts, fx] = periods.length
      ? await Promise.all([
          this.store.db.freightListing.findMany({
            where: { organizationId, status: { not: 'ARCHIVED' }, pickupDate: { gte: new Date(`${minFrom}T00:00:00Z`), lte: new Date(`${maxEnd}T23:59:59.999Z`) } },
            select: {
              id: true,
              originCity: true,
              destinationCity: true,
              pickupDate: true,
              rateAmount: true,
              currency: true,
              marketListings: { where: { organizationId }, select: { bookings: { where: { status: 'CONFIRMED' }, select: { id: true, carrierId: true } } } },
            },
          }),
          this.store.db.financeEntry.findMany({
            where: { organizationId, kind: 'COST', reversedAt: null, transactionOn: { gte: new Date(`${minFrom}T00:00:00Z`), lte: new Date(`${maxEnd}T23:59:59.999Z`) } },
            select: { tripId: true, category: true, currency: true, amount: true, transactionOn: true, details: true },
          }),
          this.store.db.periodFixedCost.findMany({
            where: { organizationId, reversedAt: null, period: { in: periods } },
            select: { category: true, period: true, currency: true, taxBasis: true, amount: true },
          }),
          FinanceFxResolver.load(this.store.db, minFrom, maxEnd),
        ])
      : [[], [], [], await FinanceFxResolver.load(this.store.db, minFrom, maxEnd)];

    const savedCosts = actualFreights.length
      ? await this.store.db.financeShipmentCost.findMany({
          where: { organizationId, freightId: { in: actualFreights.map(f => f.id) } },
          include: {
            invoice: {
              select: {
                id: true,
                status: true,
                direction: true,
                currency: true,
                taxBasis: true,
                netAmount: true,
                grossAmount: true,
                bookingId: true,
                carrierOrgId: true,
                issuerNormalized: true,
                originalInvoiceId: true,
                isCreditNote: true,
                invoiceDate: true,
                allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } },
              },
            },
            correctionInvoice: {
              select: {
                id: true,
                status: true,
                direction: true,
                currency: true,
                taxBasis: true,
                netAmount: true,
                grossAmount: true,
                bookingId: true,
                carrierOrgId: true,
                issuerNormalized: true,
                originalInvoiceId: true,
                isCreditNote: true,
                invoiceDate: true,
                allocations: { select: { allocatedNetAmount: true, allocatedGrossAmount: true, trip: { select: { freightId: true } } } },
              },
            },
          },
        })
      : [];
    const savedByFreight = new Map<string, (typeof savedCosts)[number][]>();
    for (const sc of savedCosts) {
      const list = savedByFreight.get(sc.freightId) ?? [];
      list.push(sc);
      savedByFreight.set(sc.freightId, list);
    }

    return rows.map(b => {
      let actualSum = D_ZERO;
      let committedSum = D_ZERO;
      let plannedSum = D_ZERO;
      let matchCount = 0;
      let committedCount = 0;
      const unconverted = new Set<string>();

      if (b.scopeKind === 'CARRIER_OPEX') {
        // Fleet operating costs ONLY (variable + direct fixed + non-duplicate period fixed pools).
        const directFixedCats = new Set<string>();
        for (const e of fleetEntries) {
          const day = e.transactionOn.toISOString().slice(0, 10);
          if (!day.startsWith(b.period)) continue;
          const details = (e.details ?? {}) as Record<string, unknown>;
          if (details.classification && details.classification !== 'ECONOMIC') continue;
          if (details.basis === 'ESTIMATED') continue;
          const taxVal = b.taxBasis === 'GROSS' && typeof details.tax === 'string' ? decimal(details.tax) : D_ZERO;
          const conv = fx.convert(e.amount.add(taxVal), e.currency, b.currency, day);
          if (!conv) { unconverted.add(e.currency); continue; }
          if (classifyCostBucket(e.category) === 'FIXED') directFixedCats.add(e.category.toUpperCase());
          actualSum = actualSum.add(conv.value.toDecimalPlaces(4));
          matchCount++;
        }
        for (const pfc of fleetFixedCosts) {
          if (pfc.period !== b.period || pfc.taxBasis !== b.taxBasis) continue;
          if (directFixedCats.has(pfc.category.toUpperCase())) continue; // anti-double-count
          const conv = fx.convert(pfc.amount, pfc.currency, b.currency, `${b.period}-15`);
          if (!conv) { unconverted.add(pfc.currency); continue; }
          actualSum = actualSum.add(conv.value.toDecimalPlaces(4));
          matchCount++;
        }
      } else {
        for (const f of actualFreights) {
          const day = f.pickupDate.toISOString().slice(0, 10);
          if (!day.startsWith(b.period)) continue;
          const list = savedByFreight.get(f.id);
          const confirmedBookings = f.marketListings.flatMap(listing => listing.bookings);
          const items = list && list.length > 0 ? list : [undefined];
          for (const sc of items) {
            const cur = sc?.currency ?? f.currency;
            const tb = sc?.taxBasis ?? 'NET';
            if (tb !== b.taxBasis) continue;
            const corridor = sc?.corridorKey ?? `${f.originCity} → ${f.destinationCity}`;
            if (b.scopeKind === 'CORRIDOR' && corridor !== b.corridorKey) continue;
            if (b.scopeKind === 'CARRIER' && (sc?.carrierOrgId ?? sc?.carrierName?.toLowerCase() ?? confirmedBookings[0]?.carrierId ?? '') !== b.carrierOrgKey) continue;
            const netPayable = sc?.invoice
              ? resolveNetPayableForShipmentCost(
                  sc.invoice,
                  sc.correctionInvoice ?? null,
                  sc.correctionType ?? null,
                  f.id,
                  { strict: false },
                )
              : null;
            const isInvoiced = netPayable?.amount !== null && netPayable?.amount !== undefined && netPayable.effectiveInvoice !== null;
            const isCommitted = Boolean(sc) || confirmedBookings.length > 0;
            const amt = isInvoiced
              ? netPayable!.amount!.add(sc?.additionalChargesAmount ?? 0)
              : sc
                ? decimal(sc.agreedAmount.toString()).add(sc.additionalChargesAmount ?? 0)
                : decimal(f.rateAmount.toString());
            const amtCur = isInvoiced ? netPayable!.effectiveInvoice!.currency : cur;
            const conv = fx.convert(amt, amtCur, b.currency, day);
            if (!conv) { unconverted.add(amtCur); continue; }
            if (isInvoiced) {
              actualSum = actualSum.add(conv.value.toDecimalPlaces(4));
              matchCount++;
            } else if (isCommitted) {
              committedSum = committedSum.add(conv.value.toDecimalPlaces(4));
              committedCount++;
            } else {
              plannedSum = plannedSum.add(conv.value.toDecimalPlaces(4));
            }
          }
        }
      }

      const budgetDec = decimal(b.budgetAmount.toString());
      const hasAnyData = matchCount > 0 || committedCount > 0;
      const totalExposure = actualSum.add(committedSum);
      const variance = matchCount > 0 ? actualSum.sub(budgetDec) : null;
      const utilPct = matchCount > 0 ? safePct(actualSum, budgetDec) : null;
      const status: 'UNDER_BUDGET' | 'NEAR_LIMIT' | 'OVER_BUDGET' | 'NO_DATA' =
        matchCount === 0 ? 'NO_DATA'
        : actualSum.gt(budgetDec) ? 'OVER_BUDGET'
        : actualSum.mul(100).div(budgetDec).gte(b.alertThresholdPct) ? 'NEAR_LIMIT'
        : 'UNDER_BUDGET';
      const coverageStatus = unconverted.size > 0 ? 'PARTIAL' : !hasAnyData ? 'MISSING_DATA' : (committedCount > 0 && matchCount === 0) ? 'PARTIAL' : 'FULL';

      return budgetViewSchema.parse({
        id: b.id,
        scopeKind: b.scopeKind,
        period: b.period,
        corridorKey: b.corridorKey,
        carrierOrgKey: b.carrierOrgKey,
        currency: b.currency,
        taxBasis: b.taxBasis,
        budgetAmount: money(budgetDec),
        actualAmount: matchCount > 0 ? money(actualSum) : (committedCount > 0 ? '0.00' : null),
        committedAmount: money(committedSum),
        plannedOpportunityAmount: money(plannedSum),
        totalExposureAmount: hasAnyData ? money(totalExposure) : null,
        varianceAmount: variance === null ? null : money(variance),
        variancePct: variance === null ? null : safePct(variance, budgetDec),
        utilizationPct: utilPct,
        status,
        coverageStatus,
        unconvertedCurrencies: [...unconverted].sort(),
        alertThresholdPct: b.alertThresholdPct,
        note: b.note,
        version: b.version,
        archivedAt: b.archivedAt?.toISOString() ?? null,
        createdAt: b.createdAt.toISOString(),
      });
    });
  }

  async createBudget(request: ApiRequest, input: z.infer<typeof createBudgetSchema>) {
    return this.store.write(request, 'finance-profile', async (tx, organizationId) => {
      if (input.requestKey) {
        const prior = await tx.financeBudget.findUnique({
          where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
        });
        if (prior) return this.serializeBudgetSimple(prior);
      }
      if (decimal(input.budgetAmount).lte(0)) operationConflict('INVALID_AMOUNT', 'Bütçe sıfırdan büyük olmalıdır.');
      const row = await tx.financeBudget.create({
        data: {
          id: randomUUID(),
          organizationId,
          scopeKind: input.scopeKind,
          period: input.period,
          corridorKey: input.corridorKey ?? '',
          carrierOrgKey: input.carrierOrgKey ?? '',
          currency: input.currency,
          taxBasis: input.taxBasis,
          budgetAmount: decimal(input.budgetAmount).toFixed(4),
          alertThresholdPct: input.alertThresholdPct,
          note: input.note ?? null,
          requestKey: input.requestKey ?? null,
          createdById: request.scope!.userId,
        },
      }).catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          operationConflict('BUDGET_ALREADY_EXISTS', 'Bu dönem, kapsam ve para birimi için aktif bütçe zaten var.');
        }
        throw err;
      });
      await this.audit.record(request, 'BUDGET_CREATED', { resourceId: row.id }, tx);
      return this.serializeBudgetSimple(row);
    });
  }

  async updateBudget(request: ApiRequest, id: string, input: z.infer<typeof updateBudgetSchema>) {
    return this.store.write(request, 'finance-profile', async (tx, organizationId) => {
      const current = await tx.financeBudget.findFirst({ where: { organizationId, id } });
      if (!current) throw new NotFoundException();
      if (input.budgetAmount !== undefined && decimal(input.budgetAmount).lte(0)) {
        operationConflict('INVALID_AMOUNT', 'Bütçe sıfırdan büyük olmalıdır.');
      }
      const updated = await tx.financeBudget.update({
        where: { id: current.id },
        data: {
          ...(input.budgetAmount !== undefined ? { budgetAmount: decimal(input.budgetAmount).toFixed(4) } : {}),
          ...(input.alertThresholdPct !== undefined ? { alertThresholdPct: input.alertThresholdPct } : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.archive ? { archivedAt: new Date() } : {}),
          version: { increment: 1 },
        },
      });
      await this.audit.record(request, input.archive ? 'BUDGET_ARCHIVED' : 'BUDGET_UPDATED', { resourceId: updated.id }, tx);
      return this.serializeBudgetSimple(updated);
    });
  }

  private serializeBudgetSimple(b: { id: string; scopeKind: string; period: string; corridorKey: string; carrierOrgKey: string; currency: string; taxBasis: string; budgetAmount: Prisma.Decimal; alertThresholdPct: number; note: string | null; version: number; archivedAt: Date | null; createdAt: Date }) {
    return budgetViewSchema.parse({
      id: b.id,
      scopeKind: b.scopeKind,
      period: b.period,
      corridorKey: b.corridorKey,
      carrierOrgKey: b.carrierOrgKey,
      currency: b.currency,
      taxBasis: b.taxBasis,
      budgetAmount: money(b.budgetAmount),
      actualAmount: null,
      varianceAmount: null,
      variancePct: null,
      utilizationPct: null,
      status: 'NO_DATA',
      alertThresholdPct: b.alertThresholdPct,
      note: b.note,
      version: b.version,
      archivedAt: b.archivedAt?.toISOString() ?? null,
      createdAt: b.createdAt.toISOString(),
    });
  }

  async auditDownload(request: ApiRequest) {
    await this.store.write(request, 'finance-export', tx =>
      this.audit.record(request, 'DATA_EXPORT_DOWNLOADED', {}, tx));
  }

  async exportReport(request: ApiRequest, query: z.infer<typeof exportQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const org = await this.store.db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } });
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const taxBasis = query.taxBasis ?? 'NET';
    const ds = await this.loadShipments(organizationId, from, to, currency, taxBasis);
    // Identical canonical eligibility filter as overview(), carrierComparison(), monthlyTrend() and budgets!
    const isEligible = (r: (typeof ds.rows)[number]) =>
      !r.fxMissing && r.costStatus !== 'TAX_BASIS_MISMATCH' && r.costStatus !== 'AMBIGUOUS_BOOKING';
    const comparableRows = ds.rows.filter(isEligible);
    const excludedCount = ds.rows.length - comparableRows.length;
    const invoicedCount = comparableRows.filter(r => r.commitmentStatus === 'ACTUAL_INVOICED').length;

    const table = {
      title: 'FreightOS Gönderici Lojistik Harcama Raporu',
      organizationName: org.name,
      periodLabel: `${from} .. ${to} (${taxBasis})`,
      currency,
      coverageLabel: `${invoicedCount}/${comparableRows.length} uygun faturalı gönderi (${excludedCount} hariç tutuldu)`,
      methodology: 'decimal.js (38 basamak). Fiili Harcama yalnızca faturalanan ve alacak dekontu/yenileme faturası uygulanmış uygun (FX/vergi bazı/tekil rezervasyon) tutarlardan oluşur; Taahhüt yalnızca onaylı rezervasyon/gönderi maliyeti kayıtlarını kapsar; rezervasyonsuz ilanlar Planlanan Fırsat olarak ayrı tutulur. Hariç tutulan satırlar sayısal toplama dahil edilmez.',
      disclaimer: 'Doğrulanmış tasarruf ve tahmini etki birbirinden ayrı raporlanır. Rezervasyonsuz ilanlar ve hariç tutulan (FX_MISSING / TAX_BASIS_MISMATCH / AMBIGUOUS_BOOKING) satırlar fiili veya taahhüt toplamlarına dahil edilmez.',
      sourceReferences: [
        ...ds.warnings,
        `EXCLUDED_ROW_COUNT:${excludedCount}`,
        `TAX_BASIS:${taxBasis}`,
      ],
      columns: [
        { key: 'pickupDate', header: 'Tarih', width: 12 },
        { key: 'corridorKey', header: 'Koridor', width: 24 },
        { key: 'carrierName', header: 'Taşıyıcı', width: 20 },
        { key: 'actualSpending', header: 'Fiili Faturalı', width: 14 },
        { key: 'committedSpending', header: 'Taahhüt', width: 14 },
        { key: 'plannedOpportunity', header: 'Planlanan İlan', width: 14 },
        { key: 'discrepancyAmount', header: 'Fark', width: 12 },
        { key: 'costPerTonne', header: 'Maliyet/Ton', width: 14 },
        { key: 'status', header: 'Durum', width: 14 },
        { key: 'eligibilityStatus', header: 'Rapor Uygunluğu', width: 22 },
      ],
      rows: ds.rows.map(r => {
        const eligible = isEligible(r);
        const eligibilityStatus = eligible
          ? 'INCLUDED'
          : r.costStatus === 'TAX_BASIS_MISMATCH'
            ? 'EXCLUDED_TAX_BASIS_MISMATCH'
            : r.fxMissing
              ? 'EXCLUDED_FX_MISSING'
              : 'EXCLUDED_AMBIGUOUS_BOOKING';
        return {
          pickupDate: r.pickupDate,
          corridorKey: r.corridorKey,
          carrierName: r.carrierName,
          actualSpending: eligible && r.commitmentStatus === 'ACTUAL_INVOICED' ? r.totalCarrierCost : '0.00',
          committedSpending: eligible && r.commitmentStatus === 'COMMITTED' ? r.totalCarrierCost : '0.00',
          plannedOpportunity: eligible && r.commitmentStatus === 'PLANNED_OPPORTUNITY' ? r.totalCarrierCost : '0.00',
          discrepancyAmount: eligible ? r.discrepancyAmount : null,
          costPerTonne: eligible ? r.costPerTonne : null,
          status: r.status,
          eligibilityStatus,
        };
      }),
    };

    const bytes = query.format === 'pdf' ? await buildFinancePdfBuffer(table) : await buildFinanceExcelBuffer(table);
    return {
      bytes,
      mimeType: query.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: `freightos-shipper-${from}-${to}.${query.format}`,
    };
  }
}

@ApiTags('Finans · Gönderici')
@Controller('finance/shipper')
export class FinanceShipperController {
  constructor(private readonly service: FinanceShipperService) {}

  @Get('overview')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: dateRangeQuerySchema, result: shipperOverviewResponseSchema })
  overview(@Req() req: ApiRequest, @Query(new SchemaPipe(dateRangeQuerySchema)) query: z.infer<typeof dateRangeQuerySchema>) {
    return this.service.overview(req, query);
  }

  @Get('shipments')
  @OrganizationAccess('finance-read')
  listShipments(@Req() req: ApiRequest, @Query(new SchemaPipe(shipmentsQuerySchema)) query: z.infer<typeof shipmentsQuerySchema>) {
    return this.service.listShipments(req, query);
  }

  @Post('shipments')
  @OrganizationAccess('finance-cost')
  upsertShipment(@Req() req: ApiRequest, @Body(new SchemaPipe(upsertShipmentCostSchema)) body: z.infer<typeof upsertShipmentCostSchema>) {
    return this.service.upsertShipmentCost(req, body);
  }

  @Post('shipments/:id/reconcile')
  @OrganizationAccess('finance-correct')
  reconcileShipment(
    @Req() req: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(reconcileShipmentCostSchema)) body: z.infer<typeof reconcileShipmentCostSchema>,
  ) {
    return this.service.reconcileShipmentCost(req, id, body);
  }

  @Post('shipments/:id/correct')
  @OrganizationAccess('finance-correct')
  correctShipment(
    @Req() req: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(correctShipmentCostSchema)) body: z.infer<typeof correctShipmentCostSchema>,
  ) {
    return this.service.correctShipmentCost(req, id, body);
  }

  @Get('carriers')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: dateRangeQuerySchema, result: z.array(shipperCarrierComparisonRowSchema) })
  carriers(@Req() req: ApiRequest, @Query(new SchemaPipe(dateRangeQuerySchema)) query: z.infer<typeof dateRangeQuerySchema>) {
    return this.service.carrierComparison(req, query);
  }

  @Get('budgets')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: budgetQuerySchema, result: z.array(budgetViewSchema) })
  budgets(@Req() req: ApiRequest, @Query(new SchemaPipe(budgetQuerySchema)) query: z.infer<typeof budgetQuerySchema>) {
    return this.service.listBudgets(req, query);
  }

  @Post('budgets')
  @OrganizationAccess('finance-profile')
  @Contract({ ...scoped, status: 201, body: createBudgetSchema, result: budgetViewSchema })
  createBudget(@Req() req: ApiRequest, @Body(new SchemaPipe(createBudgetSchema)) body: z.infer<typeof createBudgetSchema>) {
    return this.service.createBudget(req, body);
  }

  @Patch('budgets/:id')
  @OrganizationAccess('finance-profile')
  @Contract({ ...scoped, body: updateBudgetSchema, result: budgetViewSchema })
  updateBudget(@Req() req: ApiRequest, @Id() id: string, @Body(new SchemaPipe(updateBudgetSchema)) body: z.infer<typeof updateBudgetSchema>) {
    return this.service.updateBudget(req, id, body);
  }

  @Get('export')
  @OrganizationAccess('finance-export')
  async export(@Req() req: ApiRequest, @Query(new SchemaPipe(exportQuerySchema)) query: z.infer<typeof exportQuerySchema>, @Res() res: Response) {
    const file = await this.service.exportReport(req, query);
    await this.service.auditDownload(req);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(file.bytes);
  }
}
