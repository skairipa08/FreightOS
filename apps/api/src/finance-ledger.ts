import { Injectable, NotFoundException } from '@nestjs/common';
import { calculationResult, entryInput, financeCurrency, finalizeInput, type EntryInput, type Exchange } from '@freightos/contracts';
import { Prisma, type FinanceEntry, type FinancialEstimate, type Trip } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { auditTripMetrics, convert, decimal, money, validSource } from './cpie';
import { canonical, json, showEstimate } from './finance-estimates';
import type { ApiRequest } from './http';
import { operationConflict, OperationsStore } from './operations-store';

type Currency = z.infer<typeof financeCurrency>;
type Reconciliation = z.infer<typeof finalizeInput>;
type Totals = ReturnType<typeof ledgerTotals>;
const date = (day: Date) => day.toISOString().slice(0, 10);
function showEntry(row: FinanceEntry) {
  return {
    id: row.id, tripId: row.tripId, kind: row.kind, category: row.category, currency: financeCurrency.parse(row.currency),
    amount: money(row.amount), transactionOn: date(row.transactionOn), details: entryInput.parse(row.details),
    reversedAt: row.reversedAt?.toISOString() ?? null, reversalReason: row.reversalReason,
  };
}
const encode = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
const entrySignature = (entries: FinanceEntry[]) => encode(entries.filter(row => !row.reversedAt).map(row => row.id).sort());
const same = (row: FinanceEntry, input: EntryInput, tripId: string, kind: FinanceEntry['kind'], actorId: string) =>
  row.tripId === tripId && row.kind === kind && row.actorId === actorId && canonical(row.details) === canonical(input);

export async function postLedgerEntryInTx(params: {
  tx: Prisma.TransactionClient;
  audit: AuditLogs;
  request: ApiRequest;
  organizationId: string;
  tripId: string;
  kind: FinanceEntry['kind'];
  input: EntryInput;
}): Promise<FinanceEntry> {
  const { tx, audit, request, organizationId, tripId, kind, input } = params;
  const parsed = entryInput.parse(input);
  const isIncome = parsed.category === 'FREIGHT' || parsed.category === 'EXTRA_REVENUE';
  if ((kind === 'REVENUE') !== isIncome || parsed.category === 'RISK'
    || (kind === 'REVENUE' && (!parsed.collection || !parsed.externalRef || parsed.classification !== 'ECONOMIC'))
    || (kind === 'COST' && (parsed.collection !== undefined || parsed.agreed !== undefined))
    || !validSource(parsed.source, parsed.transactionOn)) {
    operationConflict('ENTRY_POLICY', 'Gider, gelir ve kaynak alanlarını kontrol edin.');
  }
  const trip = await tx.trip.findFirst({ where: { organizationId, id: tripId } });
  if (!trip) throw new NotFoundException();
  const actorId = request.scope!.userId;
  const old = await tx.financeEntry.findFirst({ where: { id: parsed.id, organizationId } });
  if (old) {
    if (!same(old, parsed, tripId, kind, actorId)) operationConflict('FINANCE_DUPLICATE', 'Kayıt anahtarı farklı işlemde kullanıldı.');
    return old;
  }
  if (trip.status !== 'COMPLETED') operationConflict('TRIP_INCOMPLETE', 'Gerçek finans kaydı için sefer tamamlanmalı.');
  if (parsed.vehicleId && parsed.vehicleId !== trip.vehicleId && parsed.vehicleId !== trip.trailerId) throw new NotFoundException();
  try {
    const row = await tx.financeEntry.create({
      data: {
        id: parsed.id,
        organizationId,
        tripId,
        kind,
        category: parsed.category,
        currency: parsed.currency,
        actorId,
        amount: money(decimal(parsed.quantity).mul(parsed.unitPrice)),
        externalRef: parsed.externalRef?.normalize('NFKC').toUpperCase(),
        details: json(parsed),
        transactionOn: new Date(parsed.transactionOn),
      },
    });
    await audit.record(request, 'FINANCE_ENTRY_CREATED', { resourceId: row.id }, tx);
    return row;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      operationConflict(
        parsed.category === 'FREIGHT' && kind === 'REVENUE' ? 'DUPLICATE_FREIGHT_REVENUE' : 'FINANCE_DUPLICATE',
        'Bu gelir veya kayıt referansı daha önce kullanıldı.',
      );
    }
    throw error;
  }
}

