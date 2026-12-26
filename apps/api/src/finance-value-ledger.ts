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
  createValueLedgerEventSchema,
  financeCurrency,
  idSchema,
  monthlyRoiResponseSchema,
  periodSchema,
  reverseFinanceRecordSchema,
  valueConfidenceSchema,
  valueEventCategorySchema,
  valueLedgerCandidateSchema,
  valueLedgerEventViewSchema,
  verifyValueLedgerEventSchema,
} from '@freightos/contracts';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { OrganizationAccess } from './authorization';
import { decimal, money } from './cpie';
import { buildFinanceExcelBuffer, buildFinancePdfBuffer } from './finance-export';
import { FinanceFxResolver } from './finance-fx';
import { computeMonthlyRoi, D_ZERO, listPeriodsBetween, type Dec } from './finance-intelligence-rules';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore } from './operations-store';

const scoped = { auth: true, scoped: true, errors: [409] };
const Id = () => Param('id', new SchemaPipe(idSchema));
type Currency = z.infer<typeof financeCurrency>;

const eventsQuerySchema = z.strictObject({
  period: periodSchema.optional(),
  confidence: valueConfidenceSchema.optional(),
  category: valueEventCategorySchema.optional(),
  currency: financeCurrency.optional(),
  includeReversed: z.enum(['true', 'false']).optional(),
});

const roiQuerySchema = z.strictObject({
  period: periodSchema.optional(),
  currency: financeCurrency.optional(),
});

const exportQuerySchema = roiQuerySchema.extend({
  format: z.enum(['xlsx', 'pdf']).default('xlsx'),
});

function currentPeriod() {
  return new Date().toISOString().slice(0, 7);
}

@Injectable()
export class FinanceValueLedgerService {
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

  private serialize(r: {
    id: string;
    eventKind: string;
    category: string;
    sourceKind: string;
    sourceId: string;
    dedupeKey: string;
    currency: string;
    baselineAmount: Prisma.Decimal | null;
    actualOrSelectedAmount: Prisma.Decimal | null;
    impactAmount: Prisma.Decimal | null;
    confidence: string;
    methodologyVersion: string;
    baselineSource: Prisma.JsonValue;
    period: string;
    occurredOn: Date;
    note: string | null;
    verifiedById: string | null;
    verifiedAt: Date | null;
    reversedAt: Date | null;
    reversalReason: string | null;
    createdAt: Date;
  }) {
    return valueLedgerEventViewSchema.parse({
      id: r.id,
      eventKind: r.eventKind,
      category: r.category,
      sourceKind: r.sourceKind,
      sourceId: r.sourceId,
      dedupeKey: r.dedupeKey,
      currency: r.currency,
      baselineAmount: r.baselineAmount ? money(r.baselineAmount) : null,
      actualOrSelectedAmount: r.actualOrSelectedAmount ? money(r.actualOrSelectedAmount) : null,
      impactAmount: r.impactAmount ? money(r.impactAmount) : null,
      confidence: r.confidence,
      methodologyVersion: r.methodologyVersion,
      baselineSource: r.baselineSource,
      period: r.period,
      occurredOn: r.occurredOn.toISOString().slice(0, 10),
      note: r.note,
      verifiedById: r.verifiedById,
      verifiedAt: r.verifiedAt?.toISOString() ?? null,
      reversedAt: r.reversedAt?.toISOString() ?? null,
      reversalReason: r.reversalReason,
      createdAt: r.createdAt.toISOString(),
    });
  }

