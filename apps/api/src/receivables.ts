import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import {
  agingCurrencySummarySchema,
  cancelReceivableSchema,
  bulkAcknowledgeComplianceAlertsInputSchema,
  categoryQueryVariants,
  complianceAlertViewSchema,
  createReceivableSchema,
  customerProfitabilityRowSchema,
  fleetMaintenanceSummarySchema,
  normalizeFinanceCategory,
  receivableViewSchema,
  recordPaymentSchema,
  type BulkAcknowledgeComplianceAlertsInput,
  type BulkAcknowledgeComplianceAlertsResponse,
  type ReceivableView,
} from '@freightos/contracts';
import { runWithBulkIdempotency } from './bulk-idempotency';
import { computeDaysFromDbDateToInstant } from './receivables-helpers';
import type { ReceivableInvoice, ReceivablePayment } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { computeRealizedFxDifference, FinanceFxResolver } from './finance-fx';
import { entrySignature } from './finance-ledger';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { decimal, money } from './cpie';
import { Database, DatabaseModule } from './database';
import { computeDriverWaitingIntervals } from './driver-portal';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';
import {
  buildAgingByCurrency,
  buildCustomerProfitabilityRows,
  classifyExpirySeverity,
  computeDaysBetweenUtc,
  computeReceivableStatus,
} from './receivables-helpers';

type FullReceivable = ReceivableInvoice & { payments: ReceivablePayment[] };

function serializeReceivable(row: FullReceivable, today = new Date()): ReceivableView {
  const activePayments = row.payments.filter(p => !p.reversedAt);
  let paidInInvoiceCurrency = decimal(0);

  for (const p of activePayments) {
    if (p.currency === row.currency) {
      paidInInvoiceCurrency = paidInInvoiceCurrency.add(p.amount.toString());
    } else if (p.fxRate) {
      paidInInvoiceCurrency = paidInInvoiceCurrency.add(decimal(p.amount.toString()).mul(p.fxRate.toString()));
    }
  }

  const paidStr = money(paidInInvoiceCurrency);
  const computed = computeReceivableStatus(row.amount.toString(), paidInInvoiceCurrency.toString(), row.dueOn, row.cancelledAt, today);

  let totalRealizedFx: ReturnType<typeof decimal> | null = null;
  const serializedPayments = row.payments.map(p => {
    const fxDiff = p.reversedAt
      ? null
      : computeRealizedFxDifference({
          invoiceCurrency: row.currency,
          bookedCurrency: row.bookedCurrency,
          bookedFxRate: row.bookedFxRate,
          paymentCurrency: p.currency,
          paymentAmount: p.amount,
          paymentFxRate: p.fxRate,
        });
    if (fxDiff !== null) {
      totalRealizedFx = (totalRealizedFx ?? decimal(0)).add(fxDiff);
    }
    return {
      id: p.id,
      receivableId: p.receivableId,
      amount: money(decimal(p.amount.toString())),
      currency: p.currency,
      paidOn: p.paidOn.toISOString().slice(0, 10),
      method: p.method,
      reference: p.reference,
      fxRate: p.fxRate ? p.fxRate.toString() : null,
      fxRateDate: p.fxRateDate ? p.fxRateDate.toISOString().slice(0, 10) : null,
      fxSource: p.fxSource,
      fxDifference: fxDiff,
      reversedAt: p.reversedAt?.toISOString() ?? null,
      reversalReason: p.reversalReason,
      createdAt: p.createdAt.toISOString(),
    };
  });

  return receivableViewSchema.parse({
    id: row.id,
    invoiceRef: row.invoiceRef,
    customerId: row.customerId,
    customerName: row.customerName,
    tripId: row.tripId,
    amount: money(decimal(row.amount.toString())),
    currency: row.currency,
    bookedCurrency: row.bookedCurrency ?? null,
    bookedFxRate: row.bookedFxRate ? row.bookedFxRate.toString() : null,
    bookedFxRateDate: row.bookedFxRateDate ? row.bookedFxRateDate.toISOString().slice(0, 10) : null,
    bookedFxSource: row.bookedFxSource ?? null,
    issuedOn: row.issuedOn.toISOString().slice(0, 10),
    dueOn: row.dueOn.toISOString().slice(0, 10),
    status: computed.status,
    paidTotal: paidStr,
    outstanding: computed.outstanding,
    daysOverdue: computed.daysOverdue,
    agingBucket: computed.agingBucket,
    // Strictly null unless an independent bookedFxRate exists on the receivable invoice.
    realizedFxDifference: totalRealizedFx === null ? null : money(totalRealizedFx),
    notes: row.notes,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    payments: serializedPayments,
    createdAt: row.createdAt.toISOString(),
  });
}

