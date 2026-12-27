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
import {
  resolveAuthoritativeInvoiceAmountForFreight,
  resolveNetPayableForShipmentCost,
  validateInvoiceCorrectionRelationship,
  validateInvoiceCounterpartyAndBooking,
  validateTrustedEvidenceDocument,
} from './finance-evidence-rules';
import { FinanceFxResolver } from './finance-fx';
import { computeMonthlyRoi, D_ZERO, listPeriodsBetween, type Dec } from './finance-intelligence-rules';
import { entrySignature } from './finance-ledger';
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
    baselineSource?: Record<string, unknown>,
  ): Promise<{ canonicalKey: string; boundInvoiceId?: string; boundDocumentId?: string }> {
    if (sourceKind === 'MANUAL_EVIDENCE') {
      const bs = baselineSource ?? {};
      const invId = typeof bs.evidenceInvoiceId === 'string' ? bs.evidenceInvoiceId : null;
      const docId = typeof bs.evidenceDocumentId === 'string' ? bs.evidenceDocumentId : null;
      if (!invId && !docId) {
        operationConflict('MANUAL_EVIDENCE_REF_REQUIRED', 'MANUAL_EVIDENCE için organizasyona ait aktif evidenceInvoiceId veya evidenceDocumentId zorunludur.');
      }
      if (invId) {
        // Bind sourceId directly to the underlying invoice and share canonical identity with INVOICE!
        if (sourceId !== invId) {
          operationConflict('MANUAL_EVIDENCE_SOURCE_MISMATCH', 'MANUAL_EVIDENCE sourceId değeri evidenceInvoiceId ile aynı olmalıdır (kanonik kimlik bağlama).');
        }
        const inv = await tx.documentInvoice.findFirst({
          where: { organizationId, id: invId, status: 'ACTIVE' },
          select: { id: true, direction: true },
        });
        if (!inv) {
          operationConflict('INVALID_EVIDENCE_INVOICE', 'Belirtilen kanıt faturası aktif değil veya bu organizasyona ait değil.');
        }
        if (docId) {
          const doc = await tx.document.findFirst({
            where: { organizationId, id: docId, status: 'ACTIVE' },
            select: { id: true },
          });
          if (!doc) operationConflict('INVALID_EVIDENCE_DOCUMENT', 'Belirtilen kanıt belgesi aktif değil veya bu organizasyona ait değil.');
        }
        return { canonicalKey: `INVOICE:${invId}`, boundInvoiceId: invId, boundDocumentId: docId ?? undefined };
      }
      // Document-only MANUAL_EVIDENCE draft (cannot be verified until backed by an active reconciled invoice)
      if (sourceId !== docId) {
        operationConflict('MANUAL_EVIDENCE_SOURCE_MISMATCH', 'MANUAL_EVIDENCE sourceId değeri evidenceDocumentId ile aynı olmalıdır (kanonik kimlik bağlama).');
      }
      const doc = await tx.document.findFirst({
        where: { organizationId, id: docId!, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!doc) operationConflict('INVALID_EVIDENCE_DOCUMENT', 'Belirtilen kanıt belgesi aktif değil veya bu organizasyona ait değil.');
      return { canonicalKey: `DOCUMENT:${docId}`, boundDocumentId: docId! };
    }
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
    return {
      canonicalKey: `${sourceKind}:${sourceId}`,
      ...(sourceKind === 'INVOICE' ? { boundInvoiceId: sourceId } : {}),
    };
  }

  private parseBillingEntryAmount(payload: Prisma.JsonValue): { amount: Dec; currency: Currency } {
    const p = (payload ?? {}) as Record<string, unknown>;
    const rawAmt = typeof p.amount === 'number' || typeof p.amount === 'string' ? String(p.amount).trim() : '';
    const rawCur = typeof p.currency === 'string' ? p.currency.trim().toUpperCase() : '';
    if (!rawAmt || !/^\d+(?:\.\d{1,4})?$/.test(rawAmt)) {
      operationConflict('BILLING_ENTRY_INVALID_AMOUNT', 'BillingEntry payload geçerli bir ödeme tutarı içermiyor.');
    }
    const amt = decimal(rawAmt);
    if (amt.lte(0)) {
      operationConflict('BILLING_ENTRY_INVALID_AMOUNT', 'BillingEntry ödeme tutarı sıfırdan büyük olmalıdır.');
    }
    const parsedCur = financeCurrency.safeParse(rawCur);
    if (!parsedCur.success) {
      operationConflict('BILLING_ENTRY_INVALID_CURRENCY', 'BillingEntry payload desteklenen bir para birimi içermiyor.');
    }
    return { amount: amt, currency: parsedCur.data };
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

      const ownership = await this.verifySourceOwnership(tx, organizationId, input.sourceKind, input.sourceId, input.baselineSource);

      // Only PLATFORM_FEE_COST backed by a verified BILLING_ENTRY may start as VERIFIED,
      // and its amount/currency are ALWAYS derived from the real BillingEntry payload (never caller-supplied).
      let derivedCurrency = input.currency;
      let derivedBaseline = input.baselineAmount !== undefined ? decimal(input.baselineAmount) : null;
      let derivedActual = input.actualOrSelectedAmount !== undefined ? decimal(input.actualOrSelectedAmount) : null;
      let impact = input.impactAmount !== undefined
        ? decimal(input.impactAmount)
        : derivedBaseline !== null && derivedActual !== null
          ? derivedBaseline.sub(derivedActual)
          : null;

      let allowInitialVerified = false;
      let authoritativeDate = new Date(`${input.occurredOn}T00:00:00Z`);
      let authoritativePeriod = input.period;

      if (input.sourceKind === 'BILLING_ENTRY') {
        if (input.eventKind !== 'PLATFORM_FEE_COST') {
          operationConflict('BILLING_ENTRY_FEE_ONLY', 'BILLING_ENTRY yalnızca PLATFORM_FEE_COST kaydı için kullanılabilir; pozitif tasarruf olarak yazılamaz.');
        }
        const be = await tx.billingEntry.findFirst({
          where: { organizationId, id: input.sourceId, kind: 'payment' },
          select: { id: true, payload: true, createdAt: true },
        });
        if (!be) {
          operationConflict('INVALID_VALUE_SOURCE', 'Belirtilen BILLING_ENTRY kaynağı bu organizasyonda bulunamadı.');
        }
        const real = this.parseBillingEntryAmount(be.payload);
        if (input.currency && input.currency !== real.currency) {
          operationConflict('BILLING_ENTRY_CURRENCY_MISMATCH', 'Platform ücreti para birimi BillingEntry kaydıyla eşleşmiyor.');
        }
        if (input.impactAmount !== undefined && decimal(input.impactAmount).sub(real.amount).abs().gt('0.01')) {
          operationConflict('BILLING_ENTRY_AMOUNT_MISMATCH', 'Platform ücreti tutarı BillingEntry kaydıyla eşleşmiyor.');
        }
        derivedCurrency = real.currency;
        derivedBaseline = null;
        derivedActual = real.amount;
        impact = real.amount;
        const beDay = be.createdAt.toISOString().slice(0, 10);
        authoritativeDate = new Date(`${beDay}T00:00:00Z`);
        authoritativePeriod = beDay.slice(0, 7);
        allowInitialVerified = true;
      } else if (input.sourceKind === 'WAIT_DISPUTE') {
        const d = await tx.waitDisputeCase.findFirst({
          where: { organizationId, id: input.sourceId },
          select: { updatedAt: true, linkedFinanceEntry: { select: { transactionOn: true } } },
        });
        if (d) {
          const day = (d.linkedFinanceEntry?.transactionOn ?? d.updatedAt).toISOString().slice(0, 10);
          authoritativeDate = new Date(`${day}T00:00:00Z`);
          authoritativePeriod = day.slice(0, 7);
        }
      } else if (input.sourceKind === 'INVOICE') {
        const inv = await tx.documentInvoice.findFirst({ where: { organizationId, id: input.sourceId }, select: { invoiceDate: true } });
        if (inv) {
          const day = inv.invoiceDate.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${day}T00:00:00Z`);
          authoritativePeriod = day.slice(0, 7);
        }
      } else if (input.sourceKind === 'BOOKING') {
        const bk = await tx.transportBooking.findFirst({
          where: { id: input.sourceId, OR: [{ carrierId: organizationId }, { listing: { organizationId } }] },
          select: { confirmedAt: true, selectedAt: true },
        });
        const sc = await tx.financeShipmentCost.findFirst({
          where: { organizationId, bookingId: input.sourceId },
          select: { invoice: { select: { invoiceDate: true } }, freight: { select: { pickupDate: true } } },
        });
        const srcDate = sc?.invoice?.invoiceDate ?? bk?.confirmedAt ?? sc?.freight?.pickupDate ?? bk?.selectedAt;
        if (srcDate) {
          const day = srcDate.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${day}T00:00:00Z`);
          authoritativePeriod = day.slice(0, 7);
        }
      } else if (input.sourceKind === 'PILOT_DECISION') {
        const pd = await tx.pilotDecisionRecord.findFirst({
          where: { organizationId, id: input.sourceId },
          select: { updatedAt: true, createdAt: true, linkedTripId: true },
        });
        if (pd) {
          const recon = pd.linkedTripId
            ? await tx.financeReconciliation.findFirst({
                where: { organizationId, tripId: pd.linkedTripId },
                orderBy: { createdAt: 'desc' },
                select: { createdAt: true },
              })
            : null;
          const day = (recon?.createdAt ?? pd.updatedAt ?? pd.createdAt).toISOString().slice(0, 10);
          authoritativeDate = new Date(`${day}T00:00:00Z`);
          authoritativePeriod = day.slice(0, 7);
        }
      } else if (input.sourceKind === 'MANUAL_EVIDENCE') {
        if (ownership.boundInvoiceId) {
          const inv = await tx.documentInvoice.findFirst({
            where: { organizationId, id: ownership.boundInvoiceId },
            select: { invoiceDate: true },
          });
          if (inv) {
            const day = inv.invoiceDate.toISOString().slice(0, 10);
            authoritativeDate = new Date(`${day}T00:00:00Z`);
            authoritativePeriod = day.slice(0, 7);
          }
        } else if (ownership.boundDocumentId) {
          const doc = await tx.document.findFirst({
            where: { organizationId, id: ownership.boundDocumentId },
            select: { createdAt: true },
          });
          if (doc) {
            const day = doc.createdAt.toISOString().slice(0, 10);
            authoritativeDate = new Date(`${day}T00:00:00Z`);
            authoritativePeriod = day.slice(0, 7);
          }
        }
      } else if (input.sourceKind === 'ROUTE_SNAPSHOT') {
        const rs = await tx.routeSnapshot.findFirst({ where: { organizationId, id: input.sourceId }, select: { createdAt: true } });
        if (rs) {
          const day = rs.createdAt.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${day}T00:00:00Z`);
          authoritativePeriod = day.slice(0, 7);
        }
      } else if (input.sourceKind === 'MATCHING_SNAPSHOT') {
        const ms = await tx.matchingSnapshot.findFirst({ where: { organizationId, id: input.sourceId }, select: { createdAt: true } });
        if (ms) {
          const day = ms.createdAt.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${day}T00:00:00Z`);
          authoritativePeriod = day.slice(0, 7);
        }
      }

      const effectiveKind = (input.eventKind === 'VERIFIED_SAVING' || input.eventKind === 'PLATFORM_FEE_COST') && !allowInitialVerified
        ? 'ESTIMATED_IMPACT'
        : input.eventKind;
      const effectiveConfidence = allowInitialVerified ? 'VERIFIED' : (input.confidence === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'ESTIMATED');

      if (effectiveKind === 'PLATFORM_FEE_COST' && impact === null) {
        operationConflict('IMPACT_AMOUNT_REQUIRED', 'Platform ücreti için tutar gereklidir.');
      }

      // Canonical server-side economic-event identity: caller-supplied dedupeKey is IGNORED!
      // Invoices share canonical key INVOICE:<invoiceId> across BOTH INVOICE and MANUAL_EVIDENCE aliases.
      const dedupeKey = ownership.canonicalKey;
      const duplicateConditions: Prisma.ValueLedgerEventWhereInput[] = [
        { dedupeKey },
        { sourceKind: input.sourceKind, sourceId: input.sourceId },
      ];
      if (ownership.boundInvoiceId) {
        duplicateConditions.push({ sourceKind: 'INVOICE', sourceId: ownership.boundInvoiceId });
        duplicateConditions.push({
          sourceKind: 'MANUAL_EVIDENCE',
          baselineSource: { path: ['evidenceInvoiceId'], equals: ownership.boundInvoiceId },
        });
      }
      const existingActive = await tx.valueLedgerEvent.findFirst({
        where: {
          organizationId,
          reversedAt: null,
          OR: duplicateConditions,
        },
        select: { id: true },
      });
      if (existingActive) {
        operationConflict('VALUE_EVENT_DUPLICATE', 'Bu ekonomik kaynak için aktif bir değer kaydı zaten mevcut (kanonik çift sayım engeli).');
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
          currency: derivedCurrency,
          baselineAmount: derivedBaseline !== null ? derivedBaseline.toFixed(4) : null,
          actualOrSelectedAmount: derivedActual !== null ? derivedActual.toFixed(4) : null,
          impactAmount: impact !== null ? impact.toFixed(4) : null,
          confidence: effectiveConfidence,
          methodologyVersion: input.methodologyVersion,
          baselineSource: input.baselineSource as Prisma.InputJsonValue,
          period: authoritativePeriod,
          occurredOn: authoritativeDate,
          note: input.note ?? null,
          requestKey: input.requestKey ?? null,
          createdById: request.scope!.userId,
          verifiedById: allowInitialVerified ? request.scope!.userId : null,
          verifiedAt: allowInitialVerified ? now : null,
        },
      }).catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          operationConflict('VALUE_EVENT_DUPLICATE', 'Bu ekonomik kaynak için aktif bir değer kaydı zaten mevcut (kanonik çift sayım engeli).');
        }
        throw err;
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

      // Strict mathematical traceability verification (never promote an estimate merely because a record exists!)
      const baseline = (current.baselineSource ?? {}) as Record<string, unknown>;
      const claimedImpact = decimal(current.impactAmount.toString());
      if (claimedImpact.lte(0)) {
        operationConflict('INVALID_IMPACT_AMOUNT', 'Doğrulanacak etki tutarı sıfırdan büyük olmalıdır.');
      }
      const tolerance = decimal('0.01');
      let verifiedImpact = claimedImpact;
      let verifiedBaseline = current.baselineAmount ? decimal(current.baselineAmount.toString()) : null;
      let verifiedActual = current.actualOrSelectedAmount ? decimal(current.actualOrSelectedAmount.toString()) : null;
      let authoritativeDate = current.occurredOn;
      let authoritativePeriod = current.period;

      switch (current.sourceKind) {
        case 'WAIT_DISPUTE': {
          const dispute = await tx.waitDisputeCase.findFirst({
            where: { organizationId, id: current.sourceId },
          });
          if (!dispute || dispute.status !== 'RESOLVED_AGREED' || !dispute.linkedFinanceEntryId) {
            operationConflict('VERIFICATION_EVIDENCE_MISSING', 'WAIT_DISPUTE doğrulaması için RESOLVED_AGREED ve bağlı FinanceEntry zorunludur.');
          }
          if (dispute.currency !== current.currency) {
            operationConflict('VERIFICATION_CURRENCY_MISMATCH', 'WAIT_DISPUTE para birimi değer kaydıyla eşleşmiyor.');
          }
          const entry = await tx.financeEntry.findFirst({
            where: { organizationId, id: dispute.linkedFinanceEntryId, reversedAt: null },
          });
          if (!entry || entry.tripId !== dispute.tripId || entry.kind !== 'REVENUE' || entry.currency !== current.currency) {
            operationConflict('VERIFICATION_EVIDENCE_MISMATCH', 'Bağlı FinanceEntry geçersiz, terslenmiş, farklı sefer/para birimi veya REVENUE türünde değil.');
          }
          if (claimedImpact.gt(dispute.claimedAmount.toString())) {
            operationConflict('VERIFICATION_AMOUNT_EXCEEDS_DISPUTE', 'Doğrulanmak istenen tutar uyuşmazlık talebini aşıyor.');
          }
          if (decimal(entry.amount.toString()).lt(claimedImpact)) {
            operationConflict('VERIFICATION_AMOUNT_EXCEEDS_LEDGER', 'Doğrulanmak istenen tutar bağlı defter kaydını aşıyor.');
          }
          const day = entry.transactionOn.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${day}T00:00:00Z`);
          authoritativePeriod = day.slice(0, 7);
          break;
        }
        case 'INVOICE': {
          const inv = await tx.documentInvoice.findFirst({
            where: { organizationId, id: current.sourceId },
            include: { shipmentCosts: { take: 2 }, allocations: { include: { trip: { select: { freightId: true } } } } },
          });
          if (!inv) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Fatura kanıtı bulunamadı.');
          if (inv.direction !== 'PAYABLE') {
            operationConflict('VERIFICATION_DIRECTION_MISMATCH', 'Tasarruf/önlenen maliyet doğrulaması yalnızca PAYABLE faturalar için geçerlidir.');
          }
          if (inv.currency !== current.currency) {
            operationConflict('VERIFICATION_CURRENCY_MISMATCH', 'Fatura para birimi değer kaydıyla eşleşmiyor.');
          }
          if (inv.shipmentCosts.length !== 1) {
            operationConflict('VERIFICATION_EVIDENCE_UNVERIFIABLE', 'Fatura tutarı doğrulanabilir tekil FinanceShipmentCost kaydından türetilmelidir (istemci rakamı kabul edilmez).');
          }
          const sc = inv.shipmentCosts[0];
          // Serialize against concurrent /correct mutations on the same FinanceShipmentCost!
          await tx.$queryRaw`SELECT "id" FROM "FinanceShipmentCost" WHERE "id" = ${sc.id}::uuid FOR UPDATE`;
          const freshSc = await tx.financeShipmentCost.findFirstOrThrow({ where: { organizationId, id: sc.id } });
          if (freshSc.currency !== current.currency || freshSc.taxBasis !== inv.taxBasis) {
            operationConflict('VERIFICATION_CURRENCY_MISMATCH', 'Bağlı gönderi maliyeti para birimi veya vergi bazı fatura/değer kaydıyla eşleşmiyor.');
          }
          sc.status = freshSc.status;
          sc.invoicedAmount = freshSc.invoicedAmount;
          sc.correctionDocumentId = freshSc.correctionDocumentId;
          sc.correctionInvoiceId = freshSc.correctionInvoiceId;
          sc.correctionType = freshSc.correctionType;
          validateInvoiceCounterpartyAndBooking(inv, {
            bookingId: sc.bookingId,
            carrierOrgId: sc.carrierOrgId,
            carrierName: sc.carrierName,
          });
          // Unresolved DISPUTED invoices and bare VOIDED invoices without replacement/correction DO NOT prove savings!
          if (sc.status === 'DISPUTED') {
            operationConflict('VERIFICATION_UNRESOLVED_DISPUTE', 'Çözülmemiş uyuşmazlık (DISPUTED) tek başına doğrulanmış tasarruf değildir; düzeltme/alacak dekontu veya mutabakat kanıtı zorunludur.');
          }
          const origInvAmt = resolveAuthoritativeInvoiceAmountForFreight(inv, sc.freightId);
          const correctionType = typeof baseline.correctionType === 'string' ? baseline.correctionType : sc.correctionType;
          const replacementInvId = typeof baseline.correctionInvoiceId === 'string' ? baseline.correctionInvoiceId : sc.correctionInvoiceId;
          const correctionDocId = sc.correctionDocumentId ?? (typeof baseline.correctionDocumentId === 'string' ? baseline.correctionDocumentId : null);

          if (inv.status === 'VOIDED') {
            if (!replacementInvId) {
              operationConflict('VERIFICATION_VOID_WITHOUT_REPLACEMENT', 'İptal (VOIDED) faturası, yerine kesilmiş daha düşük tutarlı aktif düzeltme/yenileme faturası (correctionInvoiceId) olmadan tasarruf olarak doğrulanamaz.');
            }
            const { correctionInvoice: repl, correctionAmount: replAmt } = await validateInvoiceCorrectionRelationship(
              tx,
              organizationId,
              inv,
              sc.freightId,
              replacementInvId,
              'REPLACEMENT_INVOICE',
            );
            const prevented = origInvAmt.sub(replAmt);
            if (prevented.lte(0)) {
              operationConflict('VERIFICATION_LOSS_NOT_SAVING', 'Yenileme faturası orijinal faturadan düşük değil; olumsuz fark tasarruf olarak doğrulanamaz.');
            }
            if (prevented.sub(claimedImpact).abs().gt(tolerance)) {
              operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Önlenen fazla tutar orijinal ve düzeltme faturası farkıyla eşleşmiyor.');
            }
            verifiedBaseline = origInvAmt;
            verifiedActual = replAmt;
            verifiedImpact = prevented;
            const day = repl.invoiceDate.toISOString().slice(0, 10);
            authoritativeDate = new Date(`${day}T00:00:00Z`);
            authoritativePeriod = day.slice(0, 7);
            break;
          }

          // ACTIVE invoice branch: require RECONCILED shipment cost AND persisted documentary correction evidence
          if (sc.status !== 'RECONCILED') {
            operationConflict('VERIFICATION_CORRECTION_REQUIRED', 'Fatura farkı tek başına tasarruf değildir; RECONCILED mutabakat ve düzeltme/alacak dekontu kanıtı zorunludur.');
          }
          if (sc.invoicedAmount === null) {
            operationConflict('VERIFICATION_EVIDENCE_UNVERIFIABLE', 'Fatura edilmiş tutar (invoicedAmount) eksik.');
          }
          if (correctionType === 'CREDIT_NOTE') {
            if (!replacementInvId) {
              operationConflict('VERIFICATION_CORRECTION_REQUIRED', 'CREDIT_NOTE doğrulaması için orijinal faturaya bağlı correctionInvoiceId zorunludur.');
            }
            if (sc.correctionInvoiceId && sc.correctionInvoiceId !== replacementInvId) {
              operationConflict('VERIFICATION_CORRECTION_INVALID', 'CREDIT_NOTE faturası gönderi maliyetinde kayıtlı düzeltme faturasıyla eşleşmiyor.');
            }
            const { correctionInvoice: cn, correctionAmount: cnAmt } = await validateInvoiceCorrectionRelationship(
              tx,
              organizationId,
              inv,
              sc.freightId,
              replacementInvId,
              'CREDIT_NOTE',
            );
            const expectedNet = origInvAmt.sub(cnAmt);
            if (expectedNet.lt(0) || expectedNet.sub(sc.invoicedAmount.toString()).abs().gt(tolerance)) {
              operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Gönderi maliyeti net fatura tutarı (orijinal - alacak dekontu) ile eşleşmiyor.');
            }
            if (cnAmt.lte(0) || cnAmt.gt(origInvAmt) || cnAmt.sub(claimedImpact).abs().gt(tolerance)) {
              operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Alacak dekontu tutarı doğrulanmak istenen etkiyle eşleşmiyor.');
            }
            verifiedBaseline = origInvAmt;
            verifiedActual = expectedNet;
            verifiedImpact = cnAmt;
            const day = cn.invoiceDate.toISOString().slice(0, 10);
            authoritativeDate = new Date(`${day}T00:00:00Z`);
            authoritativePeriod = day.slice(0, 7);
            break;
          }
          if (origInvAmt.sub(sc.invoicedAmount.toString()).abs().gt(tolerance)) {
            operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Gönderi maliyeti fatura tutarı kaynak DocumentInvoice/tahsis tutarıyla eşleşmiyor.');
          }
          if (!sc.correctionDocumentId || !correctionDocId || sc.correctionDocumentId !== correctionDocId) {
            operationConflict('VERIFICATION_CORRECTION_REQUIRED', 'Aktif faturada önlenen/düzeltilen maliyet doğrulaması için mutabakatta kayıtlı correctionInvoiceId (CREDIT_NOTE) veya correctionDocumentId zorunludur.');
          }
          const agreedDec = decimal(sc.agreedAmount.toString());
          const invTotalDec = origInvAmt.add(sc.additionalChargesAmount ?? 0);
          const prevented = invTotalDec.sub(agreedDec);
          if (prevented.lte(0)) {
            operationConflict('VERIFICATION_LOSS_NOT_SAVING', 'Fatura üzerinde önlenen/düzeltilen pozitif fark bulunmuyor.');
          }
          await validateTrustedEvidenceDocument(tx, organizationId, sc.correctionDocumentId, {
            amount: prevented,
            currency: inv.currency,
            taxBasis: inv.taxBasis,
            allowedEntityIds: [sc.freightId, inv.id, ...(sc.bookingId ? [sc.bookingId] : [])],
            label: 'Düzeltme',
          });
          if (prevented.sub(claimedImpact).abs().gt(tolerance)) {
            operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Fatura önlenen maliyet tutarı güvenilir defter farkıyla eşleşmiyor.');
          }
          verifiedBaseline = invTotalDec;
          verifiedActual = agreedDec;
          verifiedImpact = prevented;
          const invDay = inv.invoiceDate.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${invDay}T00:00:00Z`);
          authoritativePeriod = invDay.slice(0, 7);
          break;
        }
        case 'BOOKING': {
          const booking = await tx.transportBooking.findFirst({
            where: { id: current.sourceId, status: 'CONFIRMED', OR: [{ carrierId: organizationId }, { listing: { organizationId } }] },
          });
          if (!booking) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Onaylı rezervasyon (CONFIRMED) kanıtı bulunamadı.');
          const sc = await tx.financeShipmentCost.findFirst({
            where: { organizationId, bookingId: booking.id },
            include: {
              invoice: {
                include: { allocations: { include: { trip: { select: { freightId: true } } } } },
              },
              correctionInvoice: {
                include: { allocations: { include: { trip: { select: { freightId: true } } } } },
              },
            },
          });
          if (!sc || !sc.contractedBenchmarkAmount) {
            operationConflict('VERIFICATION_EVIDENCE_UNVERIFIABLE', 'Rezervasyon doğrulaması için contractedBenchmarkAmount içeren FinanceShipmentCost kaydı zorunludur.');
          }
          // Require persisted, verified, amount-matched, transaction-linked baseline document!
          if (!sc.baselineDocumentId) {
            operationConflict('BENCHMARK_EVIDENCE_REQUIRED', 'Sözleşme referansı (contractedBenchmarkAmount) için kayıtlı ve VERIFIED belge kanıtı (baselineDocumentId) zorunludur.');
          }
          const bench = decimal(sc.contractedBenchmarkAmount.toString());
          await validateTrustedEvidenceDocument(tx, organizationId, sc.baselineDocumentId, {
            amount: bench,
            currency: sc.currency,
            taxBasis: sc.taxBasis,
            allowedEntityIds: [sc.freightId, booking.id],
            label: 'Sözleşme referansı',
          });
          // Require authoritative PAYABLE invoice (ACTIVE, or VOIDED with valid linked REPLACEMENT_INVOICE) + RECONCILED status!
          if (!sc.invoice) {
            operationConflict('BOOKING_UNINVOICED_NOT_REALIZED', 'Aktif PAYABLE faturası bulunmayan rezervasyon gerçekleşmiş tasarruf olarak doğrulanamaz.');
          }
          const netRes = resolveNetPayableForShipmentCost(
            sc.invoice,
            sc.correctionInvoice ?? null,
            sc.correctionType ?? null,
            sc.freightId,
            { strict: true },
          );
          if (netRes.amount === null || !netRes.effectiveInvoice || !netRes.effectiveDate) {
            operationConflict('BOOKING_UNINVOICED_NOT_REALIZED', 'Geçerli ve aktif (veya yenileme faturalı) PAYABLE faturası bulunmayan rezervasyon doğrulanamaz.');
          }
          validateInvoiceCounterpartyAndBooking(sc.invoice, {
            bookingId: booking.id,
            carrierOrgId: sc.carrierOrgId ?? booking.carrierId,
            carrierName: sc.carrierName,
          });
          if (sc.status !== 'RECONCILED' || sc.invoicedAmount === null) {
            operationConflict('BOOKING_UNINVOICED_NOT_REALIZED', 'Mutabakatı kapanmamış (RECONCILED olmayan) rezervasyon fiyatı gerçekleşmiş tasarruf olarak doğrulanamaz.');
          }
          if (sc.currency !== current.currency || netRes.effectiveInvoice.currency !== current.currency || netRes.effectiveInvoice.taxBasis !== sc.taxBasis) {
            operationConflict('VERIFICATION_CURRENCY_MISMATCH', 'Rezervasyon maliyeti, fatura ve değer kaydı para birimi/vergi bazı eşleşmiyor.');
          }
          const invDerived = netRes.amount;
          if (invDerived.sub(sc.invoicedAmount.toString()).abs().gt(tolerance)) {
            operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Gönderi maliyeti invoicedAmount değeri bağlı net ödenecek fatura tutarıyla (alacak dekontu/yenileme dahil) eşleşmiyor.');
          }
          const actual = invDerived.add(sc.additionalChargesAmount ?? 0);
          const recomputed = bench.sub(actual);
          if (recomputed.lte(0)) {
            operationConflict('VERIFICATION_LOSS_NOT_SAVING', 'Gerçek maliyet sözleşme referansını aşıyor; zarar tasarruf olarak doğrulanamaz.');
          }
          if (recomputed.sub(claimedImpact).abs().gt(tolerance)) {
            operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Rezervasyon tasarruf tutarı sözleşme referansı ve gerçek net fatura farkıyla eşleşmiyor.');
          }
          verifiedBaseline = bench;
          verifiedActual = actual;
          verifiedImpact = recomputed;
          const bDay = netRes.effectiveDate.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${bDay}T00:00:00Z`);
          authoritativePeriod = bDay.slice(0, 7);
          break;
        }
        case 'BILLING_ENTRY': {
          const be = await tx.billingEntry.findFirst({ where: { organizationId, id: current.sourceId, kind: 'payment' } });
          if (!be) operationConflict('VERIFICATION_EVIDENCE_MISSING', 'Geçerli BillingEntry ödeme kaydı bulunamadı.');
          if (current.eventKind !== 'PLATFORM_FEE_COST') {
            operationConflict('BILLING_ENTRY_FEE_ONLY', 'BILLING_ENTRY yalnızca PLATFORM_FEE_COST olarak doğrulanabilir.');
          }
          const real = this.parseBillingEntryAmount(be.payload);
          if (current.currency !== real.currency) {
            operationConflict('BILLING_ENTRY_CURRENCY_MISMATCH', 'Platform ücreti para birimi BillingEntry ile eşleşmiyor.');
          }
          if (claimedImpact.sub(real.amount).abs().gt(tolerance)) {
            operationConflict('BILLING_ENTRY_AMOUNT_MISMATCH', 'Platform ücreti tutarı BillingEntry ile eşleşmiyor.');
          }
          verifiedBaseline = null;
          verifiedActual = real.amount;
          verifiedImpact = real.amount;
          const beDay = be.createdAt.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${beDay}T00:00:00Z`);
          authoritativePeriod = beDay.slice(0, 7);
          break;
        }
        case 'MANUAL_EVIDENCE': {
          // Manual document verification alone does NOT prove a financial amount.
          // Require:
          // 1) ACTIVE PAYABLE linked DocumentInvoice bound to sourceId
          // 2) RECONCILED FinanceShipmentCost with exact booking/carrier/allocation integrity
          // 3) Persisted, VERIFIED, amount-matched, transaction-linked baselineDocumentId (NO fallback to agreedAmount!)
          const invId = typeof baseline.evidenceInvoiceId === 'string' ? baseline.evidenceInvoiceId : null;
          if (!invId) {
            operationConflict('MANUAL_EVIDENCE_NOT_QUANTIFIED', 'Tek başına belge doğrulaması finansal tutarı kanıtlamaz; aktif evidenceInvoiceId ve mutabakatlı gönderi maliyeti gereklidir.');
          }
          if (current.sourceId !== invId) {
            operationConflict('MANUAL_EVIDENCE_SOURCE_MISMATCH', 'MANUAL_EVIDENCE sourceId değeri evidenceInvoiceId ile eşleşmelidir.');
          }
          const inv = await tx.documentInvoice.findFirst({
            where: { organizationId, id: invId, status: 'ACTIVE', direction: 'PAYABLE' },
            include: {
              shipmentCosts: {
                take: 2,
                include: {
                  correctionInvoice: {
                    include: { allocations: { include: { trip: { select: { freightId: true } } } } },
                  },
                },
              },
              allocations: { include: { trip: { select: { freightId: true } } } },
            },
          });
          if (!inv || inv.currency !== current.currency) {
            operationConflict('INVALID_EVIDENCE_INVOICE', 'Belirtilen kanıt faturası aktif PAYABLE değil veya para birimi eşleşmiyor.');
          }
          if (inv.shipmentCosts.length !== 1 || inv.shipmentCosts[0].invoicedAmount === null) {
            operationConflict('MANUAL_EVIDENCE_NOT_QUANTIFIED', 'Kanıt faturası güvenilir tekil mutabakatlı gönderi maliyetine bağlı olmalıdır.');
          }
          const sc = inv.shipmentCosts[0];
          await tx.$queryRaw`SELECT "id" FROM "FinanceShipmentCost" WHERE "id" = ${sc.id}::uuid FOR UPDATE`;
          const freshSc = await tx.financeShipmentCost.findFirstOrThrow({ where: { organizationId, id: sc.id } });
          sc.status = freshSc.status;
          sc.invoicedAmount = freshSc.invoicedAmount;
          sc.baselineDocumentId = freshSc.baselineDocumentId;
          sc.contractedBenchmarkAmount = freshSc.contractedBenchmarkAmount;
          if (sc.status !== 'RECONCILED') {
            operationConflict('MANUAL_EVIDENCE_NOT_RECONCILED', 'MANUAL_EVIDENCE doğrulaması için bağlı FinanceShipmentCost kaydı RECONCILED durumunda olmalıdır.');
          }
          if (sc.currency !== inv.currency || sc.taxBasis !== inv.taxBasis) {
            operationConflict('VERIFICATION_CURRENCY_MISMATCH', 'Gönderi maliyeti ve kanıt faturası para birimi/vergi bazı eşleşmiyor.');
          }
          validateInvoiceCounterpartyAndBooking(inv, {
            bookingId: sc.bookingId,
            carrierOrgId: sc.carrierOrgId,
            carrierName: sc.carrierName,
          });
          // Strict trusted baseline requirement: NEVER fall back to caller-entered agreedAmount!
          const evDocId = typeof baseline.evidenceDocumentId === 'string' ? baseline.evidenceDocumentId : null;
          if (!sc.contractedBenchmarkAmount || !sc.baselineDocumentId || (evDocId && evDocId !== sc.baselineDocumentId)) {
            operationConflict('BENCHMARK_EVIDENCE_REQUIRED', 'MANUAL_EVIDENCE doğrulaması için kayıtlı, VERIFIED ve tutar doğrulamalı baselineDocumentId zorunludur (agreedAmount baz alınmaz).');
          }
          const trustedBase = decimal(sc.contractedBenchmarkAmount.toString());
          await validateTrustedEvidenceDocument(tx, organizationId, sc.baselineDocumentId, {
            amount: trustedBase,
            currency: inv.currency,
            taxBasis: inv.taxBasis,
            allowedEntityIds: [sc.freightId, ...(sc.bookingId ? [sc.bookingId] : [])],
            label: 'Sözleşme referansı',
          });
          const netRes = resolveNetPayableForShipmentCost(
            inv,
            sc.correctionInvoice ?? null,
            sc.correctionType ?? null,
            sc.freightId,
            { strict: true },
          );
          if (netRes.amount === null || !netRes.effectiveDate) {
            operationConflict('MANUAL_EVIDENCE_NOT_QUANTIFIED', 'Kanıt faturası için geçerli net ödenecek tutar hesaplanamadı.');
          }
          const invDerived = netRes.amount;
          if (invDerived.sub(sc.invoicedAmount!.toString()).abs().gt(tolerance)) {
            operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Gönderi maliyeti invoicedAmount değeri net kanıt faturasıyla eşleşmiyor.');
          }
          const trustedActual = invDerived.add(sc.additionalChargesAmount ?? 0);
          // STRICT SIGNED DIFFERENCE — NEVER use .abs() (losses/overruns MUST NOT become savings!)
          const recomputed = trustedBase.sub(trustedActual);
          if (recomputed.lte(0)) {
            operationConflict('VERIFICATION_LOSS_NOT_SAVING', 'Gerçek maliyet baz tutarı aşıyor veya eşit; olumsuz fark tasarruf olarak doğrulanamaz.');
          }
          if (recomputed.sub(claimedImpact).abs().gt(tolerance)) {
            operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'MANUAL_EVIDENCE tutarı güvenilir fatura-sözleşme farkıyla eşleşmiyor.');
          }
          verifiedBaseline = trustedBase;
          verifiedActual = trustedActual;
          verifiedImpact = recomputed;
          const mDay = netRes.effectiveDate.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${mDay}T00:00:00Z`);
          authoritativePeriod = mDay.slice(0, 7);
          break;
        }
        case 'ROUTE_SNAPSHOT':
        case 'MATCHING_SNAPSHOT': {
          operationConflict('COUNTERFACTUAL_ESTIMATE_ONLY', 'Rota tahmini ve eşleştirme önerileri tek başına ESTIMATED olarak kalır; en pahalı alternatif gerçek davranış varsayılmaz.');
          break;
        }
        case 'PILOT_DECISION': {
          const pd = await tx.pilotDecisionRecord.findFirst({ where: { organizationId, id: current.sourceId } });
          if (!pd || !pd.outcome || !pd.linkedTripId) {
            operationConflict('PILOT_OUTCOME_EVIDENCE_MISSING', 'PILOT_DECISION doğrulaması için sonuç (outcome) ve mutabık kalınmış gerçek linkedTripId zorunludur; requestPayload tek başına yeterli değildir.');
          }
          const recon = await tx.financeReconciliation.findFirst({
            where: { organizationId, tripId: pd.linkedTripId },
            orderBy: { createdAt: 'desc' },
          });
          if (!recon) {
            operationConflict('PILOT_OUTCOME_EVIDENCE_MISSING', 'Bağlı sefer için kesinleşmiş FinanceReconciliation kaydı bulunamadı.');
          }
          const allTripEntries = await tx.financeEntry.findMany({
            where: { organizationId, tripId: pd.linkedTripId },
            select: { id: true, kind: true, currency: true, amount: true, reversedAt: true },
          });
          const reconDetails = (recon.details ?? {}) as { signature?: string };
          if (!reconDetails.signature || reconDetails.signature !== entrySignature(allTripEntries)) {
            operationConflict('STALE_RECONCILIATION', 'Bağlı sefer mutabakatı güncel değil (bayat imza); yeniden mutabakat yapılmadan pilot karar doğrulanamaz.');
          }
          const tripEntries = allTripEntries.filter(e => !e.reversedAt && e.kind === 'COST');
          const est = await tx.financialEstimate.findUnique({ where: { id: recon.estimateId } });
          if (!est || est.totalCost === null || est.currency !== current.currency) {
            operationConflict('VERIFICATION_EVIDENCE_UNVERIFIABLE', 'Bağlı mutabakat tahmini eksik veya para birimi eşleşmiyor.');
          }
          const actualCost = tripEntries.reduce((s, e) => s.add(e.amount.toString()), D_ZERO);
          if (tripEntries.some(e => e.currency !== current.currency) || actualCost.lte(0)) {
            operationConflict('VERIFICATION_CURRENCY_MISMATCH', 'Bağlı sefer giderleri eksik veya farklı para biriminde.');
          }
          const recomputed = decimal(est.totalCost.toString()).sub(actualCost);
          if (recomputed.lte(0)) {
            operationConflict('VERIFICATION_LOSS_NOT_SAVING', 'Gerçekleşen sefer maliyeti tahmini/baz maliyeti aşıyor; olumsuz fark tasarruf olarak doğrulanamaz.');
          }
          if (recomputed.sub(claimedImpact).abs().gt(tolerance)) {
            operationConflict('VERIFICATION_AMOUNT_MISMATCH', 'Pilot karar tasarruf tutarı gerçekleşmiş sefer maliyetiyle eşleşmiyor.');
          }
          verifiedBaseline = decimal(est.totalCost.toString());
          verifiedActual = actualCost;
          verifiedImpact = recomputed;
          const pDay = recon.createdAt.toISOString().slice(0, 10);
          authoritativeDate = new Date(`${pDay}T00:00:00Z`);
          authoritativePeriod = pDay.slice(0, 7);
          break;
        }
      }

      // Prevent overlapping VERIFIED benefits across BOOKING, INVOICE and MANUAL_EVIDENCE for the same economic transaction!
      if (current.sourceKind === 'BOOKING' || current.sourceKind === 'INVOICE' || current.sourceKind === 'MANUAL_EVIDENCE') {
        const scMatches = await tx.financeShipmentCost.findMany({
          where: {
            organizationId,
            OR: [
              ...(current.sourceKind === 'BOOKING' ? [{ bookingId: current.sourceId }] : []),
              ...(current.sourceKind === 'INVOICE' || current.sourceKind === 'MANUAL_EVIDENCE'
                ? [{ invoiceId: current.sourceId }, { correctionInvoiceId: current.sourceId }]
                : []),
            ],
          },
          select: { id: true, bookingId: true, invoiceId: true, correctionInvoiceId: true },
        });
        if (scMatches.length > 0) {
          const overlapConds: Prisma.ValueLedgerEventWhereInput[] = [];
          for (const sc of scMatches) {
            if (sc.bookingId) overlapConds.push({ sourceKind: 'BOOKING', sourceId: sc.bookingId });
            if (sc.invoiceId) {
              overlapConds.push({ sourceKind: 'INVOICE', sourceId: sc.invoiceId });
              overlapConds.push({ sourceKind: 'MANUAL_EVIDENCE', sourceId: sc.invoiceId });
              overlapConds.push({ baselineSource: { path: ['evidenceInvoiceId'], equals: sc.invoiceId } });
            }
            if (sc.correctionInvoiceId) {
              overlapConds.push({ sourceKind: 'INVOICE', sourceId: sc.correctionInvoiceId });
              overlapConds.push({ baselineSource: { path: ['correctionInvoiceId'], equals: sc.correctionInvoiceId } });
            }
          }
          if (overlapConds.length > 0) {
            const overlapping = await tx.valueLedgerEvent.findFirst({
              where: {
                organizationId,
                id: { not: current.id },
                reversedAt: null,
                confidence: 'VERIFIED',
                OR: overlapConds,
              },
              select: { id: true, sourceKind: true, sourceId: true },
            });
            if (overlapping) {
              operationConflict(
                'OVERLAPPING_VALUE_EVENT',
                'Bu gönderi/fatura işlemi için zaten doğrulanmış bir Value Ledger kaydı bulunuyor (çift sayım engeli).',
              );
            }
          }
        }
      }

      const nextKind = current.eventKind === 'ESTIMATED_IMPACT' ? 'VERIFIED_SAVING' : current.eventKind;
      const updated = await tx.valueLedgerEvent.update({
        where: { id: current.id },
        data: {
          eventKind: nextKind,
          confidence: 'VERIFIED',
          baselineAmount: verifiedBaseline !== null ? verifiedBaseline.toFixed(4) : null,
          actualOrSelectedAmount: verifiedActual !== null ? verifiedActual.toFixed(4) : null,
          impactAmount: verifiedImpact.toFixed(4),
          occurredOn: authoritativeDate,
          period: authoritativePeriod,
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
        where: { organizationId, reversedAt: null },
        select: { dedupeKey: true, sourceKind: true, sourceId: true, baselineSource: true },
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
        include: {
          freight: { select: { pickupDate: true } },
          invoice: { select: { status: true, direction: true, invoiceDate: true } },
        },
      }),
      this.store.db.billingEntry.findMany({
        where: { organizationId, kind: 'payment' },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const recorded = new Set<string>();
    for (const k of existingKeys) {
      recorded.add(k.dedupeKey);
      recorded.add(`${k.sourceKind}:${k.sourceId}`);
      if (k.sourceKind === 'MANUAL_EVIDENCE') {
        const bs = (k.baselineSource ?? {}) as Record<string, unknown>;
        if (typeof bs.evidenceInvoiceId === 'string') recorded.add(`INVOICE:${bs.evidenceInvoiceId}`);
      }
    }
    const candidates: z.infer<typeof valueLedgerCandidateSchema>[] = [];

    // 1. Route/Toll optimization counterfactuals (only comparable alternatives; canonical key matches recordEvent!)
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
      const dedupeKey = `ROUTE_SNAPSHOT:${rs.id}`;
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

    // 2. Resolved Wait Dispute recoveries (always ESTIMATED until verified via verifyEvent!)
    for (const d of disputes) {
      const amt = decimal(d.claimedAmount.toString());
      if (amt.lte(0)) continue;
      const dedupeKey = `WAIT_DISPUTE:${d.id}`;
      const day = d.updatedAt.toISOString().slice(0, 10);
      candidates.push(valueLedgerCandidateSchema.parse({
        dedupeKey,
        eventKind: 'ESTIMATED_IMPACT',
        category: 'WAIT_RECOVERY',
        sourceKind: 'WAIT_DISPUTE',
        sourceId: d.id,
        currency: d.currency,
        baselineAmount: money(amt),
        actualOrSelectedAmount: '0.00',
        impactAmount: money(amt),
        confidence: 'ESTIMATED',
        period: day.slice(0, 7),
        occurredOn: day,
        summary: `Uzlaşılan bekleme ücreti tahsilatı (${d.billableWaitMinutes} dk)`,
        baselineSource: { disputeId: d.id, linkedFinanceEntryId: d.linkedFinanceEntryId, billableWaitMinutes: d.billableWaitMinutes },
        alreadyRecorded: recorded.has(dedupeKey),
      }));
    }

    // 3. Shipper benchmark savings (NEVER use freightId as a BOOKING sourceId; canonical key matches recordEvent!)
    for (const s of shipments) {
      if (!s.contractedBenchmarkAmount || !s.bookingId) continue;
      const bench = decimal(s.contractedBenchmarkAmount.toString());
      const actual = decimal((s.invoicedAmount ?? s.agreedAmount).toString()).add(s.additionalChargesAmount ?? 0);
      const saving = bench.sub(actual);
      if (saving.lte(0)) continue;
      const dedupeKey = `BOOKING:${s.bookingId}`;
      const day = (s.invoice?.invoiceDate ?? s.freight.pickupDate).toISOString().slice(0, 10);
      candidates.push(valueLedgerCandidateSchema.parse({
        dedupeKey,
        eventKind: 'ESTIMATED_IMPACT',
        category: 'BID_NEGOTIATION',
        sourceKind: 'BOOKING',
        sourceId: s.bookingId,
        currency: s.currency,
        baselineAmount: money(bench),
        actualOrSelectedAmount: money(actual),
        impactAmount: money(saving),
        confidence: 'ESTIMATED',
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
      const rawCur = typeof p.currency === 'string' ? p.currency.trim().toUpperCase() : '';
      if (!['EUR', 'TRY', 'USD', 'GBP'].includes(rawCur)) continue; // NEVER substitute default currency!
      const cur = rawCur as Currency;
      const day = be.createdAt.toISOString().slice(0, 10);
      const dedupeKey = `BILLING_ENTRY:${be.id}`;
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

    const [events, allFeeEvents, billingPayments, fx] = await Promise.all([
      this.store.db.valueLedgerEvent.findMany({
        where: { organizationId, period: { in: recentPeriods } },
        orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }],
      }),
      this.store.db.valueLedgerEvent.findMany({
        where: {
          organizationId,
          reversedAt: null,
          eventKind: 'PLATFORM_FEE_COST',
          confidence: 'VERIFIED',
          sourceKind: 'BILLING_ENTRY',
        },
        select: { sourceId: true, period: true },
      }),
      this.store.db.billingEntry.findMany({
        where: { organizationId, kind: 'payment' },
        select: { id: true, payload: true, createdAt: true },
      }),
      FinanceFxResolver.load(this.store.db, startDate, endDate),
    ]);

    const unconvertedCurrencies = new Set<string>();
    const missingFxByPeriod = new Map<string, Set<string>>();
    const markMissingFx = (p: string, cur: string) => {
      unconvertedCurrencies.add(cur);
      const s = missingFxByPeriod.get(p) ?? new Set<string>();
      s.add(cur);
      missingFxByPeriod.set(p, s);
    };
    const extraWarnings: string[] = [];
    const seenCanonicalSources = new Set<string>();
    const seenShipmentCosts = new Set<string>();

    // Live-revalidate supporting evidence for all active VERIFIED events before aggregating ROI totals!
    const verifiedActive = events.filter(e => !e.reversedAt && e.confidence === 'VERIFIED');
    const [refInvoices, refShipmentCosts, refDisputes, refPilots] = verifiedActive.length > 0
      ? await Promise.all([
          this.store.db.documentInvoice.findMany({
            where: { organizationId },
            select: { id: true, status: true, direction: true, isCreditNote: true, originalInvoiceId: true },
          }),
          this.store.db.financeShipmentCost.findMany({
            where: { organizationId },
            include: {
              baselineDocument: { select: { id: true, status: true, verificationStatus: true, verifiedAmount: true, verifiedCurrency: true, verifiedTaxBasis: true } },
              correctionDocument: { select: { id: true, status: true, verificationStatus: true, verifiedAmount: true, verifiedCurrency: true, verifiedTaxBasis: true } },
            },
          }),
          this.store.db.waitDisputeCase.findMany({
            where: { organizationId, id: { in: verifiedActive.filter(e => e.sourceKind === 'WAIT_DISPUTE').map(e => e.sourceId) } },
            select: { id: true, status: true, linkedFinanceEntry: { select: { id: true, reversedAt: true, kind: true } } },
          }),
          this.store.db.pilotDecisionRecord.findMany({
            where: { organizationId, id: { in: verifiedActive.filter(e => e.sourceKind === 'PILOT_DECISION').map(e => e.sourceId) } },
            select: { id: true, outcome: true, linkedTripId: true },
          }),
        ])
      : [[], [], [], []];

    const invById = new Map(refInvoices.map(i => [i.id, i]));
    const scByBookingId = new Map<string, (typeof refShipmentCosts)[number]>();
    const scByInvoiceId = new Map<string, (typeof refShipmentCosts)[number]>();
    for (const sc of refShipmentCosts) {
      if (sc.bookingId) scByBookingId.set(sc.bookingId, sc);
      if (sc.invoiceId) scByInvoiceId.set(sc.invoiceId, sc);
      if (sc.correctionInvoiceId) scByInvoiceId.set(sc.correctionInvoiceId, sc);
    }
    const disputeById = new Map(refDisputes.map(d => [d.id, d]));
    const pilotById = new Map(refPilots.map(p => [p.id, p]));
    const billingById = new Map(billingPayments.map(bp => [bp.id, bp]));

    const pilotTripIds = [...new Set(refPilots.map(p => p.linkedTripId).filter((x): x is string => Boolean(x)))];
    const [pilotRecons, pilotEntries] = pilotTripIds.length > 0
      ? await Promise.all([
          this.store.db.financeReconciliation.findMany({
            where: { organizationId, tripId: { in: pilotTripIds } },
            orderBy: [{ createdAt: 'desc' }],
            select: { tripId: true, details: true },
          }),
          this.store.db.financeEntry.findMany({
            where: { organizationId, tripId: { in: pilotTripIds } },
            select: { tripId: true, id: true, kind: true, currency: true, amount: true, reversedAt: true },
          }),
        ])
      : [[], []];

    const latestReconByTrip = new Map<string, (typeof pilotRecons)[number]>();
    for (const r of pilotRecons) {
      if (!latestReconByTrip.has(r.tripId)) latestReconByTrip.set(r.tripId, r);
    }
    const entriesByTrip = new Map<string, (typeof pilotEntries)[number][]>();
    for (const en of pilotEntries) {
      const list = entriesByTrip.get(en.tripId) ?? [];
      list.push(en);
      entriesByTrip.set(en.tripId, list);
    }

    const isDocStillValid = (d: { status: string; verificationStatus: string; verifiedAmount: Prisma.Decimal | null; verifiedCurrency: string | null; verifiedTaxBasis: string | null } | null) =>
      Boolean(d && d.status === 'ACTIVE' && d.verificationStatus === 'VERIFIED' && d.verifiedAmount !== null && d.verifiedCurrency && d.verifiedTaxBasis);

    const isVerifiedEventEvidenceValid = (e: (typeof events)[number]): boolean => {
      const bs = (e.baselineSource ?? {}) as Record<string, unknown>;
      switch (e.sourceKind) {
        case 'BILLING_ENTRY': {
          const bp = billingById.get(e.sourceId);
          return Boolean(bp && e.eventKind === 'PLATFORM_FEE_COST');
        }
        case 'WAIT_DISPUTE': {
          const d = disputeById.get(e.sourceId);
          return Boolean(d && d.linkedFinanceEntry && d.linkedFinanceEntry.reversedAt === null && d.linkedFinanceEntry.kind === 'REVENUE');
        }
        case 'INVOICE': {
          const inv = invById.get(e.sourceId);
          const sc = scByInvoiceId.get(e.sourceId);
          if (!inv || !sc || sc.status !== 'RECONCILED') return false;
          if (inv.status === 'VOIDED') {
            const replId = typeof bs.correctionInvoiceId === 'string' ? bs.correctionInvoiceId : sc.correctionInvoiceId;
            const repl = replId ? invById.get(replId) : null;
            return Boolean(repl && repl.status === 'ACTIVE' && repl.originalInvoiceId === inv.id && !repl.isCreditNote);
          }
          if (inv.status !== 'ACTIVE') return false;
          if (sc.correctionType === 'CREDIT_NOTE' && sc.correctionInvoiceId) {
            const cn = invById.get(sc.correctionInvoiceId);
            return Boolean(cn && cn.status === 'ACTIVE' && cn.isCreditNote && cn.originalInvoiceId === inv.id);
          }
          if (sc.correctionDocumentId) {
            return isDocStillValid(sc.correctionDocument);
          }
          return false;
        }
        case 'BOOKING': {
          const sc = scByBookingId.get(e.sourceId);
          if (!sc || sc.status !== 'RECONCILED' || !sc.invoiceId) return false;
          if (!isDocStillValid(sc.baselineDocument)) return false;
          const inv = invById.get(sc.invoiceId);
          if (!inv) return false;
          if (inv.status === 'VOIDED') {
            const repl = sc.correctionInvoiceId ? invById.get(sc.correctionInvoiceId) : null;
            return Boolean(repl && repl.status === 'ACTIVE' && repl.originalInvoiceId === inv.id && !repl.isCreditNote);
          }
          if (inv.status !== 'ACTIVE') return false;
          if (sc.correctionType === 'CREDIT_NOTE' && sc.correctionInvoiceId) {
            const cn = invById.get(sc.correctionInvoiceId);
            return Boolean(cn && cn.status === 'ACTIVE' && cn.isCreditNote && cn.originalInvoiceId === inv.id);
          }
          return true;
        }
        case 'MANUAL_EVIDENCE': {
          const invId = typeof bs.evidenceInvoiceId === 'string' ? bs.evidenceInvoiceId : e.sourceId;
          const inv = invById.get(invId);
          const sc = scByInvoiceId.get(invId);
          if (!inv || inv.status !== 'ACTIVE' || !sc || sc.status !== 'RECONCILED') return false;
          return isDocStillValid(sc.baselineDocument);
        }
        case 'PILOT_DECISION': {
          const pd = pilotById.get(e.sourceId);
          if (!pd || !pd.outcome || !pd.linkedTripId) return false;
          const recon = latestReconByTrip.get(pd.linkedTripId);
          const sig = ((recon?.details ?? {}) as { signature?: string }).signature;
          if (!sig) return false;
          return sig === entrySignature(entriesByTrip.get(pd.linkedTripId) ?? []);
        }
        default:
          return false;
      }
    };

    const convertedEvents = [];
    for (const e of events) {
      if (!e.reversedAt) {
        const bs = (e.baselineSource ?? {}) as Record<string, unknown>;
        const canonical = e.sourceKind === 'MANUAL_EVIDENCE' && typeof bs.evidenceInvoiceId === 'string'
          ? `INVOICE:${bs.evidenceInvoiceId}`
          : `${e.sourceKind}:${e.sourceId}`;
        if (seenCanonicalSources.has(canonical)) {
          extraWarnings.push('DUPLICATE_VALUE_EVENT_EXCLUDED');
          continue; // Never delete historical records; exclude duplicate from ROI totals!
        }
        // Revalidate current supporting evidence for stored VERIFIED events!
        if (e.confidence === 'VERIFIED' && !isVerifiedEventEvidenceValid(e)) {
          extraWarnings.push('STALE_VERIFIED_VALUE_EVENT_EXCLUDED');
          continue;
        }
        // Prevent cross-source overlap across BOOKING, INVOICE and MANUAL_EVIDENCE sharing one FinanceShipmentCost!
        if (e.confidence === 'VERIFIED' && (e.sourceKind === 'BOOKING' || e.sourceKind === 'INVOICE' || e.sourceKind === 'MANUAL_EVIDENCE')) {
          const sc =
            e.sourceKind === 'BOOKING'
              ? scByBookingId.get(e.sourceId)
              : scByInvoiceId.get(typeof bs.evidenceInvoiceId === 'string' ? bs.evidenceInvoiceId : e.sourceId);
          if (sc) {
            if (seenShipmentCosts.has(sc.id)) {
              extraWarnings.push('OVERLAPPING_VALUE_EVENT_EXCLUDED');
              continue;
            }
            seenShipmentCosts.add(sc.id);
          }
        }
        seenCanonicalSources.add(canonical);
      }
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
        if (!e.reversedAt) markMissingFx(e.period, e.currency);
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

    // Only a VERIFIED PLATFORM_FEE_COST event matching the BillingEntry's TRUE period may suppress it!
    const billingPeriodById = new Map(billingPayments.map(bp => [bp.id, bp.createdAt.toISOString().slice(0, 7)]));
    const recordedFeeEventIds = new Set(
      allFeeEvents
        .filter(e => billingPeriodById.get(e.sourceId) === e.period)
        .map(e => e.sourceId),
    );
    const billingFeeByPeriod = new Map<string, Dec>();
    for (const bp of billingPayments) {
      if (recordedFeeEventIds.has(bp.id)) continue;
      const bpPeriod = bp.createdAt.toISOString().slice(0, 7);
      if (!recentPeriods.includes(bpPeriod)) continue;
      const p = bp.payload as Record<string, unknown>;
      const amt = typeof p.amount === 'number' || typeof p.amount === 'string' ? decimal(String(p.amount)) : D_ZERO;
      if (amt.lte(0)) continue;
      const rawCur = typeof p.currency === 'string' ? p.currency.trim().toUpperCase() : '';
      if (!rawCur || !['EUR', 'TRY', 'USD', 'GBP'].includes(rawCur)) {
        markMissingFx(bpPeriod, rawCur || 'UNKNOWN');
        extraWarnings.push('BILLING_CURRENCY_MISSING');
        continue; // NEVER substitute target currency for missing billing currency!
      }
      const conv = fx.convert(amt, rawCur, currency, bp.createdAt.toISOString().slice(0, 10));
      if (!conv) {
        markMissingFx(bpPeriod, rawCur);
        continue;
      }
      billingFeeByPeriod.set(bpPeriod, (billingFeeByPeriod.get(bpPeriod) ?? D_ZERO).add(conv.value.toDecimalPlaces(4)));
    }

    const billingFeeAmount = billingFeeByPeriod.get(period) ?? D_ZERO;
    const computed = computeMonthlyRoi({
      currency,
      period,
      events: convertedEvents,
      billingFeeAmount,
      billingFeeByPeriod,
      unconvertedCurrencies: [...unconvertedCurrencies].sort(),
      missingFxByPeriod,
      recentPeriods,
    });
    return monthlyRoiResponseSchema.parse({
      ...computed,
      warnings: [...new Set([...computed.warnings, ...extraWarnings])],
    });
  }

  async auditDownload(request: ApiRequest) {
    await this.store.write(request, 'finance-export', tx =>
      this.audit.record(request, 'DATA_EXPORT_DOWNLOADED', {}, tx));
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
    await this.service.auditDownload(req);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(file.bytes);
  }
}
