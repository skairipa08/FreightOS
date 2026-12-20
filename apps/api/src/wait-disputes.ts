import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AddWaitDisputeEventInput,
  CreateWaitDisputeInput,
  UpdateWaitDisputeStatusInput,
  WaitDisputeCaseView,
  WaitDisputeEventView,
  WaitDisputeRateUnit,
} from '@freightos/contracts';
import {
  WAIT_DISPUTE_LEGAL_DISCLAIMER,
  canTransitionWaitDisputeStatus,
  computeWaitDisputeTotals,
  hasOverlappingWaitInterval,
} from '@freightos/documents';
import type {
  Prisma,
  WaitDisputeCase,
  WaitDisputeEvent,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import { permits } from './authorization';
import { decimal } from './cpie';
import { postLedgerEntryInTx } from './finance-ledger';
import type { ApiRequest } from './http';
import { Memberships } from './memberships';
import { operationConflict, OperationsStore } from './operations-store';

function serializeWaitEvent(row: WaitDisputeEvent): WaitDisputeEventView {
  return {
    id: row.id,
    disputeId: row.disputeId,
    eventKind: row.eventKind as WaitDisputeEventView['eventKind'],
    waitKind: row.waitKind as WaitDisputeEventView['waitKind'],
    occurredAtUtc: row.occurredAtUtc.toISOString(),
    endAtUtc: row.endAtUtc?.toISOString() ?? null,
    durationMinutes: row.durationMinutes,
    countsAsLegalRest: row.countsAsLegalRest,
    partyRole: row.partyRole,
    note: row.note,
    documentId: row.documentId,
    actorId: row.actorId,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeWaitCase(
  row: WaitDisputeCase & { events?: WaitDisputeEvent[] },
  redactFinancials: boolean,
): WaitDisputeCaseView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    tripId: row.tripId,
    bookingId: row.bookingId,
    routeSnapshotId: row.routeSnapshotId,
    linkedFinanceEntryId: redactFinancials ? null : row.linkedFinanceEntryId,
    status: row.status,
    contractFreeWaitMinutes: row.contractFreeWaitMinutes,
    totalRecordedWaitMinutes: row.totalRecordedWaitMinutes,
    billableWaitMinutes: row.billableWaitMinutes,
    rateAmount: redactFinancials ? null : row.rateAmount.toFixed(2),
    rateUnit: row.rateUnit as WaitDisputeRateUnit,
    currency: row.currency as WaitDisputeCaseView['currency'],
    claimedAmount: redactFinancials ? null : row.claimedAmount.toFixed(2),
    legalDisclaimer: WAIT_DISPUTE_LEGAL_DISCLAIMER,
    ...(redactFinancials ? { redactedByRole: true } : {}),
    version: row.version,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.events ? { events: row.events.map(serializeWaitEvent) } : {}),
  };
}