export async function reverseLedgerEntryInTx(params: {
  tx: Prisma.TransactionClient;
  audit: AuditLogs;
  request: ApiRequest;
  organizationId: string;
  entryId: string;
  reason: string;
}): Promise<FinanceEntry> {
  const { tx, audit, request, organizationId, entryId, reason } = params;
  const current = await tx.financeEntry.findFirst({ where: { organizationId, id: entryId } });
  if (!current) throw new NotFoundException();
  if (current.reversedAt) return current;
  const row = await tx.financeEntry.update({
    where: { id: entryId, organizationId, reversedAt: null },
    data: { reversedAt: new Date(), reversalReason: reason, reversedBy: request.scope!.userId },
  });
  await audit.record(request, 'FINANCE_ENTRY_REVERSED', { resourceId: row.id }, tx);
  return row;
}

export function ledgerTotals(rows: FinanceEntry[], currency: Currency, exchange: Exchange[], basis: 'NET' | 'GROSS') {
  const costs = new Map<string, Prisma.Decimal>();
  const warnings = new Set<string>();
  let knownCosts = decimal();
  let knownRevenue = decimal();
  let freightRecognized = false;
  for (const row of rows) {
    if (row.reversedAt) continue;
    const input = entryInput.parse(row.details);
    if (input.classification !== 'ECONOMIC') continue;
    const day = date(row.transactionOn);
    if (!validSource(input.source, day)) { warnings.add('SOURCE_UNUSABLE'); continue; }
    const originalCurrency = financeCurrency.parse(row.currency);
    const value = basis === 'GROSS' ? row.amount.add(input.tax ?? '0') : row.amount;
    if (basis === 'GROSS' && input.tax === undefined) { warnings.add('TAX_MISSING'); continue; }
    const converted = convert(value, originalCurrency, currency, day, exchange);
    if (!converted) { warnings.add('FX_MISSING'); continue; }
    const normalized = converted.value.toDecimalPlaces(2);
    if (row.kind === 'REVENUE') {
      knownRevenue = knownRevenue.add(normalized);
      freightRecognized ||= row.category === 'FREIGHT';
    } else {
      knownCosts = knownCosts.add(normalized);
      costs.set(row.category, (costs.get(row.category) ?? decimal()).add(normalized));
    }
  }
  if (!freightRecognized) warnings.add('FREIGHT_REVENUE_MISSING');
  return { knownCosts, knownRevenue, costs, warnings };
}

function expectedCosts(estimate: FinancialEstimate, totals: Totals) {
  const rows = calculationResult.parse(estimate.result).lines;
  const costs = totals.costs;
  const snapshot = estimate.input as { tollIncludesCrossings?: boolean };
  if ((costs.has('TRACTOR_DEPRECIATION') && costs.has('TRACTOR_LEASE'))
    || (costs.has('TRAILER_DEPRECIATION') && costs.has('TRAILER_LEASE'))
    || (snapshot.tollIncludesCrossings && costs.has('TOLL') && (costs.has('BRIDGE_TUNNEL') || costs.has('FERRY_RAIL')))) {
    totals.warnings.add('DUPLICATE_COST');
  }
  for (const line of rows) {
    if (line.status !== 'NOT_APPLICABLE' && line.category !== 'RISK' && !totals.costs.has(line.category)) {
      totals.warnings.add('COST_MISSING_' + line.category);
    }
  }
}

@Injectable()
export class FinanceLedger {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  private async trip(db: Prisma.TransactionClient, request: ApiRequest, id: string) {
    const trip = await db.trip.findFirst({ where: { ...this.store.scoped(request), id } });
    if (!trip) throw new NotFoundException();
    return trip;
  }

