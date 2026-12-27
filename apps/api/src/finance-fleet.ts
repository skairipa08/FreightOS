import {
  Body,
  Controller,
  Get,
  HttpCode,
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
  cashFlowResponseSchema,
  createPeriodFixedCostSchema,
  dateRangeQuerySchema,
  financeContextSchema,
  financeCurrency,
  fleetOverviewResponseSchema,
  idSchema,
  normalizeFinanceCategory,
  periodFixedCostViewSchema,
  periodSchema,
  profitabilityPageSchema,
  profitabilityQuerySchema,
  reverseFinanceRecordSchema,
  revisePeriodFixedCostSchema,
  utilizationRowSchema,
  type FinanceContext,
} from '@freightos/contracts';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { OrganizationAccess, permits } from './authorization';
import { auditTripMetrics, decimal, money } from './cpie';
import { computeCorrectedInvoiceBalance } from './finance-evidence-rules';
import { computeDriverWaitingIntervals } from './driver-portal';
import { buildFinanceExcelBuffer, buildFinancePdfBuffer } from './finance-export';
import { FinanceFxResolver } from './finance-fx';
import { entrySignature } from './finance-ledger';
import {
  aggregateAgingBuckets,
  allocatePeriodFixedCostsToTrips,
  buildFleetInsights,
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
import { computeDaysBetweenUtc } from './receivables-helpers';

const scoped = { auth: true, scoped: true, errors: [409] };
const Id = () => Param('id', new SchemaPipe(idSchema));
const fixedCostQuerySchema = z.strictObject({
  period: periodSchema.optional(),
  vehicleId: idSchema.optional(),
  includeReversed: z.enum(['true', 'false']).optional(),
});
const exportQuerySchema = dateRangeQuerySchema.extend({
  format: z.enum(['xlsx', 'pdf']).default('xlsx'),
  groupBy: z.enum(['vehicle', 'driver', 'customer', 'route', 'trip']).default('vehicle'),
});

type Currency = z.infer<typeof financeCurrency>;

interface TripAgg {
  tripId: string;
  reference: string;
  vehicleId: string;
  vehiclePlate: string;
  driverId: string;
  driverName: string;
  customerKey: string;
  customerLabel: string;
  corridor: string;
  period: string;
  revenue: Dec;
  variableCost: Dec;
  directFixedCost: Dec;
  allocatedPoolCost: Dec;
  directFixedCategories: Set<string>;
  categoryTotals: Map<string, Dec>;
  loadedKm: number | null;
  emptyKm: number | null;
  totalKm: number | null;
  activeHours: Dec;
  days: Dec;
  waitingMinutes: number;
  covered: boolean;
  hasAnyEntries: boolean;
  hasStaleReconciliation: boolean;
  hasMissingFx: boolean;
  isReconciled: boolean;
}

@Injectable()
export class FinanceFleetService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
  ) {}

  async getContext(request: ApiRequest): Promise<FinanceContext> {
    const scope = request.scope!;
    const org = await this.store.db.organization.findFirst({
      where: { id: scope.organizationId, memberships: { some: { userId: scope.userId } } },
      select: { id: true, name: true, currency: true, timeZone: true, activities: true },
    });
    if (!org) throw new NotFoundException();
    const activities: readonly ('CARRIER' | 'SHIPPER' | 'FORWARDER')[] = org.activities.length ? org.activities : ['CARRIER'];
    const parsedCurrency = financeCurrency.safeParse(org.currency);
    return financeContextSchema.parse({
      organizationId: org.id,
      organizationName: org.name,
      currency: parsedCurrency.success ? parsedCurrency.data : 'EUR',
      timeZone: org.timeZone,
      activities: [...activities],
      isCarrier: activities.includes('CARRIER') || activities.includes('FORWARDER'),
      isShipper: activities.includes('SHIPPER') || activities.includes('FORWARDER'),
      isForwarder: activities.includes('FORWARDER'),
      role: scope.role,
      canReadFinance: permits(scope.role, 'finance-read'),
      canWriteCost: permits(scope.role, 'finance-cost'),
      canWriteRevenue: permits(scope.role, 'finance-revenue'),
      canWriteProfile: permits(scope.role, 'finance-profile'),
      canCorrect: permits(scope.role, 'finance-correct'),
      canExport: permits(scope.role, 'finance-export'),
    });
  }

  private async resolveTargetCurrency(organizationId: string, requested?: Currency): Promise<Currency> {
    if (requested) return requested;
    const org = await this.store.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } });
    const parsed = financeCurrency.safeParse(org?.currency);
    return parsed.success ? parsed.data : 'EUR';
  }

  private async loadDataset(organizationId: string, fromDate: string, toDate: string, targetCurrency: Currency, taxBasis: 'NET' | 'GROSS') {
    const fromUtc = new Date(`${fromDate}T00:00:00Z`);
    const toUtc = new Date(`${toDate}T23:59:59.999Z`);
    const periods = listPeriodsBetween(fromDate, toDate);

    const [trips, fixedPools, driverEvents, receivables, invoices, invoicePayments, fx, vehicles] = await Promise.all([
      this.store.db.trip.findMany({
        where: {
          organizationId,
          plannedPickup: { gte: fromUtc, lte: toUtc },
        },
        select: {
          id: true,
          reference: true,
          vehicleId: true,
          vehiclePlate: true,
          driverId: true,
          driverName: true,
          customerId: true,
          customer: { select: { id: true, name: true } },
          snapshot: true,
          status: true,
          plannedPickup: true,
          plannedDelivery: true,
          startedAt: true,
          deliveredAt: true,
          startKm: true,
          endKm: true,
          financeReconciliations: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: { details: true, estimate: { select: { currency: true } } },
          },
        },
      }),
      this.store.db.periodFixedCost.findMany({
        where: {
          organizationId,
          reversedAt: null,
          period: { in: periods },
        },
        include: { vehicle: { select: { plate: true } } },
      }),
      this.store.db.driverTripEvent.findMany({
        where: { organizationId },
        select: { tripId: true, eventType: true, occurredAtUtc: true },
      }),
      this.store.db.receivableInvoice.findMany({
        where: { organizationId, status: { not: 'CANCELLED' } },
        include: { payments: { where: { reversedAt: null } }, customer: { select: { id: true, name: true } } },
      }),
      this.store.db.documentInvoice.findMany({
        where: { organizationId },
        select: {
          id: true,
          status: true,
          direction: true,
          issuerName: true,
          invoiceNumber: true,
          invoiceNumberNormalized: true,
          invoiceDate: true,
          dueDate: true,
          currency: true,
          grossAmount: true,
          paidAmount: true,
          paymentStatus: true,
          originalInvoiceId: true,
          isCreditNote: true,
        },
      }),
      this.store.db.documentInvoicePayment.findMany({
        where: { organizationId, reversedAt: null },
        select: {
          id: true,
          invoiceId: true,
          amount: true,
          currency: true,
          paidOn: true,
          refunds: {
            select: {
              id: true,
              amount: true,
              currency: true,
              refundedOn: true,
            },
          },
        },
      }),
      FinanceFxResolver.load(this.store.db, fromDate, toDate),
      this.store.db.vehicle.findMany({
        where: { organizationId, archivedAt: null, type: { not: 'TRAILER' } },
        select: { id: true, plate: true, type: true },
      }),
    ]);

    // Load ALL active FinanceEntry rows belonging to the selected trips (NO transactionOn cutoff!).
    const tripIds = trips.map(t => t.id);
    const entries = tripIds.length > 0
      ? await this.store.db.financeEntry.findMany({
          where: {
            organizationId,
            reversedAt: null,
            tripId: { in: tripIds },
          },
        })
      : [];

    // If any entry falls outside [fromDate, toDate], load FX covering all entry dates too.
    const allEntryDays = entries.map(e => e.transactionOn.toISOString().slice(0, 10)).sort();
    const fxMinDate = allEntryDays[0] && allEntryDays[0] < fromDate ? allEntryDays[0] : fromDate;
    const fxMaxDate = allEntryDays[allEntryDays.length - 1] && allEntryDays[allEntryDays.length - 1] > toDate
      ? allEntryDays[allEntryDays.length - 1]
      : toDate;
    const effectiveFx = (fxMinDate < fromDate || fxMaxDate > toDate)
      ? await FinanceFxResolver.load(this.store.db, fxMinDate, fxMaxDate)
      : fx;

    const unconvertedCurrencies = new Set<string>();
    const warnings = new Set<string>();
    let fxFallbackCount = 0;

    // Wait minutes per trip
    const eventsByTrip = new Map<string, typeof driverEvents>();
    for (const ev of driverEvents) {
      const list = eventsByTrip.get(ev.tripId) ?? [];
      list.push(ev);
      eventsByTrip.set(ev.tripId, list);
    }
    const waitByTrip = new Map<string, number>();
    for (const [tid, list] of eventsByTrip) {
      waitByTrip.set(tid, computeDriverWaitingIntervals(list).totalMinutes);
    }

    // Build trip aggregates
    const tripMap = new Map<string, TripAgg>();
    for (const t of trips) {
      const snap = (t.snapshot ?? {}) as Record<string, unknown>;
      const closure = t.financeReconciliations[0]?.details as { input?: { customer?: string; pickupOdometer?: number } } | undefined;
      const custName = t.customer?.name?.trim() || String(closure?.input?.customer ?? snap.customerName ?? snap.customerCode ?? '').trim() || 'Müşteri belirtilmedi';
      const custKey = t.customer?.id ? `id:${t.customer.id}` : custName.toLowerCase();
      const orig = String(snap.originCity ?? '').trim();
      const dest = String(snap.destinationCity ?? '').trim();
      const corridor = orig && dest ? `${orig} → ${dest}` : 'Koridor belirtilmedi';
      const metrics = auditTripMetrics(t);
      const km = metrics.km;
      const emptyKm = closure?.input?.pickupOdometer !== undefined && t.startKm !== null && km !== null && km > 0
        ? Math.max(0, closure.input.pickupOdometer - t.startKm)
        : null;
      const loadedKm = km !== null && emptyKm !== null && km >= emptyKm ? km - emptyKm : null;
      const hours = metrics.hours !== null && metrics.hours > 0
        ? decimal(metrics.hours)
        : decimal(Math.max(1, (t.plannedDelivery.getTime() - t.plannedPickup.getTime()) / 3_600_000));
      const days = hours.div(24);
      const period = t.plannedPickup.toISOString().slice(0, 7);

      tripMap.set(t.id, {
        tripId: t.id,
        reference: t.reference,
        vehicleId: t.vehicleId,
        vehiclePlate: t.vehiclePlate,
        driverId: t.driverId,
        driverName: t.driverName,
        customerKey: custKey,
        customerLabel: custName,
        corridor,
        period,
        revenue: D_ZERO,
        variableCost: D_ZERO,
        directFixedCost: D_ZERO,
        allocatedPoolCost: D_ZERO,
        directFixedCategories: new Set(),
        categoryTotals: new Map(),
        loadedKm,
        emptyKm,
        totalKm: km,
        activeHours: hours,
        days,
        waitingMinutes: waitByTrip.get(t.id) ?? 0,
        covered: false,
        hasAnyEntries: false,
        hasStaleReconciliation: false,
        hasMissingFx: false,
        isReconciled: Boolean(t.financeReconciliations[0]),
      });
    }

    // Group active entries per trip for canonical entrySignature reconciliation freshness validation.
    const entriesByTrip = new Map<string, typeof entries>();
    for (const e of entries) {
      const list = entriesByTrip.get(e.tripId) ?? [];
      list.push(e);
      entriesByTrip.set(e.tripId, list);

      const agg = tripMap.get(e.tripId);
      if (!agg) continue;
      agg.hasAnyEntries = true;
      const details = (e.details ?? {}) as Record<string, unknown>;
      if (details.classification && details.classification !== 'ECONOMIC') continue;
      if (details.basis === 'ESTIMATED') continue;
      const day = e.transactionOn.toISOString().slice(0, 10);
      const taxVal = taxBasis === 'GROSS' && typeof details.tax === 'string' ? decimal(details.tax) : D_ZERO;
      const rawAmount = e.amount.add(taxVal);
      const conv = effectiveFx.convert(rawAmount, e.currency, targetCurrency, day);
      if (!conv) {
        agg.hasMissingFx = true;
        unconvertedCurrencies.add(e.currency);
        continue;
      }
      if (conv.usedFallback) fxFallbackCount++;
      const val = conv.value.toDecimalPlaces(4);
      const normCat = normalizeFinanceCategory(e.category);
      const bucket = classifyCostBucket(normCat);
      if (e.kind === 'REVENUE' || bucket === 'REVENUE') {
        agg.revenue = agg.revenue.add(val);
      } else if (bucket === 'FIXED') {
        agg.directFixedCost = agg.directFixedCost.add(val);
        agg.directFixedCategories.add(normCat);
        agg.categoryTotals.set(normCat, (agg.categoryTotals.get(normCat) ?? D_ZERO).add(val));
      } else {
        agg.variableCost = agg.variableCost.add(val);
        agg.categoryTotals.set(normCat, (agg.categoryTotals.get(normCat) ?? D_ZERO).add(val));
      }
    }

    // Convert PeriodFixedCost pools to targetCurrency & allocate without double counting
    const poolInputs = [];
    for (const p of fixedPools) {
      if (p.taxBasis !== taxBasis) {
        warnings.add('TAX_BASIS_MIXED_FIXED_COST_SKIPPED');
        continue;
      }
      const day = `${p.period}-15`;
      const conv = effectiveFx.convert(p.amount, p.currency, targetCurrency, day);
      if (!conv) {
        unconvertedCurrencies.add(p.currency);
        continue;
      }
      if (conv.usedFallback) fxFallbackCount++;
      poolInputs.push({
        id: p.id,
        vehicleId: p.vehicleId,
        category: p.category,
        period: p.period,
        amount: conv.value.toDecimalPlaces(4),
        allocationBasis: p.allocationBasis as 'VEHICLE_DIRECT' | 'FLEET_KM' | 'FLEET_DAY',
      });
    }

    const targets = [...tripMap.values()].map(t => ({
      tripId: t.tripId,
      vehicleId: t.vehicleId,
      period: t.period,
      km: decimal(t.totalKm ?? 0),
      days: t.days,
      directFixedCategories: t.directFixedCategories,
    }));
    const allocResult = allocatePeriodFixedCostsToTrips(poolInputs, targets);
    if (allocResult.avoidedDoubleCountCategories.length > 0) {
      warnings.add(`DOUBLE_COUNT_PREVENTED:${allocResult.avoidedDoubleCountCategories.length}`);
    }
    for (const [tid, amt] of allocResult.byTrip) {
      const agg = tripMap.get(tid);
      if (agg) agg.allocatedPoolCost = amt;
    }

    // Validate reconciliation freshness using the EXACT canonical entrySignature from FinanceLedger.
    const closureByTrip = new Map(trips.map(t => [t.id, t.financeReconciliations[0]]));
    for (const t of tripMap.values()) {
      const closure = closureByTrip.get(t.tripId);
      const tripEntries = entriesByTrip.get(t.tripId) ?? [];
      if (!closure) {
        t.isReconciled = false;
        t.covered = false;
        continue;
      }
      const details = closure.details as { signature?: string; revenue?: string; cost?: string } | undefined;
      const currentSig = entrySignature(tripEntries);
      const sigFresh = Boolean(details?.signature && details.signature === currentSig);
      if (!sigFresh) {
        t.hasStaleReconciliation = true;
        t.isReconciled = false;
        t.covered = false;
        warnings.add('STALE_RECONCILIATION_EXCLUDED');
      } else {
        t.isReconciled = true;
        t.covered = !t.hasMissingFx && t.revenue.gt(0);
      }
    }

    // Cash collected / paid & aging (strictly separate from revenue & operating profit!)
    const receivableOverdueByCustomer = new Map<string, Dec>();
    const collectionDaysByCustomer = new Map<string, number[]>();
    const receivableAgingEntries = [];
    const overdueItems = [];
    let cashCollected = D_ZERO;
    const cashInByPeriod = new Map<string, Dec>();
    const cashOutByPeriod = new Map<string, Dec>();
    const linkedDocInvoiceIds = new Set<string>();
    const receivableInvoiceKeys = new Set<string>();

    const normalizeParty = (value: string) => value.normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]/gu, '');
    const normalizeRef = (value: string) => value.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
    const today = new Date();
    for (const r of receivables) {
      if (r.documentInvoiceId) linkedDocInvoiceIds.add(r.documentInvoiceId);
      const rName = r.customer?.name?.trim() || r.customerName;
      // Strict counterparty-aware composite key (NEVER dedupe by invoice number alone!).
      receivableInvoiceKeys.add(`${normalizeParty(rName)}:${normalizeRef(r.invoiceRef)}:${r.currency}`);
      const rKey = r.customer?.id ? `id:${r.customer.id}` : rName.toLowerCase();
      let paidInInvCur = D_ZERO;
      for (const p of r.payments) {
        const payDay = p.paidOn.toISOString().slice(0, 10);
        if (p.currency === r.currency) paidInInvCur = paidInInvCur.add(p.amount.toString());
        else if (p.fxRate) paidInInvCur = paidInInvCur.add(decimal(p.amount.toString()).mul(p.fxRate.toString()));
        const daysToPay = Math.max(0, computeDaysBetweenUtc(r.issuedOn, p.paidOn));
        const dList = collectionDaysByCustomer.get(rKey) ?? [];
        dList.push(daysToPay);
        collectionDaysByCustomer.set(rKey, dList);

        if (payDay >= fromDate && payDay <= toDate) {
          const conv = effectiveFx.convert(p.amount, p.currency, targetCurrency, payDay);
          if (!conv) unconvertedCurrencies.add(p.currency);
          else {
            cashCollected = cashCollected.add(conv.value);
            const per = payDay.slice(0, 7);
            cashInByPeriod.set(per, (cashInByPeriod.get(per) ?? D_ZERO).add(conv.value));
          }
        }
      }
      const outstandingInvCur = decimal(r.amount.toString()).sub(paidInInvCur);
      if (outstandingInvCur.gt(0)) {
        const conv = effectiveFx.convert(outstandingInvCur, r.currency, targetCurrency, today.toISOString().slice(0, 10));
        if (!conv) {
          unconvertedCurrencies.add(r.currency);
        } else {
          receivableAgingEntries.push({ outstanding: conv.value, dueOn: r.dueOn });
          const daysOver = Math.max(0, computeDaysBetweenUtc(r.dueOn, today));
          if (daysOver > 0) {
            receivableOverdueByCustomer.set(rKey, (receivableOverdueByCustomer.get(rKey) ?? D_ZERO).add(conv.value));
            overdueItems.push({
              id: r.id,
              direction: 'RECEIVABLE' as const,
              reference: r.invoiceRef,
              counterparty: rName,
              dueOn: r.dueOn.toISOString().slice(0, 10),
              daysOverdue: daysOver,
              outstanding: money(conv.value),
              currency: targetCurrency,
            });
          }
        }
      }
    }

    // Group dated DocumentInvoicePayment rows by invoiceId (NEVER fabricate invoiceDate as payment date!)
    const paymentsByInvoice = new Map<string, typeof invoicePayments>();
    for (const p of invoicePayments) {
      const list = paymentsByInvoice.get(p.invoiceId) ?? [];
      list.push(p);
      paymentsByInvoice.set(p.invoiceId, list);
    }

    let cashPaid = D_ZERO;
    let cashRefundsReceived = D_ZERO;
    let cashRefundsPaid = D_ZERO;
    let undatedHistoricalCashPaid = D_ZERO;
    let undatedHistoricalCashCollected = D_ZERO;
    let unresolvedHistoricalCount = 0;
    let missingDueDateCount = 0;
    const undatedByCurrencyMap = new Map<string, { currency: Currency; direction: 'RECEIVABLE' | 'PAYABLE'; amount: Dec }>();
    const activeCreditNotes = invoices.filter(i => i.status === 'ACTIVE' && i.isCreditNote);
    const payableAgingEntries = [];
    for (const inv of invoices) {
      const isDuplicateReceivable = inv.direction === 'RECEIVABLE' && (
        linkedDocInvoiceIds.has(inv.id) ||
        receivableInvoiceKeys.has(`${normalizeParty(inv.issuerName)}:${inv.invoiceNumberNormalized}:${inv.currency}`)
      );
      if (isDuplicateReceivable) {
        warnings.add('DUPLICATE_RECEIVABLE_DOC_INVOICE_SKIPPED');
        continue;
      }

      const datedPayments = paymentsByInvoice.get(inv.id) ?? [];
      const netDatedSum = datedPayments.reduce((s, p) => {
        const refundedOnP = p.refunds.reduce((rs, rf) => rs.add(rf.amount.toString()), D_ZERO);
        return s.add(decimal(p.amount.toString()).sub(refundedOnP));
      }, D_ZERO);
      const paidAmt = decimal(inv.paidAmount.toString());
      const undatedDiff = paidAmt.gt(netDatedSum) ? paidAmt.sub(netDatedSum) : D_ZERO;

      // Always preserve ACTUAL historical cash movements even if later refunded or the invoice is VOIDED!
      // Actual refunds are recorded as SEPARATE gross cash movements on their real refundedOn dates!
      for (const p of datedPayments) {
        const payDay = p.paidOn.toISOString().slice(0, 10);
        if (payDay >= fromDate && payDay <= toDate) {
          const conv = effectiveFx.convert(p.amount, p.currency, targetCurrency, payDay);
          if (!conv) {
            unconvertedCurrencies.add(p.currency);
          } else {
            const per = payDay.slice(0, 7);
            if (inv.direction === 'PAYABLE') {
              cashPaid = cashPaid.add(conv.value);
              cashOutByPeriod.set(per, (cashOutByPeriod.get(per) ?? D_ZERO).add(conv.value));
            } else {
              cashCollected = cashCollected.add(conv.value);
              cashInByPeriod.set(per, (cashInByPeriod.get(per) ?? D_ZERO).add(conv.value));
            }
          }
        }
        for (const rf of p.refunds) {
          const rfDay = rf.refundedOn.toISOString().slice(0, 10);
          if (rfDay < fromDate || rfDay > toDate) continue;
          const conv = effectiveFx.convert(rf.amount, rf.currency, targetCurrency, rfDay);
          if (!conv) {
            unconvertedCurrencies.add(rf.currency);
            continue;
          }
          const per = rfDay.slice(0, 7);
          if (inv.direction === 'PAYABLE') {
            // Refund of a payable payment is a separate gross CASH INFLOW!
            cashCollected = cashCollected.add(conv.value);
            cashRefundsReceived = cashRefundsReceived.add(conv.value);
            cashInByPeriod.set(per, (cashInByPeriod.get(per) ?? D_ZERO).add(conv.value));
          } else {
            // Refund of a receivable payment is a separate gross CASH OUTFLOW!
            cashPaid = cashPaid.add(conv.value);
            cashRefundsPaid = cashRefundsPaid.add(conv.value);
            cashOutByPeriod.set(per, (cashOutByPeriod.get(per) ?? D_ZERO).add(conv.value));
          }
        }
      }

      // NEVER convert undated historical payments using today's FX rate!
      if (!inv.isCreditNote && undatedDiff.gt(0)) {
        warnings.add('HISTORICAL_INVOICE_PAYMENT_DATE_UNKNOWN');
        unresolvedHistoricalCount += 1;
        const bcKey = `${inv.direction}:${inv.currency}`;
        const prev = undatedByCurrencyMap.get(bcKey);
        if (prev) prev.amount = prev.amount.add(undatedDiff);
        else undatedByCurrencyMap.set(bcKey, { currency: inv.currency as Currency, direction: inv.direction as 'RECEIVABLE' | 'PAYABLE', amount: undatedDiff });

        if (inv.currency === targetCurrency) {
          if (inv.direction === 'PAYABLE') undatedHistoricalCashPaid = undatedHistoricalCashPaid.add(undatedDiff);
          else undatedHistoricalCashCollected = undatedHistoricalCashCollected.add(undatedDiff);
        } else {
          warnings.add('UNDATED_HISTORICAL_FX_UNAVAILABLE');
          unconvertedCurrencies.add(inv.currency);
        }
      }

      // Authoritative corrected balance: credit notes reduce original invoice liability and NEVER add extra payables!
      // Credit notes are NEVER treated as cash refunds without an actual refund transaction.
      const balance = computeCorrectedInvoiceBalance(inv, activeCreditNotes, netDatedSum);
      const outstanding = balance.outstanding;

      if (outstanding.gt(0)) {
        if (!inv.dueDate) {
          missingDueDateCount += 1;
          warnings.add('INVOICE_MISSING_DUE_DATE');
        } else {
          const conv = effectiveFx.convert(outstanding, inv.currency, targetCurrency, today.toISOString().slice(0, 10));
          if (!conv) unconvertedCurrencies.add(inv.currency);
          else {
            if (inv.direction === 'PAYABLE') payableAgingEntries.push({ outstanding: conv.value, dueOn: inv.dueDate });
            else receivableAgingEntries.push({ outstanding: conv.value, dueOn: inv.dueDate });
            const daysOver = Math.max(0, computeDaysBetweenUtc(inv.dueDate, today));
            if (daysOver > 0) {
              overdueItems.push({
                id: inv.id,
                direction: inv.direction as 'RECEIVABLE' | 'PAYABLE',
                reference: inv.invoiceNumber,
                counterparty: inv.issuerName,
                dueOn: inv.dueDate.toISOString().slice(0, 10),
                daysOverdue: daysOver,
                outstanding: money(conv.value),
                currency: targetCurrency,
              });
            }
          }
        }
      }
    }

    if (unconvertedCurrencies.size > 0) warnings.add('FX_MISSING_EXCLUDED_ITEMS');
    if (fxFallbackCount > 0) warnings.add(`FX_CLOSEST_PRIOR_DATE_USED:${fxFallbackCount}`);

    const recAging = aggregateAgingBuckets(receivableAgingEntries, today);
    const payAging = aggregateAgingBuckets(payableAgingEntries, today);

    // Effective pool EXCLUDES skippedDuplicatePool so totals reconcile cleanly with profitability groups!
    const periodFixedCostPool = allocResult.allocatedTotal.add(allocResult.unallocatedPool);

    return {
      periods,
      trips: [...tripMap.values()],
      vehicles,
      periodFixedCostPool,
      allocatedPeriodFixedCost: allocResult.allocatedTotal,
      unallocatedPool: allocResult.unallocatedPool,
      skippedDuplicatePool: allocResult.skippedDuplicatePool,
      cashCollected,
      cashPaid,
      cashRefundsReceived,
      cashRefundsPaid,
      undatedHistoricalCashCollected,
      undatedHistoricalCashPaid,
      undatedHistoricalByCurrency: [...undatedByCurrencyMap.values()].map(v => ({
        currency: v.currency,
        direction: v.direction,
        amount: money(v.amount),
      })),
      unresolvedHistoricalCount,
      missingDueDateCount,
      cashInByPeriod,
      cashOutByPeriod,
      recAging,
      payAging,
      overdueItems: overdueItems.sort((a, b) => b.daysOverdue - a.daysOverdue),
      receivableOverdueByCustomer,
      collectionDaysByCustomer,
      unconvertedCurrencies: [...unconvertedCurrencies].sort(),
      warnings: [...warnings],
      fxFallbackCount,
    };
  }

  private buildGroups(
    ds: Awaited<ReturnType<FinanceFleetService['loadDataset']>>,
    groupBy: 'vehicle' | 'driver' | 'customer' | 'route' | 'trip',
    currency: Currency,
    taxBasis: 'NET' | 'GROSS',
    filters?: { vehicleId?: string; customerId?: string },
  ) {
    const filteredTrips = ds.trips.filter(t => {
      if (filters?.vehicleId && t.vehicleId !== filters.vehicleId) return false;
      if (filters?.customerId && t.customerKey !== `id:${filters.customerId}`) return false;
      return true;
    });

    const totalRevenue = filteredTrips.reduce((s, t) => s.add(t.revenue), D_ZERO);
    const map = new Map<string, { label: string; subLabel: string | null; trips: TripAgg[] }>();

    for (const t of filteredTrips) {
      let key: string;
      let label: string;
      let subLabel: string | null = null;
      if (groupBy === 'vehicle') {
        key = t.vehicleId;
        label = t.vehiclePlate;
      } else if (groupBy === 'driver') {
        key = t.driverId;
        label = t.driverName;
      } else if (groupBy === 'customer') {
        key = t.customerKey;
        label = t.customerLabel;
      } else if (groupBy === 'route') {
        key = t.corridor;
        label = t.corridor;
      } else {
        key = t.tripId;
        label = t.reference;
        subLabel = `${t.vehiclePlate} · ${t.corridor}`;
      }
      const g = map.get(key) ?? { label, subLabel, trips: [] };
      g.trips.push(t);
      map.set(key, g);
    }

    const rows = [...map.entries()].map(([key, g]) => {
      let revenue = D_ZERO;
      let variableCost = D_ZERO;
      let directFixedCost = D_ZERO;
      let allocatedPool = D_ZERO;
      let waitingMinutes = 0;
      let coveredCount = 0;
      let totalKmVal = 0;
      let loadedKmVal = 0;
      let emptyKmVal = 0;
      let hasTotalKm = true;
      let hasSplitKm = true;
      const cats = new Map<string, Dec>();

      for (const t of g.trips) {
        revenue = revenue.add(t.revenue);
        variableCost = variableCost.add(t.variableCost);
        directFixedCost = directFixedCost.add(t.directFixedCost);
        allocatedPool = allocatedPool.add(t.allocatedPoolCost);
        waitingMinutes += t.waitingMinutes;
        if (t.covered) coveredCount++;
        if (t.totalKm === null) hasTotalKm = false;
        else totalKmVal += t.totalKm;
        if (t.loadedKm === null || t.emptyKm === null) hasSplitKm = false;
        else {
          loadedKmVal += t.loadedKm;
          emptyKmVal += t.emptyKm;
        }
        for (const [ck, cv] of t.categoryTotals) {
          cats.set(ck, (cats.get(ck) ?? D_ZERO).add(cv));
        }
      }

      const knownTotalCost = variableCost.add(directFixedCost).add(allocatedPool);
      const tripCount = g.trips.length;
      const fullyCovered = tripCount > 0 && coveredCount === tripCount;
      const totalCost = fullyCovered ? knownTotalCost : null;
      const contribution = fullyCovered ? revenue.sub(variableCost) : null;
      const operatingProfit = fullyCovered ? revenue.sub(knownTotalCost) : null;
      const coverageStatus = tripCount === 0
        ? 'MISSING_DATA'
        : fullyCovered
          ? 'FULL'
          : (coveredCount > 0 || g.trips.some(t => t.hasAnyEntries || t.hasStaleReconciliation))
            ? 'PARTIAL'
            : 'MISSING_DATA';
      const totalKmDec = hasTotalKm && totalKmVal > 0 ? decimal(totalKmVal) : null;
      const overdueAmt = groupBy === 'customer' ? (ds.receivableOverdueByCustomer.get(key) ?? D_ZERO) : D_ZERO;
      const collDays = groupBy === 'customer' ? (ds.collectionDaysByCustomer.get(key) ?? []) : [];
      const avgCollectionDays = collDays.length > 0 ? Math.round(collDays.reduce((a, b) => a + b, 0) / collDays.length) : null;

      return {
        key,
        label: g.label,
        subLabel: g.subLabel,
        currency,
        taxBasis,
        tripCount,
        coveredTripCount: coveredCount,
        missingTripCount: tripCount - coveredCount,
        coverageRatio: tripCount > 0 ? safeDiv(decimal(coveredCount), decimal(tripCount), 4) : null,
        coverageStatus: coverageStatus as 'FULL' | 'PARTIAL' | 'MISSING_DATA' | 'UNAVAILABLE',
        revenue: money(revenue),
        variableCost: money(variableCost),
        directFixedCost: money(directFixedCost),
        allocatedPeriodFixedCost: money(allocatedPool),
        knownTotalCost: money(knownTotalCost),
        totalCost: totalCost === null ? null : money(totalCost),
        contributionMargin: contribution === null ? null : money(contribution),
        operatingProfit: operatingProfit === null ? null : money(operatingProfit),
        marginPct: operatingProfit === null ? null : safePct(operatingProfit, revenue),
        loadedKm: hasSplitKm ? String(loadedKmVal) : null,
        emptyKm: hasSplitKm ? String(emptyKmVal) : null,
        totalKm: hasTotalKm ? String(totalKmVal) : null,
        emptySharePct: hasSplitKm && totalKmVal > 0 ? safePct(decimal(emptyKmVal), decimal(totalKmVal)) : null,
        costPerKm: totalCost !== null && totalKmDec ? money(totalCost.div(totalKmDec)) : null,
        revenuePerKm: totalKmDec ? money(revenue.div(totalKmDec)) : null,
        profitPerKm: operatingProfit !== null && totalKmDec ? money(operatingProfit.div(totalKmDec)) : null,
        waitingMinutes,
        overdueReceivableAmount: money(overdueAmt),
        avgCollectionDays,
        revenueSharePct: totalRevenue.gt(0) ? safePct(revenue, totalRevenue) : null,
        categoryBreakdown: Object.fromEntries([...cats.entries()].map(([ck, cv]) => [ck, money(cv)])),
        comparisonCaveat: groupBy === 'driver'
          ? 'Sürücü kıyaslaması araç tipi, yük ağırlığı, koridor eğimi ve trafik koşullarına göre kontrol edilmeden yapılmamalıdır.'
          : null,
      };
    });

    return rows.sort((a, b) => Number(b.revenue) - Number(a.revenue));
  }

  async overview(request: ApiRequest, query: z.infer<typeof dateRangeQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const taxBasis = query.taxBasis ?? 'NET';

    const ds = await this.loadDataset(organizationId, from, to, currency, taxBasis);
    const tripCount = ds.trips.length;
    const coveredTripCount = ds.trips.filter(t => t.covered).length;
    const revenue = ds.trips.reduce((s, t) => s.add(t.revenue), D_ZERO);
    const variableCost = ds.trips.reduce((s, t) => s.add(t.variableCost), D_ZERO);
    const directFixedCost = ds.trips.reduce((s, t) => s.add(t.directFixedCost), D_ZERO);
    const knownTotalCost = variableCost.add(directFixedCost).add(ds.periodFixedCostPool);
    const fullyCovered = tripCount > 0 && coveredTripCount === tripCount && ds.unconvertedCurrencies.length === 0;
    const operatingProfit = fullyCovered ? revenue.sub(knownTotalCost) : null;
    const contributionMargin = fullyCovered ? revenue.sub(variableCost) : null;

    const lossTripCount = ds.trips.filter(t => t.covered && t.revenue.sub(t.variableCost.add(t.directFixedCost).add(t.allocatedPoolCost)).lt(0)).length;
    const vehicleGroups = this.buildGroups(ds, 'vehicle', currency, taxBasis);
    const lossVehicles = vehicleGroups
      .filter(v => v.operatingProfit !== null && decimal(v.operatingProfit).lt(0))
      .map(v => ({ vehicleId: v.key, plate: v.label, profit: decimal(v.operatingProfit!), coverageRatio: v.coverageRatio }));
    const corridorGroups = this.buildGroups(ds, 'route', currency, taxBasis);
    const lossCorridors = corridorGroups
      .filter(c => c.operatingProfit !== null && decimal(c.operatingProfit).lt(0))
      .map(c => ({ corridor: c.label, profit: decimal(c.operatingProfit!) }));

    const util = this.computeUtilization(ds, from, to);
    const lowUtilVehicles = util
      .filter(u => u.timeUtilizationPct !== null && decimal(u.timeUtilizationPct).lt(40))
      .map(u => ({ vehicleId: u.vehicleId, plate: u.plate, utilPct: decimal(u.timeUtilizationPct!) }));

    const coveragePct = tripCount > 0 ? (coveredTripCount / tripCount) * 100 : null;
    const projected30DayNet = ds.recAging.raw.next30Days.sub(ds.payAging.raw.next30Days);

    const monthlyTrend = ds.periods.map(period => {
      const pt = ds.trips.filter(t => t.period === period);
      const rev = pt.reduce((s, t) => s.add(t.revenue), D_ZERO);
      const vCost = pt.reduce((s, t) => s.add(t.variableCost), D_ZERO);
      const fCost = pt.reduce((s, t) => s.add(t.directFixedCost).add(t.allocatedPoolCost), D_ZERO);
      const kCost = vCost.add(fCost);
      const cov = pt.filter(t => t.covered).length;
      const full = pt.length > 0 && cov === pt.length;
      return {
        period,
        currency,
        revenue: money(rev),
        variableCost: money(vCost),
        fixedCost: money(fCost),
        knownCost: money(kCost),
        operatingProfit: full ? money(rev.sub(kCost)) : null,
        cashIn: money(ds.cashInByPeriod.get(period) ?? D_ZERO),
        cashOut: money(ds.cashOutByPeriod.get(period) ?? D_ZERO),
        tripCount: pt.length,
        coveredTripCount: cov,
        coverageStatus: (pt.length === 0 ? 'MISSING_DATA' : full ? 'FULL' : (cov > 0 || pt.some(t => t.hasStaleReconciliation || t.revenue.gt(0) || t.variableCost.gt(0) || t.directFixedCost.gt(0))) ? 'PARTIAL' : 'MISSING_DATA') as 'FULL' | 'PARTIAL' | 'MISSING_DATA' | 'UNAVAILABLE',
      };
    });

    const insights = buildFleetInsights({
      currency,
      lossVehicles,
      lowUtilVehicles,
      overdueReceivableTotal: ds.recAging.raw.totalOverdue,
      overdueInvoiceIds: ds.overdueItems.filter(o => o.direction === 'RECEIVABLE').map(o => o.id),
      projected30DayNet,
      coveragePct,
      lossCorridors,
    });

    return fleetOverviewResponseSchema.parse({
      currency,
      taxBasis,
      periodFrom: from,
      periodTo: to,
      tripCount,
      coveredTripCount,
      missingTripCount: tripCount - coveredTripCount,
      coverageRatio: tripCount > 0 ? safeDiv(decimal(coveredTripCount), decimal(tripCount), 4) : null,
      coverageStatus: tripCount === 0 ? 'MISSING_DATA' : fullyCovered ? 'FULL' : (coveredTripCount > 0 || ds.trips.some(t => t.hasStaleReconciliation || t.revenue.gt(0) || t.variableCost.gt(0) || t.directFixedCost.gt(0))) ? 'PARTIAL' : 'MISSING_DATA',
      revenue: money(revenue),
      variableCost: money(variableCost),
      directFixedCost: money(directFixedCost),
      periodFixedCostPool: money(ds.periodFixedCostPool),
      allocatedPeriodFixedCost: money(ds.allocatedPeriodFixedCost),
      unallocatedPeriodFixedCost: money(ds.unallocatedPool),
      skippedDuplicatePeriodFixedCost: money(ds.skippedDuplicatePool),
      undatedHistoricalCashPaid: money(ds.undatedHistoricalCashPaid),
      undatedHistoricalCashCollected: money(ds.undatedHistoricalCashCollected),
      knownTotalCost: money(knownTotalCost),
      totalCost: fullyCovered ? money(knownTotalCost) : null,
      contributionMargin: contributionMargin === null ? null : money(contributionMargin),
      operatingProfit: operatingProfit === null ? null : money(operatingProfit),
      marginPct: operatingProfit === null ? null : safePct(operatingProfit, revenue),
      cashCollected: money(ds.cashCollected),
      cashPaid: money(ds.cashPaid),
      outstandingReceivables: ds.recAging.totalOutstanding,
      outstandingPayables: ds.payAging.totalOutstanding,
      lossTripCount,
      lossVehicleCount: lossVehicles.length,
      fxFallbackCount: ds.fxFallbackCount,
      warnings: ds.warnings,
      unconvertedCurrencies: ds.unconvertedCurrencies,
      monthlyTrend,
      insights,
    });
  }

  async profitability(request: ApiRequest, query: z.infer<typeof profitabilityQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const taxBasis = query.taxBasis ?? 'NET';
    const ds = await this.loadDataset(organizationId, from, to, currency, taxBasis);
    const allRows = this.buildGroups(ds, query.groupBy, currency, taxBasis, {
      vehicleId: query.vehicleId,
      customerId: query.customerId,
    });
    const offset = decodeIndexCursor(query.cursor);
    const pageItems = allRows.slice(offset, offset + query.limit);
    const nextCursor = offset + query.limit < allRows.length ? encodeIndexCursor(offset + query.limit) : null;

    return profitabilityPageSchema.parse({
      groupBy: query.groupBy,
      currency,
      taxBasis,
      totalGroups: allRows.length,
      nextCursor,
      warnings: ds.warnings,
      items: pageItems,
    });
  }

  private computeUtilization(ds: Awaited<ReturnType<FinanceFleetService['loadDataset']>>, from: string, to: string) {
    const daysSpan = Math.max(1, computeDaysBetweenUtc(new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`)) + 1);
    const calHours = decimal(daysSpan * 24);
    return ds.vehicles.map(v => {
      const vt = ds.trips.filter(t => t.vehicleId === v.id);
      const activeHours = vt.reduce((s, t) => s.add(t.activeHours), D_ZERO);
      const idleHours = calHours.gt(activeHours) ? calHours.sub(activeHours) : D_ZERO;
      const allHaveKm = vt.length > 0 && vt.every(t => t.totalKm !== null);
      const allHaveSplit = vt.length > 0 && vt.every(t => t.loadedKm !== null && t.emptyKm !== null);
      const totalKm = allHaveKm ? vt.reduce((s, t) => s + (t.totalKm ?? 0), 0) : null;
      const loadedKm = allHaveSplit ? vt.reduce((s, t) => s + (t.loadedKm ?? 0), 0) : null;
      const emptyKm = allHaveSplit ? vt.reduce((s, t) => s + (t.emptyKm ?? 0), 0) : null;
      return utilizationRowSchema.parse({
        vehicleId: v.id,
        plate: v.plate,
        type: v.type,
        tripCount: vt.length,
        activeHours: activeHours.toFixed(1),
        calendarHours: calHours.toFixed(1),
        timeUtilizationPct: calHours.gt(0) ? safePct(activeHours, calHours) : null,
        idleHours: idleHours.toFixed(1),
        loadedKm: loadedKm !== null ? String(loadedKm) : null,
        emptyKm: emptyKm !== null ? String(emptyKm) : null,
        totalKm: totalKm !== null ? String(totalKm) : null,
        distanceUtilizationPct: loadedKm !== null && totalKm !== null && totalKm > 0
          ? safePct(decimal(loadedKm), decimal(totalKm))
          : null,
        dataStatus: vt.length === 0 ? 'MISSING_DATA' : allHaveSplit ? 'FULL' : 'PARTIAL',
      });
    });
  }

  async utilization(request: ApiRequest, query: z.infer<typeof dateRangeQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const ds = await this.loadDataset(organizationId, from, to, currency, query.taxBasis ?? 'NET');
    return this.computeUtilization(ds, from, to);
  }

  async cashFlow(request: ApiRequest, query: z.infer<typeof dateRangeQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const range = defaultDateRange();
    const from = query.from ?? range.from;
    const to = query.to ?? range.to;
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const ds = await this.loadDataset(organizationId, from, to, currency, query.taxBasis ?? 'NET');

    let cumulative = D_ZERO;
    const monthlySeries = ds.periods.map(period => {
      const cashIn = ds.cashInByPeriod.get(period) ?? D_ZERO;
      const cashOut = ds.cashOutByPeriod.get(period) ?? D_ZERO;
      const net = cashIn.sub(cashOut);
      cumulative = cumulative.add(net);
      return {
        period,
        cashIn: money(cashIn),
        cashOut: money(cashOut),
        net: money(net),
        cumulative: money(cumulative),
      };
    });

    const netCashFlow = ds.cashCollected.sub(ds.cashPaid);
    const projected30DayNet = ds.recAging.raw.next30Days.sub(ds.payAging.raw.next30Days);

    return cashFlowResponseSchema.parse({
      currency,
      periodFrom: from,
      periodTo: to,
      disclaimer: 'Nakit akışı gerçekleşen tahsilat ve ödemeleri gösterir; tahakkuk eden gelir veya faaliyet kârı değildir.',
      totalCollected: money(ds.cashCollected),
      totalPaid: money(ds.cashPaid),
      totalRefundsReceived: money(ds.cashRefundsReceived),
      totalRefundsPaid: money(ds.cashRefundsPaid),
      netCashFlow: money(netCashFlow),
      undatedHistoricalCashCollected: money(ds.undatedHistoricalCashCollected),
      undatedHistoricalCashPaid: money(ds.undatedHistoricalCashPaid),
      undatedHistoricalByCurrency: ds.undatedHistoricalByCurrency,
      unresolvedHistoricalCount: ds.unresolvedHistoricalCount,
      missingDueDateCount: ds.missingDueDateCount,
      expectedInflowNext30Days: ds.recAging.next30Days,
      scheduledOutflowNext30Days: ds.payAging.next30Days,
      projected30DayNet: money(projected30DayNet),
      receivableAging: {
        current: ds.recAging.current,
        d1_30: ds.recAging.d1_30,
        d31_60: ds.recAging.d31_60,
        d61_90: ds.recAging.d61_90,
        d90Plus: ds.recAging.d90Plus,
        totalOutstanding: ds.recAging.totalOutstanding,
        totalOverdue: ds.recAging.totalOverdue,
      },
      payableAging: {
        current: ds.payAging.current,
        d1_30: ds.payAging.d1_30,
        d31_60: ds.payAging.d31_60,
        d61_90: ds.payAging.d61_90,
        d90Plus: ds.payAging.d90Plus,
        totalOutstanding: ds.payAging.totalOutstanding,
        totalOverdue: ds.payAging.totalOverdue,
      },
      monthlySeries,
      overdueItems: ds.overdueItems,
      unconvertedCurrencies: ds.unconvertedCurrencies,
      warnings: ds.warnings,
    });
  }

  async listFixedCosts(request: ApiRequest, query: z.infer<typeof fixedCostQuerySchema>) {
    const where: Prisma.PeriodFixedCostWhereInput = {
      organizationId: request.scope!.organizationId,
      ...(query.period ? { period: query.period } : {}),
      ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
      ...(query.includeReversed === 'true' ? {} : { reversedAt: null }),
    };
    const rows = await this.store.db.periodFixedCost.findMany({
      where,
      include: { vehicle: { select: { plate: true } } },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(r => periodFixedCostViewSchema.parse({
      id: r.id,
      vehicleId: r.vehicleId,
      vehiclePlate: r.vehicle?.plate ?? null,
      category: r.category,
      period: r.period,
      currency: r.currency,
      taxBasis: r.taxBasis,
      amount: money(r.amount),
      allocationBasis: r.allocationBasis,
      externalRef: r.externalRef,
      sourceLabel: r.sourceLabel,
      note: r.note,
      supersedesId: r.supersedesId,
      version: r.version,
      reversedAt: r.reversedAt?.toISOString() ?? null,
      reversalReason: r.reversalReason,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createFixedCost(request: ApiRequest, input: z.infer<typeof createPeriodFixedCostSchema>) {
    return this.store.write(request, 'finance-cost', async (tx, organizationId) => {
      if (input.requestKey) {
        const prior = await tx.periodFixedCost.findUnique({
          where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
          include: { vehicle: { select: { plate: true } } },
        });
        if (prior) {
          return periodFixedCostViewSchema.parse({
            id: prior.id,
            vehicleId: prior.vehicleId,
            vehiclePlate: prior.vehicle?.plate ?? null,
            category: prior.category,
            period: prior.period,
            currency: prior.currency,
            taxBasis: prior.taxBasis,
            amount: money(prior.amount),
            allocationBasis: prior.allocationBasis,
            externalRef: prior.externalRef,
            sourceLabel: prior.sourceLabel,
            note: prior.note,
            supersedesId: prior.supersedesId,
            version: prior.version,
            reversedAt: prior.reversedAt?.toISOString() ?? null,
            reversalReason: prior.reversalReason,
            createdAt: prior.createdAt.toISOString(),
          });
        }
      }
      if (decimal(input.amount).lte(0)) operationConflict('INVALID_AMOUNT', 'Tutar sıfırdan büyük olmalıdır.');
      if (input.vehicleId) {
        const v = await tx.vehicle.findFirst({ where: { organizationId, id: input.vehicleId } });
        if (!v) throw new NotFoundException();
      }
      const normCat = normalizeFinanceCategory(input.category);
      const row = await tx.periodFixedCost.create({
        data: {
          id: randomUUID(),
          organizationId,
          vehicleId: input.vehicleId ?? null,
          category: normCat,
          period: input.period,
          currency: input.currency,
          taxBasis: input.taxBasis,
          amount: decimal(input.amount).toFixed(4),
          allocationBasis: input.allocationBasis,
          externalRef: input.externalRef ?? null,
          sourceLabel: input.sourceLabel,
          note: input.note ?? null,
          requestKey: input.requestKey ?? null,
          actorId: request.scope!.userId,
        },
        include: { vehicle: { select: { plate: true } } },
      }).catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          operationConflict('FIXED_COST_DUPLICATE', 'Aynı dış referans ve dönemde aktif sabit gider zaten kayıtlı.');
        }
        throw err;
      });
      await this.audit.record(request, 'FIXED_COST_CREATED', { resourceId: row.id }, tx);
      return periodFixedCostViewSchema.parse({
        id: row.id,
        vehicleId: row.vehicleId,
        vehiclePlate: row.vehicle?.plate ?? null,
        category: row.category,
        period: row.period,
        currency: row.currency,
        taxBasis: row.taxBasis,
        amount: money(row.amount),
        allocationBasis: row.allocationBasis,
        externalRef: row.externalRef,
        sourceLabel: row.sourceLabel,
        note: row.note,
        supersedesId: row.supersedesId,
        version: row.version,
        reversedAt: null,
        reversalReason: null,
        createdAt: row.createdAt.toISOString(),
      });
    });
  }

  async reviseFixedCost(request: ApiRequest, id: string, input: z.infer<typeof revisePeriodFixedCostSchema>) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const current = await tx.periodFixedCost.findFirst({ where: { organizationId, id } });
      if (!current) throw new NotFoundException();
      if (current.reversedAt) operationConflict('ALREADY_REVERSED', 'Terslenmiş kayıt revize edilemez.');
      if (decimal(input.amount).lte(0)) operationConflict('INVALID_AMOUNT', 'Tutar sıfırdan büyük olmalıdır.');

      await tx.periodFixedCost.update({
        where: { id: current.id },
        data: { reversedAt: new Date(), reversalReason: `REVISED: ${input.reason}`.slice(0, 240), reversedBy: request.scope!.userId },
      });
      const next = await tx.periodFixedCost.create({
        data: {
          id: randomUUID(),
          organizationId,
          vehicleId: current.vehicleId,
          category: current.category,
          period: current.period,
          currency: current.currency,
          taxBasis: current.taxBasis,
          amount: decimal(input.amount).toFixed(4),
          allocationBasis: current.allocationBasis,
          externalRef: current.externalRef,
          sourceLabel: input.sourceLabel,
          note: input.note ?? current.note,
          supersedesId: current.id,
          version: current.version + 1,
          requestKey: input.requestKey ?? null,
          actorId: request.scope!.userId,
        },
        include: { vehicle: { select: { plate: true } } },
      });
      await this.audit.record(request, 'FIXED_COST_REVISED', { resourceId: next.id }, tx);
      return periodFixedCostViewSchema.parse({
        id: next.id,
        vehicleId: next.vehicleId,
        vehiclePlate: next.vehicle?.plate ?? null,
        category: next.category,
        period: next.period,
        currency: next.currency,
        taxBasis: next.taxBasis,
        amount: money(next.amount),
        allocationBasis: next.allocationBasis,
        externalRef: next.externalRef,
        sourceLabel: next.sourceLabel,
        note: next.note,
        supersedesId: next.supersedesId,
        version: next.version,
        reversedAt: null,
        reversalReason: null,
        createdAt: next.createdAt.toISOString(),
      });
    });
  }

  async reverseFixedCost(request: ApiRequest, id: string, reason: string) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const current = await tx.periodFixedCost.findFirst({
        where: { organizationId, id },
        include: { vehicle: { select: { plate: true } } },
      });
      if (!current) throw new NotFoundException();
      if (current.reversedAt) {
        return periodFixedCostViewSchema.parse({
          id: current.id,
          vehicleId: current.vehicleId,
          vehiclePlate: current.vehicle?.plate ?? null,
          category: current.category,
          period: current.period,
          currency: current.currency,
          taxBasis: current.taxBasis,
          amount: money(current.amount),
          allocationBasis: current.allocationBasis,
          externalRef: current.externalRef,
          sourceLabel: current.sourceLabel,
          note: current.note,
          supersedesId: current.supersedesId,
          version: current.version,
          reversedAt: current.reversedAt.toISOString(),
          reversalReason: current.reversalReason,
          createdAt: current.createdAt.toISOString(),
        });
      }
      const updated = await tx.periodFixedCost.update({
        where: { id: current.id },
        data: { reversedAt: new Date(), reversalReason: reason, reversedBy: request.scope!.userId },
        include: { vehicle: { select: { plate: true } } },
      });
      await this.audit.record(request, 'FIXED_COST_REVERSED', { resourceId: updated.id }, tx);
      return periodFixedCostViewSchema.parse({
        id: updated.id,
        vehicleId: updated.vehicleId,
        vehiclePlate: updated.vehicle?.plate ?? null,
        category: updated.category,
        period: updated.period,
        currency: updated.currency,
        taxBasis: updated.taxBasis,
        amount: money(updated.amount),
        allocationBasis: updated.allocationBasis,
        externalRef: updated.externalRef,
        sourceLabel: updated.sourceLabel,
        note: updated.note,
        supersedesId: updated.supersedesId,
        version: updated.version,
        reversedAt: updated.reversedAt?.toISOString() ?? null,
        reversalReason: updated.reversalReason,
        createdAt: updated.createdAt.toISOString(),
      });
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
    const ds = await this.loadDataset(organizationId, from, to, currency, taxBasis);
    const rows = this.buildGroups(ds, query.groupBy, currency, taxBasis);
    const coveredTrips = ds.trips.filter(t => t.covered).length;

    const table = {
      title: `FreightOS Filo Kârlılık Raporu (${query.groupBy.toUpperCase()})`,
      organizationName: org.name,
      periodLabel: `${from} .. ${to}`,
      currency,
      coverageLabel: `${coveredTrips}/${ds.trips.length} mutabık sefer`,
      methodology: 'decimal.js (38 basamak). Eksik maliyetler sıfır sayılmaz; null / UNAVAILABLE bırakılır. Dönemlik sabit giderler sefer içi aynı kategoriye çift sayılmaz.',
      disclaimer: 'Gelir, faaliyet kârı ve nakit akışı ayrı katmanlarda hesaplanır. Sürücü kıyasları araç ve rota bağlamı gerektirir.',
      sourceReferences: ds.warnings,
      columns: [
        { key: 'label', header: 'Grup', width: 24 },
        { key: 'tripCount', header: 'Sefer', width: 10 },
        { key: 'coveredTripCount', header: 'Mutabık', width: 10 },
        { key: 'revenue', header: 'Gelir', width: 15 },
        { key: 'variableCost', header: 'Değişken Gider', width: 15 },
        { key: 'directFixedCost', header: 'Doğrudan Sabit', width: 15 },
        { key: 'allocatedPeriodFixedCost', header: 'Dağıtılan Sabit', width: 15 },
        { key: 'operatingProfit', header: 'Faaliyet Kârı', width: 15 },
        { key: 'marginPct', header: 'Marj %', width: 10 },
        { key: 'emptySharePct', header: 'Boş Km %', width: 10 },
      ],
      rows: rows.map(r => ({
        label: r.label,
        tripCount: r.tripCount,
        coveredTripCount: r.coveredTripCount,
        revenue: r.revenue,
        variableCost: r.variableCost,
        directFixedCost: r.directFixedCost,
        allocatedPeriodFixedCost: r.allocatedPeriodFixedCost,
        operatingProfit: r.operatingProfit,
        marginPct: r.marginPct,
        emptySharePct: r.emptySharePct,
      })),
    };

    const bytes = query.format === 'pdf' ? await buildFinancePdfBuffer(table) : await buildFinanceExcelBuffer(table);
    return {
      bytes,
      mimeType: query.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: `freightos-fleet-${query.groupBy}-${from}-${to}.${query.format}`,
    };
  }
}

@ApiTags('Finans · Filo')
@Controller('finance')
export class FinanceFleetController {
  constructor(private readonly service: FinanceFleetService) {}

  @Get('context')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: financeContextSchema })
  context(@Req() req: ApiRequest) {
    return this.service.getContext(req);
  }

  @Get('fleet/overview')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: dateRangeQuerySchema, result: fleetOverviewResponseSchema })
  overview(@Req() req: ApiRequest, @Query(new SchemaPipe(dateRangeQuerySchema)) query: z.infer<typeof dateRangeQuerySchema>) {
    return this.service.overview(req, query);
  }

  @Get('fleet/profitability')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: profitabilityQuerySchema, result: profitabilityPageSchema })
  profitability(@Req() req: ApiRequest, @Query(new SchemaPipe(profitabilityQuerySchema)) query: z.infer<typeof profitabilityQuerySchema>) {
    return this.service.profitability(req, query);
  }

  @Get('fleet/utilization')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: dateRangeQuerySchema, result: z.array(utilizationRowSchema) })
  utilization(@Req() req: ApiRequest, @Query(new SchemaPipe(dateRangeQuerySchema)) query: z.infer<typeof dateRangeQuerySchema>) {
    return this.service.utilization(req, query);
  }

  @Get('fleet/cash-flow')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: dateRangeQuerySchema, result: cashFlowResponseSchema })
  cashFlow(@Req() req: ApiRequest, @Query(new SchemaPipe(dateRangeQuerySchema)) query: z.infer<typeof dateRangeQuerySchema>) {
    return this.service.cashFlow(req, query);
  }

  @Get('fleet/fixed-costs')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: fixedCostQuerySchema, result: z.array(periodFixedCostViewSchema) })
  listFixedCosts(@Req() req: ApiRequest, @Query(new SchemaPipe(fixedCostQuerySchema)) query: z.infer<typeof fixedCostQuerySchema>) {
    return this.service.listFixedCosts(req, query);
  }

  @Post('fleet/fixed-costs')
  @OrganizationAccess('finance-cost')
  @Contract({ ...scoped, status: 201, body: createPeriodFixedCostSchema, result: periodFixedCostViewSchema })
  createFixedCost(@Req() req: ApiRequest, @Body(new SchemaPipe(createPeriodFixedCostSchema)) body: z.infer<typeof createPeriodFixedCostSchema>) {
    return this.service.createFixedCost(req, body);
  }

  @Patch('fleet/fixed-costs/:id/revise')
  @OrganizationAccess('finance-correct')
  @Contract({ ...scoped, body: revisePeriodFixedCostSchema, result: periodFixedCostViewSchema })
  reviseFixedCost(@Req() req: ApiRequest, @Id() id: string, @Body(new SchemaPipe(revisePeriodFixedCostSchema)) body: z.infer<typeof revisePeriodFixedCostSchema>) {
    return this.service.reviseFixedCost(req, id, body);
  }

  @Patch('fleet/fixed-costs/:id/reversal')
  @HttpCode(200)
  @OrganizationAccess('finance-correct')
  @Contract({ ...scoped, body: reverseFinanceRecordSchema, result: periodFixedCostViewSchema })
  reverseFixedCost(@Req() req: ApiRequest, @Id() id: string, @Body(new SchemaPipe(reverseFinanceRecordSchema)) body: z.infer<typeof reverseFinanceRecordSchema>) {
    return this.service.reverseFixedCost(req, id, body.reason);
  }

  @Get('fleet/export')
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