  /**
   * Strict tenant-scoped validation of polymorphic sourceKind/sourceId references.
   * Because PostgreSQL cannot enforce ordinary FKs on polymorphic columns, we validate ownership explicitly.
   */
  private async verifySourceOwnership(
    tx: Prisma.TransactionClient,
    organizationId: string,
    sourceKind: z.infer<typeof createValueLedgerEventSchema>['sourceKind'],
    sourceId: string,
  ) {
    if (sourceKind === 'MANUAL_EVIDENCE') return;
    let found: unknown = null;
    switch (sourceKind) {
      case 'ROUTE_SNAPSHOT':
        found = await tx.routeSnapshot.findFirst({ where: { organizationId, id: sourceId }, select: { id: true } });
        break;
      case 'MATCHING_SNAPSHOT':
        found = await tx.matchingSnapshot.findFirst({ where: { organizationId, id: sourceId }, select: { id: true } });
        break;
      case 'PILOT_DECISION':
        found = await tx.pilotDecisionRecord.findFirst({ where: { organizationId, id: sourceId }, select: { id: true } });
        break;
      case 'INVOICE':
        found = await tx.documentInvoice.findFirst({ where: { organizationId, id: sourceId }, select: { id: true } });
        break;
      case 'WAIT_DISPUTE':
        found = await tx.waitDisputeCase.findFirst({ where: { organizationId, id: sourceId }, select: { id: true } });
        break;
      case 'BOOKING':
        found = await tx.transportBooking.findFirst({
          where: { id: sourceId, OR: [{ carrierId: organizationId }, { listing: { organizationId } }] },
          select: { id: true },
        });
        break;
      case 'BILLING_ENTRY':
        found = await tx.billingEntry.findFirst({ where: { organizationId, id: sourceId, kind: 'payment' }, select: { id: true } });
        break;
    }
    if (!found) {
      operationConflict('INVALID_VALUE_SOURCE', `Belirtilen ${sourceKind} kaynağı bu organizasyonda bulunamadı.`);
    }
  }

  private async verifyManualEvidenceOwnership(
    tx: Prisma.TransactionClient,
    organizationId: string,
    baselineSource: Record<string, unknown>,
  ) {
    const docId = typeof baselineSource.evidenceDocumentId === 'string' ? baselineSource.evidenceDocumentId : null;
    const invId = typeof baselineSource.evidenceInvoiceId === 'string' ? baselineSource.evidenceInvoiceId : null;
    if (!docId && !invId) {
      operationConflict('MANUAL_EVIDENCE_REF_REQUIRED', 'MANUAL_EVIDENCE için organizasyona ait aktif evidenceDocumentId veya evidenceInvoiceId zorunludur.');
    }
    if (docId) {
      const doc = await tx.document.findFirst({ where: { organizationId, id: docId, status: 'ACTIVE' }, select: { id: true } });
      if (!doc) operationConflict('INVALID_EVIDENCE_DOCUMENT', 'Belirtilen kanıt belgesi aktif değil veya bu organizasyona ait değil.');
    }
    if (invId) {
      const inv = await tx.documentInvoice.findFirst({ where: { organizationId, id: invId, status: 'ACTIVE' }, select: { id: true } });
      if (!inv) operationConflict('INVALID_EVIDENCE_INVOICE', 'Belirtilen kanıt faturası aktif değil veya bu organizasyona ait değil.');
    }
  }

