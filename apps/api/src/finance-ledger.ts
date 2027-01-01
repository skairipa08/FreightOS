import { basisOf, difference as diff, economics, validEntryEvidence } from './finance-actuals';
import { Injectable, NotFoundException } from '@nestjs/common';
import { calculationResult, entryInput, financeCurrency, finalizeInput, type EntryInput, type Exchange, type FinanceOverviewQuery } from '@freightos/contracts';
import { Prisma, type FinanceEntry, type FinancialEstimate, type Trip } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { auditTripMetrics, convert, decimal, money, validSource } from './cpie';
import { canonical, json, showEstimate } from './finance-estimates';
import { FinanceFxResolver } from './finance-fx';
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
export const entrySignature = (entries: Pick<FinanceEntry, 'id' | 'reversedAt'>[]) => encode(entries.filter(row => !row.reversedAt).map(row => row.id).sort());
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
  if (!validEntryEvidence(parsed) || (kind === 'REVENUE') !== isIncome || parsed.category === 'RISK'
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
  const groups = new Map<string, EntryInput[]>();
  const waiting: { location: string | null; cost: string }[] = [];
  let knownCosts = decimal();
  let knownRevenue = decimal();
  let freightRecognized = false;
  for (const row of rows) {
    if (row.reversedAt) continue;
    const input = entryInput.parse(row.details);
    if (input.classification !== 'ECONOMIC') continue;
    const group = groups.get(row.category) ?? [];
    group.push(input);
    groups.set(row.category, group);
    if (input.basis === 'ESTIMATED') { warnings.add('ESTIMATED_' + row.category); continue; }
    const day = date(row.transactionOn);
    if (!validSource(input.source, day)) { warnings.add('SOURCE_UNUSABLE'); continue; }
    const originalCurrency = financeCurrency.parse(row.currency);
    // Ledger unit prices are net. The separately stored tax is added exactly once.
    const value = basis === 'GROSS' ? row.amount.add(input.tax ?? '0') : row.amount;
    if (basis === 'GROSS' && input.tax === undefined) { warnings.add('TAX_MISSING'); continue; }
    const converted = convert(value, originalCurrency, currency, day, exchange);
    if (!converted) { warnings.add('FX_MISSING'); continue; }
    const normalized = converted.value.toDecimalPlaces(2);
    if (row.kind === 'REVENUE') {
      knownRevenue = knownRevenue.add(normalized);
      freightRecognized ||= row.category === 'FREIGHT';
    } else {
      if (row.category === 'WAIT') waiting.push({location:input.waitingLocation ?? null,cost:money(normalized)});
      knownCosts = knownCosts.add(normalized);
      costs.set(row.category, (costs.get(row.category) ?? decimal()).add(normalized));
    }
  }
  if (!freightRecognized) warnings.add('FREIGHT_REVENUE_MISSING');
  for (const [category, items] of groups) {
    if (items.length < 2) continue;
    // One allocation per category. Split charges require distinct source lines.
    const invoiceLines=items.every(i=>i.origin==='INVOICE' && i.externalRef);
    if ((!invoiceLines && items.some(i => i.basis === 'ALLOCATED')) ||
      (category === 'FUEL' && items.some(i => i.unit === 'L_MEASURED') && items.some(i => i.unit !== 'L_MEASURED')) ||
      (['WAIT','TOLL','BRIDGE_TUNNEL','TRACTOR_LEASE','TRAILER_LEASE','TRACTOR_DEPRECIATION','TRAILER_DEPRECIATION',
        'INSURANCE','OFFICE','CASCO','TAX','INSPECTION','PERMITS','SOFTWARE','INTEREST','IDLE_CAPACITY'].includes(category)
        && items.some(i => !i.externalRef))) warnings.add('DUPLICATE_COST');
  }
  return { knownCosts, knownRevenue, costs, warnings, groups, waiting };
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
    const permission = kind === 'COST' ? 'finance-cost' : 'finance-revenue';
    return this.store.write(request, permission, async (tx, organizationId) =>
      showEntry(await postLedgerEntryInTx({tx, audit:this.audit, request, organizationId, tripId, kind, input})));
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
      const { entries, estimate, closure } = await this.data(tx, request, trip, input.estimateId);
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
      const km = auditTripMetrics(trip).km;
      if (input.pickupOdometer !== undefined && (trip.startKm === null || km === null || km <= 0 ||
          input.pickupOdometer < trip.startKm || input.pickupOdometer > trip.startKm + km))
        operationConflict('ODOMETER_RANGE', 'Yükleme sayacı doğrulanmış sefer aralığında olmalı.');
      const signature = entrySignature(entries);
      const fingerprint = encode({ signature, input });
      const existing = await tx.financeReconciliation.findUnique({ where: { organizationId_tripId_fingerprint: { organizationId, tripId, fingerprint } } });
      if (existing && closure?.id !== existing.id)
        operationConflict('STALE_RECONCILIATION','Daha yeni bir onay var. Düzeltme gerekçesini girin.');
      if (!existing) {
        const row = await tx.financeReconciliation.create({ data: {
          organizationId, tripId, estimateId: estimate.id, actorId: request.scope!.userId,
          fingerprint, details: json({ input, signature, basis, waiting: totals.waiting, approvedEntries:entries.filter(e=>!e.reversedAt).map(e=>e.id), cost: money(totals.knownCosts), revenue: money(totals.knownRevenue) }),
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
      const details = closure?.details as { input: Reconciliation; signature: string; revenue:string; cost:string } | undefined;
      const basis = (estimate?.snapshot as { taxBasis?: 'NET' | 'GROSS' } | undefined)?.taxBasis ?? 'NET';
      const explicitExchange = details?.input.exchange ?? [];
      let mergedExchange = explicitExchange;
      if (entries.some(e => e.currency !== pickedCurrency)) {
        const entryDates = entries.map(e => date(e.transactionOn)).sort();
        const fx = await FinanceFxResolver.load(tx, entryDates[0], entryDates[entryDates.length - 1]);
        const pairs = entries.filter(e => e.currency !== pickedCurrency)
          .map(e => ({ from: e.currency, to: pickedCurrency, date: date(e.transactionOn) }));
        const existingKeys = new Set(explicitExchange.map(r => `${r.from}/${r.to}/${r.date}`));
        mergedExchange = [
          ...explicitExchange,
          ...fx.toCpieExchanges(pairs).filter(r => !existingKeys.has(`${r.from}/${r.to}/${r.date}`)),
        ];
      }
      const totals = ledgerTotals(entries, pickedCurrency, mergedExchange, basis);
      if (estimate) expectedCosts(estimate, totals);
      const complete = trip.status === 'COMPLETED' && details?.signature === entrySignature(entries) && totals.warnings.size === 0
        && totals.knownRevenue.eq(details.revenue) && totals.knownCosts.eq(details.cost);
      if (!complete) totals.warnings.add('RECONCILIATION_REQUIRED');
      const actual = this.summary(entries, estimate, totals, complete, pickedCurrency);
      const estimateDto = estimate ? showEstimate(estimate) : null;
      const frozen = estimate?.snapshot as {versions?:{rates:string};route?:{label?:string;originCity?:string;destinationCity?:string}}|undefined;
      const route=frozen?.route;
      const inputs=estimate?.input as {loadedKm?:string;emptyKm?:string}|undefined;
      const quote=estimate?{engine:estimate.engineVersion,rates:frozen?.versions?.rates??null,
        route:route?.label??(route?.originCity&&route.destinationCity?route.originCity+' → '+route.destinationCity:null),
        loadedKm:inputs?.loadedKm??null,emptyKm:inputs?.emptyKm??null}:null;
      const estimatedLines = new Map(estimateDto?.result.lines.map(line => [line.category as string, line.amount]));
      const categories = [...new Set([...estimatedLines.keys(), ...totals.costs.keys()])].map(category => {
        const estimated = estimatedLines.get(category) ?? null;
        const value = totals.costs.get(category);
        const measured = value ? money(value) : null;
        const items = totals.groups.get(category) ?? [];
        const bases = [...new Set(items.map(basisOf).filter(b=>b!==undefined))];
        const reasons = [...new Set(items.map(item=>item.description))];
        return { category, estimated, actual: measured, bases, reasons, ...diff(estimated, measured) };
      });
      const delta = diff(estimateDto?.result.profit ?? null, actual.profit);
      const revenueEffect = delta.difference === null ? null : diff(estimateDto!.result.revenue, actual.knownRevenue).difference;
      const costEffect = delta.difference === null ? null : diff(actual.cost, estimateDto!.result.totalCost).difference;
      return { actual, estimate: estimateDto, delta: delta.difference, deltaRatio: delta.ratio, revenueEffect, costEffect,
        quote, categories, operations: auditTripMetrics(trip),
        economics: economics(actual.knownRevenue,actual.cost,auditTripMetrics(trip).km,
          complete && details?.input.pickupOdometer !== undefined && trip.startKm !== null ? details.input.pickupOdometer-trip.startKm : null),
        approval: complete && closure && details ? {actorId:closure.actorId,at:closure.createdAt.toISOString(),basis,
          reason:details.input.reason,customer:details.input.customer??null} : null,
        adjustments: (await tx.financeReconciliation.findMany({where:{organizationId:trip.organizationId,tripId},
          orderBy:[{createdAt:'desc'},{id:'desc'}]})).map(row=>({id:row.id,at:row.createdAt.toISOString(),
            reason:(row.details as {input:Reconciliation}).input.reason,approvedBy:row.actorId,estimateId:row.estimateId})),
      };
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

  async overview(request: ApiRequest, query?: Partial<FinanceOverviewQuery>) {
    const page = query?.fleetPage ?? 1;
    const limit = query?.fleetLimit ?? 100;
    const scope = this.store.scoped(request);
    const [entries, unreconciledCompletedCount, reconciledTrips] = await this.store.db.$transaction([
      this.store.db.financeEntry.findMany({ where: scope, orderBy: [{ transactionOn: 'desc' }, { id: 'desc' }], take: 100 }),
      this.store.db.trip.count({ where: { ...scope, status: 'COMPLETED', financeReconciliations: { none: {} } } }),
      this.store.db.trip.findMany({
        where: { ...scope, status: 'COMPLETED', financeReconciliations: { some: {} } },
        orderBy: [{ deliveredAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, vehicleId:true, vehiclePlate:true, reference:true, snapshot:true, startKm: true, endKm: true, startedAt: true, deliveredAt: true, plannedPickup: true, plannedDelivery: true,
          financeEntries: { where: { reversedAt: null }, select: { id: true } },
          financeReconciliations: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { details: true, estimate: { select: { currency: true, snapshot:true } } } },
        },
      }),
    ], { isolationLevel: 'RepeatableRead' });
    const metrics = new Map<string, { currency:Currency; basis:'NET'|'GROSS'; revenue: Prisma.Decimal; cost: Prisma.Decimal; profitable: number; loss: number; km: number; withDistance: number; distanceCost: Prisma.Decimal }>();
    const fleet = [];
    const offset = (page - 1) * limit;
    const end = offset + limit;
    let completeTrips = 0;
    for (const trip of reconciledTrips) {
      const closure = trip.financeReconciliations[0];
      if (!closure) continue;
      const details = closure.details as { signature: string; revenue: string; cost: string; input:Reconciliation;
        basis?:'NET'|'GROSS'; waiting?:{location:string|null;cost:string}[] };
      if (details.signature !== encode(trip.financeEntries.map(row => row.id).sort())) continue;
      const index = completeTrips;
      completeTrips += 1;
      const currency = financeCurrency.parse(closure.estimate.currency);
      const basis=details.basis??((closure.estimate.snapshot as {taxBasis?:'NET'|'GROSS'}).taxBasis??'NET');
      const key=currency+'/'+basis;
      const row = metrics.get(key) ?? { currency,basis,revenue: decimal(), cost: decimal(), profitable: 0, loss: 0, km: 0, withDistance: 0, distanceCost: decimal() };
      const cost = decimal(details.cost);
      const profit = decimal(details.revenue).sub(cost);
      row.revenue = row.revenue.add(details.revenue);
      row.cost = row.cost.add(cost);
      if (profit.gt(0)) row.profitable++;
      if (profit.lt(0)) row.loss++;
      const km = auditTripMetrics(trip).km;
      if (km !== null && km > 0) { row.km += km; row.withDistance++; row.distanceCost = row.distanceCost.add(cost); }
      if (index >= offset && index < end) {
        const snap = trip.snapshot as {originCity?:string;destinationCity?:string;originCountry?:string;destinationCountry?:string};
        fleet.push({tripId:trip.id, reference:trip.reference, vehicleId:trip.vehicleId,vehicle:trip.vehiclePlate,
          route:snap.originCity && snap.destinationCity ? [snap.originCity,snap.originCountry,'→',snap.destinationCity,snap.destinationCountry].join(' ') : null,
          customer:details.input.customer??null, currency, profit:money(profit), revenue:details.revenue,cost:details.cost,
          waiting:details.waiting??[],basis,
          economics:economics(details.revenue,details.cost,km,details.input.pickupOdometer!==undefined && trip.startKm!==null
            ? details.input.pickupOdometer-trip.startKm : null)});
      }
      metrics.set(key, row);
    }
    const totals = [...metrics.values()].map(row => ({
      currency:row.currency,basis:row.basis, revenue: money(row.revenue), cost: money(row.cost), profit: money(row.revenue.sub(row.cost)),
      margin: row.revenue.isZero() ? null : row.revenue.sub(row.cost).div(row.revenue).toFixed(6),
      costPerKm: row.km > 0 ? money(row.distanceCost.div(row.km)) : null, withDistance: row.withDistance,
      profitable: row.profitable, loss: row.loss,
    }));
    const totalCount = completeTrips;
    const totalPages = Math.ceil(totalCount / limit);
    const hasMore = page * limit < totalCount;
    return {
      costs: entries.filter(row => row.kind === 'COST').map(showEntry), revenue: entries.filter(row => row.kind === 'REVENUE').map(showEntry),
      fleet, fleetPagination: { page, limit, totalCount, totalPages, hasMore },
      incompleteTrips: unreconciledCompletedCount + (reconciledTrips.length - completeTrips), completeTrips, totals,
    };
  }
}