@Injectable()
export class ReceivablesService {
  constructor(
    private readonly db: Database,
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
  ) {}

  async listReceivables(request: ApiRequest) {
    const rows = await this.db.receivableInvoice.findMany({
      where: { organizationId: request.scope!.organizationId },
      include: { payments: { orderBy: { paidOn: 'asc' } } },
      orderBy: [{ dueOn: 'asc' }, { createdAt: 'desc' }],
    });
    return rows.map(r => serializeReceivable(r));
  }

  async getAging(request: ApiRequest) {
    const rows = await this.listReceivables(request);
    return buildAgingByCurrency(rows.map(r => ({
      currency: r.currency,
      status: r.status,
      outstanding: r.outstanding,
      dueOn: new Date(`${r.dueOn}T00:00:00Z`),
      daysOverdue: r.daysOverdue,
      agingBucket: r.agingBucket,
      realizedFxDifference: r.realizedFxDifference,
    })));
  }

  async createReceivable(request: ApiRequest, input: z.infer<typeof createReceivableSchema>) {
    if (decimal(input.amount).lte(0)) {
      throw new BadRequestException({ code: 'INVALID_AMOUNT', message: 'Fatura tutarı sıfırdan büyük olmalıdır.' });
    }
    if (input.dueOn < input.issuedOn) {
      throw new BadRequestException({ code: 'INVALID_DUE_DATE', message: 'Vade tarihi düzenleme tarihinden önce olamaz.' });
    }
    return this.store.write(request, 'finance-revenue', async (tx, organizationId) => {
      const existing = await tx.receivableInvoice.findUnique({
        where: { organizationId_invoiceRef: { organizationId, invoiceRef: input.invoiceRef } },
      });
      if (existing) {
        throw new ConflictException({ code: 'DUPLICATE_INVOICE_REF', message: 'Bu fatura numarası zaten kayıtlı.' });
      }
      if (input.customerId && !await tx.customerRecord.findFirst({
        where: { organizationId, id: input.customerId }, select: { id: true },
      })) throw new NotFoundException();
      if (input.tripId) {
        const trip = await tx.trip.findFirst({ where: { organizationId, id: input.tripId }, select: { id: true } });
        if (!trip) throw new NotFoundException();
      }
      const [created] = await tx.receivableInvoice.createManyAndReturn({
        skipDuplicates: true,
        data: {
          id: randomUUID(),
          organizationId,
          invoiceRef: input.invoiceRef,
          customerId: input.customerId ?? null,
          customerName: input.customerName,
          tripId: input.tripId ?? null,
          amount: input.amount,
          currency: input.currency,
          bookedCurrency: input.bookedCurrency ?? null,
          bookedFxRate: input.bookedFxRate ?? null,
          bookedFxRateDate: input.bookedFxRateDate ? new Date(`${input.bookedFxRateDate}T00:00:00Z`) : null,
          bookedFxSource: input.bookedFxSource ?? null,
          issuedOn: new Date(`${input.issuedOn}T00:00:00Z`),
          dueOn: new Date(`${input.dueOn}T00:00:00Z`),
          notes: input.notes ?? null,
          createdById: request.scope!.userId,
        },
      });
      if (!created) throw new ConflictException({ code: 'DUPLICATE_INVOICE_REF' });
      await this.audit.record(request, 'RECEIVABLE_CREATED', { resourceId: created.id }, tx);
      return serializeReceivable({ ...created, payments: [] });
    });
  }