@Injectable()
export class WaitDisputesService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    private readonly memberships: Memberships,
  ) {}

  private async loadDisputeWithPartyAccess(
    tx: Prisma.TransactionClient,
    request: ApiRequest,
    disputeId: string,
  ) {
    const scope = request.scope!;
    const row = await tx.waitDisputeCase.findUnique({
      where: { id: disputeId },
      include: {
        booking: {
          include: {
            listing: { select: { organizationId: true } },
          },
        },
        events: { orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }] },
      },
    });
    if (!row) {
      await this.audit.denied(request, disputeId);
      throw new NotFoundException();
    }

    const isOwnerOrg = row.organizationId === scope.organizationId;
    const isConfirmedCounterparty = Boolean(
      row.booking
      && row.booking.status === 'CONFIRMED'
      && (row.booking.carrierId === scope.organizationId || row.booking.listing.organizationId === scope.organizationId),
    );
    if (!isOwnerOrg && !isConfirmedCounterparty) {
      await this.audit.denied(request, disputeId);
      throw new NotFoundException();
    }
    return { row, isOwnerOrg, isConfirmedCounterparty };
  }

  async listDisputes(request: ApiRequest, tripId?: string) {
    const scope = request.scope!;
    const redact = scope.role === 'VIEWER';
    const rows = await this.store.db.waitDisputeCase.findMany({
      where: {
        ...this.store.scoped(request),
        ...(tripId ? { tripId } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 50,
      include: {
        events: { orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }] },
      },
    });
    return rows.map(r => serializeWaitCase(r, redact));
  }

  async getDispute(request: ApiRequest, disputeId: string) {
    const scope = request.scope!;
    return this.store.db.$transaction(async tx => {
      const { row } = await this.loadDisputeWithPartyAccess(tx, request, disputeId);
      return serializeWaitCase(row, scope.role === 'VIEWER');
    }, { isolationLevel: 'RepeatableRead' });
  }

  async createDispute(request: ApiRequest, input: CreateWaitDisputeInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const trip = await tx.trip.findUnique({
        where: { organizationId_id: { organizationId, id: input.tripId } },
        select: { id: true },
      });
      if (!trip) throw new NotFoundException();

      if (input.bookingId) {
        const booking = await tx.transportBooking.findFirst({
          where: {
            id: input.bookingId,
            OR: [{ carrierId: organizationId }, { listing: { organizationId } }],
          },
          select: { id: true },
        });
        if (!booking) throw new NotFoundException();
      }
      if (input.routeSnapshotId) {
        const snap = await tx.routeSnapshot.findUnique({
          where: { organizationId_id: { organizationId, id: input.routeSnapshotId } },
          select: { id: true },
        });
        if (!snap) throw new NotFoundException();
      }

      const dispute = await tx.waitDisputeCase.create({
        data: {
          id: randomUUID(),
          organizationId,
          tripId: input.tripId,
          bookingId: input.bookingId ?? null,
          routeSnapshotId: input.routeSnapshotId ?? null,
          status: 'DRAFT',
          contractFreeWaitMinutes: input.contractFreeWaitMinutes,
          totalRecordedWaitMinutes: 0,
          billableWaitMinutes: 0,
          rateAmount: decimal(input.rateAmount).toFixed(4),
          rateUnit: input.rateUnit,
          currency: input.currency,
          claimedAmount: '0.0000',
          legalDisclaimer: WAIT_DISPUTE_LEGAL_DISCLAIMER,
          createdById: request.scope!.userId,
        },
        include: { events: true },
      });

      await this.audit.record(request, 'DISPUTE_CREATED', { resourceId: dispute.id }, tx);
      return serializeWaitCase(dispute, request.scope!.role === 'VIEWER');
    });
  }

  async addEvent(request: ApiRequest, disputeId: string, input: AddWaitDisputeEventInput) {
    const scope = request.scope!;
    if (!permits(scope.role, 'write')) {
      await this.audit.denied(request, disputeId);
      throw new ForbiddenException();
    }

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.store.db.$transaction(async tx => {
          const role = await this.memberships.role(scope.userId, scope.organizationId, tx);
          if (!role) throw new NotFoundException();
          if (!permits(role, 'write')) throw new ForbiddenException();

          const { row, isOwnerOrg } = await this.loadDisputeWithPartyAccess(tx, request, disputeId);
          if (row.status === 'RESOLVED_AGREED' || row.status === 'CLOSED_UNRESOLVED') {
            operationConflict('DISPUTE_CLOSED', 'Kapanmış veya uzlaşılmış uyuşmazlık dosyasına olay eklenemez.');
          }

          if (input.documentId) {
            const doc = await tx.document.findUnique({
              where: { organizationId_id: { organizationId: row.organizationId, id: input.documentId } },
              include: { shares: true },
            });
            if (!doc) throw new NotFoundException();
            if (!isOwnerOrg) {
              const now = new Date();
              const hasActiveShare = doc.shares.some(
                s =>
                  s.revokedAt === null
                  && (!s.expiresAt || s.expiresAt > now)
                  && (
                    s.targetOrgId === scope.organizationId
                    || (s.targetOrgId === null && s.bookingId !== null && s.bookingId === row.bookingId)
                  ),
              );
              if (!hasActiveShare) {
                await this.audit.denied(request, input.documentId);
                throw new ForbiddenException();
              }
            }
          }

          const existingIntervals = row.events.map(ev => ({
            occurredAtUtc: ev.occurredAtUtc.toISOString(),
            endAtUtc: ev.endAtUtc?.toISOString() ?? null,
            durationMinutes: ev.durationMinutes,
            countsAsLegalRest: ev.countsAsLegalRest,
          }));
          const candidateInterval = {
            occurredAtUtc: input.occurredAtUtc,
            endAtUtc: input.endAtUtc ?? null,
            durationMinutes: input.durationMinutes ?? null,
            countsAsLegalRest: input.countsAsLegalRest,
          };

          if (hasOverlappingWaitInterval(existingIntervals, candidateInterval)) {
            operationConflict(
              'OVERLAPPING_WAIT_INTERVAL',
              'Bekleme zaman aralığı mevcut bir bekleme olayı ile çakışıyor.',
            );
          }

          const newEvent = await tx.waitDisputeEvent.create({
            data: {
              id: randomUUID(),
              disputeId: row.id,
              organizationId: row.organizationId,
              eventKind: input.eventKind,
              waitKind: input.waitKind,
              occurredAtUtc: new Date(input.occurredAtUtc),
              endAtUtc: input.endAtUtc ? new Date(input.endAtUtc) : null,
              durationMinutes: input.durationMinutes ?? null,
              countsAsLegalRest: input.countsAsLegalRest,
              partyRole: input.partyRole,
              note: input.note ?? null,
              documentId: input.documentId ?? null,
              actorId: scope.userId,
            },
          });

          const allIntervals = [...existingIntervals, candidateInterval];
          const totals = computeWaitDisputeTotals({
            contractFreeWaitMinutes: row.contractFreeWaitMinutes,
            events: allIntervals,
            rateAmount: row.rateAmount.toFixed(4),
            rateUnit: row.rateUnit as WaitDisputeRateUnit,
          });

          const nextStatus =
            row.status === 'DRAFT' && input.eventKind !== 'STATUS_CHANGED'
              ? 'EVIDENCE_COLLECTED'
              : row.status;

          const updated = await tx.waitDisputeCase.update({
            where: { id: row.id },
            data: {
              status: nextStatus,
              totalRecordedWaitMinutes: totals.totalRecordedWaitMinutes,
              billableWaitMinutes: totals.billableWaitMinutes,
              claimedAmount: totals.claimedAmount,
              version: { increment: 1 },
            },
            include: {
              events: { orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }] },
            },
          });

          await this.audit.record(
            request,
            'DISPUTE_UPDATED',
            { organizationId: scope.organizationId, resourceId: newEvent.id },
            tx,
          );
          return serializeWaitCase(updated, role === 'VIEWER');
        }, { isolationLevel: 'Serializable' });
      } catch (error) {
        if ((error as { code?: string })?.code === 'P2034' && attempt < 3) {
          continue;
        }
        throw error;
      }
    }
  }

  async updateStatus(request: ApiRequest, disputeId: string, input: UpdateWaitDisputeStatusInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const current = await tx.waitDisputeCase.findUnique({
        where: { organizationId_id: { organizationId, id: disputeId } },
        include: { events: { orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }] } },
      });
      if (!current) throw new NotFoundException();
      if (current.version !== input.version) {
        operationConflict('DISPUTE_VERSION_CONFLICT', 'Uyuşmazlık kaydı başka bir işlemde güncellendi.');
      }
      if (!canTransitionWaitDisputeStatus(current.status, input.status)) {
        operationConflict(
          'DISPUTE_TRANSITION_INVALID',
          `${current.status} -> ${input.status} durum geçişine izin verilmiyor.`,
        );
      }

      if (input.note) {
        await tx.waitDisputeEvent.create({
          data: {
            id: randomUUID(),
            disputeId: current.id,
            organizationId,
            eventKind: 'STATUS_CHANGED',
            waitKind: 'OPERATIONAL_WAIT',
            occurredAtUtc: new Date(),
            countsAsLegalRest: false,
            partyRole: 'CARRIER',
            note: input.note,
            actorId: request.scope!.userId,
          },
        });
      }

      const updated = await tx.waitDisputeCase.update({
        where: { id: current.id },
        data: {
          status: input.status,
          version: { increment: 1 },
        },
        include: { events: { orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }] } },
      });

      await this.audit.record(request, 'DISPUTE_UPDATED', { resourceId: updated.id }, tx);
      return serializeWaitCase(updated, request.scope!.role === 'VIEWER');
    });
  }

  async postFeeToLedger(
    request: ApiRequest,
    disputeId: string,
    opts: { direction?: 'RECEIVABLE' | 'PAYABLE'; transactionOn?: string } = {},
  ) {
    const direction = opts.direction ?? 'RECEIVABLE';
    const permission = direction === 'RECEIVABLE' ? 'finance-revenue' : 'finance-cost';

    return this.store.write(request, permission, async (tx, organizationId) => {
      const dispute = await tx.waitDisputeCase.findUnique({
        where: { organizationId_id: { organizationId, id: disputeId } },
        include: { events: { orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }] } },
      });
      if (!dispute) throw new NotFoundException();

      if (dispute.status !== 'RESOLVED_AGREED') {
        operationConflict(
          'DISPUTE_NOT_AGREED',
          'Tek taraflı veya uzlaşılmamış bekleme kaydı otomatik finansal hak olarak muhasebeleştirilemez.',
        );
      }
      if (dispute.linkedFinanceEntryId) {
        operationConflict('WAIT_FEE_ALREADY_POSTED', 'Bu uyuşmazlık için bekleme ücreti daha önce muhasebeleştirildi.');
      }

      const claimed = decimal(dispute.claimedAmount.toString());
      if (claimed.lte(0)) {
        operationConflict('ZERO_BILLABLE_WAIT', 'Faturalandırılabilir bekleme tutarı sıfırdan büyük olmalıdır.');
      }

      // Anti-double-count check against existing active FinanceEntry or InvoiceTripAllocation
      const existingWaitEntry = await tx.financeEntry.findFirst({
        where: {
          organizationId,
          tripId: dispute.tripId,
          reversedAt: null,
          category: { in: ['WAIT', 'EXTRA_REVENUE'] },
          externalRef: `WAIT:${dispute.id}`,
        },
        select: { id: true },
      });
      if (existingWaitEntry) {
        operationConflict('DUPLICATE_WAIT_FEE', 'Bu bekleme talebi için mükerrer finans kaydı engellendi.');
      }

      const activeWaitAllocation = await tx.invoiceTripAllocation.findFirst({
        where: {
          organizationId,
          tripId: dispute.tripId,
          category: { in: ['WAIT', 'EXTRA_REVENUE'] },
          invoice: { status: 'ACTIVE' },
        },
        select: { id: true },
      });
      if (activeWaitAllocation) {
        operationConflict('DUPLICATE_WAIT_FEE', 'Sefer üzerinde aktif fatura dağıtımında zaten bekleme kalemi bulunuyor.');
      }

      const txDate = opts.transactionOn ?? new Date().toISOString().slice(0, 10);
      const kind = direction === 'RECEIVABLE' ? 'REVENUE' : 'COST';
      const category = direction === 'RECEIVABLE' ? 'EXTRA_REVENUE' : 'WAIT';

      const entry = await postLedgerEntryInTx({
        tx,
        audit: this.audit,
        request,
        organizationId,
        tripId: dispute.tripId,
        kind,
        input: {
          id: randomUUID(),
          category,
          currency: dispute.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
          quantity: '1',
          unitPrice: claimed.toFixed(2),
          unit: 'claim',
          description: `Wait dispute ${dispute.id.slice(0, 8)} (${dispute.billableWaitMinutes} min)`,
          transactionOn: txDate,
          externalRef: `WAIT:${dispute.id}`,
          source: { label: 'WAIT_DISPUTE_AGREED', evidence: 'A' },
          classification: 'ECONOMIC',
          ...(kind === 'REVENUE' ? { collection: 'UNPAID' } : {}),
        },
      });

      const updated = await tx.waitDisputeCase.update({
        where: { id: dispute.id },
        data: {
          linkedFinanceEntryId: entry.id,
          version: { increment: 1 },
        },
        include: { events: { orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }] } },
      });

      await this.audit.record(request, 'DISPUTE_UPDATED', { resourceId: updated.id }, tx);
      return serializeWaitCase(updated, false);
    });
  }
}
