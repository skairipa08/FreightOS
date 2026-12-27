import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Optional,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  createDriverAccessLinkSchema,
  DRIVER_LEGAL_NOTICE_TR,
  driverAccessLinkCreatedSchema,
  driverAccessLinkViewSchema,
  driverPortalDeliveryProofSchema,
  driverPortalDocumentMetaSchema,
  driverPortalDocumentViewSchema,
  driverPortalSessionStateSchema,
  driverTokenExchangeSchema,
  driverTripEventInputSchema,
  driverTripEventViewSchema,
  sendDocumentSmsSchema,
  smsDispatchLogViewSchema,
  type DriverAccessLinkView,
  type DriverTripEventView,
} from '@freightos/contracts';
import {
  MAX_DOCUMENT_UPLOAD_BYTES,
  sha256Hex,
  validateFileMagicBytes,
} from '@freightos/documents';
import type { DriverAccessLink, DriverTripEvent, SmsDispatchLog } from '@prisma/client';
import type { Response } from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { CONFIG, type Config } from './config';
import { Database, DatabaseModule } from './database';
import { maskPhoneNumber } from './data-portability-helpers';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';
import {
  buildRandomStorageKey,
  ClamAvDaemonScanner,
  ClamAvLocalScanner,
  LocalPrivateStorageProvider,
  UnconfiguredMalwareScanner,
} from './storage-provider';
import { createSmsProvider, type SmsProvider } from './messaging/sms-provider';
import { recordMeterEvent, resolveConfiguredUnitCost } from './unit-economics';

export const DRIVER_SESSION_COOKIE = 'fos_driver_session';
const DRIVER_LINK_TTL_DEFAULT_HOURS = 24;

export function hashDriverToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  const values = cookieHeader?.split(';').map(part => part.trim()).filter(part => part.startsWith(name + '='));
  if (values?.length !== 1) return null;
  const value = values[0].slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

export interface WaitingIntervalSummary {
  phase: 'PICKUP' | 'DELIVERY' | 'MANUAL';
  startedAtUtc: string;
  endedAtUtc: string;
  durationMinutes: number;
}

/**
 * Pure server calculation of waiting intervals from timestamped driver events.
 * Prevents negative intervals and double-counting.
 */
export function computeDriverWaitingIntervals(
  events: ReadonlyArray<{ eventType: string; occurredAtUtc: Date }>,
): { intervals: WaitingIntervalSummary[]; totalMinutes: number } {
  const sorted = [...events].sort((a, b) => a.occurredAtUtc.getTime() - b.occurredAtUtc.getTime());
  const intervals: WaitingIntervalSummary[] = [];

  const firstPickupArrival = sorted.find(e => e.eventType === 'ARRIVED_PICKUP');
  const firstLoadingComplete = firstPickupArrival
    ? sorted.find(e => e.eventType === 'LOADING_COMPLETE' && e.occurredAtUtc.getTime() >= firstPickupArrival.occurredAtUtc.getTime())
    : undefined;
  if (firstPickupArrival && firstLoadingComplete) {
    const mins = Math.max(0, Math.round((firstLoadingComplete.occurredAtUtc.getTime() - firstPickupArrival.occurredAtUtc.getTime()) / 60_000));
    intervals.push({
      phase: 'PICKUP',
      startedAtUtc: firstPickupArrival.occurredAtUtc.toISOString(),
      endedAtUtc: firstLoadingComplete.occurredAtUtc.toISOString(),
      durationMinutes: mins,
    });
  }

  const firstDeliveryArrival = sorted.find(e => e.eventType === 'ARRIVED_DELIVERY');
  const firstDeliveryComplete = firstDeliveryArrival
    ? sorted.find(e => e.eventType === 'DELIVERY_COMPLETE' && e.occurredAtUtc.getTime() >= firstDeliveryArrival.occurredAtUtc.getTime())
    : undefined;
  if (firstDeliveryArrival && firstDeliveryComplete) {
    const mins = Math.max(0, Math.round((firstDeliveryComplete.occurredAtUtc.getTime() - firstDeliveryArrival.occurredAtUtc.getTime()) / 60_000));
    intervals.push({
      phase: 'DELIVERY',
      startedAtUtc: firstDeliveryArrival.occurredAtUtc.toISOString(),
      endedAtUtc: firstDeliveryComplete.occurredAtUtc.toISOString(),
      durationMinutes: mins,
    });
  }

  let openManualStart: Date | null = null;
  for (const ev of sorted) {
    if (ev.eventType === 'WAITING_START' && !openManualStart) {
      openManualStart = ev.occurredAtUtc;
    } else if (ev.eventType === 'WAITING_END' && openManualStart && ev.occurredAtUtc.getTime() >= openManualStart.getTime()) {
      const startMs = openManualStart.getTime();
      const endMs = ev.occurredAtUtc.getTime();
      // Avoid double counting if already completely inside PICKUP or DELIVERY interval
      const overlaps = intervals.some(iv => startMs >= Date.parse(iv.startedAtUtc) && endMs <= Date.parse(iv.endedAtUtc));
      if (!overlaps) {
        const mins = Math.max(0, Math.round((endMs - startMs) / 60_000));
        intervals.push({
          phase: 'MANUAL',
          startedAtUtc: openManualStart.toISOString(),
          endedAtUtc: ev.occurredAtUtc.toISOString(),
          durationMinutes: mins,
        });
      }
      openManualStart = null;
    }
  }

  let coveredUntil = Number.NEGATIVE_INFINITY;
  let totalMs = 0;
  for (const interval of [...intervals].sort((a, b) => a.startedAtUtc.localeCompare(b.startedAtUtc))) {
    const start = Date.parse(interval.startedAtUtc);
    const end = Date.parse(interval.endedAtUtc);
    totalMs += Math.max(0, end - Math.max(start, coveredUntil));
    coveredUntil = Math.max(end, coveredUntil);
  }
  const totalMinutes = Math.round(totalMs / 60_000);
  return { intervals, totalMinutes };
}