  async recordPayment(request: ApiRequest, receivableId: string, input: z.infer<typeof recordPaymentSchema>) {
    const payAmt = decimal(input.amount);
    if (payAmt.lte(0)) {
      throw new BadRequestException({ code: 'INVALID_PAYMENT_AMOUNT', message: 'Tahsilat tutarı sıfırdan büyük olmalıdır.' });
    }
    return this.store.write(request, 'finance-revenue', async (tx, organizationId) => {
      const existingPay = await tx.receivablePayment.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
      });
      if (existingPay) {
        if (existingPay.receivableId !== receivableId || !decimal(existingPay.amount.toString()).eq(payAmt)
          || existingPay.currency !== input.currency || existingPay.method !== input.method
          || existingPay.paidOn.toISOString().slice(0, 10) !== input.paidOn
          || existingPay.reference !== (input.reference ?? null) || existingPay.note !== (input.note ?? null)
          || (existingPay.fxAutoResolved ? (input.fxRate !== undefined || input.fxRateDate !== undefined || input.fxSource !== undefined)
            : existingPay.fxRateDate?.toISOString().slice(0, 10) !== input.fxRateDate
          || existingPay.fxSource !== (input.fxSource ?? null)
          || (existingPay.fxRate === null ? input.fxRate !== undefined
            : input.fxRate === undefined || !decimal(existingPay.fxRate.toString()).eq(input.fxRate)))) {
          operationConflict('PAYMENT_KEY_CONFLICT', 'Bu işlem anahtarı farklı bir tahsilat için kullanıldı.');
        }
        const parent = await tx.receivableInvoice.findUniqueOrThrow({
          where: { organizationId_id: { organizationId, id: existingPay.receivableId } },
          include: { payments: { orderBy: { paidOn: 'asc' } } },
        });
        return serializeReceivable(parent);
      }

      const invoice = await tx.receivableInvoice.findFirst({
        where: { id: receivableId, organizationId },
        include: { payments: true },
      });
      if (!invoice) throw new NotFoundException();
      if (invoice.cancelledAt) {
        operationConflict('RECEIVABLE_CANCELLED', 'İptal edilmiş alacağa tahsilat kaydedilemez.');
      }

      // Multi-currency guard: use explicit FX or verified dated FxRateRecord; NO guessed FX!
      let appliedInInvoiceCurrency = payAmt;
      let effectiveFxRate: string | null = input.fxRate ?? null;
      let effectiveFxDate: string | null = input.fxRateDate ?? null;
      let effectiveFxSource: string | null = input.fxSource ?? null;
      if (input.currency !== invoice.currency) {
        if (effectiveFxRate === null && effectiveFxDate === null && effectiveFxSource === null) {
          const fx = await FinanceFxResolver.load(tx, input.paidOn, input.paidOn);
          const resolved = fx.resolve(input.currency, invoice.currency, input.paidOn);
          if (!resolved) {
            operationConflict(
              'FX_RATE_REQUIRED',
              `Fatura (${invoice.currency}) ile tahsilat (${input.currency}) para birimi farklı; tarihli kur, tarih ve kaynak girilmeden çevrim yapılmaz.`,
            );
          }
          effectiveFxRate = resolved.rate;
          effectiveFxDate = resolved.date;
          effectiveFxSource = `${resolved.source}:${resolved.date}`;
        }
        if (!effectiveFxRate || decimal(effectiveFxRate).lte(0) || !effectiveFxDate ||
          effectiveFxDate > input.paidOn || !effectiveFxSource?.trim()) {
          operationConflict('FX_RATE_REQUIRED', 'Geçerli tarihli kur ve kaynak gereklidir.');
        }
        appliedInInvoiceCurrency = payAmt.mul(effectiveFxRate);

      } else if (input.fxRate !== undefined || input.fxRateDate !== undefined || input.fxSource !== undefined) {
        throw new BadRequestException({ code: 'UNEXPECTED_FX' });
      }

      const existingPaid = invoice.payments
        .filter(p => !p.reversedAt)
        .reduce((sum, p) => {
          if (p.currency === invoice.currency) return sum.add(p.amount.toString());
          return p.fxRate ? sum.add(decimal(p.amount.toString()).mul(p.fxRate.toString())) : sum;
        }, decimal(0));

      const remaining = decimal(invoice.amount.toString()).sub(existingPaid);
      if (appliedInInvoiceCurrency.gt(remaining)) {
        operationConflict('PAYMENT_EXCEEDS_BALANCE', 'Tahsilat kalan alacaktan büyük olamaz (negatif bakiye engellendi).');
      }

      const fxDifference = computeRealizedFxDifference({
        invoiceCurrency: invoice.currency,
        bookedCurrency: invoice.bookedCurrency,
        bookedFxRate: invoice.bookedFxRate,
        paymentCurrency: input.currency,
        paymentAmount: payAmt.toString(),
        paymentFxRate: effectiveFxRate,
      });

      // Serializable INSERT ON CONFLICT retries concurrent writes through OperationsStore.
      const inserted = await tx.receivablePayment.createMany({
        skipDuplicates: true,
        data: {
          id: randomUUID(),
          organizationId,
          receivableId: invoice.id,
          idempotencyKey: input.idempotencyKey,
          amount: input.amount,
          currency: input.currency,
          paidOn: new Date(`${input.paidOn}T00:00:00Z`),
          method: input.method,
          reference: input.reference ?? null,
          fxAutoResolved: effectiveFxRate !== null && input.fxRate === undefined,
          fxRate: effectiveFxRate,
          fxRateDate: effectiveFxDate ? new Date(`${effectiveFxDate}T00:00:00Z`) : null,
          fxSource: effectiveFxSource,
          fxDifference,
          note: input.note ?? null,
          recordedById: request.scope!.userId,
        },
      });

      if (!inserted.count) operationConflict('PAYMENT_CONFLICT', 'Tahsilat kaydını yenileyin.');
      const refreshed = await tx.receivableInvoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: { payments: { orderBy: { paidOn: 'asc' } } },
      });
      const serialized = serializeReceivable(refreshed);
      await tx.receivableInvoice.update({
        where: { id: invoice.id },
        data: { status: serialized.status, version: { increment: 1 } },
      });
      await this.audit.record(request, 'RECEIVABLE_PAYMENT_RECORDED', { resourceId: invoice.id }, tx);
      return serialized;
    });
  }

  async cancelReceivable(request: ApiRequest, receivableId: string, input: z.infer<typeof cancelReceivableSchema>) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const invoice = await tx.receivableInvoice.findFirst({
        where: { id: receivableId, organizationId },
        include: { payments: true },
      });
      if (!invoice) throw new NotFoundException();
      if (invoice.payments.some(p => !p.reversedAt)) {
        operationConflict('HAS_ACTIVE_PAYMENTS', 'Aktif tahsilatı bulunan alacak iptal edilemez.');
      }
      const updated = await tx.receivableInvoice.update({
        where: { id: invoice.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: invoice.cancelledAt ?? new Date(),
          cancelReason: input.reason,
          version: { increment: 1 },
        },
        include: { payments: true },
      });
      await this.audit.record(request, 'RECEIVABLE_CANCELLED', { resourceId: invoice.id }, tx);
      return serializeReceivable(updated);
    });
  }

  async getCustomerProfitability(request: ApiRequest) {
    const organizationId = request.scope!.organizationId;
    const [trips, entries, driverEvents, receivables] = await Promise.all([
      this.db.trip.findMany({ where: { organizationId }, select: {
        id: true, snapshot: true, status: true, customerId: true,
        customer: { select: { id: true, name: true } },
        financeReconciliations: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1,
          select: { details: true, estimate: { select: { currency: true } } },
        },
      } }),
      this.db.financeEntry.findMany({ where: { organizationId, reversedAt: null } }),
      this.db.driverTripEvent.findMany({ where: { organizationId },
        select: { tripId: true, eventType: true, occurredAtUtc: true } }),
      this.db.receivableInvoice.findMany({ where: { organizationId }, include: { payments: true, customer: { select: { id: true, name: true } } } }),
    ]);

    const eventsByTrip = new Map<string, typeof driverEvents>();
    for (const event of driverEvents) {
      const tripEvents = eventsByTrip.get(event.tripId) ?? [];
      tripEvents.push(event);
      eventsByTrip.set(event.tripId, tripEvents);
    }
    const waitByTrip = new Map(Array.from(eventsByTrip, ([tripId, events]) =>
      [tripId, computeDriverWaitingIntervals(events).totalMinutes]));

    const entriesByTrip = new Map<string, typeof entries>();
    for (const entry of entries) {
      const tripEntries = entriesByTrip.get(entry.tripId) ?? [];
      tripEntries.push(entry);
      entriesByTrip.set(entry.tripId, tripEntries);
    }
    const coveredTrips = new Set<string>();
    for (const trip of trips) {
      const closure = trip.financeReconciliations[0];
      const tripEntries = entriesByTrip.get(trip.id) ?? [];
      if (trip.status !== 'COMPLETED' || !closure || !tripEntries.length
        || tripEntries.some(entry => entry.currency !== closure.estimate.currency)) continue;
      const details = closure.details as { signature?: string; revenue?: string; cost?: string };
      if (details.signature !== entrySignature(tripEntries) || details.revenue === undefined || details.cost === undefined) continue;
      const revenue = tripEntries.filter(entry => entry.kind === 'REVENUE')
        .reduce((total, entry) => total.add(entry.amount.toString()), decimal(0));
      const cost = tripEntries.filter(entry => entry.kind === 'COST')
        .reduce((total, entry) => total.add(entry.amount.toString()), decimal(0));
      if (revenue.eq(details.revenue) && cost.eq(details.cost)) coveredTrips.add(trip.id);
    }

    const tripCustomer = new Map<string, { key: string; name: string }>();
    for (const t of trips) {
      const s = (t.snapshot ?? {}) as Record<string, unknown>;
      const closureInput = (t.financeReconciliations[0]?.details as { input?: { customer?: string } } | undefined)?.input;
      const linkedName = t.customer?.name?.trim();
      const rawName = linkedName || String(closureInput?.customer ?? s.customerName ?? s.customerCode ?? '').trim();
      const name = rawName || 'Müşteri belirtilmedi';
      const key = t.customer?.id ? `id:${t.customer.id}` : name.toLowerCase();
      tripCustomer.set(t.id, { key, name });
    }

    const buckets = new Map<string, {
      customerKey: string;
      customerName: string;
      currency: string;
      tripIds: Set<string>;
      costedTripIds: Set<string>;
      revenue: ReturnType<typeof decimal>;
      actualCost: ReturnType<typeof decimal>;
      waitingMinutes: number;
      overdueAmount: ReturnType<typeof decimal>;
      collectionDays: number[];
    }>();

    const getBucket = (key: string, name: string, currency: string) => {
      const id = `${key}::${currency}`;
      let b = buckets.get(id);
      if (!b) {
        b = {
          customerKey: key,
          customerName: name,
          currency,
          tripIds: new Set(),
          costedTripIds: new Set(),
          revenue: decimal(0),
          actualCost: decimal(0),
          waitingMinutes: 0,
          overdueAmount: decimal(0),
          collectionDays: [],
        };
        buckets.set(id, b);
      }
      return b;
    };

    for (const e of entries) {
      const c = tripCustomer.get(e.tripId) ?? { key: 'müşteri belirtilmedi', name: 'Müşteri belirtilmedi' };
      const b = getBucket(c.key, c.name, e.currency);
      if (!b.tripIds.has(e.tripId)) {
        b.tripIds.add(e.tripId);
        b.waitingMinutes += waitByTrip.get(e.tripId) ?? 0;
      }
      if (e.kind === 'REVENUE') {
        b.revenue = b.revenue.add(e.amount.toString());
      } else {
        b.actualCost = b.actualCost.add(e.amount.toString());
        if (coveredTrips.has(e.tripId)) b.costedTripIds.add(e.tripId);
      }
    }

    for (const r of receivables) {
      const s = serializeReceivable(r);
      const rName = r.customer?.name?.trim() || r.customerName;
      const rKey = r.customer?.id ? `id:${r.customer.id}` : rName.trim().toLowerCase();
      const b = getBucket(rKey, rName, r.currency);
      if (s.status === 'OVERDUE') {
        b.overdueAmount = b.overdueAmount.add(s.outstanding);
      }
      for (const p of r.payments.filter(x => !x.reversedAt)) {
        b.collectionDays.push(Math.max(0, computeDaysBetweenUtc(r.issuedOn, p.paidOn)));
      }
    }

    return buildCustomerProfitabilityRows([...buckets.values()].map(b => ({
      customerKey: b.customerKey,
      customerName: b.customerName,
      currency: b.currency,
      tripCount: b.tripIds.size,
      coveredTripCount: b.costedTripIds.size,
      revenue: b.revenue.toString(),
      actualCost: b.actualCost.toString(),
      waitingMinutes: b.waitingMinutes,
      overdueAmount: b.overdueAmount.toString(),
      avgCollectionDays: b.collectionDays.length > 0
        ? Math.round(b.collectionDays.reduce((a, c) => a + c, 0) / b.collectionDays.length)
        : null,
    })));
  }

  async getFleetMaintenanceSummary(request: ApiRequest) {
    const organizationId = request.scope!.organizationId;
    const rows = await this.db.financeEntry.findMany({
      where: {
        organizationId,
        reversedAt: null,
        category: { in: [...categoryQueryVariants('MAINT'), ...categoryQueryVariants('TYRE')] },
      },
      orderBy: { transactionOn: 'desc' },
    });
    const byCurrency = new Map<string, { maint: ReturnType<typeof decimal>; tire: ReturnType<typeof decimal>; entries: typeof rows }>();
    for (const r of rows) {
      const g = byCurrency.get(r.currency) ?? { maint: decimal(0), tire: decimal(0), entries: [] };
      if (normalizeFinanceCategory(r.category) === 'MAINT') g.maint = g.maint.add(r.amount.toString());
      else g.tire = g.tire.add(r.amount.toString());
      g.entries.push(r);
      byCurrency.set(r.currency, g);
    }
    return [...byCurrency.entries()].map(([currency, g]) => fleetMaintenanceSummarySchema.parse({
      currency,
      maintenanceTotal: money(g.maint),
      tireTotal: money(g.tire),
      entryCount: g.entries.length,
      entries: g.entries.map(e => ({
        id: e.id,
        tripId: e.tripId,
        category: e.category,
        amount: money(decimal(e.amount.toString())),
        currency: e.currency,
        transactionOn: e.transactionOn.toISOString().slice(0, 10),
        externalRef: e.externalRef,
        note: typeof (e.details as Record<string, unknown>)?.note === 'string'
          ? String((e.details as Record<string, unknown>).note)
          : null,
      })),
    }));
  }

  async listComplianceAlerts(request: ApiRequest) {
    const rows = await this.db.complianceAlert.findMany({
      where: { organizationId: request.scope!.organizationId },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return rows.map(r => complianceAlertViewSchema.parse({
      id: r.id,
      dedupeKey: r.dedupeKey,
      subjectKind: r.subjectKind,
      subjectId: r.subjectId,
      title: r.title,
      dueDate: r.dueDate.toISOString().slice(0, 10),
      daysRemaining: r.daysRemaining,
      severity: r.severity,
      deliveryStatus: r.deliveryStatus,
      deliveryError: r.deliveryError,
      acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async generateComplianceAlerts(request: ApiRequest) {
    const today = new Date();
    return this.store.write(request, 'read', async (tx, organizationId) => {
      const [drivers, docs, receivables] = await Promise.all([
        tx.driver.findMany({ where: { organizationId, archivedAt: null, licenseExpires: { not: null } } }),
        tx.document.findMany({ where: { organizationId, status: 'ACTIVE', validUntil: { not: null } } }),
        tx.receivableInvoice.findMany({ where: { organizationId, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] } }, include: { payments: true } }),
      ]);

      const candidates: Array<{
        dedupeKey: string;
        subjectKind: 'VEHICLE_DOC' | 'DRIVER_LICENSE' | 'DRIVER_DOC' | 'RECEIVABLE_OVERDUE';
        subjectId: string;
        title: string;
        dueDate: Date;
        daysRemaining: number;
      }> = [];

      for (const d of drivers) {
        if (!d.licenseExpires) continue;
        const days = -computeDaysFromDbDateToInstant(d.licenseExpires, today);
        if (days <= 30) {
          candidates.push({
            dedupeKey: `driver-license:${d.id}:${d.licenseExpires.toISOString().slice(0, 10)}`,
            subjectKind: 'DRIVER_LICENSE',
            subjectId: d.id,
            title: `Ehliyet süresi: ${d.firstName} ${d.lastName}`,
            dueDate: d.licenseExpires,
            daysRemaining: days,
          });
        }
      }
      for (const doc of docs) {
        if (!doc.validUntil) continue;
        const days = -computeDaysFromDbDateToInstant(doc.validUntil, today);
        if (days <= 30) {
          candidates.push({
            dedupeKey: `doc-expiry:${doc.id}:${doc.validUntil.toISOString().slice(0, 10)}`,
            subjectKind: doc.category === 'DRIVER_LICENSE' || doc.category === 'ADR_CERTIFICATE' ? 'DRIVER_DOC' : 'VEHICLE_DOC',
            subjectId: doc.id,
            title: `Belge süresi (${doc.category}): ${doc.title}`,
            dueDate: doc.validUntil,
            daysRemaining: days,
          });
        }
      }
      for (const inv of receivables) {
        const s = serializeReceivable(inv, today);
        if (s.status === 'OVERDUE') {
          candidates.push({
            dedupeKey: `receivable-overdue:${inv.id}:${inv.dueOn.toISOString().slice(0, 10)}`,
            subjectKind: 'RECEIVABLE_OVERDUE',
            subjectId: inv.id,
            title: `Vadesi geçmiş alacak: ${inv.invoiceRef} (${inv.customerName})`,
            dueDate: inv.dueOn,
            daysRemaining: -s.daysOverdue,
          });
        }
      }

      let createdCount = 0;
      for (const c of candidates) {
        const existing = await tx.complianceAlert.findUnique({
          where: { organizationId_dedupeKey: { organizationId, dedupeKey: c.dedupeKey } },
        });
        if (existing) continue;
        await tx.complianceAlert.create({
          data: {
            id: randomUUID(),
            organizationId,
            dedupeKey: c.dedupeKey,
            subjectKind: c.subjectKind,
            subjectId: c.subjectId,
            title: c.title.slice(0, 200),
            dueDate: c.dueDate,
            daysRemaining: c.daysRemaining,
            severity: classifyExpirySeverity(c.daysRemaining),
            deliveryStatus: 'SANDBOX_QUEUED',
            deliveryError: 'Canlı e-posta/SMS bildirim sağlayıcısı yapılandırılmadı (sandbox modu).',
          },
        });
        createdCount++;
      }
      if (createdCount > 0) {
        await this.audit.record(request, 'COMPLIANCE_ALERT_GENERATED', { resourceId: organizationId }, tx);
      }
      return { generated: createdCount, checked: candidates.length };
    });
  }

  async bulkAcknowledgeComplianceAlerts(
    request: ApiRequest,
    input: BulkAcknowledgeComplianceAlertsInput,
  ): Promise<BulkAcknowledgeComplianceAlertsResponse> {
    const canReadFinance = request.scope!.role !== 'DISPATCHER' && request.scope!.role !== 'VIEWER' && request.scope!.role !== 'DRIVER';
    const res = await this.store.write(request, 'dispatch', async (tx, organizationId) =>
      runWithBulkIdempotency<BulkAcknowledgeComplianceAlertsResponse>(
        tx,
        {
          organizationId,
          scope: 'COMPLIANCE_ALERT_BULK_ACK',
          idempotencyKey: input.idempotencyKey,
          payload: { alertIds: input.alertIds },
          actorId: request.scope!.userId,
          conflictCode: 'COMPLIANCE_ACK_KEY_CONFLICT',
        },
        async () => {
          const rows = await tx.complianceAlert.findMany({
            where: { organizationId, id: { in: input.alertIds } },
          });
          const byId = new Map(rows.map(r => [r.id, r]));
          const results: BulkAcknowledgeComplianceAlertsResponse['results'] = [];
          let acknowledgedCount = 0;
          let skippedCount = 0;
          for (const id of input.alertIds) {
            const alert = byId.get(id);
            if (!alert || (!canReadFinance && alert.subjectKind === 'RECEIVABLE_OVERDUE')) {
              skippedCount += 1;
              results.push({ alertId: id, status: 'NOT_FOUND' });
              continue;
            }
            if (alert.acknowledgedAt) {
              skippedCount += 1;
              results.push({ alertId: id, status: 'ALREADY_ACKNOWLEDGED' });
              continue;
            }
            await tx.complianceAlert.update({
              where: { id: alert.id },
              data: { acknowledgedAt: new Date() },
            });
            acknowledgedCount += 1;
            results.push({ alertId: id, status: 'ACKNOWLEDGED' });
          }
          return { acknowledgedCount, skippedCount, results };
        },
      ),
    );
    await this.audit.record(request, 'COMPLIANCE_ALERT_ACKNOWLEDGED', { resourceId: request.scope!.organizationId });
    return res;
  }
}

@Controller('receivables')
class ReceivablesController {
  constructor(private readonly service: ReceivablesService) {}

  @Get()
  @OrganizationAccess('finance-read')
  @Contract({ auth: true, scoped: true, result: receivableViewSchema.array() })
  list(@Req() req: ApiRequest) {
    return this.service.listReceivables(req);
  }

  @Get('aging')
  @OrganizationAccess('finance-read')
  @Contract({ auth: true, scoped: true, result: agingCurrencySummarySchema.array() })
  aging(@Req() req: ApiRequest) {
    return this.service.getAging(req);
  }

  @Get('customer-profitability')
  @OrganizationAccess('finance-read')
  @Contract({ auth: true, scoped: true, result: customerProfitabilityRowSchema.array() })
  profitability(@Req() req: ApiRequest) {
    return this.service.getCustomerProfitability(req);
  }

  @Get('fleet-maintenance')
  @OrganizationAccess('finance-read')
  @Contract({ auth: true, scoped: true, result: fleetMaintenanceSummarySchema.array() })
  maintenance(@Req() req: ApiRequest) {
    return this.service.getFleetMaintenanceSummary(req);
  }

  @Get('compliance-alerts')
  @OrganizationAccess('finance-read')
  @Contract({ auth: true, scoped: true, result: complianceAlertViewSchema.array() })
  alerts(@Req() req: ApiRequest) {
    return this.service.listComplianceAlerts(req);
  }

  @Post('compliance-alerts/bulk-acknowledge')
  @OrganizationAccess('dispatch')
  bulkAcknowledgeAlerts(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(bulkAcknowledgeComplianceAlertsInputSchema)) body: BulkAcknowledgeComplianceAlertsInput,
  ) {
    return this.service.bulkAcknowledgeComplianceAlerts(req, body);
  }

  @Post('compliance-alerts/generate')
  @OrganizationAccess('dispatch')
  generateAlerts(@Req() req: ApiRequest) {
    return this.service.generateComplianceAlerts(req);
  }

  @Post()
  @OrganizationAccess('finance-revenue')
  @Contract({ auth: true, scoped: true, body: createReceivableSchema, result: receivableViewSchema, status: 201 })
  create(@Req() req: ApiRequest, @Body(new SchemaPipe(createReceivableSchema)) input: z.infer<typeof createReceivableSchema>) {
    return this.service.createReceivable(req, input);
  }

  @Post(':id/payments')
  @OrganizationAccess('finance-revenue')
  @Contract({ auth: true, scoped: true, body: recordPaymentSchema, result: receivableViewSchema, status: 201 })
  pay(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(z.uuid())) id: string,
    @Body(new SchemaPipe(recordPaymentSchema)) input: z.infer<typeof recordPaymentSchema>,
  ) {
    return this.service.recordPayment(req, id, input);
  }

  @Post(':id/cancel')
  @OrganizationAccess('finance-correct')
  @Contract({ auth: true, scoped: true, body: cancelReceivableSchema, result: receivableViewSchema })
  cancel(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(z.uuid())) id: string,
    @Body(new SchemaPipe(cancelReceivableSchema)) input: z.infer<typeof cancelReceivableSchema>,
  ) {
    return this.service.cancelReceivable(req, id, input);
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, OperationsStoreModule, AuditLogsModule],
  controllers: [ReceivablesController],
  providers: [ReceivablesService],
  exports: [ReceivablesService],
})
export class ReceivablesModule {}
