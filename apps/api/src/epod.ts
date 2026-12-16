import {requireDelivery} from './driver-access';
import {progress} from './manifest-execution';
import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateEpodInput,
  EpodRecordView,
  VerifyEpodInput,
} from '@freightos/contracts';
import {
  canTransitionEpodVerification,
  canonicalJson,
  sha256Hex,
  validateEpodSubmission,
} from '@freightos/documents';
import type {
  ElectronicSignatureRecord,
  EpodPhoto,
  EpodRecord,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import type { ApiRequest } from './http';
import { operationConflict, OperationsStore } from './operations-store';

type FullEpodRow = EpodRecord & {
  photos?: EpodPhoto[];
  signatures?: ElectronicSignatureRecord[];
};

function serializeEpod(row: FullEpodRow): EpodRecordView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    tripId: row.tripId,
    stopSequence: row.stopSequence,
    revisionNumber: row.revisionNumber,
    isCurrent: row.isCurrent,
    parentEpodId: row.parentEpodId,
    documentId: row.documentId,
    deliveryStatus: row.deliveryStatus,
    verificationStatus: row.verificationStatus,
    recipientName: row.recipientName,
    recipientRole: row.recipientRole,
    deliveredAtUtc: row.deliveredAtUtc.toISOString(),
    expectedQuantity: row.expectedQuantity,
    deliveredQuantity: row.deliveredQuantity,
    damagedQuantity: row.damagedQuantity,
    missingQuantity: row.missingQuantity,
    unitLabel: row.unitLabel,
    reservations: row.reservations,
    remarks: row.remarks,
    geoConsentGiven: row.geoConsentGiven,
    geoLat: row.geoLat,
    geoLng: row.geoLng,
    geoAccuracyM: row.geoAccuracyM,
    version: row.version,
    recordedById: row.recordedById,
    verifiedById: row.verifiedById,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.photos
      ? {
          photos: row.photos.map(ph => ({
            id: ph.id,
            epodId: ph.epodId,
            documentId: ph.documentId,
            caption: ph.caption,
            sortOrder: ph.sortOrder,
            createdAt: ph.createdAt.toISOString(),
          })),
        }
      : {}),
    ...(row.signatures
      ? {
          signatures: row.signatures.map(s => ({
            id: s.id,
            organizationId: s.organizationId,
            cmrId: s.cmrId,
            cmrRevisionId: s.cmrRevisionId,
            epodId: s.epodId,
            documentVersionId: s.documentVersionId,
            targetContentHash: s.targetContentHash,
            signerPartyRole: s.signerPartyRole,
            signerName: s.signerName,
            signerAuthority: s.signerAuthority,
            signerUserId: s.signerUserId,
            signatureMethod: s.signatureMethod,
            providerId: s.providerId,
            providerVerificationStatus: s.providerVerificationStatus,
            consentStatement: s.consentStatement,
            drawnSvgOrDataRef: s.drawnSvgOrDataRef,
            signedAtUtc: s.signedAtUtc.toISOString(),
            createdAt: s.createdAt.toISOString(),
          })),
        }
      : {}),
  };
}