function serializeLink(row: DriverAccessLink, now = new Date()): DriverAccessLinkView {
  const status = row.revokedAt ? 'REVOKED' : row.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'ACTIVE';
  return driverAccessLinkViewSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    tripId: row.tripId,
    driverId: row.driverId,
    recipientName: row.recipientName,
    recipientPhoneMasked: row.recipientPhoneMasked,
    expiresAt: row.expiresAt.toISOString(),
    exchangedAt: row.exchangedAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    exchangeCount: row.exchangeCount,
    maxExchanges: row.maxExchanges,
    status,
    createdAt: row.createdAt.toISOString(),
  });
}

function serializeEvent(row: DriverTripEvent): DriverTripEventView {
  return driverTripEventViewSchema.parse({
    id: row.id,
    tripId: row.tripId,
    eventType: row.eventType,
    occurredAtUtc: row.occurredAtUtc.toISOString(),
    receivedAtUtc: row.receivedAtUtc.toISOString(),
    note: row.note,
    geoConsentGiven: row.geoConsentGiven,
    documentId: row.documentId,
    epodId: row.epodId,
    waitingMinutes: row.waitingMinutes,
  });
}

function serializeSms(row: SmsDispatchLog) {
  return smsDispatchLogViewSchema.parse({
    id: row.id,
    tripId: row.tripId,
    driverAccessLinkId: row.driverAccessLinkId,
    documentId: row.documentId,
    purpose: row.purpose,
    phoneMasked: row.phoneMasked,
    provider: row.provider,
    status: row.status,
    messagePreview: row.messagePreview,
    errorDetail: row.errorDetail,
    createdAt: row.createdAt.toISOString(),
  });
}

@Injectable()
export class DriverPortalService {
  private readonly storage: LocalPrivateStorageProvider;
  private readonly scanner: ClamAvDaemonScanner | ClamAvLocalScanner | UnconfiguredMalwareScanner;
  private readonly smsProvider: SmsProvider;

  constructor(
    private readonly db: Database,
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    @Optional() @Inject(CONFIG) private readonly config?: Config,
  ) {
    this.storage = new LocalPrivateStorageProvider(config);
    this.scanner = config?.documents.malwareScannerMode === 'CLAMAV_DAEMON'
      ? new ClamAvDaemonScanner(config)
      : config?.documents.malwareScannerMode === 'CLAMAV_LOCAL'
        ? new ClamAvLocalScanner(config)
        : new UnconfiguredMalwareScanner();
    this.smsProvider = createSmsProvider(config?.messaging.sms);
  }

  private smsUnitCost() {
    if (!this.config) return { rateMinor: null, currency: null, configured: false };
    return resolveConfiguredUnitCost(this.config.providerUnitCosts, 'sms');
  }

  private async dispatchSmsWithFallback(to: string, body: string, idempotencyKey: string): Promise<{
    provider: string;
    status: 'SANDBOX_QUEUED' | 'SENT' | 'BLOCKED_PROVIDER' | 'FAILED';
    errorDetail: string | null;
    notice: string;
  }> {
    if (this.smsProvider.isSandbox) {
      return {
        provider: this.smsProvider.providerId,
        status: 'SANDBOX_QUEUED',
        errorDetail: null,
        notice: 'Sandbox modu: Gerçek SMS sağlayıcısı onaylanana kadar mesaj gönderilmez.',
      };
    }
    if (!this.smsProvider.configured) {
      return {
        provider: this.smsProvider.providerId,
        status: 'BLOCKED_PROVIDER',
        errorDetail: 'SMS_PROVIDER_NOT_CONFIGURED',
        notice: 'SMS sağlayıcısı yapılandırılmadığı için gönderim engellendi (fail-closed).',
      };
    }
    try {
      const sent = await this.smsProvider.send({ to, body, idempotencyKey });
      return {
        provider: sent.providerId,
        status: sent.status === 'SENT' ? 'SENT' : 'SANDBOX_QUEUED',
        errorDetail: null,
        notice: sent.providerRef
          ? `SMS sağlayıcısına iletildi (ref: ${sent.providerRef}).`
          : 'SMS sağlayıcısına iletildi.',
      };
    } catch (err) {
      return {
        provider: this.smsProvider.providerId,
        status: 'FAILED',
        errorDetail: (err instanceof Error ? err.message : 'SMS_SEND_FAILED').slice(0, 220),
        notice: 'SMS gönderimi başarısız oldu; denetim günlüğüne kaydedildi.',
      };
    }
  }

  private isSecureCookie() {
    return Boolean(this.config?.secureCookies);
  }

