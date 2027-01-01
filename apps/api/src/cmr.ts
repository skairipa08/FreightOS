import {marketBidTerms,marketTerms} from '@freightos/contracts';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AmendCmrInput,
  CancelCmrInput,
  CmrDocumentView,
  CmrParticulars,
  CmrRevisionView,
  CreateCmrFromTripInput,
  CreateCmrInput,
  ElectronicSignatureRecordView,
  IssueCmrInput,
  SignCmrInput,
} from '@freightos/contracts';
import {
  cmrParticularsSchema,
  storedTripSnapshotSchema,
} from '@freightos/contracts';
import {
  assertCmrTransition,
  buildAmendedCmrRevision,
  cloneCmrParticularsSnapshot,
  computeCmrRevisionContentHash,
  computeCmrSignedLifecycleStatus,
  evaluateEcmrLegalStatus,
} from '@freightos/documents';
import type {
  CmrDocument,
  CmrRevision,
  ElectronicSignatureRecord,
  Prisma,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { istanbulDate } from './istanbul-time';
import { AuditLogs } from './audit-logs';
import { permits } from './authorization';
import { generateCmrPdf } from './cmr-pdf';
import type { ApiRequest } from './http';
import { Memberships } from './memberships';
import { operationConflict, OperationsStore } from './operations-store';

function redactParticularsForViewer(particulars: CmrParticulars): CmrParticulars {
  return {
    ...particulars,
    carrierChargesAndTerms: '[REDACTED]',
    agreedFreightAmount: null,
    agreedFreightCurrency: null,
    cashOnDeliveryAmount: null,
    cashOnDeliveryCurrency: null,
    declaredValueAmount: null,
    declaredValueCurrency: null,
  };
}

function serializeSignature(row: ElectronicSignatureRecord): ElectronicSignatureRecordView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    cmrId: row.cmrId,
    cmrRevisionId: row.cmrRevisionId,
    epodId: row.epodId,
    documentVersionId: row.documentVersionId,
    targetContentHash: row.targetContentHash,
    signerPartyRole: row.signerPartyRole,
    signerName: row.signerName,
    signerAuthority: row.signerAuthority,
    signerUserId: row.signerUserId,
    signatureMethod: row.signatureMethod,
    providerId: row.providerId,
    providerVerificationStatus: row.providerVerificationStatus,
    consentStatement: row.consentStatement,
    drawnSvgOrDataRef: row.drawnSvgOrDataRef,
    signedAtUtc: row.signedAtUtc.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeRevision(
  row: CmrRevision & { signatures?: ElectronicSignatureRecord[] },
  redactFinancials: boolean,
): CmrRevisionView {
  const parsed = cmrParticularsSchema.parse(row.particulars);
  return {
    id: row.id,
    cmrId: row.cmrId,
    revisionNumber: row.revisionNumber,
    particulars: redactFinancials ? redactParticularsForViewer(parsed) : parsed,
    contentHash: row.contentHash,
    amendmentReason: row.amendmentReason,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    ...(row.signatures ? { signatures: row.signatures.map(serializeSignature) } : {}),
  };
}

type FullCmrRow = CmrDocument & {
  revisions: Array<CmrRevision & { signatures: ElectronicSignatureRecord[] }>;
};

function serializeCmr(row: FullCmrRow, redactFinancials: boolean): CmrDocumentView {
  const currentRev = row.revisions.find(r => r.revisionNumber === row.currentRevision) ?? row.revisions[0];
  const currentParticulars = cmrParticularsSchema.parse(currentRev.particulars);
  const legalEvaluation = evaluateEcmrLegalStatus({
    lifecycleStatus: row.status,
    isInternational: row.isInternational,
    originCountry: row.originCountry,
    destinationCountry: row.destinationCountry,
    art5ProcedureAgreed: row.art5ProcedureAgreed,
    particulars: currentParticulars,
    signaturesOnCurrentRevision: currentRev.signatures.map(s => ({
      signerPartyRole: s.signerPartyRole,
      signatureMethod: s.signatureMethod,
      providerVerificationStatus: s.providerVerificationStatus,
    })),
  });

  return {
    id: row.id,
    organizationId: row.organizationId,
    tripId: row.tripId,
    freightId: row.freightId,
    bookingId: row.bookingId,
    documentId: row.documentId,
    cmrNumber: row.cmrNumber,
    status: row.status,
    legalValidityStatus: row.legalValidityStatus,
    locale: row.locale,
    currentRevision: row.currentRevision,
    art5ProcedureAgreed: row.art5ProcedureAgreed,
    art5AgreementAt: row.art5AgreementAt?.toISOString() ?? null,
    isInternational: row.isInternational,
    originCountry: row.originCountry,
    destinationCountry: row.destinationCountry,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelledReason: row.cancelledReason,
    version: row.version,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    revisions: row.revisions.map(r => serializeRevision(r, redactFinancials)),
    legalEvaluation,
  };
}

@Injectable()
export class CmrService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    private readonly memberships: Memberships,
  ) {}

  private async loadCmrWithPartyAccess(
    tx: Prisma.TransactionClient,
    request: ApiRequest,
    cmrId: string,
  ) {
    const scope = request.scope!;
    const cmr = await tx.cmrDocument.findUnique({
      where: { id: cmrId },
      include: {
        booking: {
          include: {
            listing: { select: { organizationId: true } },
          },
        },
        revisions: {
          orderBy: { revisionNumber: 'asc' },
          include: {
            signatures: { orderBy: { signedAtUtc: 'asc' } },
          },
        },
      },
    });
    if (!cmr) {
      await this.audit.denied(request, cmrId);
      throw new NotFoundException();
    }

    const isOwnerOrg = cmr.organizationId === scope.organizationId;
    const isConfirmedCounterparty = Boolean(
      cmr.booking
      && cmr.booking.status === 'CONFIRMED'
      && (cmr.booking.carrierId === scope.organizationId || cmr.booking.listing.organizationId === scope.organizationId),
    );
    if (!isOwnerOrg && !isConfirmedCounterparty) {
      await this.audit.denied(request, cmrId);
      throw new NotFoundException();
    }

    return { cmr, isOwnerOrg, isConfirmedCounterparty };
  }

  async listCmrs(request: ApiRequest, tripId?: string) {
    const scope = request.scope!;
    const redact = scope.role === 'VIEWER';
    const rows = await this.store.db.cmrDocument.findMany({
      where: {
        ...this.store.scoped(request),
        ...(tripId ? { tripId } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 50,
      include: {
        revisions: {
          orderBy: { revisionNumber: 'asc' },
          include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
        },
      },
    });
    return rows.map(row => serializeCmr(row, redact));
  }

  async getCmr(request: ApiRequest, cmrId: string) {
    const scope = request.scope!;
    return this.store.db.$transaction(async tx => {
      const { cmr } = await this.loadCmrWithPartyAccess(tx, request, cmrId);
      return serializeCmr(cmr, scope.role === 'VIEWER');
    }, { isolationLevel: 'RepeatableRead' });
  }

  async createCmr(request: ApiRequest, input: CreateCmrInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const trip = await tx.trip.findUnique({
        where: { organizationId_id: { organizationId, id: input.tripId } },
      });
      if (!trip) throw new NotFoundException();
      if (await tx.sharedPlan.findUnique({where:{tripId:trip.id}})) {
        operationConflict('USE_BOOKING_CMR','Çoklu seferde taşıma işinden belge oluşturun.');
      }
      if (input.freightId) {
        const freight = await tx.freightListing.findUnique({
          where: { organizationId_id: { organizationId, id: input.freightId } },
          select: { id: true },
        });
        if (!freight) throw new NotFoundException();
      }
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

      const particulars = cloneCmrParticularsSnapshot(input.particulars);
      const contentHash = computeCmrRevisionContentHash(particulars);
      const legal = evaluateEcmrLegalStatus({
        lifecycleStatus: 'DRAFT',
        isInternational: input.isInternational,
        originCountry: input.originCountry,
        destinationCountry: input.destinationCountry,
        art5ProcedureAgreed: input.art5ProcedureAgreed,
        particulars,
        signaturesOnCurrentRevision: [],
      });

      const cmrId = randomUUID();
      const cmrNumber = `CMR-${new Date().getUTCFullYear()}-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;

      const created = await tx.cmrDocument.create({
        data: {
          id: cmrId,
          organizationId,
          tripId: trip.id,
          freightId: input.freightId ?? trip.freightId,
          bookingId: input.bookingId ?? null,
          cmrNumber,
          status: 'DRAFT',
          legalValidityStatus: legal.legalValidityStatus,
          locale: input.locale,
          currentRevision: 1,
          art5ProcedureAgreed: input.art5ProcedureAgreed,
          art5AgreementAt: input.art5ProcedureAgreed ? new Date() : null,
          isInternational: input.isInternational,
          originCountry: input.originCountry.toUpperCase(),
          destinationCountry: input.destinationCountry.toUpperCase(),
          createdById: request.scope!.userId,
          revisions: {
            create: {
              id: randomUUID(),
              revisionNumber: 1,
              particulars: particulars as unknown as Prisma.InputJsonValue,
              contentHash,
              createdById: request.scope!.userId,
            },
          },
        },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'asc' },
            include: { signatures: true },
          },
        },
      });

      await this.audit.record(request, 'CMR_CREATED', { resourceId: created.id }, tx);
      return serializeCmr(created, request.scope!.role === 'VIEWER');
    });
  }

  async createCmrFromTrip(request: ApiRequest, tripId: string, input: CreateCmrFromTripInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const trip = await tx.trip.findUnique({
        where: { organizationId_id: { organizationId, id: tripId } },
        include: {
          organization: { select: { id: true, name: true, city: true, country: true, registrationNumber: true } },
          freight: true,
          vehicle: { select: { plate: true } },
          trailer: { select: { plate: true } },
          driver: { select: { firstName: true, lastName: true } },
        },
      });
      if (!trip) throw new NotFoundException();

      const shared=await tx.sharedPlan.findUnique({where:{tripId:trip.id},select:{id:true,state:true}});
      if(shared?.state==='RELEASED')throw new NotFoundException();
      if(shared&&!input.bookingId)operationConflict('BOOKING_REQUIRED','Taşıma işini seçin.');
      const booking = input.bookingId
        ? await tx.transportBooking.findFirst({
            where: {
              id: input.bookingId,carrierId:organizationId,status:'CONFIRMED',
              ...(shared?{assignments:{some:{planId:shared.id}}}:{freightId:trip.freightId}),
            },
            include: {
              listing: {
                include: {
                  organization: { select: { id: true, name: true, city: true, country: true, registrationNumber: true } },
                },
              },
            },
          })
        : await tx.transportBooking.findFirst({
            where: {
              carrierId: organizationId,
              freightId: trip.freightId,
              status: 'CONFIRMED',
            },
            include: {
              listing: {
                include: {
                  organization: { select: { id: true, name: true, city: true, country: true, registrationNumber: true } },
                },
              },
            },
          });

      if (input.bookingId && !booking) throw new NotFoundException();

      const frozen=shared&&booking?booking.snapshot as {listing:unknown;terms:unknown}:null;
      const cargo=frozen?marketTerms.parse(frozen.listing):null;
      const bid=frozen?marketBidTerms.parse(frozen.terms):null;
      const snap=cargo&&bid?{...cargo,cargo:cargo.category,agreedFreight:{amount:bid.price,currency:bid.currency}}
        :storedTripSnapshotSchema.parse(trip.snapshot);
      const listingTerms = (cargo??booking?.listing.terms ?? {}) as {
        originAddress?: string | null;
        destinationAddress?: string | null;
        adr?: boolean;
        pallets?: number | null;
        volumeM3?: number | null;
        conditions?: string | null;
      };

      const todayYmd = istanbulDate();
      const originCountry = snap.originCountry.toUpperCase();
      const destinationCountry = snap.destinationCountry.toUpperCase();
      const isInternational = originCountry !== destinationCountry;

      const shipperOrg = booking?.listing.organization;
      const baseParticulars: CmrParticulars = cmrParticularsSchema.parse({
        placeOfIssue: trip.organization.city ?? snap.originCity,
        dateOfIssue: todayYmd,
        consignor: {
          name: shipperOrg?.name ?? 'Consignor',
          address: listingTerms.originAddress ?? snap.originCity,
          city: shipperOrg?.city ?? snap.originCity,
          country: shipperOrg?.country ?? originCountry,
          taxOrRegNo: shipperOrg?.registrationNumber ?? '',
        },
        carrier: {
          name: trip.organization.name,
          address: trip.organization.city ?? snap.originCity,
          city: trip.organization.city ?? snap.originCity,
          country: trip.organization.country ?? originCountry,
          taxOrRegNo: trip.organization.registrationNumber ?? '',
        },
        placeOfTakingOver: `${snap.originCity}, ${originCountry}`,
        dateOfTakingOver: (bid?.pickupAt??trip.plannedPickup.toISOString()).slice(0, 10),
        placeOfDelivery: `${snap.destinationCity}, ${destinationCountry}`,
        consignee: {
          name: 'Consignee',
          address: listingTerms.destinationAddress ?? snap.destinationCity,
          city: snap.destinationCity,
          country: destinationCountry,
        },
        goodsNatureAndMethodOfPacking: snap.cargo,
        numberOfPackages: cargo?.shipment?.lines.reduce((n,l)=>n+l.quantity,0)??listingTerms.pallets ?? 1,
        marksAndNumbers: `TRIP-${trip.reference}`,
        grossWeightKg: snap.weightKg,
        volumeM3: listingTerms.volumeM3 ?? null,
        carrierChargesAndTerms: snap.agreedFreight
          ? `Agreed freight ${snap.agreedFreight.amount} ${snap.agreedFreight.currency}`
          : 'Standard CMR carriage terms',
        customsAndFormalitiesInstructions: isInternational ? 'Standard export/import customs clearance' : 'Domestic carriage',
        cmrConventionParamountStatement: true,
        dangerousGoods: {
          isDangerousGoods: Boolean(listingTerms.adr),
        },
        agreedFreightAmount: snap.agreedFreight?.amount ?? trip.freight.rateAmount.toFixed(2),
        agreedFreightCurrency: (snap.agreedFreight?.currency ?? trip.freight.currency) as CmrParticulars['agreedFreightCurrency'],
        specialAgreements: listingTerms.conditions ?? '',
        reservationsAndObservations: '',
        attachedDocumentsList: [],
        vehicleRegistrationPlate: trip.vehicle.plate,
        trailerRegistrationPlate: trip.trailer?.plate ?? null,
        driverName: `${trip.driver.firstName} ${trip.driver.lastName}`,
      });

      const mergedParticulars = cmrParticularsSchema.parse({
        ...baseParticulars,
        ...(input.overrides ?? {}),
        consignor: { ...baseParticulars.consignor, ...(input.overrides?.consignor ?? {}) },
        carrier: { ...baseParticulars.carrier, ...(input.overrides?.carrier ?? {}) },
        consignee: { ...baseParticulars.consignee, ...(input.overrides?.consignee ?? {}) },
        dangerousGoods: { ...baseParticulars.dangerousGoods, ...(input.overrides?.dangerousGoods ?? {}) },
      });

      const contentHash = computeCmrRevisionContentHash(mergedParticulars);
      const legal = evaluateEcmrLegalStatus({
        lifecycleStatus: 'DRAFT',
        isInternational,
        originCountry,
        destinationCountry,
        art5ProcedureAgreed: input.art5ProcedureAgreed,
        particulars: mergedParticulars,
        signaturesOnCurrentRevision: [],
      });

      const cmrId = randomUUID();
      const cmrNumber = `CMR-${new Date().getUTCFullYear()}-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;

      const created = await tx.cmrDocument.create({
        data: {
          id: cmrId,
          organizationId,
          tripId: trip.id,
          freightId: shared?booking!.freightId:trip.freightId,
          bookingId: booking?.id ?? null,
          cmrNumber,
          status: 'DRAFT',
          legalValidityStatus: legal.legalValidityStatus,
          locale: input.locale,
          currentRevision: 1,
          art5ProcedureAgreed: input.art5ProcedureAgreed,
          art5AgreementAt: input.art5ProcedureAgreed ? new Date() : null,
          isInternational,
          originCountry,
          destinationCountry,
          createdById: request.scope!.userId,
          revisions: {
            create: {
              id: randomUUID(),
              revisionNumber: 1,
              particulars: mergedParticulars as unknown as Prisma.InputJsonValue,
              contentHash,
              createdById: request.scope!.userId,
            },
          },
        },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'asc' },
            include: { signatures: true },
          },
        },
      });

      await this.audit.record(request, 'CMR_CREATED', { resourceId: created.id }, tx);
      return serializeCmr(created, request.scope!.role === 'VIEWER');
    });
  }

  async issueCmr(request: ApiRequest, cmrId: string, input: IssueCmrInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const current = await tx.cmrDocument.findUnique({
        where: { organizationId_id: { organizationId, id: cmrId } },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'asc' },
            include: { signatures: true },
          },
        },
      });
      if (!current) throw new NotFoundException();
      if (current.version !== input.version) {
        operationConflict('CMR_VERSION_CONFLICT', 'CMR başka bir işlemde güncellendi.');
      }
      try {
        assertCmrTransition(current.status, 'ISSUED');
      } catch {
        operationConflict('CMR_INVALID_TRANSITION', `CMR durumu ${current.status} -> ISSUED geçişine izin vermiyor.`);
      }

      const art5Agreed = input.art5ProcedureAgreed ?? current.art5ProcedureAgreed;
      const currentRev = current.revisions.find(r => r.revisionNumber === current.currentRevision)!;
      const legal = evaluateEcmrLegalStatus({
        lifecycleStatus: 'ISSUED',
        isInternational: current.isInternational,
        originCountry: current.originCountry,
        destinationCountry: current.destinationCountry,
        art5ProcedureAgreed: art5Agreed,
        particulars: cmrParticularsSchema.parse(currentRev.particulars),
        signaturesOnCurrentRevision: currentRev.signatures.map(s => ({
          signerPartyRole: s.signerPartyRole,
          signatureMethod: s.signatureMethod,
          providerVerificationStatus: s.providerVerificationStatus,
        })),
      });

      const updated = await tx.cmrDocument.update({
        where: { id: current.id },
        data: {
          status: 'ISSUED',
          art5ProcedureAgreed: art5Agreed,
          art5AgreementAt: art5Agreed ? (current.art5AgreementAt ?? new Date()) : null,
          legalValidityStatus: legal.legalValidityStatus,
          version: { increment: 1 },
        },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'asc' },
            include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
          },
        },
      });

      await this.audit.record(request, 'CMR_ISSUED', { resourceId: updated.id }, tx);
      return serializeCmr(updated, request.scope!.role === 'VIEWER');
    });
  }

  async amendCmr(request: ApiRequest, cmrId: string, input: AmendCmrInput) {
    const orgId = request.scope!.organizationId;
    try {
      return await this.store.write(request, 'dispatch', async (tx, organizationId) => {
        const existingIdem = await tx.cmrRevision.findUnique({
          where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
        });
        if (existingIdem) {
          if (existingIdem.cmrId !== cmrId) {
            operationConflict('CMR_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir CMR belgesinde kullanıldı.');
          }
          const existingCmr = await tx.cmrDocument.findUniqueOrThrow({
            where: { id: cmrId },
            include: {
              revisions: {
                orderBy: { revisionNumber: 'asc' },
                include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
              },
            },
          });
          return serializeCmr(existingCmr, request.scope!.role === 'VIEWER');
        }

        const existingDraftIdem = await tx.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId,
              scope: 'CMR_DRAFT_PATCH',
              requestKey: input.requestKey,
            },
          },
        });
        if (existingDraftIdem) {
          if (existingDraftIdem.resourceId !== cmrId) {
            operationConflict('CMR_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir CMR belgesinde kullanıldı.');
          }
          const existingCmr = await tx.cmrDocument.findUniqueOrThrow({
            where: { id: cmrId },
            include: {
              revisions: {
                orderBy: { revisionNumber: 'asc' },
                include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
              },
            },
          });
          return serializeCmr(existingCmr, request.scope!.role === 'VIEWER');
        }

        const current = await tx.cmrDocument.findUnique({
          where: { organizationId_id: { organizationId, id: cmrId } },
          include: {
            revisions: {
              orderBy: { revisionNumber: 'asc' },
              include: { signatures: true },
            },
          },
        });
        if (!current) throw new NotFoundException();
        if (current.version !== input.version) {
          operationConflict('CMR_VERSION_CONFLICT', 'CMR başka bir işlemde güncellendi.');
        }
        if (current.status === 'CANCELLED') {
          operationConflict('CMR_CANCELLED', 'İptal edilmiş CMR değiştirilemez.');
        }

        const art5Agreed = input.art5ProcedureAgreed ?? current.art5ProcedureAgreed;

        // In DRAFT, allow updating rev 1 in place; once ISSUED/PARTIALLY_SIGNED/SIGNED/AMENDED, MUST create new revision without carrying signatures!
        if (current.status === 'DRAFT') {
          await tx.documentIdempotencyKey.create({
            data: {
              id: randomUUID(),
              organizationId,
              scope: 'CMR_DRAFT_PATCH',
              requestKey: input.requestKey,
              resourceId: current.id,
            },
          });
          const particulars = cloneCmrParticularsSnapshot(input.particulars);
          const contentHash = computeCmrRevisionContentHash(particulars);
          const rev1 = current.revisions[0];
          await tx.cmrRevision.update({
            where: { id: rev1.id },
            data: {
              particulars: particulars as unknown as Prisma.InputJsonValue,
              contentHash,
              amendmentReason: input.amendmentReason,
            },
          });
          const legal = evaluateEcmrLegalStatus({
            lifecycleStatus: 'DRAFT',
            isInternational: current.isInternational,
            originCountry: current.originCountry,
            destinationCountry: current.destinationCountry,
            art5ProcedureAgreed: art5Agreed,
            particulars,
            signaturesOnCurrentRevision: [],
          });
          const updated = await tx.cmrDocument.update({
            where: { id: current.id },
            data: {
              art5ProcedureAgreed: art5Agreed,
              art5AgreementAt: art5Agreed ? (current.art5AgreementAt ?? new Date()) : null,
              legalValidityStatus: legal.legalValidityStatus,
              version: { increment: 1 },
            },
            include: {
              revisions: {
                orderBy: { revisionNumber: 'asc' },
                include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
              },
            },
          });
          return serializeCmr(updated, request.scope!.role === 'VIEWER');
        }

        const draft = buildAmendedCmrRevision({
          currentStatus: current.status,
          currentRevision: current.currentRevision,
          nextParticulars: input.particulars,
          amendmentReason: input.amendmentReason,
        });

        const legal = evaluateEcmrLegalStatus({
          lifecycleStatus: draft.nextStatus,
          isInternational: current.isInternational,
          originCountry: current.originCountry,
          destinationCountry: current.destinationCountry,
          art5ProcedureAgreed: art5Agreed,
          particulars: draft.particulars,
          signaturesOnCurrentRevision: [], // Never carry prior signatures forward!
        });

        await tx.cmrRevision.create({
          data: {
            id: randomUUID(),
            cmrId: current.id,
            organizationId,
            revisionNumber: draft.revisionNumber,
            requestKey: input.requestKey,
            particulars: draft.particulars as unknown as Prisma.InputJsonValue,
            contentHash: draft.contentHash,
            amendmentReason: draft.amendmentReason,
            createdById: request.scope!.userId,
          },
        });

        const updated = await tx.cmrDocument.update({
          where: { id: current.id },
          data: {
            status: draft.nextStatus,
            currentRevision: draft.revisionNumber,
            art5ProcedureAgreed: art5Agreed,
            art5AgreementAt: art5Agreed ? (current.art5AgreementAt ?? new Date()) : null,
            legalValidityStatus: legal.legalValidityStatus,
            version: { increment: 1 },
          },
          include: {
            revisions: {
              orderBy: { revisionNumber: 'asc' },
              include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
            },
          },
        });

        await this.audit.record(request, 'CMR_AMENDED', { resourceId: updated.id }, tx);
        return serializeCmr(updated, request.scope!.role === 'VIEWER');
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        const draftKey = await this.store.db.documentIdempotencyKey.findUnique({
          where: {
            organizationId_scope_requestKey: {
              organizationId: orgId,
              scope: 'CMR_DRAFT_PATCH',
              requestKey: input.requestKey,
            },
          },
        });
        if (draftKey) {
          if (draftKey.resourceId !== cmrId) {
            operationConflict('CMR_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir CMR belgesinde kullanıldı.');
          }
          const existingCmr = await this.store.db.cmrDocument.findUniqueOrThrow({
            where: { id: cmrId },
            include: {
              revisions: {
                orderBy: { revisionNumber: 'asc' },
                include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
              },
            },
          });
          return serializeCmr(existingCmr, request.scope!.role === 'VIEWER');
        }
        const revKey = await this.store.db.cmrRevision.findUnique({
          where: { organizationId_requestKey: { organizationId: orgId, requestKey: input.requestKey } },
        });
        if (revKey) {
          if (revKey.cmrId !== cmrId) {
            operationConflict('CMR_REQUEST_KEY_MISMATCH', 'İstek anahtarı başka bir CMR belgesinde kullanıldı.');
          }
          const existingCmr = await this.store.db.cmrDocument.findUniqueOrThrow({
            where: { id: cmrId },
            include: {
              revisions: {
                orderBy: { revisionNumber: 'asc' },
                include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
              },
            },
          });
          return serializeCmr(existingCmr, request.scope!.role === 'VIEWER');
        }
      }
      throw error;
    }
  }

  async cancelCmr(request: ApiRequest, cmrId: string, input: CancelCmrInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const current = await tx.cmrDocument.findUnique({
        where: { organizationId_id: { organizationId, id: cmrId } },
      });
      if (!current) throw new NotFoundException();
      if (current.version !== input.version) {
        operationConflict('CMR_VERSION_CONFLICT', 'CMR başka bir işlemde güncellendi.');
      }
      try {
        assertCmrTransition(current.status, 'CANCELLED');
      } catch {
        operationConflict('CMR_INVALID_TRANSITION', 'Bu CMR iptal edilemez.');
      }

      const updated = await tx.cmrDocument.update({
        where: { id: current.id },
        data: {
          status: 'CANCELLED',
          legalValidityStatus: 'DRAFT_NOT_VALID',
          cancelledAt: new Date(),
          cancelledReason: input.reason,
          version: { increment: 1 },
        },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'asc' },
            include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
          },
        },
      });

      await this.audit.record(request, 'CMR_CANCELLED', { resourceId: updated.id }, tx);
      return serializeCmr(updated, request.scope!.role === 'VIEWER');
    });
  }

  async signCmr(request: ApiRequest, cmrId: string, input: SignCmrInput) {
    const scope = request.scope!;
    if (!permits(scope.role, 'write')) {
      await this.audit.denied(request, cmrId);
      throw new ForbiddenException();
    }

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.store.db.$transaction(async tx => {
          const role = await this.memberships.role(scope.userId, scope.organizationId, tx);
          if (!role) throw new NotFoundException();
          if (!permits(role, 'write')) throw new ForbiddenException();

          const { cmr, isOwnerOrg } = await this.loadCmrWithPartyAccess(tx, request, cmrId);

          const existingSig = await tx.electronicSignatureRecord.findUnique({
            where: {
              organizationId_requestKey: {
                organizationId: cmr.organizationId,
                requestKey: input.requestKey,
              },
            },
          });
          if (existingSig) {
            if (existingSig.cmrId !== cmr.id) {
              operationConflict('SIGNATURE_REQUEST_KEY_MISMATCH', 'İmza istek anahtarı başka bir kayıtta kullanıldı.');
            }
            return serializeCmr(cmr, role === 'VIEWER');
          }

          if (cmr.version !== input.version) {
            operationConflict('CMR_VERSION_CONFLICT', 'CMR başka bir işlemde güncellendi.');
          }
          if (cmr.status === 'DRAFT' || cmr.status === 'CANCELLED') {
            operationConflict('CMR_CANNOT_SIGN_IN_STATUS', 'Taslak veya iptal edilmiş CMR imzalanamaz.');
          }

          // Verify counterparty role authority when signing via CONFIRMED booking
          if (cmr.booking && !isOwnerOrg) {
            const isShipper = cmr.booking.listing.organizationId === scope.organizationId;
            const isCarrier = cmr.booking.carrierId === scope.organizationId;
            if (isShipper && !isCarrier && (input.signerPartyRole === 'CARRIER' || input.signerPartyRole === 'DRIVER')) {
              throw new ForbiddenException();
            }
            if (isCarrier && !isShipper && input.signerPartyRole === 'CONSIGNOR') {
              throw new ForbiddenException();
            }
          }

          const currentRev = cmr.revisions.find(r => r.revisionNumber === cmr.currentRevision);
          if (!currentRev) throw new NotFoundException();

          const providerId =
            input.signatureMethod === 'QUALIFIED_ESIGNATURE'
              ? 'QUALIFIED_TSP_UNCONFIGURED'
              : input.signatureMethod === 'USER_APPROVAL'
                ? 'FREIGHTOS_INTERNAL_AUTH'
                : 'FREIGHTOS_DRAWN_PAD';

          const providerVerificationStatus =
            input.signatureMethod === 'QUALIFIED_ESIGNATURE'
              ? 'BLOCKED_EXTERNAL_PROVIDER'
              : input.signatureMethod === 'USER_APPROVAL'
                ? 'INTERNAL_USER_CONFIRMED'
                : 'VISUAL_CAPTURED';

          const ipRaw = request.ip ?? request.socket.remoteAddress ?? '';
          const ipAuditHash = ipRaw ? createHash('sha256').update(ipRaw).digest('hex') : null;

          const sig = await tx.electronicSignatureRecord.create({
            data: {
              id: randomUUID(),
              organizationId: cmr.organizationId,
              requestKey: input.requestKey,
              cmrId: cmr.id,
              cmrRevisionId: currentRev.id,
              targetContentHash: currentRev.contentHash,
              signerPartyRole: input.signerPartyRole,
              signerName: input.signerName,
              signerAuthority: input.signerAuthority,
              signerUserId: scope.userId,
              signatureMethod: input.signatureMethod,
              providerId,
              providerVerificationStatus,
              consentStatement: input.consentStatement,
              drawnSvgOrDataRef: input.drawnSvgOrDataRef ?? null,
              signedAtUtc: new Date(),
              ipAuditHash,
            },
          });

          const allSigsOnRev = [...currentRev.signatures, sig];
          const nextLifecycle = computeCmrSignedLifecycleStatus({
            currentStatus: cmr.status,
            signaturesOnCurrentRevision: allSigsOnRev.map(s => ({ signerPartyRole: s.signerPartyRole })),
          });
          const legal = evaluateEcmrLegalStatus({
            lifecycleStatus: nextLifecycle,
            isInternational: cmr.isInternational,
            originCountry: cmr.originCountry,
            destinationCountry: cmr.destinationCountry,
            art5ProcedureAgreed: cmr.art5ProcedureAgreed,
            particulars: cmrParticularsSchema.parse(currentRev.particulars),
            signaturesOnCurrentRevision: allSigsOnRev.map(s => ({
              signerPartyRole: s.signerPartyRole,
              signatureMethod: s.signatureMethod,
              providerVerificationStatus: s.providerVerificationStatus,
            })),
          });

          const updated = await tx.cmrDocument.update({
            where: { id: cmr.id },
            data: {
              status: nextLifecycle,
              legalValidityStatus: legal.legalValidityStatus,
              version: { increment: 1 },
            },
            include: {
              revisions: {
                orderBy: { revisionNumber: 'asc' },
                include: { signatures: { orderBy: { signedAtUtc: 'asc' } } },
              },
            },
          });

          await this.audit.record(
            request,
            'CMR_SIGNED',
            { organizationId: scope.organizationId, resourceId: updated.id },
            tx,
          );
          return serializeCmr(updated, role === 'VIEWER');
        }, { isolationLevel: 'Serializable' });
      } catch (error) {
        if ((error as { code?: string })?.code === 'P2034' && attempt < 3) {
          continue;
        }
        throw error;
      }
    }
  }

  async exportPdf(request: ApiRequest, cmrId: string) {
    const scope = request.scope!;
    const { cmr } = await this.store.db.$transaction(async tx => {
      const access = await this.loadCmrWithPartyAccess(tx, request, cmrId);
      await this.audit.record(
        request,
        'CMR_PDF_EXPORTED',
        { organizationId: scope.organizationId, resourceId: cmrId },
        tx,
      );
      return access;
    }, { isolationLevel: 'RepeatableRead' });

    const redact = scope.role === 'VIEWER';
    const dto = serializeCmr(cmr, redact);
    const currentRev = dto.revisions!.find(r => r.revisionNumber === dto.currentRevision) ?? dto.revisions![0];
    const pdfBuffer = await generateCmrPdf({
      cmr: dto,
      revision: currentRev,
      signatures: currentRev.signatures ?? [],
      redactCommercialAmounts: redact,
    });
    return {
      pdfBuffer,
      fileName: `${cmr.cmrNumber}-rev${currentRev.revisionNumber}.pdf`,
    };
  }
}