@Injectable()
export class EpodService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
  ) {}

  async listTripEpods(request: ApiRequest, tripId: string) {
    const trip = await this.store.db.trip.findFirst({
      where: { ...this.store.scoped(request), id: tripId },
      select: { id: true },
    });
    if (!trip) throw new NotFoundException();

    const rows = await this.store.db.epodRecord.findMany({
      where: { organizationId: request.scope!.organizationId, tripId },
      orderBy: [{ stopSequence: 'asc' }, { revisionNumber: 'desc' }],
      include: {
        photos: { orderBy: { sortOrder: 'asc' } },
        signatures: { orderBy: { signedAtUtc: 'asc' } },
      },
    });
    return rows.map(serializeEpod);
  }

  async recordEpod(request: ApiRequest, tripId: string, input: CreateEpodInput) {
    const validation = validateEpodSubmission(input);
    if (!validation.valid) {
      operationConflict(validation.errors[0], 'ePOD teslimat miktar, çekince veya konum izin kuralları geçersiz.');
    }

    return this.store.write(request, 'delivery-proof', async (tx, organizationId) => {
      const driver=request.scope!.role==='DRIVER';
      if(driver){
        const stop=await requireDelivery(tx,request,tripId,input.stopSequence);
        if(input.driverStop?.key!==stop.key||input.driverStop.version!==stop.version)
          operationConflict('STALE_VERSION','Durak değişti. Görevleri yenileyin.');
      }
      const trip = await tx.trip.findUnique({
        where: { organizationId_id: { organizationId, id: tripId } },
        select: { id: true, status: true },
      });
      if (!trip) throw new NotFoundException();
      if (trip.status === 'CANCELLED') {
        operationConflict('TRIP_CANCELLED', 'İptal edilmiş sefere ePOD eklenemez.');
      }

      if (input.signature) {
        const existingSig = await tx.electronicSignatureRecord.findUnique({
          where: {
            organizationId_requestKey: {
              organizationId,
              requestKey: input.signature.requestKey,
            },
          },
        });
        if (existingSig) {
          if (!existingSig.epodId) {
            operationConflict('SIGNATURE_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir kayıtta kullanıldı.');
          }
          const existingEpod = await tx.epodRecord.findUniqueOrThrow({
            where: { id: existingSig.epodId },
            include: {
              photos: { orderBy: { sortOrder: 'asc' } },
              signatures: { orderBy: { signedAtUtc: 'asc' } },
            },
          });
          if(driver && existingEpod.recordedById!==request.scope!.userId) throw new NotFoundException();
          if (existingEpod.tripId !== tripId || existingEpod.stopSequence !== input.stopSequence) {
            operationConflict('SIGNATURE_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir durakta kullanıldı.');
          }
          return serializeEpod(existingEpod);
        }
      }

      const shared=await tx.sharedPlan.findFirst({where:{organizationId,tripId},select:{state:true,snapshot:true,events:{select:{detail:true},orderBy:{version:'asc'}}}});
      if(shared){
        const current=progress(shared);
        const saved=shared.snapshot as {itinerary?:{key:string}[];search:{best:{order:string[]}}};
        const order=saved.itinerary?.map(s=>s.key)??saved.search.best.order;
        if(shared.state!=='RUNNING'||!order[current.next]?.startsWith('D')||input.stopSequence!==current.next+1||
          input.expectedQuantity!==current.remaining.reduce((a,b)=>a+b,0)||input.unitLabel!=='piece'||
          [input.deliveredQuantity,input.damagedQuantity,input.missingQuantity].some(n=>n!=null&&!Number.isInteger(n))){
          operationConflict('POD_STOP','Yalnız açık teslimat durağında kalan paket adedi için kanıt kaydedilebilir.');
        }
      }
      if (input.photos.length > 0) {
        const photoDocIds = [...new Set(input.photos.map(ph => ph.documentId))];
        const count = await tx.document.count({
          where: { organizationId, id: { in: photoDocIds },
            ...(driver?{createdById:request.scope!.userId,category:'UNLOADING_PHOTO',status:'ACTIVE',
            links:{some:{entityKind:'TRIP',entityId:tripId,stopSequence:input.stopSequence}}}:{}),
          },
        });
        if (count !== photoDocIds.length) throw new NotFoundException();
      }

      const previousCurrent = await tx.epodRecord.findFirst({
        where: {
          organizationId,
          tripId,
          stopSequence: input.stopSequence,
          isCurrent: true,
        },
      });

      if (previousCurrent) {
        await tx.epodRecord.update({
          where: { id: previousCurrent.id },
          data: { isCurrent: false },
        });
      }

      const nextRev = previousCurrent ? previousCurrent.revisionNumber + 1 : 1;
      const epodId = randomUUID();
      const targetContentHash = sha256Hex(
        canonicalJson({
          tripId,
          stopSequence: input.stopSequence,
          revisionNumber: nextRev,
          deliveryStatus: input.deliveryStatus,
          recipientName: input.recipientName,
          recipientRole: input.recipientRole,
          deliveredAtUtc: input.deliveredAtUtc,
          expectedQuantity: input.expectedQuantity ?? null,
          deliveredQuantity: input.deliveredQuantity ?? null,
          damagedQuantity: input.damagedQuantity ?? null,
          missingQuantity: input.missingQuantity ?? null,
          reservations: input.reservations ?? null,
        }),
      );

      await tx.epodRecord.create({
        data: {
          id: epodId,
          organizationId,
          tripId,
          stopSequence: input.stopSequence,
          revisionNumber: nextRev,
          isCurrent: true,
          parentEpodId: previousCurrent?.id ?? null,
          deliveryStatus: input.deliveryStatus,
          verificationStatus: validation.initialVerificationStatus, // Always starts UNVERIFIED
          recipientName: input.recipientName,
          recipientRole: input.recipientRole,
          deliveredAtUtc: new Date(input.deliveredAtUtc),
          expectedQuantity: input.expectedQuantity ?? null,
          deliveredQuantity: input.deliveredQuantity ?? null,
          damagedQuantity: input.damagedQuantity ?? null,
          missingQuantity: input.missingQuantity ?? null,
          unitLabel: input.unitLabel ?? null,
          reservations: input.reservations ?? null,
          remarks: input.remarks ?? null,
          geoConsentGiven: validation.sanitizedGeo.geoConsentGiven,
          geoLat: validation.sanitizedGeo.geoLat,
          geoLng: validation.sanitizedGeo.geoLng,
          geoAccuracyM: validation.sanitizedGeo.geoAccuracyM,
          recordedById: request.scope!.userId,
          ...(input.photos.length > 0
            ? {
                photos: {
                  create: input.photos.map(ph => ({
                    id: randomUUID(),
                    documentId: ph.documentId,
                    caption: ph.caption,
                    sortOrder: ph.sortOrder,
                  })),
                },
              }
            : {}),
        },
      });

      if (input.signature) {
        const ipRaw = request.ip ?? request.socket.remoteAddress ?? '';
        const ipAuditHash = ipRaw ? createHash('sha256').update(ipRaw).digest('hex') : null;
        await tx.electronicSignatureRecord.create({
          data: {
            id: randomUUID(),
            organizationId,
            requestKey: input.signature.requestKey,
            epodId,
            targetContentHash,
            signerPartyRole: 'CONSIGNEE',
            signerName: input.recipientName,
            signerAuthority: input.recipientRole,
            signerUserId: request.scope!.userId,
            signatureMethod: input.signature.signatureMethod,
            providerId:
              input.signature.signatureMethod === 'QUALIFIED_ESIGNATURE'
                ? 'QUALIFIED_TSP_UNCONFIGURED'
                : input.signature.signatureMethod === 'USER_APPROVAL'
                  ? 'FREIGHTOS_INTERNAL_AUTH'
                  : 'FREIGHTOS_DRAWN_PAD',
            providerVerificationStatus:
              input.signature.signatureMethod === 'QUALIFIED_ESIGNATURE'
                ? 'BLOCKED_EXTERNAL_PROVIDER'
                : input.signature.signatureMethod === 'USER_APPROVAL'
                  ? 'INTERNAL_USER_CONFIRMED'
                  : 'VISUAL_CAPTURED',
            consentStatement: input.signature.consentStatement,
            drawnSvgOrDataRef: input.signature.drawnSvgOrDataRef ?? null,
            signedAtUtc: new Date(),
            ipAuditHash,
          },
        });
      }

      const full = await tx.epodRecord.findUniqueOrThrow({
        where: { id: epodId },
        include: {
          photos: { orderBy: { sortOrder: 'asc' } },
          signatures: { orderBy: { signedAtUtc: 'asc' } },
        },
      });

      // NEVER automatically transition Trip.status to COMPLETED or DELIVERED here!
      await this.audit.record(request, 'EPOD_RECORDED', { resourceId: epodId }, tx);
      return serializeEpod(full);
    });
  }

  async verifyEpod(request: ApiRequest, tripId: string, epodId: string, input: VerifyEpodInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const current = await tx.epodRecord.findFirst({
        where: { id: epodId, tripId, organizationId },
      });
      if (!current) throw new NotFoundException();
      if (current.version !== input.version) {
        operationConflict('EPOD_VERSION_CONFLICT', 'ePOD kaydı başka bir işlemde güncellendi.');
      }
      if (!canTransitionEpodVerification(current.verificationStatus, input.verificationStatus)) {
        operationConflict(
          'EPOD_VERIFICATION_TRANSITION_INVALID',
          `${current.verificationStatus} -> ${input.verificationStatus} doğrulama geçişine izin verilmiyor.`,
        );
      }

      const updated = await tx.epodRecord.update({
        where: { id: current.id },
        data: {
          verificationStatus: input.verificationStatus,
          verifiedById: request.scope!.userId,
          verifiedAt: new Date(),
          ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
          version: { increment: 1 },
        },
        include: {
          photos: { orderBy: { sortOrder: 'asc' } },
          signatures: { orderBy: { signedAtUtc: 'asc' } },
        },
      });

      await this.audit.record(request, 'EPOD_VERIFIED', { resourceId: updated.id }, tx);
      return serializeEpod(updated);
    });
  }
}