  async listTripLinks(request: ApiRequest, tripId: string) {
    const trip = await this.db.trip.findFirst({
      where: { ...this.store.scoped(request), id: tripId },
      select: { id: true },
    });
    if (!trip) throw new NotFoundException();
    const rows = await this.db.driverAccessLink.findMany({
      where: { organizationId: request.scope!.organizationId, tripId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rows.map(r => serializeLink(r));
  }

  async listSmsLogs(request: ApiRequest, tripId?: string) {
    const rows = await this.db.smsDispatchLog.findMany({
      where: {
        organizationId: request.scope!.organizationId,
        ...(tripId ? { tripId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map(serializeSms);
  }

  async createLink(request: ApiRequest, input: z.infer<typeof createDriverAccessLinkSchema>) {
    const created = await this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const trip = await tx.trip.findFirst({
        where: { organizationId, id: input.tripId },
        select: { id: true, reference: true, driverId: true, status: true },
      });
      if (!trip) throw new NotFoundException();
      if (trip.status === 'CANCELLED') {
        operationConflict('TRIP_CANCELLED', 'İptal edilmiş sefer için sürücü bağlantısı oluşturulamaz.');
      }
      if (input.idempotencyKey) {
        const existing = await tx.driverAccessLink.findUnique({
          where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
        });
        if (existing) {
          throw new ConflictException({ code: 'IDEMPOTENCY_CONFLICT', message: 'Bu istek anahtarı ile bağlantı zaten oluşturuldu.' });
        }
      }

      const rawToken = randomBytes(32).toString('base64url');
      const tokenHash = hashDriverToken(rawToken);
      const ttlHours = input.ttlHours ?? DRIVER_LINK_TTL_DEFAULT_HOURS;
      const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
      const phoneMasked = input.recipientPhone ? maskPhoneNumber(input.recipientPhone) : null;

      const link = await tx.driverAccessLink.create({
        data: {
          id: randomUUID(),
          organizationId,
          tripId: trip.id,
          driverId: input.driverId ?? trip.driverId,
          createdById: request.scope!.userId,
          tokenHash,
          recipientName: input.recipientName ?? null,
          recipientPhoneMasked: phoneMasked,
          expiresAt,
          maxExchanges: input.maxExchanges,
          idempotencyKey: input.idempotencyKey ?? null,
        },
      });

      await this.audit.record(request, 'DRIVER_LINK_CREATED', { resourceId: link.id }, tx);

      let sms: z.infer<typeof driverAccessLinkCreatedSchema>['sms'] = null;
      if (input.sendSmsSandbox && phoneMasked) {
        const smsKey = input.idempotencyKey ? `sms:${input.idempotencyKey}` : `sms:${link.id}`;
        const smsUnit = this.smsUnitCost();
        const smsStatus = this.smsProvider.isSandbox
          ? 'SANDBOX_QUEUED'
          : this.smsProvider.configured
            ? 'SANDBOX_QUEUED'
            : 'BLOCKED_PROVIDER';
        const smsLog = await tx.smsDispatchLog.create({
          data: {
            id: randomUUID(),
            organizationId,
            tripId: trip.id,
            driverAccessLinkId: link.id,
            createdById: request.scope!.userId,
            idempotencyKey: smsKey,
            purpose: 'DRIVER_LINK',
            phoneMasked,
            provider: this.smsProvider.providerId,
            status: smsStatus,
            errorDetail: smsStatus === 'BLOCKED_PROVIDER' ? 'SMS_PROVIDER_NOT_CONFIGURED' : null,
            messagePreview: `FreightOS sefer ${trip.reference} sürücü bağlantı daveti (${this.smsProvider.isSandbox ? 'sandbox' : this.smsProvider.providerId}, jeton gizlendi). Geçerlilik: ${ttlHours} sa.`,
          },
        });
        await recordMeterEvent(tx, {
          organizationId,
          userId: request.scope!.userId,
          idempotencyKey: `meter:sms:${smsLog.id}`,
          category: 'sms',
          units: 1,
          unitLabel: 'message',
          rateMinor: smsUnit.rateMinor,
          currency: smsUnit.currency,
          basis: 'measured',
          source: `driver-portal:${this.smsProvider.providerId.toLowerCase()}`,
          sourceDate: new Date().toISOString(),
          isSharedOverhead: false,
        });
        await this.audit.record(
          request,
          smsStatus === 'BLOCKED_PROVIDER' ? 'SMS_DISPATCH_BLOCKED' : 'SMS_SANDBOX_DISPATCHED',
          { resourceId: smsLog.id },
          tx,
        );
        sms = {
          id: smsLog.id,
          provider: smsLog.provider,
          status: smsLog.status,
          phoneMasked: smsLog.phoneMasked,
          sandboxNotice: smsStatus === 'BLOCKED_PROVIDER'
            ? 'SMS sağlayıcısı yapılandırılmadığı için gönderim engellendi (fail-closed).'
            : 'Sandbox modu: Gerçek SMS sağlayıcısı onaylanana kadar mesaj gönderilmez.',
        };
      }

      return driverAccessLinkCreatedSchema.parse({
        link: serializeLink(link),
        rawToken,
        portalPath: `/driver/${rawToken}`,
        sms,
      });
    });

    if (
      created.sms
      && input.sendSmsSandbox
      && input.recipientPhone
      && !this.smsProvider.isSandbox
      && this.smsProvider.configured
    ) {
      const origin = this.config?.origins[0] ?? '';
      const smsKey = input.idempotencyKey ? `sms:${input.idempotencyKey}` : `sms:${created.link.id}`;
      const dispatched = await this.dispatchSmsWithFallback(
        input.recipientPhone,
        `FreightOS sürücü bağlantısı: ${origin}${created.portalPath}`,
        smsKey,
      );
      await this.db.smsDispatchLog.update({
        where: { id: created.sms.id },
        data: { status: dispatched.status, errorDetail: dispatched.errorDetail, provider: dispatched.provider },
      });
      await this.audit.record(
        request,
        dispatched.status === 'SENT' ? 'SMS_SENT' : 'SMS_DISPATCH_FAILED',
        { resourceId: created.sms.id },
      );
      return {
        ...created,
        sms: {
          ...created.sms,
          provider: dispatched.provider,
          status: dispatched.status,
          sandboxNotice: dispatched.notice,
        },
      };
    }

    return created;
  }

  async revokeLink(request: ApiRequest, linkId: string) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const link = await tx.driverAccessLink.findFirst({ where: { id: linkId, organizationId } });
      if (!link) throw new NotFoundException();
      const updated = link.revokedAt
        ? link
        : await tx.driverAccessLink.update({
            where: { id: link.id },
            data: { revokedAt: new Date(), revokedById: request.scope!.userId, sessionHash: null, version: { increment: 1 } },
          });
      await this.audit.record(request, 'DRIVER_LINK_REVOKED', { resourceId: link.id }, tx);
      return serializeLink(updated);
    });
  }

  async sendDocumentSmsSandbox(request: ApiRequest, input: z.infer<typeof sendDocumentSmsSchema>) {
    const created = await this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const existing = await tx.smsDispatchLog.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
      });
      if (existing) return { view: serializeSms(existing), dedup: true, category: null as string | null };

      const doc = await tx.document.findFirst({
        where: { organizationId, id: input.documentId },
        select: { id: true, title: true, category: true },
      });
      if (!doc) throw new NotFoundException();

      const phoneMasked = maskPhoneNumber(input.recipientPhone);
      const smsUnit = this.smsUnitCost();
      const initialStatus = this.smsProvider.isSandbox
        ? 'SANDBOX_QUEUED'
        : this.smsProvider.configured
          ? 'SANDBOX_QUEUED'
          : 'BLOCKED_PROVIDER';
      const log = await tx.smsDispatchLog.create({
        data: {
          id: randomUUID(),
          organizationId,
          documentId: doc.id,
          createdById: request.scope!.userId,
          idempotencyKey: input.idempotencyKey,
          purpose: 'DOCUMENT_LINK',
          phoneMasked,
          provider: this.smsProvider.providerId,
          status: initialStatus,
          errorDetail: initialStatus === 'BLOCKED_PROVIDER' ? 'SMS_PROVIDER_NOT_CONFIGURED' : null,
          messagePreview: `FreightOS belge paylaşım bildirimi (${doc.category}) - ${this.smsProvider.isSandbox ? 'sandbox modu, gerçek SMS gönderilmedi' : this.smsProvider.providerId}.`,
        },
      });
      await recordMeterEvent(tx, {
        organizationId,
        userId: request.scope!.userId,
        idempotencyKey: `meter:sms:${log.id}`,
        category: 'sms',
        units: 1,
        unitLabel: 'message',
        rateMinor: smsUnit.rateMinor,
        currency: smsUnit.currency,
        basis: 'measured',
        source: `document:${this.smsProvider.providerId.toLowerCase()}`,
        sourceDate: new Date().toISOString(),
        isSharedOverhead: false,
      });
      await this.audit.record(
        request,
        initialStatus === 'BLOCKED_PROVIDER' ? 'SMS_DISPATCH_BLOCKED' : 'SMS_SANDBOX_DISPATCHED',
        { resourceId: log.id },
        tx,
      );
      return { view: serializeSms(log), dedup: false, category: doc.category };
    });