  async entries(request: ApiRequest, tripId: string, kind: FinanceEntry['kind']) {
    await this.trip(this.store.db, request, tripId);
    const rows = await this.store.db.financeEntry.findMany({
      where: { ...this.store.scoped(request), tripId, kind },
      orderBy: [{ transactionOn: 'desc' }, { id: 'desc' }],
    });
    return rows.map(showEntry);
  }

  async add(request: ApiRequest, tripId: string, kind: FinanceEntry['kind'], input: EntryInput) {
    const isIncome = input.category === 'FREIGHT' || input.category === 'EXTRA_REVENUE';
    if ((kind === 'REVENUE') !== isIncome || input.category === 'RISK'
      || (kind === 'REVENUE' && (!input.collection || !input.externalRef || input.classification !== 'ECONOMIC'))
      || (kind === 'COST' && (input.collection !== undefined || input.agreed !== undefined))
      || !validSource(input.source, input.transactionOn)) {
      operationConflict('ENTRY_POLICY', 'Gider, gelir ve kaynak alanlarını kontrol edin.');
    }
    const actorId = request.scope!.userId;
    const permission = kind === 'COST' ? 'finance-cost' : 'finance-revenue';
    try {
      return await this.store.write(request, permission, async (tx, organizationId) => {
        const trip = await this.trip(tx, request, tripId);
        const old = await tx.financeEntry.findFirst({ where: { id: input.id, organizationId } });
        if (old) {
          if (!same(old, input, tripId, kind, actorId)) operationConflict('FINANCE_DUPLICATE', 'Kayıt anahtarı farklı işlemde kullanıldı.');
          return showEntry(old);
        }
        if (trip.status !== 'COMPLETED') operationConflict('TRIP_INCOMPLETE', 'Gerçek finans kaydı için sefer tamamlanmalı.');
        if (input.vehicleId && input.vehicleId !== trip.vehicleId && input.vehicleId !== trip.trailerId) throw new NotFoundException();
        const row = await tx.financeEntry.create({ data: {
          id: input.id, organizationId, tripId, kind, category: input.category, currency: input.currency, actorId,
          amount: money(decimal(input.quantity).mul(input.unitPrice)), externalRef: input.externalRef?.normalize('NFKC').toUpperCase(),
          details: json(input), transactionOn: new Date(input.transactionOn),
        } });
        await this.audit.record(request, 'FINANCE_ENTRY_CREATED', { resourceId: row.id }, tx);
        return showEntry(row);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        operationConflict('FINANCE_DUPLICATE', 'Bu gelir veya kayıt referansı daha önce kullanıldı.');
      }
      throw error;
    }
  }

  reverse(request: ApiRequest, tripId: string, entryId: string, reason: string) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const current = await tx.financeEntry.findFirst({ where: { organizationId, tripId, id: entryId } });
      if (!current) throw new NotFoundException();
      if (current.reversedAt) {
        if (current.reversalReason === reason && current.reversedBy === request.scope!.userId) return showEntry(current);
        operationConflict('ENTRY_REVERSED', 'Kayıt daha önce gerekçeli olarak terslendi.');
      }
      const row = await tx.financeEntry.update({ where: { id: entryId, organizationId, tripId, reversedAt: null },
        data: { reversedAt: new Date(), reversalReason: reason, reversedBy: request.scope!.userId } });
      await this.audit.record(request, 'FINANCE_ENTRY_REVERSED', { resourceId: row.id }, tx);
      return showEntry(row);
    });
  }

  private async data(db: Prisma.TransactionClient, request: ApiRequest, trip: Trip, estimateId?: string) {
    const scope = { ...this.store.scoped(request), tripId: trip.id };
    const [entries, closure, fallback] = await Promise.all([
      db.financeEntry.findMany({ where: scope, orderBy: [{ transactionOn: 'desc' }, { id: 'desc' }] }),
      db.financeReconciliation.findFirst({ where: scope, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { estimate: true } }),
      db.financialEstimate.findFirst({ where: { ...scope, id: estimateId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    ]);
    return { entries, closure, estimate: estimateId ? fallback : closure?.estimate ?? fallback };
  }

  async reconcile(request: ApiRequest, tripId: string, input: Reconciliation) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const trip = await this.trip(tx, request, tripId);
      const { entries, estimate } = await this.data(tx, request, trip, input.estimateId);
      if (!estimate) throw new NotFoundException();
      if (trip.status !== 'COMPLETED' || estimate.currency !== input.currency) {
        operationConflict('RECONCILIATION_SCOPE', 'Tamamlanmış sefer ve aynı para biriminde bir tahmin seçin.');
      }
      if (new Set(input.exchange.map(rate => [rate.from, rate.to, rate.date].join('/'))).size !== input.exchange.length) {
        operationConflict('DUPLICATE_COST', 'Aynı güne birden fazla aynı kur kaydı eklenemez.');
      }
      const basis = (estimate.snapshot as { taxBasis?: 'NET' | 'GROSS' }).taxBasis ?? 'NET';
      const totals = ledgerTotals(entries, input.currency, input.exchange, basis);
      expectedCosts(estimate, totals);
      if (totals.warnings.size || estimate.totalCost === null) operationConflict('RECONCILIATION_INCOMPLETE', 'Eksik tahmin, gerçekleşen gelir, maliyet, vergi veya kuru tamamlayın.');
      const signature = entrySignature(entries);
      const fingerprint = encode({ signature, input });
      const existing = await tx.financeReconciliation.findUnique({ where: { organizationId_tripId_fingerprint: { organizationId, tripId, fingerprint } } });
      if (!existing) {
        const row = await tx.financeReconciliation.create({ data: {
          organizationId, tripId, estimateId: estimate.id, actorId: request.scope!.userId,
          fingerprint, details: json({ input, signature, cost: money(totals.knownCosts), revenue: money(totals.knownRevenue) }),
        } });
        await this.audit.record(request, 'FINANCE_RECONCILED', { resourceId: row.id }, tx);
      }
      return this.summary(entries, estimate, totals, true);
    });
  }

  async variance(request: ApiRequest, tripId: string) {
    return this.store.db.$transaction(async tx => {
      const trip = await this.trip(tx, request, tripId);
      const { entries, estimate, closure } = await this.data(tx, request, trip);
      const company = await tx.organization.findUniqueOrThrow({ where: { id: trip.organizationId }, select: { currency: true } });
      const currency = financeCurrency.safeParse(estimate?.currency ?? company.currency);
      const pickedCurrency = currency.success ? currency.data : 'EUR';
      const details = closure?.details as { input: Reconciliation; signature: string } | undefined;
      const basis = (estimate?.snapshot as { taxBasis?: 'NET' | 'GROSS' } | undefined)?.taxBasis ?? 'NET';
      const totals = ledgerTotals(entries, pickedCurrency, details?.input.exchange ?? [], basis);
      if (estimate) expectedCosts(estimate, totals);
      const complete = trip.status === 'COMPLETED' && details?.signature === entrySignature(entries) && totals.warnings.size === 0;
      if (!complete) totals.warnings.add('RECONCILIATION_REQUIRED');
      const actual = this.summary(entries, estimate, totals, complete, pickedCurrency);
      const estimateDto = estimate ? showEstimate(estimate) : null;
      const diff = (forecast: string | null, measured: string | null) => {
        if (forecast === null || measured === null) return { difference: null, ratio: null };
        const delta = decimal(measured).sub(forecast);
        return { difference: money(delta), ratio: decimal(forecast).isZero() ? null : delta.div(forecast).toFixed(6) };
      };
      const estimatedLines = new Map(estimateDto?.result.lines.map(line => [line.category as string, line.amount]));
      const categories = [...new Set([...estimatedLines.keys(), ...totals.costs.keys()])].map(category => {
        const estimated = estimatedLines.get(category) ?? null;
        const value = totals.costs.get(category);
        const measured = value ? money(value) : null;
        return { category, estimated, actual: measured, ...diff(estimated, measured) };
      });
      const delta = diff(estimateDto?.result.profit ?? null, actual.profit);
      const revenueEffect = delta.difference === null ? null : diff(estimateDto!.result.revenue, actual.knownRevenue).difference;
      const costEffect = delta.difference === null ? null : diff(actual.cost, estimateDto!.result.totalCost).difference;
      return { actual, estimate: estimateDto, delta: delta.difference, deltaRatio: delta.ratio, revenueEffect, costEffect,
        categories, operations: auditTripMetrics(trip) };
    }, { isolationLevel: 'RepeatableRead' });
  }

  private summary(entries: FinanceEntry[], estimate: FinancialEstimate | null, totals: Totals, complete: boolean,
    currency = financeCurrency.parse(estimate?.currency ?? 'EUR')) {
    return {
      currency, knownCosts: money(totals.knownCosts), knownRevenue: money(totals.knownRevenue),
      cost: complete ? money(totals.knownCosts) : null, profit: complete ? money(totals.knownRevenue.sub(totals.knownCosts)) : null,
      missing: [...totals.warnings], entries: entries.map(showEntry),
    };
  }

  async overview(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const [entries, trips] = await this.store.db.$transaction([
      this.store.db.financeEntry.findMany({ where: scope, orderBy: [{ transactionOn: 'desc' }, { id: 'desc' }], take: 100 }),
      this.store.db.trip.findMany({ where: { ...scope, status: 'COMPLETED' }, select: {
        id: true, startKm: true, endKm: true, startedAt: true, deliveredAt: true, plannedPickup: true, plannedDelivery: true,
        financeEntries: { where: { reversedAt: null }, select: { id: true } },
        financeReconciliations: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { details: true, estimate: { select: { currency: true } } } },
      } }),
    ], { isolationLevel: 'RepeatableRead' });
    const metrics = new Map<Currency, { revenue: Prisma.Decimal; cost: Prisma.Decimal; profitable: number; loss: number; km: number; withDistance: number; distanceCost: Prisma.Decimal }>();
    let completeTrips = 0;
    for (const trip of trips) {
      const closure = trip.financeReconciliations[0];
      if (!closure) continue;
      const details = closure.details as { signature: string; revenue: string; cost: string };
      if (details.signature !== encode(trip.financeEntries.map(row => row.id).sort())) continue;
      completeTrips += 1;
      const currency = financeCurrency.parse(closure.estimate.currency);
      const row = metrics.get(currency) ?? { revenue: decimal(), cost: decimal(), profitable: 0, loss: 0, km: 0, withDistance: 0, distanceCost: decimal() };
      const cost = decimal(details.cost);
      const profit = decimal(details.revenue).sub(cost);
      row.revenue = row.revenue.add(details.revenue);
      row.cost = row.cost.add(cost);
      if (profit.gt(0)) row.profitable++;
      if (profit.lt(0)) row.loss++;
      const km = auditTripMetrics(trip).km;
      if (km !== null && km > 0) { row.km += km; row.withDistance++; row.distanceCost = row.distanceCost.add(cost); }
      metrics.set(currency, row);
    }
    const totals = [...metrics.entries()].map(([currency, row]) => ({
      currency, revenue: money(row.revenue), cost: money(row.cost), profit: money(row.revenue.sub(row.cost)),
      margin: row.revenue.isZero() ? null : row.revenue.sub(row.cost).div(row.revenue).toFixed(6),
      costPerKm: row.km > 0 ? money(row.distanceCost.div(row.km)) : null, withDistance: row.withDistance,
      profitable: row.profitable, loss: row.loss,
    }));
    return {
      costs: entries.filter(row => row.kind === 'COST').map(showEntry), revenue: entries.filter(row => row.kind === 'REVENUE').map(showEntry),
      incompleteTrips: trips.length - completeTrips, completeTrips, totals,
    };
  }
}