  async listEvents(request: ApiRequest, query: z.infer<typeof eventsQuerySchema>) {
    const rows = await this.store.db.valueLedgerEvent.findMany({
      where: {
        organizationId: request.scope!.organizationId,
        ...(query.period ? { period: query.period } : {}),
        ...(query.confidence ? { confidence: query.confidence } : {}),
        ...(query.category ? { category: query.category } : {}),
        ...(query.currency ? { currency: query.currency } : {}),
        ...(query.includeReversed === 'true' ? {} : { reversedAt: null }),
      },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(r => this.serialize(r));
  }

  async recordEvent(request: ApiRequest, input: z.infer<typeof createValueLedgerEventSchema>) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      if (input.requestKey) {
        const prior = await tx.valueLedgerEvent.findUnique({
          where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
        });
        if (prior) return this.serialize(prior);
      }

      if (Object.keys(input.baselineSource).length === 0) {
        operationConflict('BASELINE_SOURCE_REQUIRED', 'Karşılaştırma baz kaynağı (baselineSource) zorunludur.');
      }

      if (input.sourceKind === 'MANUAL_EVIDENCE') {
        await this.verifyManualEvidenceOwnership(tx, organizationId, input.baselineSource);
      } else {
        await this.verifySourceOwnership(tx, organizationId, input.sourceKind, input.sourceId);
      }

      // Only PLATFORM_FEE_COST backed by a verified BILLING_ENTRY may start as VERIFIED.
      // All savings/avoided costs start as ESTIMATED until verified by verifyEvent() against real evidence.
      const allowInitialVerified = input.eventKind === 'PLATFORM_FEE_COST' && input.sourceKind === 'BILLING_ENTRY';
      const effectiveKind = input.eventKind === 'VERIFIED_SAVING' && !allowInitialVerified
        ? 'ESTIMATED_IMPACT'
        : input.eventKind;
      const effectiveConfidence = allowInitialVerified ? 'VERIFIED' : (input.confidence === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'ESTIMATED');

      const impact = input.impactAmount !== undefined
        ? decimal(input.impactAmount)
        : input.baselineAmount !== undefined && input.actualOrSelectedAmount !== undefined
          ? decimal(input.baselineAmount).sub(input.actualOrSelectedAmount)
          : null;

      if (effectiveKind === 'PLATFORM_FEE_COST' && impact === null) {
        operationConflict('IMPACT_AMOUNT_REQUIRED', 'Platform ücreti için tutar gereklidir.');
      }

      const dedupeKey = input.dedupeKey ?? `${input.sourceKind}:${input.sourceId}:${input.category}`;
      const existingDedupe = await tx.valueLedgerEvent.findUnique({
        where: { organizationId_dedupeKey: { organizationId, dedupeKey } },
      });
      if (existingDedupe) {
        operationConflict('VALUE_EVENT_DUPLICATE', 'Bu kaynak ve kategori için bir değer kaydı zaten mevcut (çift sayım engellendi).');
      }

      const now = new Date();
      const row = await tx.valueLedgerEvent.create({
        data: {
          id: randomUUID(),
          organizationId,
          eventKind: effectiveKind,
          category: input.category,
          sourceKind: input.sourceKind,
          sourceId: input.sourceId,
          dedupeKey,
          currency: input.currency,
          baselineAmount: input.baselineAmount !== undefined ? decimal(input.baselineAmount).toFixed(4) : null,
          actualOrSelectedAmount: input.actualOrSelectedAmount !== undefined ? decimal(input.actualOrSelectedAmount).toFixed(4) : null,
          impactAmount: impact !== null ? impact.toFixed(4) : null,
          confidence: effectiveConfidence,
          methodologyVersion: input.methodologyVersion,
          baselineSource: input.baselineSource as Prisma.InputJsonValue,
          period: input.period,
          occurredOn: new Date(`${input.occurredOn}T00:00:00Z`),
          note: input.note ?? null,
          requestKey: input.requestKey ?? null,
          createdById: request.scope!.userId,
          verifiedById: allowInitialVerified ? request.scope!.userId : null,
          verifiedAt: allowInitialVerified ? now : null,
        },
      });
      await this.audit.record(request, 'VALUE_EVENT_RECORDED', { resourceId: row.id }, tx);
      return this.serialize(row);
    });
  }

  async verifyEvent(request: ApiRequest, id: string, input: z.infer<typeof verifyValueLedgerEventSchema>) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const current = await tx.valueLedgerEvent.findFirst({ where: { organizationId, id } });
      if (!current) throw new NotFoundException();
      if (current.reversedAt) operationConflict('ALREADY_REVERSED', 'Terslenmiş kayıt doğrulanamaz.');
      if (current.impactAmount === null) operationConflict('IMPACT_AMOUNT_REQUIRED', 'Tutar bilgisi eksik kayıt doğrulanamaz.');

      // Strict source-specific verification (never promote an estimate merely because impactAmount exists!)
      const baseline = (current.baselineSource ?? {}) as Record<string, unknown>;
      switch (current.sourceKind) {
        case 'WAIT_DISPUTE': {
          const dispute = await tx.waitDisputeCase.findFirst({
            where: { organizationId, id: current.sourceId },
          });
          if (!dispute || dispute.status !== 'RESOLVED_AGREED' || !dispute.linkedFinanceEntryId) {
            operationConflict('VERIFICATION_EVIDENCE_MISSING', 'WAIT_DISPUTE doğrulaması için RESOLVED_AGREED ve bağlı FinanceEntry zorunludur.');
          }
          const entry = await tx.financeEntry.findFirst({
            where: { organizationId, id: dispute.linkedFinanceEntryId, reversedAt: null },
          });
          if (!entry || entry.tripId !== dispute.tripId || entry.kind !== 'REVENUE' || entry.currency !== current.currency) {
            operationConflict('VERIFICATION_EVIDENCE_MISMATCH', 'Bağlı FinanceEntry geçersiz, terslenmiş, farklı sefer/para birimi veya REVENUE türünde değil.');
          }
          if (decimal(entry.amount.toString()).lt(decimal(current.impactAmount.toString()))) {
            operationConflict('VERIFICATION_AMOUNT_EXCEEDS_LEDGER', 'Doğrulanmak istenen tutar bağlı defter kaydını aşıyor.');
          }
          break;
        }
        case 'INVOICE': {
          const inv = await tx.documentInvoice.findFirst({ where: { organizationId, id: current.sourceId, status: 'ACTIVE' } });
          if (!inv) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Aktif fatura kanıtı bulunamadı.');
          break;
        }
        case 'BOOKING': {
          const booking = await tx.transportBooking.findFirst({
            where: { id: current.sourceId, status: 'CONFIRMED', OR: [{ carrierId: organizationId }, { listing: { organizationId } }] },
          });
          if (!booking) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Onaylı rezervasyon (CONFIRMED) kanıtı bulunamadı.');
          break;
        }
        case 'BILLING_ENTRY': {
          const be = await tx.billingEntry.findFirst({ where: { organizationId, id: current.sourceId, kind: 'payment' } });
          if (!be) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Geçerli BillingEntry ödeme kaydı bulunamadı.');
          break;
        }
        case 'MANUAL_EVIDENCE': {
          await this.verifyManualEvidenceOwnership(tx, organizationId, baseline);
          break;
        }
        case 'ROUTE_SNAPSHOT': {
          const rs = await tx.routeSnapshot.findFirst({
            where: { organizationId, id: current.sourceId },
            include: { alternatives: { include: { economicEstimate: true } } },
          });
          const comps = rs?.alternatives.filter(a => a.economicEstimate?.comparable && a.economicEstimate.totalCost !== null) ?? [];
          if (!rs || comps.length < 2) {
            operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Karşılaştırmalı rota tahmini (en az 2 comparable alternatif) bulunamadı.');
          }
          break;
        }
        case 'MATCHING_SNAPSHOT': {
          const ms = await tx.matchingSnapshot.findFirst({ where: { organizationId, id: current.sourceId } });
          if (!ms) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Eşleştirme anlık görüntüsü bulunamadı.');
          break;
        }
        case 'PILOT_DECISION': {
          const pd = await tx.pilotDecisionRecord.findFirst({ where: { organizationId, id: current.sourceId } });
          if (!pd || !pd.outcome) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Sonuçlanmış pilot karar kaydı bulunamadı.');
          break;
        }
      }

      const nextKind = current.eventKind === 'ESTIMATED_IMPACT' ? 'VERIFIED_SAVING' : current.eventKind;
      const updated = await tx.valueLedgerEvent.update({
        where: { id: current.id },
        data: {
          eventKind: nextKind,
          confidence: 'VERIFIED',
          verifiedById: request.scope!.userId,
          verifiedAt: new Date(),
          ...(input.note ? { note: input.note } : {}),
        },
      });
      await this.audit.record(request, 'VALUE_EVENT_VERIFIED', { resourceId: updated.id }, tx);
      return this.serialize(updated);
    });
  }

  async reverseEvent(request: ApiRequest, id: string, reason: string) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const current = await tx.valueLedgerEvent.findFirst({ where: { organizationId, id } });
      if (!current) throw new NotFoundException();
      if (current.reversedAt) return this.serialize(current);
      const updated = await tx.valueLedgerEvent.update({
        where: { id: current.id },
        data: { reversedAt: new Date(), reversalReason: reason, reversedBy: request.scope!.userId },
      });
      await this.audit.record(request, 'VALUE_EVENT_REVERSED', { resourceId: updated.id }, tx);
      return this.serialize(updated);
    });
  }

  /**
   * Discovers auditable counterfactual candidates from existing FreightOS snapshots
   * (RouteSnapshot alternatives, resolved WaitDisputeCase, ShipmentCost discrepancies, BillingEntry fees).
   * Candidates are NEVER fabricated — only real comparable DB records qualify.
   */
  async discoverCandidates(request: ApiRequest, period?: string) {
    const organizationId = request.scope!.organizationId;
    const targetPeriod = period ?? currentPeriod();

    const [existingKeys, routes, disputes, shipments, billingEntries] = await Promise.all([
      this.store.db.valueLedgerEvent.findMany({
        where: { organizationId },
        select: { dedupeKey: true },
      }),
      this.store.db.routeSnapshot.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        include: {
          alternatives: {
            include: { economicEstimate: true },
          },
        },
      }),
      this.store.db.waitDisputeCase.findMany({
        where: { organizationId, status: 'RESOLVED_AGREED' },
        orderBy: { updatedAt: 'desc' },
      }),
      this.store.db.financeShipmentCost.findMany({
        where: { organizationId, contractedBenchmarkAmount: { not: null }, bookingId: { not: null } },
        orderBy: { updatedAt: 'desc' },
        include: { freight: { select: { pickupDate: true } } },
      }),
      this.store.db.billingEntry.findMany({
        where: { organizationId, kind: 'payment' },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const recorded = new Set(existingKeys.map(k => k.dedupeKey));
    const candidates: z.infer<typeof valueLedgerCandidateSchema>[] = [];

    // 1. Route/Toll optimization counterfactuals (only comparable alternatives)
    for (const rs of routes) {
      const comps = rs.alternatives.filter(a => a.economicEstimate?.comparable && a.economicEstimate.totalCost !== null);
      if (comps.length < 2) continue;
      const selected = comps.find(a => a.alternativeKey === rs.selectedAlternativeId) ?? comps.find(a => a.isRecommended) ?? comps[0];
      const worst = comps.reduce((max, c) =>
        decimal(c.economicEstimate!.totalCost!.toString()).gt(max.economicEstimate!.totalCost!.toString()) ? c : max,
      );
      const selCost = decimal(selected.economicEstimate!.totalCost!.toString());
      const baseCost = decimal(worst.economicEstimate!.totalCost!.toString());
      const diff = baseCost.sub(selCost);
      if (diff.lte(0)) continue;
      const dedupeKey = `ROUTE_SNAPSHOT:${rs.id}:ROUTE_TOLL`;
      const day = rs.createdAt.toISOString().slice(0, 10);
      candidates.push(valueLedgerCandidateSchema.parse({
        dedupeKey,
        eventKind: 'ESTIMATED_IMPACT',
        category: 'ROUTE_TOLL',
        sourceKind: 'ROUTE_SNAPSHOT',
        sourceId: rs.id,
        currency: selected.economicEstimate!.currency,
        baselineAmount: money(baseCost),
        actualOrSelectedAmount: money(selCost),
        impactAmount: money(diff),
        confidence: 'ESTIMATED',
        period: day.slice(0, 7),
        occurredOn: day,
        summary: `Rota alternatifi kıyası (${worst.label} → ${selected.label})`,
        baselineSource: { routeSnapshotId: rs.id, baselineAlternative: worst.alternativeKey, selectedAlternative: selected.alternativeKey, dataSourceKind: rs.dataSourceKind },
        alreadyRecorded: recorded.has(dedupeKey),
      }));
    }

    // 2. Resolved Wait Dispute recoveries (VERIFIED when linked to FinanceEntry!)
    for (const d of disputes) {
      const amt = decimal(d.claimedAmount.toString());
      if (amt.lte(0)) continue;
      const dedupeKey = `WAIT_DISPUTE:${d.id}:WAIT_RECOVERY`;
      const day = d.updatedAt.toISOString().slice(0, 10);
      const verified = Boolean(d.linkedFinanceEntryId);
      candidates.push(valueLedgerCandidateSchema.parse({
        dedupeKey,
        eventKind: verified ? 'VERIFIED_SAVING' : 'ESTIMATED_IMPACT',
        category: 'WAIT_RECOVERY',
        sourceKind: 'WAIT_DISPUTE',
        sourceId: d.id,
        currency: d.currency,
        baselineAmount: money(amt),
        actualOrSelectedAmount: '0.00',
        impactAmount: money(amt),
        confidence: verified ? 'VERIFIED' : 'ESTIMATED',
        period: day.slice(0, 7),
        occurredOn: day,
        summary: `Uzlaşılan bekleme ücreti tahsilatı (${d.billableWaitMinutes} dk)`,
        baselineSource: { disputeId: d.id, linkedFinanceEntryId: d.linkedFinanceEntryId, billableWaitMinutes: d.billableWaitMinutes },
        alreadyRecorded: recorded.has(dedupeKey),
      }));
    }

    // 3. Shipper benchmark savings (NEVER use freightId as a BOOKING sourceId!)
    for (const s of shipments) {
      if (!s.contractedBenchmarkAmount || !s.bookingId) continue;
      const bench = decimal(s.contractedBenchmarkAmount.toString());
      const actual = decimal((s.invoicedAmount ?? s.agreedAmount).toString()).add(s.additionalChargesAmount ?? 0);
      const saving = bench.sub(actual);
      if (saving.lte(0)) continue;
      const verified = s.status === 'RECONCILED' && s.invoicedAmount !== null;
      const dedupeKey = `BOOKING:${s.bookingId}:BID_NEGOTIATION`;
      const day = s.freight.pickupDate.toISOString().slice(0, 10);
      candidates.push(valueLedgerCandidateSchema.parse({
        dedupeKey,
        eventKind: verified ? 'VERIFIED_SAVING' : 'ESTIMATED_IMPACT',
        category: 'BID_NEGOTIATION',
        sourceKind: 'BOOKING',
        sourceId: s.bookingId,
        currency: s.currency,
        baselineAmount: money(bench),
        actualOrSelectedAmount: money(actual),
        impactAmount: money(saving),
        confidence: verified ? 'VERIFIED' : 'ESTIMATED',
        period: day.slice(0, 7),
        occurredOn: day,
        summary: `Sözleşme referansı altı taşıma (${s.corridorKey})`,
        baselineSource: { shipmentCostId: s.id, bookingId: s.bookingId, benchmark: money(bench), invoiced: s.invoicedAmount ? money(s.invoicedAmount) : null },
        alreadyRecorded: recorded.has(dedupeKey),
      }));
    }

    // 4. Platform fee entries from BillingEntry (monthly subscription payments)
    for (const be of billingEntries) {
      if (be.kind !== 'payment') continue;
      const p = be.payload as Record<string, unknown>;
      const amt = typeof p.amount === 'number' || typeof p.amount === 'string' ? decimal(String(p.amount)) : D_ZERO;
      if (amt.lte(0)) continue;
      const cur = typeof p.currency === 'string' ? p.currency : 'EUR';
      if (!['EUR', 'TRY', 'USD', 'GBP'].includes(cur)) continue;
      const day = be.createdAt.toISOString().slice(0, 10);
      const dedupeKey = `BILLING_ENTRY:${be.id}:PLATFORM_FEE`;
      candidates.push(valueLedgerCandidateSchema.parse({
        dedupeKey,
        eventKind: 'PLATFORM_FEE_COST',
        category: 'PLATFORM_FEE',
        sourceKind: 'BILLING_ENTRY',
        sourceId: be.id,
        currency: cur,
        baselineAmount: null,
        actualOrSelectedAmount: money(amt),
        impactAmount: money(amt),
        confidence: 'VERIFIED',
        period: day.slice(0, 7),
        occurredOn: day,
        summary: `Platform abonelik ödemesi (${be.kind})`,
        baselineSource: { billingEntryId: be.id, reference: p.reference ?? null },
        alreadyRecorded: recorded.has(dedupeKey),
      }));
    }

    return period ? candidates.filter(c => c.period === targetPeriod) : candidates;
  }

  async monthlyRoi(request: ApiRequest, query: z.infer<typeof roiQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const period = query.period ?? currentPeriod();
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const [y, m] = period.split('-').map(Number);
    const startDate = new Date(Date.UTC(y, m - 6, 1)).toISOString().slice(0, 10);
    const lastDayOfPeriod = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const endDate = `${period}-${String(lastDayOfPeriod).padStart(2, '0')}`;
    const recentPeriods = listPeriodsBetween(startDate, endDate);

    const [events, billingPayments, fx] = await Promise.all([
      this.store.db.valueLedgerEvent.findMany({
        where: { organizationId, period: { in: recentPeriods } },
        orderBy: { occurredOn: 'asc' },
      }),
      this.store.db.billingEntry.findMany({
        where: { organizationId, kind: 'payment' },
        select: { id: true, payload: true, createdAt: true },
      }),
      FinanceFxResolver.load(this.store.db, startDate, endDate),
    ]);

    const unconvertedCurrencies = new Set<string>();
    const convertedEvents = [];
    for (const e of events) {
      if (e.impactAmount === null) {
        convertedEvents.push({
          eventKind: e.eventKind as 'VERIFIED_SAVING' | 'ESTIMATED_IMPACT' | 'AVOIDED_COST' | 'PLATFORM_FEE_COST',
          category: e.category,
          confidence: e.confidence as 'VERIFIED' | 'ESTIMATED' | 'UNAVAILABLE',
          impactAmount: null,
          period: e.period,
          reversedAt: e.reversedAt,
        });
        continue;
      }
      const conv = fx.convert(e.impactAmount, e.currency, currency, e.occurredOn.toISOString().slice(0, 10));
      if (!conv) {
        if (!e.reversedAt) unconvertedCurrencies.add(e.currency);
        continue;
      }
      convertedEvents.push({
        eventKind: e.eventKind as 'VERIFIED_SAVING' | 'ESTIMATED_IMPACT' | 'AVOIDED_COST' | 'PLATFORM_FEE_COST',
        category: e.category,
        confidence: e.confidence as 'VERIFIED' | 'ESTIMATED' | 'UNAVAILABLE',
        impactAmount: conv.value.toDecimalPlaces(4),
        period: e.period,
        reversedAt: e.reversedAt,
      });
    }

    // Deduplicate BillingEntry payments PER INDIVIDUAL BillingEntry ID across ALL periods in monthlySeries!
    const recordedFeeEventIds = new Set(
      events.filter(e => !e.reversedAt && e.sourceKind === 'BILLING_ENTRY').map(e => e.sourceId),
    );
    const billingFeeByPeriod = new Map<string, Dec>();
    for (const bp of billingPayments) {
      if (recordedFeeEventIds.has(bp.id)) continue;
      const bpPeriod = bp.createdAt.toISOString().slice(0, 7);
      if (!recentPeriods.includes(bpPeriod)) continue;
      const p = bp.payload as Record<string, unknown>;
      const amt = typeof p.amount === 'number' || typeof p.amount === 'string' ? decimal(String(p.amount)) : D_ZERO;
      if (amt.lte(0)) continue;
      const bpCur = typeof p.currency === 'string' ? p.currency : currency;
      const conv = fx.convert(amt, bpCur, currency, bp.createdAt.toISOString().slice(0, 10));
      if (!conv) {
        unconvertedCurrencies.add(bpCur);
        continue;
      }
      billingFeeByPeriod.set(bpPeriod, (billingFeeByPeriod.get(bpPeriod) ?? D_ZERO).add(conv.value.toDecimalPlaces(4)));
    }

    const billingFeeAmount = billingFeeByPeriod.get(period) ?? D_ZERO;

    return monthlyRoiResponseSchema.parse(computeMonthlyRoi({
      currency,
      period,
      events: convertedEvents,
      billingFeeAmount,
      billingFeeByPeriod,
      unconvertedCurrencies: [...unconvertedCurrencies].sort(),
      recentPeriods,
    }));
  }

  async exportReport(request: ApiRequest, query: z.infer<typeof exportQuerySchema>) {
    const organizationId = request.scope!.organizationId;
    const org = await this.store.db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } });
    const period = query.period ?? currentPeriod();
    const currency = await this.resolveTargetCurrency(organizationId, query.currency);
    const events = await this.listEvents(request, { period, currency });
    const roi = await this.monthlyRoi(request, { period, currency });

    const table = {
      title: 'FreightOS Value Ledger & Aylık ROI Raporu',
      organizationName: org.name,
      periodLabel: period,
      currency,
      coverageLabel: `${events.filter(e => e.confidence === 'VERIFIED').length}/${events.length} doğrulanmış kayıt`,
      methodology: 'ROI = (Doğrulanmış Tasarruf + Önlenen Maliyet - Platform Ücreti) / Platform Ücreti. Ücret sıfırsa ROI null döner.',
      disclaimer: 'ESTIMATED kayıtlar doğrulanmış ROI veya faaliyet kârına ASLA dahil edilmez.',
      sourceReferences: [`ROI Durumu: ${roi.roiStatus}`, `Doğrulanmış Net Fayda: ${roi.verifiedNetBenefit} ${currency}`, `Platform Ücreti: ${roi.platformFees} ${currency}`],
      columns: [
        { key: 'occurredOn', header: 'Tarih', width: 12 },
        { key: 'eventKind', header: 'Tür', width: 18 },
        { key: 'category', header: 'Kategori', width: 20 },
        { key: 'confidence', header: 'Güven', width: 12 },
        { key: 'baselineAmount', header: 'Baz Tutar', width: 14 },
        { key: 'actualOrSelectedAmount', header: 'Gerçekleşen', width: 14 },
        { key: 'impactAmount', header: 'Etki', width: 14 },
        { key: 'sourceKind', header: 'Kaynak', width: 18 },
      ],
      rows: events.map(e => ({
        occurredOn: e.occurredOn,
        eventKind: e.eventKind,
        category: e.category,
        confidence: e.confidence,
        baselineAmount: e.baselineAmount,
        actualOrSelectedAmount: e.actualOrSelectedAmount,
        impactAmount: e.impactAmount,
        sourceKind: e.sourceKind,
      })),
    };

    const bytes = query.format === 'pdf' ? await buildFinancePdfBuffer(table) : await buildFinanceExcelBuffer(table);
    return {
      bytes,
      mimeType: query.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: `freightos-value-ledger-${period}.${query.format}`,
    };
  }
}