    if (!created.dedup && !this.smsProvider.isSandbox && this.smsProvider.configured) {
      const dispatched = await this.dispatchSmsWithFallback(
        input.recipientPhone,
        `FreightOS belge bildirimi (${created.category ?? 'BELGE'}).`,
        input.idempotencyKey,
      );
      const updated = await this.db.smsDispatchLog.update({
        where: { id: created.view.id },
        data: { status: dispatched.status, errorDetail: dispatched.errorDetail, provider: dispatched.provider },
      });
      await this.audit.record(
        request,
        dispatched.status === 'SENT' ? 'SMS_SENT' : 'SMS_DISPATCH_FAILED',
        { resourceId: updated.id },
      );
      return serializeSms(updated);
    }

    return created.view;
  }

  async exchangeToken(rawToken: string, response: Response) {
    const tokenHash = hashDriverToken(rawToken);
    const now = new Date();
    const link = await this.db.driverAccessLink.findUnique({ where: { tokenHash } });
    if (!link || link.revokedAt || link.expiresAt.getTime() <= now.getTime()) {
      throw new UnauthorizedException({ code: 'DRIVER_LINK_INVALID', message: 'Bağlantı geçersiz, iptal edilmiş veya süresi dolmuş.' });
    }
    if (link.exchangeCount >= link.maxExchanges) {
      throw new UnauthorizedException({ code: 'DRIVER_LINK_EXHAUSTED', message: 'Bu bağlantının maksimum kullanım sınırına ulaşıldı.' });
    }
    const rawSession = randomBytes(32).toString('base64url');
    const sessionHash = hashDriverToken(rawSession);

    await this.db.$transaction(async tx => {
      const exchanged = await tx.driverAccessLink.updateMany({
        where: { id: link.id, tokenHash, exchangeCount: link.exchangeCount,
          maxExchanges: { gt: link.exchangeCount }, revokedAt: null, expiresAt: { gt: new Date() } },
        data: {
          sessionHash,
          exchangedAt: link.exchangedAt ?? now,
          lastUsedAt: now,
          exchangeCount: { increment: 1 },
        },
      });
      if (!exchanged.count) throw new UnauthorizedException();
      await tx.auditLog.create({
        select: { id: true },
        data: {
          action: 'DRIVER_LINK_EXCHANGED',
          requestId: randomUUID(),
          organizationId: link.organizationId,
          resourceId: link.id,
        },
      });
    });

    const maxAgeMs = Math.max(0, link.expiresAt.getTime() - Date.now());
    response.cookie(DRIVER_SESSION_COOKIE, rawSession, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.isSecureCookie(),
      maxAge: maxAgeMs,
      path: '/api/v1/driver-portal',
    });

    return this.buildSessionState(link.id);
  }

  private async resolveSessionLink(request: ApiRequest): Promise<DriverAccessLink> {
    const rawSession = parseCookieValue(request.headers.cookie, DRIVER_SESSION_COOKIE);
    if (!rawSession) {
      throw new UnauthorizedException({ code: 'DRIVER_SESSION_MISSING', message: 'Sürücü oturumu bulunamadı. Lütfen bağlantıyı tekrar açın.' });
    }
    const sessionHash = hashDriverToken(rawSession);
    const link = await this.db.driverAccessLink.findUnique({ where: { sessionHash } });
    if (!link || link.revokedAt || link.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException({ code: 'DRIVER_SESSION_EXPIRED', message: 'Sürücü oturumunun süresi dolmuş veya iptal edilmiş.' });
    }
    return link;
  }

  private async buildSessionState(linkId: string) {
    const link = await this.db.driverAccessLink.findUniqueOrThrow({
      where: { id: linkId },
      include: {
        trip: {
          select: {
            id: true,
            reference: true,
            status: true,
            vehiclePlate: true,
            trailerPlate: true,
            driverName: true,
            plannedPickup: true,
            plannedDelivery: true,
            snapshot: true,
          },
        },
      },
    });
    const [events, docLinks] = await Promise.all([
      this.db.driverTripEvent.findMany({
        where: { organizationId: link.organizationId, tripId: link.tripId },
        orderBy: [{ occurredAtUtc: 'asc' }, { createdAt: 'asc' }],
      }),
      this.db.document.findMany({
        where: {
          organizationId: link.organizationId,
          category: { in: ['LOADING_PHOTO', 'UNLOADING_PHOTO', 'POD', 'CMR', 'OTHER'] },
          links: { some: { entityKind: 'TRIP', entityId: link.tripId } },
        },
        include: {
          versions: { orderBy: { versionNumber: 'desc' }, take: 1 },
        },
        take: 40,
      }),
    ]);

    const snap = (link.trip.snapshot ?? {}) as Record<string, unknown>;
    const waiting = computeDriverWaitingIntervals(events);

    return driverPortalSessionStateSchema.parse({
      linkId: link.id,
      expiresAt: link.expiresAt.toISOString(),
      trip: {
        id: link.trip.id,
        reference: link.trip.reference,
        status: link.trip.status,
        vehiclePlate: link.trip.vehiclePlate,
        trailerPlate: link.trip.trailerPlate,
        driverName: link.trip.driverName,
        originCity: String(snap.originCity ?? ''),
        originCountry: String(snap.originCountry ?? ''),
        destinationCity: String(snap.destinationCity ?? ''),
        destinationCountry: String(snap.destinationCountry ?? ''),
        cargo: String(snap.cargo ?? ''),
        weightKg: Number(snap.weightKg ?? 0),
        plannedPickup: link.trip.plannedPickup.toISOString(),
        plannedDelivery: link.trip.plannedDelivery.toISOString(),
      },
      events: events.map(serializeEvent),
      documents: docLinks
        .filter(d => d.versions[0])
        .map(d => {
          const v = d.versions[0];
          return driverPortalDocumentViewSchema.parse({
            id: d.id,
            category: d.category,
            originalFileName: v.originalFileName,
            mimeType: v.mimeType,
            sizeBytes: v.sizeBytes,
            scanStatus: v.scanStatus,
            quarantined: v.quarantined,
            createdAt: v.createdAt.toISOString(),
          });
        }),
      waitingIntervals: waiting.intervals,
      totalWaitingMinutes: waiting.totalMinutes,
      legalNotice: DRIVER_LEGAL_NOTICE_TR,
    });
  }

  async getSessionState(request: ApiRequest) {
    const link = await this.resolveSessionLink(request);
    await this.db.driverAccessLink.update({
      where: { id: link.id },
      data: { lastUsedAt: new Date() },
    });
    return this.buildSessionState(link.id);
  }

  async recordEvent(request: ApiRequest, input: z.infer<typeof driverTripEventInputSchema>) {
    const link = await this.resolveSessionLink(request);
    return this.db.$transaction(async tx => {
      const existing = await tx.driverTripEvent.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: link.organizationId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (existing) {
        if (existing.accessLinkId !== link.id || existing.eventType !== input.eventType || existing.epodId) {
          throw new ConflictException({ code: 'DRIVER_EVENT_KEY_CONFLICT' });
        }
        return serializeEvent(existing);
      }
      if (input.documentId && !await tx.documentLink.findFirst({
        where: { organizationId: link.organizationId, entityKind: 'TRIP', entityId: link.tripId,
          documentId: input.documentId },
        select: { id: true },
      })) throw new NotFoundException();


      const occurredAt = new Date(input.occurredAtUtc);
      const geoAllowed = input.geoConsentGiven && input.geoLat !== undefined && input.geoLng !== undefined;

      // Compute incremental waiting interval when closing pickup/delivery/manual wait
      let waitingMinutes: number | null = null;
      if (input.eventType === 'LOADING_COMPLETE' || input.eventType === 'DELIVERY_COMPLETE' || input.eventType === 'WAITING_END') {
        const startType = input.eventType === 'LOADING_COMPLETE'
          ? 'ARRIVED_PICKUP'
          : input.eventType === 'DELIVERY_COMPLETE'
            ? 'ARRIVED_DELIVERY'
            : 'WAITING_START';
        const startEvent = await tx.driverTripEvent.findFirst({
          where: {
            organizationId: link.organizationId,
            tripId: link.tripId,
            eventType: startType,
          },
          orderBy: { occurredAtUtc: 'asc' },
        });
        if (startEvent && occurredAt.getTime() >= startEvent.occurredAtUtc.getTime()) {
          waitingMinutes = Math.max(0, Math.round((occurredAt.getTime() - startEvent.occurredAtUtc.getTime()) / 60_000));
        }
      }

      const created = await tx.driverTripEvent.create({
        data: {
          id: randomUUID(),
          organizationId: link.organizationId,
          tripId: link.tripId,
          accessLinkId: link.id,
          idempotencyKey: input.idempotencyKey,
          eventType: input.eventType,
          occurredAtUtc: occurredAt,
          note: input.note ?? null,
          geoConsentGiven: geoAllowed,
          geoLat: geoAllowed ? input.geoLat! : null,
          geoLng: geoAllowed ? input.geoLng! : null,
          geoAccuracyM: geoAllowed ? (input.geoAccuracyM ?? null) : null,
          documentId: input.documentId ?? null,
          waitingMinutes,
        },
      });

      // Mirror wait interval into any open WaitDisputeCase for CPIE / PR-04 visibility (idempotent)
      if (waitingMinutes !== null && waitingMinutes > 0) {
        const dispute = await tx.waitDisputeCase.findFirst({
          where: { organizationId: link.organizationId, tripId: link.tripId, status: { in: ['DRAFT', 'EVIDENCE_COLLECTED', 'SUBMITTED', 'UNDER_REVIEW'] } },
          orderBy: { createdAt: 'desc' },
        });
        if (dispute) {
          const eventStart = new Date(occurredAt.getTime() - waitingMinutes * 60_000);
          await tx.waitDisputeEvent.create({
            data: {
              id: randomUUID(),
              organizationId: link.organizationId,
              disputeId: dispute.id,
              eventKind: 'WAIT_STOP',
              waitKind: input.eventType === 'LOADING_COMPLETE' ? 'LOADING_WAIT' : input.eventType === 'DELIVERY_COMPLETE' ? 'UNLOADING_WAIT' : 'OTHER',
              occurredAtUtc: eventStart,
              endAtUtc: occurredAt,
              durationMinutes: waitingMinutes,
              countsAsLegalRest: false,
              partyRole: 'CARRIER',
              note: `Sürücü portalı kaydı (${input.eventType})`,
              actorId: link.createdById,
            },
          });
        }
      }

      await tx.auditLog.create({
        select: { id: true },
        data: {
          action: 'DRIVER_EVENT_RECORDED',
          requestId: request.requestId ?? randomUUID(),
          organizationId: link.organizationId,
          resourceId: created.id,
        },
      });
      await tx.driverAccessLink.update({ where: { id: link.id }, data: { lastUsedAt: new Date() } });
      return serializeEvent(created);
    });
  }

  async uploadDocument(request: ApiRequest, input: z.infer<typeof driverPortalDocumentMetaSchema>) {
    const link = await this.resolveSessionLink(request);
    const bytes = Buffer.from(input.base64Content, 'base64');
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOCUMENT_UPLOAD_BYTES) {
      throw new BadRequestException({ code: 'INVALID_FILE_SIZE', message: 'Dosya boyutu 1 bayt ile 10 MB arasında olmalıdır.' });
    }
    const magic = validateFileMagicBytes(bytes, input.mimeType);
    if (!magic.valid) {
      throw new BadRequestException({ code: 'INVALID_FILE_TYPE', message: 'Dosya içeriği bildirilen dosya türüyle uyuşmuyor.' });
    }

    const isUuidKey = z.uuid().safeParse(input.idempotencyKey).success;
    const existingIdem = isUuidKey
      ? await this.db.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId: link.organizationId,
              scope: 'driver-portal-upload',
              requestKey: input.idempotencyKey,
            },
          },
        })
      : null;
    if (existingIdem) {
      const existingDoc = await this.db.document.findFirst({
        where: { id: existingIdem.resourceId, organizationId: link.organizationId,
          links: { some: { entityKind: 'TRIP', entityId: link.tripId } } },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (existingDoc?.versions[0]) {
        const v = existingDoc.versions[0];
        return driverPortalDocumentViewSchema.parse({
          id: existingDoc.id,
          category: existingDoc.category,
          originalFileName: v.originalFileName,
          mimeType: v.mimeType,
          sizeBytes: v.sizeBytes,
          scanStatus: v.scanStatus,
          quarantined: v.quarantined,
          createdAt: v.createdAt.toISOString(),
        });
      }
    }

    const scan = await this.scanner.scan(bytes, input.mimeType);
    if (scan.scanStatus === 'INFECTED') {
      throw new BadRequestException({ code: 'FILE_INFECTED', message: 'Dosya güvenlik taramasından geçemedi.' });
    }

    const storageKey = buildRandomStorageKey(link.organizationId, input.mimeType);
    await this.storage.put(storageKey, bytes, input.mimeType);
    const contentHash = sha256Hex(bytes);
    const docId = randomUUID();
    const versionId = randomUUID();

    const doc = await this.db.$transaction(async tx => {
      const created = await tx.document.create({
        data: {
          id: docId,
          organizationId: link.organizationId,
          category: input.category,
          title: input.originalFileName.slice(0, 120),
          status: 'ACTIVE',
          verificationStatus: 'UNVERIFIED',
          createdById: link.createdById,
          currentVersionNumber: 1,
          versions: {
            create: {
              id: versionId,
              versionNumber: 1,
              originalFileName: input.originalFileName.slice(0, 160),
              mimeType: input.mimeType,
              sizeBytes: bytes.byteLength,
              contentHash,
              storageProvider: this.storage.providerId,
              storageKey,
              scanStatus: scan.scanStatus,
              quarantined: scan.quarantined,
              scanDetail: scan.detail,
              scannedAt: scan.scannedAt,
              uploadedById: link.createdById,
            },
          },
          links: {
            create: {
              id: randomUUID(),
              entityKind: 'TRIP',
              entityId: link.tripId,
            },
          },
        },
        include: { versions: true },
      });
      if (isUuidKey) {
        await tx.documentIdempotencyKey.create({
          data: {
            id: randomUUID(),
            organizationId: link.organizationId,
            scope: 'driver-portal-upload',
            requestKey: input.idempotencyKey,
            resourceId: docId,
          },
        });
      }
      await recordMeterEvent(tx, {
        organizationId: link.organizationId,
        userId: link.createdById,
        idempotencyKey: `meter:storage:doc:${docId}`,
        category: 'storage',
        units: Number((bytes.byteLength / (1024 * 1024)).toFixed(4)),
        unitLabel: 'MB',
        rateMinor: null,
        currency: null,
        basis: 'measured',
        source: 'driver-portal-upload',
        sourceDate: new Date().toISOString(),
        isSharedOverhead: false,
      });
      return created;
    });

    const v = doc.versions[0];
    return driverPortalDocumentViewSchema.parse({
      id: doc.id,
      category: doc.category,
      originalFileName: v.originalFileName,
      mimeType: v.mimeType,
      sizeBytes: v.sizeBytes,
      scanStatus: v.scanStatus,
      quarantined: v.quarantined,
      createdAt: v.createdAt.toISOString(),
    });
  }

  async recordDeliveryProof(request: ApiRequest, input: z.infer<typeof driverPortalDeliveryProofSchema>) {
    const link = await this.resolveSessionLink(request);
    return this.db.$transaction(async tx => {
      const existingEvent = await tx.driverTripEvent.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: link.organizationId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (existingEvent) {
        if (existingEvent.accessLinkId !== link.id || !existingEvent.epodId) {
          throw new ConflictException({ code: 'DRIVER_EVENT_KEY_CONFLICT' });
        }
        return { epodId: existingEvent.epodId, eventId: existingEvent.id, deduplicated: true };
      }

      if (input.photoDocumentIds.length > 0) {
        const count = await tx.documentLink.count({
          where: {
            organizationId: link.organizationId,
            entityKind: 'TRIP',
            entityId: link.tripId,
            documentId: { in: input.photoDocumentIds },
          },
        });
        if (count !== new Set(input.photoDocumentIds).size) {
          throw new NotFoundException({ code: 'PHOTO_NOT_FOUND', message: 'Fotoğraf belgesi bu sefere bağlı değil.' });
        }
      }

      const geoAllowed = input.geoConsentGiven && input.geoLat !== undefined && input.geoLng !== undefined;
      const deliveredAt = new Date(input.deliveredAtUtc);
      const prev = await tx.epodRecord.findFirst({
        where: { organizationId: link.organizationId, tripId: link.tripId, stopSequence: 1, isCurrent: true },
      });
      if (prev) {
        await tx.epodRecord.update({ where: { id: prev.id }, data: { isCurrent: false } });
      }
      const epodId = randomUUID();
      await tx.epodRecord.create({
        data: {
          id: epodId,
          organizationId: link.organizationId,
          tripId: link.tripId,
          stopSequence: 1,
          revisionNumber: prev ? prev.revisionNumber + 1 : 1,
          isCurrent: true,
          parentEpodId: prev?.id ?? null,
          deliveryStatus: input.deliveryStatus,
          verificationStatus: 'UNVERIFIED',
          recipientName: input.recipientName,
          recipientRole: input.recipientRole,
          deliveredAtUtc: deliveredAt,
          deliveredQuantity: input.deliveredQuantity ?? null,
          damagedQuantity: input.damagedQuantity ?? null,
          missingQuantity: input.missingQuantity ?? null,
          reservations: input.reservations ?? null,
          remarks: input.remarks ?? null,
          geoConsentGiven: geoAllowed,
          geoLat: geoAllowed ? input.geoLat! : null,
          geoLng: geoAllowed ? input.geoLng! : null,
          geoAccuracyM: geoAllowed ? (input.geoAccuracyM ?? null) : null,
          recordedById: link.createdById,
          ...(input.photoDocumentIds.length > 0
            ? {
                photos: {
                  create: input.photoDocumentIds.map((documentId, i) => ({
                    id: randomUUID(),
                    documentId,
                    caption: 'Teslimat fotoğrafı',
                    sortOrder: i,
                  })),
                },
              }
            : {}),
        },
      });

      const arrival = await tx.driverTripEvent.findFirst({
        where: { organizationId: link.organizationId, tripId: link.tripId, eventType: 'ARRIVED_DELIVERY' },
        orderBy: { occurredAtUtc: 'asc' },
      });
      const waitingMinutes = arrival && deliveredAt.getTime() >= arrival.occurredAtUtc.getTime()
        ? Math.max(0, Math.round((deliveredAt.getTime() - arrival.occurredAtUtc.getTime()) / 60_000))
        : null;

      const ev = await tx.driverTripEvent.create({
        data: {
          id: randomUUID(),
          organizationId: link.organizationId,
          tripId: link.tripId,
          accessLinkId: link.id,
          idempotencyKey: input.idempotencyKey,
          eventType: 'DELIVERY_COMPLETE',
          occurredAtUtc: deliveredAt,
          note: input.remarks ?? `Teslim alan: ${input.recipientName}`,
          geoConsentGiven: geoAllowed,
          geoLat: geoAllowed ? input.geoLat! : null,
          geoLng: geoAllowed ? input.geoLng! : null,
          geoAccuracyM: geoAllowed ? (input.geoAccuracyM ?? null) : null,
          epodId,
          waitingMinutes,
        },
      });

      await tx.auditLog.create({
        select: { id: true },
        data: {
          action: 'DRIVER_EVENT_RECORDED',
          requestId: request.requestId ?? randomUUID(),
          organizationId: link.organizationId,
          resourceId: epodId,
        },
      });
      return { epodId, eventId: ev.id, deduplicated: false };
    });
  }
}

@Controller('driver-portal')
class DriverPortalController {
  constructor(private readonly service: DriverPortalService) {}

  @Get('trips/:tripId/links')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, result: driverAccessLinkViewSchema.array() })
  listLinks(@Req() req: ApiRequest, @Param('tripId', new SchemaPipe(z.uuid())) tripId: string) {
    return this.service.listTripLinks(req, tripId);
  }

  @Post('links')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, body: createDriverAccessLinkSchema, result: driverAccessLinkCreatedSchema, status: 201 })
  createLink(@Req() req: ApiRequest, @Body(new SchemaPipe(createDriverAccessLinkSchema)) input: z.infer<typeof createDriverAccessLinkSchema>) {
    return this.service.createLink(req, input);
  }

  @Post('links/:id/revoke')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, result: driverAccessLinkViewSchema })
  revokeLink(@Req() req: ApiRequest, @Param('id', new SchemaPipe(z.uuid())) id: string) {
    return this.service.revokeLink(req, id);
  }

  @Get('sms-logs')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, result: smsDispatchLogViewSchema.array() })
  listSmsLogs(@Req() req: ApiRequest) {
    const tripId = typeof req.query.tripId === 'string' && z.uuid().safeParse(req.query.tripId).success
      ? req.query.tripId
      : undefined;
    return this.service.listSmsLogs(req, tripId);
  }

  @Post('sms-document')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, body: sendDocumentSmsSchema, result: smsDispatchLogViewSchema, status: 201 })
  sendDocSms(@Req() req: ApiRequest, @Body(new SchemaPipe(sendDocumentSmsSchema)) input: z.infer<typeof sendDocumentSmsSchema>) {
    return this.service.sendDocumentSmsSandbox(req, input);
  }

  @Post('exchange')
  exchange(
    @Body(new SchemaPipe(driverTokenExchangeSchema)) input: z.infer<typeof driverTokenExchangeSchema>,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.service.exchangeToken(input.token, response);
  }

  @Get('session')
  getSession(@Req() req: ApiRequest) {
    return this.service.getSessionState(req);
  }

  @Post('events')
  recordEvent(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverTripEventInputSchema)) input: z.infer<typeof driverTripEventInputSchema>,
  ) {
    return this.service.recordEvent(req, input);
  }

  @Post('documents')
  uploadDocument(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverPortalDocumentMetaSchema)) input: z.infer<typeof driverPortalDocumentMetaSchema>,
  ) {
    return this.service.uploadDocument(req, input);
  }

  @Post('delivery-proof')
  recordProof(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverPortalDeliveryProofSchema)) input: z.infer<typeof driverPortalDeliveryProofSchema>,
  ) {
    return this.service.recordDeliveryProof(req, input);
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, OperationsStoreModule, AuditLogsModule],
  controllers: [DriverPortalController],
  providers: [DriverPortalService],
  exports: [DriverPortalService],
})
export class DriverPortalModule {}