@ApiTags('Finans · Değer Defteri (Value Ledger)')
@Controller('finance/value-ledger')
export class FinanceValueLedgerController {
  constructor(private readonly service: FinanceValueLedgerService) {}

  @Get('events')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: eventsQuerySchema, result: z.array(valueLedgerEventViewSchema) })
  events(@Req() req: ApiRequest, @Query(new SchemaPipe(eventsQuerySchema)) query: z.infer<typeof eventsQuerySchema>) {
    return this.service.listEvents(req, query);
  }

  @Get('candidates')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: z.array(valueLedgerCandidateSchema) })
  candidates(@Req() req: ApiRequest, @Query('period') period?: string) {
    const validPeriod = period && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(period) ? period : undefined;
    return this.service.discoverCandidates(req, validPeriod);
  }

  @Post('events')
  @OrganizationAccess('finance-correct')
  @Contract({ ...scoped, status: 201, body: createValueLedgerEventSchema, result: valueLedgerEventViewSchema })
  create(@Req() req: ApiRequest, @Body(new SchemaPipe(createValueLedgerEventSchema)) body: z.infer<typeof createValueLedgerEventSchema>) {
    return this.service.recordEvent(req, body);
  }

  @Post('events/:id/verify')
  @HttpCode(200)
  @OrganizationAccess('finance-correct')
  @Contract({ ...scoped, body: verifyValueLedgerEventSchema, result: valueLedgerEventViewSchema })
  verify(@Req() req: ApiRequest, @Id() id: string, @Body(new SchemaPipe(verifyValueLedgerEventSchema)) body: z.infer<typeof verifyValueLedgerEventSchema>) {
    return this.service.verifyEvent(req, id, body);
  }

  @Patch('events/:id/reversal')
  @HttpCode(200)
  @OrganizationAccess('finance-correct')
  @Contract({ ...scoped, body: reverseFinanceRecordSchema, result: valueLedgerEventViewSchema })
  reverse(@Req() req: ApiRequest, @Id() id: string, @Body(new SchemaPipe(reverseFinanceRecordSchema)) body: z.infer<typeof reverseFinanceRecordSchema>) {
    return this.service.reverseEvent(req, id, body.reason);
  }

  @Get('monthly-roi')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, query: roiQuerySchema, result: monthlyRoiResponseSchema })
  monthlyRoi(@Req() req: ApiRequest, @Query(new SchemaPipe(roiQuerySchema)) query: z.infer<typeof roiQuerySchema>) {
    return this.service.monthlyRoi(req, query);
  }

  @Get('export')
  @OrganizationAccess('finance-export')
  async export(@Req() req: ApiRequest, @Query(new SchemaPipe(exportQuerySchema)) query: z.infer<typeof exportQuerySchema>, @Res() res: Response) {
    const file = await this.service.exportReport(req, query);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(file.bytes);
  }
}
