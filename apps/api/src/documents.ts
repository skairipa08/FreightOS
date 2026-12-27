import { observe } from './security-monitor';
import { enforce } from './billing-policy';
import { requireDelivery } from './driver-access';
import { manifestCommand } from './manifest-execution';
import {marketTerms,marketBidTerms} from '@freightos/contracts';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type {
  AnonymizeDocumentInput,
  CreateCustomerTrackingLinkInput,
  CreateDocumentInput,
  CreateDocumentShareInput,
  CreateDocumentVersionInput,
  CustomerTrackingLinkView,
  CustomerTrackingPublicView,
  DocumentCategory,
  DocumentEntityKind,
  DocumentLinkInput,
  DocumentLinkView,
  DocumentQuery,
  DocumentRetentionPolicyInput,
  DocumentRetentionPolicyView,
  DocumentShareView,
  DocumentVerificationInput,
  DocumentVersionView,
  DocumentView,
  QuarantineReleaseInput,
} from '@freightos/contracts';
import {
  MAX_DOCUMENT_UPLOAD_BYTES,
  sha256Hex,
  validateFileMagicBytes,
} from '@freightos/documents';
import {
  Prisma,
  type CustomerTrackingLink,
  type Document,
  type DocumentLink,
  type DocumentRetentionPolicy,
  type DocumentShare,
  type DocumentVersion,
} from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import { decimal } from './cpie';
import { reverseValueLedgerEventsForDocument } from './finance-evidence-rules';
import { recordMeterEvent } from './unit-economics';
import { CONFIG, type Config } from './config';
import type { ApiRequest } from './http';
import { Memberships } from './memberships';
import { operationConflict, OperationsStore } from './operations-store';
import {
  buildRandomStorageKey,
  ClamAvDaemonScanner,
  ClamAvLocalScanner,
  LocalPrivateStorageProvider,
  UnconfiguredMalwareScanner, safeAttachmentName,
} from './storage-provider';

export const VIEWER_RESTRICTED_DOCUMENT_CATEGORIES: ReadonlySet<DocumentCategory> = new Set([
  'INVOICE',
  'FUEL_RECEIPT',
  'TOLL_RECEIPT',
  'TRANSPORT_CONTRACT',
]);

export const VIEWER_RESTRICTED_ENTITY_KINDS: ReadonlySet<DocumentEntityKind> = new Set([
  'FINANCE_ENTRY',
  'INVOICE',
]);

export function isViewerRestrictedDocument(
  category: DocumentCategory,
  links: ReadonlyArray<{ entityKind: DocumentEntityKind }>,
): boolean {
  if (VIEWER_RESTRICTED_DOCUMENT_CATEGORIES.has(category)) return true;
  return links.some(l => VIEWER_RESTRICTED_ENTITY_KINDS.has(l.entityKind));
}

export function sanitizeDownloadFileName(raw: string): string {
  const ascii = raw
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
  return ascii && ascii !== '.' && ascii !== '..' ? ascii : 'document.bin';
}

export function hashOpaqueToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function serializeDocumentVersion(row: DocumentVersion): DocumentVersionView {
  return {
    id: row.id,
    documentId: row.documentId,
    versionNumber: row.versionNumber,
    originalFileName: row.originalFileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    contentHash: row.contentHash,
    storageProvider: row.storageProvider,
    scanStatus: row.scanStatus,
    quarantined: row.quarantined,
    quarantineReleasedAt: row.quarantineReleasedAt?.toISOString() ?? null,
    quarantineReleasedById: row.quarantineReleasedById,
    scanDetail: row.scanDetail,
    scannedAt: row.scannedAt?.toISOString() ?? null,
    uploadedById: row.uploadedById,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeDocumentLink(row: DocumentLink): DocumentLinkView {
  return {
    id: row.id,
    documentId: row.documentId,
    entityKind: row.entityKind,
    entityId: row.entityId,
    stopSequence: row.stopSequence,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeDocumentShare(row: DocumentShare): DocumentShareView {
  return {
    id: row.id,
    documentId: row.documentId,
    ownerOrgId: row.ownerOrgId,
    targetOrgId: row.targetOrgId,
    bookingId: row.bookingId,
    tripId: row.tripId,
    allowDownload: row.allowDownload,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokedById: row.revokedById,
    grantedById: row.grantedById,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeDocument(
  row: Document & {
    versions?: DocumentVersion[];
    links?: DocumentLink[];
    shares?: DocumentShare[];
  },
): DocumentView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    category: row.category,
    title: row.title,
    documentNumber: row.documentNumber,
    issuingAuthority: row.issuingAuthority,
    issueDate: row.issueDate ? row.issueDate.toISOString().slice(0, 10) : null,
    validFrom: row.validFrom ? row.validFrom.toISOString().slice(0, 10) : null,
    validUntil: row.validUntil ? row.validUntil.toISOString().slice(0, 10) : null,
    status: row.status,
    verificationStatus: row.verificationStatus,
    verificationSourceLevel: row.verificationSourceLevel,
    verifiedById: row.verifiedById,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    verificationNote: row.verificationNote,
    verifiedAmount: row.verifiedAmount ? row.verifiedAmount.toFixed(4) : null,
    verifiedCurrency: row.verifiedCurrency,
    verifiedTaxBasis: row.verifiedTaxBasis,
    currentVersionNumber: row.currentVersionNumber,
    containsPersonalData: row.containsPersonalData,
    retentionUntil: row.retentionUntil?.toISOString() ?? null,
    anonymizedAt: row.anonymizedAt?.toISOString() ?? null,
    version: row.version,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.versions ? { versions: row.versions.map(serializeDocumentVersion) } : {}),
    ...(row.links ? { links: row.links.map(serializeDocumentLink) } : {}),
    ...(row.shares ? { shares: row.shares.map(serializeDocumentShare) } : {}),
  };
}

export function serializeRetentionPolicy(row: DocumentRetentionPolicy): DocumentRetentionPolicyView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    category: row.category,
    retentionDays: row.retentionDays,
    anonymizePersonalDataAfterDays: row.anonymizePersonalDataAfterDays,
    legalBasisNote: row.legalBasisNote,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeTrackingLink(row: CustomerTrackingLink): CustomerTrackingLinkView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    tripId: row.tripId,
    bookingId:row.bookingId,
    allowEpodSummary: row.allowEpodSummary,
    allowCmrStatus: row.allowCmrStatus,
    redactFinancials: row.redactFinancials,
    redactDriverIdentity: row.redactDriverIdentity,
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    private readonly memberships: Memberships,
    private readonly storage: LocalPrivateStorageProvider,
    private readonly scanner: UnconfiguredMalwareScanner,
    @Optional() @Inject(CONFIG) private readonly config?: Config,
    @Optional() private readonly clamAvScanner?: ClamAvLocalScanner,
    @Optional() private readonly clamAvDaemonScanner?: ClamAvDaemonScanner,
  ) {}

  private isProductionMode(): boolean {
    return this.config?.nodeEnv === 'production' || process.env.NODE_ENV === 'production';
  }

  private activeScanner() {
    const mode = this.config?.documents.malwareScannerMode;
    return mode === 'CLAMAV_DAEMON' && this.clamAvDaemonScanner
      ? this.clamAvDaemonScanner
      : mode === 'CLAMAV_LOCAL' && this.clamAvScanner
        ? this.clamAvScanner
        : this.scanner;
  }

  private assertOperationalUploadAllowed(): void {
    if (this.isProductionMode() && !(this.config?.documents.operationalDocumentsEnabled ?? false)) {
      throw new ForbiddenException({
        code: 'OPERATIONAL_DOCUMENTS_BLOCKED_IN_PRODUCTION',
        message: 'Üretim pilotunda zararlı yazılım tarayıcısı ve güvenlik kapısı doğrulanmadan gerçek belge yükleme açılamaz.',
      });
    }
  }

  async assertLinkTargetOwned(
    tx: Prisma.TransactionClient,
    organizationId: string,
    link: DocumentLinkInput,
  ): Promise<void> {
    switch (link.entityKind) {
      case 'ORGANIZATION':
        if (link.entityId !== organizationId) throw new NotFoundException();
        return;
      case 'VEHICLE': {
        const v = await tx.vehicle.findFirst({
          where: { id: link.entityId, organizationId, type: { not: 'TRAILER' } },
          select: { id: true },
        });
        if (!v) throw new NotFoundException();
        return;
      }
      case 'TRAILER': {
        const v = await tx.vehicle.findFirst({
          where: { id: link.entityId, organizationId, type: 'TRAILER' },
          select: { id: true },
        });
        if (!v) throw new NotFoundException();
        return;
      }
      case 'DRIVER': {
        const d = await tx.driver.findUnique({
          where: { organizationId_id: { organizationId, id: link.entityId } },
          select: { id: true },
        });
        if (!d) throw new NotFoundException();
        return;
      }
      case 'FREIGHT': {
        const f = await tx.freightListing.findUnique({
          where: { organizationId_id: { organizationId, id: link.entityId } },
          select: { id: true },
        });
        if (!f) throw new NotFoundException();
        return;
      }
      case 'BOOKING': {
        const b = await tx.transportBooking.findFirst({
          where: {
            id: link.entityId,
            OR: [{ carrierId: organizationId }, { listing: { organizationId } }],
          },
          select: { id: true },
        });
        if (!b) throw new NotFoundException();
        return;
      }
      case 'TRIP':
      case 'TRIP_STOP': {
        const t = await tx.trip.findUnique({
          where: { organizationId_id: { organizationId, id: link.entityId } },
          select: { id: true },
        });
        if (!t) throw new NotFoundException();
        return;
      }
      case 'FINANCE_ENTRY': {
        const fe = await tx.financeEntry.findUnique({
          where: { organizationId_id: { organizationId, id: link.entityId } },
          select: { id: true },
        });
        if (!fe) throw new NotFoundException();
        return;
      }
      case 'INVOICE': {
        const inv = await tx.documentInvoice.findUnique({
          where: { organizationId_id: { organizationId, id: link.entityId } },
          select: { id: true },
        });
        if (!inv) throw new NotFoundException();
        return;
      }
      case 'WAIT_DISPUTE': {
        const wd = await tx.waitDisputeCase.findUnique({
          where: { organizationId_id: { organizationId, id: link.entityId } },
          select: { id: true },
        });
        if (!wd) throw new NotFoundException();
        return;
      }
    }
  }

  async resolveAccessibleDocument(
    tx: Prisma.TransactionClient,
    request: ApiRequest,
    documentId: string,
    opts: { requireOwnerOrg?: boolean } = {},
  ) {
    const scope = request.scope!;
    const doc = await tx.document.findUnique({
      where: { id: documentId },
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
        links: true,
        shares: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!doc) {
      await this.audit.denied(request, documentId);
      throw new NotFoundException();
    }

    const isOwner = doc.organizationId === scope.organizationId;
    let activeShare: DocumentShare | null = null;

    if (!isOwner) {
      if (opts.requireOwnerOrg) {
        await this.audit.denied(request, documentId);
        throw new NotFoundException();
      }
      const now = new Date();
      for (const share of doc.shares) {
        if (share.revokedAt !== null) continue;
        if (share.expiresAt && share.expiresAt <= now) continue;
        if (share.targetOrgId === scope.organizationId) {
          activeShare = share;
          break;
        }
        if (share.targetOrgId === null && share.bookingId) {
          const booking = await tx.transportBooking.findFirst({
            where: {
              id: share.bookingId,
              status: 'CONFIRMED',
              OR: [{ carrierId: scope.organizationId }, { listing: { organizationId: scope.organizationId } }],
            },
            select: { id: true },
          });
          if (booking) {
            activeShare = share;
            break;
          }
        }
      }
      if (!activeShare) {
        await this.audit.denied(request, documentId);
        throw new NotFoundException();
      }
    }

    if (scope.role === 'VIEWER' && isViewerRestrictedDocument(doc.category, doc.links)) {
      await this.audit.denied(request, documentId);
      throw new ForbiddenException();
    }

    return { doc, isOwner, activeShare };
  }

  async listDocuments(request: ApiRequest, query: DocumentQuery) {
    const scope = request.scope!;
    if (scope.role === 'VIEWER') {
      if (
        (query.category && VIEWER_RESTRICTED_DOCUMENT_CATEGORIES.has(query.category))
        || (query.entityKind && VIEWER_RESTRICTED_ENTITY_KINDS.has(query.entityKind))
      ) {
        await this.audit.denied(request);
        throw new ForbiddenException();
      }
    }

    const now = new Date();
    const andFilters: Prisma.DocumentWhereInput[] = [];
    if (query.category) andFilters.push({ category: query.category });
    if (query.entityKind || query.entityId) {
      andFilters.push({
        links: {
          some: {
            ...(query.entityKind ? { entityKind: query.entityKind } : {}),
            ...(query.entityId ? { entityId: query.entityId } : {}),
          },
        },
      });
    }
    if (scope.role === 'VIEWER') {
      andFilters.push({
        category: { notIn: [...VIEWER_RESTRICTED_DOCUMENT_CATEGORIES] },
        links: { none: { entityKind: { in: [...VIEWER_RESTRICTED_ENTITY_KINDS] } } },
      });
    }
    const where: Prisma.DocumentWhereInput = {
      ...this.store.scoped(request),
      ...(query.status ? { status: query.status } : {}),
      ...(query.verificationStatus ? { verificationStatus: query.verificationStatus } : {}),
      ...(andFilters.length > 0 ? { AND: andFilters } : {}),
      ...(query.expiringWithinDays
        ? {
            validUntil: {
              lte: new Date(now.getTime() + query.expiringWithinDays * 86_400_000),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { documentNumber: { contains: query.search, mode: 'insensitive' } },
              { issuingAuthority: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.DocumentOrderByWithRelationInput[] =
      query.sort === 'oldest'
        ? [{ createdAt: 'asc' }, { id: 'asc' }]
        : query.sort === 'validUntil'
          ? [{ validUntil: 'asc' }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'asc' }];

    const [rows, total] = await this.store.db.$transaction([
      this.store.db.document.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          versions: { orderBy: { versionNumber: 'desc' }, take: 5 },
          links: true,
          shares: { where: { revokedAt: null } },
        },
      }),
      this.store.db.document.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });

    return {
      items: rows.map(serializeDocument),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getDocument(request: ApiRequest, documentId: string) {
    return this.store.db.$transaction(async tx => {
      const { doc, isOwner } = await this.resolveAccessibleDocument(tx, request, documentId);
      await this.audit.record(
        request,
        'DOCUMENT_VIEWED',
        { organizationId: request.scope!.organizationId, resourceId: doc.id },
        tx,
      );
      return serializeDocument({
        ...doc,
        shares: isOwner ? doc.shares : undefined,
      });
    }, { isolationLevel: 'RepeatableRead' });
  }

  async createDocument(request: ApiRequest, input: CreateDocumentInput) {
    this.assertOperationalUploadAllowed();
    return this.store.write(request, 'delivery-proof', async (tx, organizationId) => {
      if(request.scope!.role==='DRIVER'){
        const [link]=input.links;
        if(input.category!=='UNLOADING_PHOTO'||!input.mimeType.startsWith('image/')||input.links.length!==1||link.entityKind!=='TRIP')
          throw new NotFoundException();
        await requireDelivery(tx,request,link.entityId,link.stopSequence);
      }
      for (const link of input.links) {
        await this.assertLinkTargetOwned(tx, organizationId, link);
      }

      const policy = await tx.documentRetentionPolicy.findUnique({
        where: { organizationId_category: { organizationId, category: input.category } },
      });
      const now = new Date();
      const retentionUntil = policy
        ? new Date(now.getTime() + policy.retentionDays * 86_400_000)
        : null;

      const docId = randomUUID();
      const versionId = randomUUID();
      const placeholderKey = `pending/${organizationId}/${docId}/${versionId}`;

      const doc = await tx.document.create({
        data: {
          id: docId,
          organizationId,
          category: input.category,
          title: input.title,
          documentNumber: input.documentNumber ?? null,
          issuingAuthority: input.issuingAuthority ?? null,
          issueDate: input.issueDate ? new Date(input.issueDate) : null,
          validFrom: input.validFrom ? new Date(input.validFrom) : null,
          validUntil: input.validUntil ? new Date(input.validUntil) : null,
          status: 'PENDING_UPLOAD',
          verificationStatus: 'UNVERIFIED',
          verificationSourceLevel: 'NONE',
          currentVersionNumber: 0,
          containsPersonalData: input.containsPersonalData,
          retentionUntil,
          createdById: request.scope!.userId,
          versions: {
            create: {
              id: versionId,
              versionNumber: 1,
              originalFileName: input.originalFileName.slice(0, 255),
              mimeType: input.mimeType,
              sizeBytes: 0,
              contentHash: '0'.repeat(64),
              storageProvider: this.storage.providerId,
              storageKey: placeholderKey,
              scanStatus: 'QUARANTINED',
              quarantined: true,
              uploadedById: request.scope!.userId,
            },
          },
          ...(input.links.length > 0
            ? {
                links: {
                  create: input.links.map(l => ({
                    id: randomUUID(),
                    entityKind: l.entityKind,
                    entityId: l.entityId,
                    stopSequence: l.stopSequence ?? null,
                    stopKey: l.stopSequence ?? 0,
                  })),
                },
              }
            : {}),
        },
        include: { versions: true, links: true, shares: true },
      });

      await this.audit.record(request, 'DOCUMENT_CREATED', { resourceId: doc.id }, tx);
      const version = doc.versions[0];
      return {
        document: serializeDocument(doc),
        version: serializeDocumentVersion(version),
        uploadPath: `/api/v1/documents/${doc.id}/versions/${version.id}/upload`,
      };
    });
  }

  async createVersion(request: ApiRequest, documentId: string, input: CreateDocumentVersionInput) {
    this.assertOperationalUploadAllowed();
    return this.store.write(request, 'write', async (tx, organizationId) => {
      const doc = await tx.document.findUnique({
        where: { organizationId_id: { organizationId, id: documentId } },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!doc) throw new NotFoundException();
      if (doc.status === 'CANCELLED' || doc.status === 'ANONYMIZED') {
        operationConflict('DOCUMENT_IMMUTABLE', 'İptal edilmiş veya anonimleştirilmiş belgeye yeni sürüm eklenemez.');
      }

      const nextVersionNum = (doc.versions[0]?.versionNumber ?? doc.currentVersionNumber) + 1;
      const versionId = randomUUID();
      const placeholderKey = `pending/${organizationId}/${doc.id}/${versionId}`;

      const version = await tx.documentVersion.create({
        data: {
          id: versionId,
          documentId: doc.id,
          organizationId,
          versionNumber: nextVersionNum,
          originalFileName: input.originalFileName.slice(0, 255),
          mimeType: input.mimeType,
          sizeBytes: 0,
          contentHash: '0'.repeat(64),
          storageProvider: this.storage.providerId,
          storageKey: placeholderKey,
          scanStatus: 'QUARANTINED',
          quarantined: true,
          uploadedById: request.scope!.userId,
        },
      });

      const refreshed = await tx.document.findUniqueOrThrow({
        where: { id: doc.id },
        include: { versions: { orderBy: { versionNumber: 'desc' } }, links: true, shares: true },
      });

      return {
        document: serializeDocument(refreshed),
        version: serializeDocumentVersion(version),
        uploadPath: `/api/v1/documents/${doc.id}/versions/${version.id}/upload`,
      };
    });
  }

  async uploadVersion(
    request: ApiRequest,
    documentId: string,
    versionId: string,
    bodyBytes: Buffer | Uint8Array,
    contentTypeHeader?: string,
  ) {
    this.assertOperationalUploadAllowed();
    const scope = request.scope!;
    const bytes = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes);
    if (!bytes || bytes.byteLength === 0) {
      throw new BadRequestException({ fields: ['body'] });
    }
    if (bytes.byteLength > MAX_DOCUMENT_UPLOAD_BYTES) {
      throw new ConflictException({ code: 'FILE_TOO_LARGE', message: 'Dosya 10 MB sınırını aşıyor.' });
    }

    // First verify document & pending version ownership before writing to disk
    const existingVersion = await this.store.db.documentVersion.findFirst({
      where: { id: versionId, documentId, organizationId: scope.organizationId,
        ...(scope.role==='DRIVER'?{uploadedById:scope.userId,document:{createdById:scope.userId,category:'UNLOADING_PHOTO'}}:{}),
      },
      include: { document: true },
    });
    if (!existingVersion) {
      await this.audit.denied(request, documentId);
      throw new NotFoundException();
    }
    if (existingVersion.document.status === 'CANCELLED' || existingVersion.document.status === 'ANONYMIZED') {
      operationConflict('DOCUMENT_IMMUTABLE', 'Belge durumu dosya yüklemeye izin vermiyor.');
    }
    if (!existingVersion.storageKey.startsWith('pending/')) {
      operationConflict('DOCUMENT_VERSION_IMMUTABLE', 'Yüklenmiş belge sürümü değiştirilemez; yeni sürüm oluşturun.');
    }

    if (
      contentTypeHeader
      && !['application/octet-stream', existingVersion.mimeType.toLowerCase()].includes(contentTypeHeader.split(';')[0].trim().toLowerCase())
    ) {
      throw new BadRequestException({ fields: ['Content-Type'] });
    }

    const magicCheck = validateFileMagicBytes(bytes, existingVersion.mimeType);
    if (!magicCheck.valid) {
      throw new BadRequestException({ fields: ['file'] });
    }

    const contentHash = sha256Hex(bytes);
    const storageKey = buildRandomStorageKey(scope.organizationId, existingVersion.mimeType);
    const scanResult = await this.activeScanner().scan(bytes, existingVersion.mimeType);
    if (scanResult.scanStatus === 'INFECTED') observe('MALWARE_DETECTED', request.requestId);
    else if (scanResult.quarantined) observe('SCAN_UNAVAILABLE', request.requestId);

    await this.storage.put(storageKey, bytes, existingVersion.mimeType);

    try {
      return await this.store.write(request, 'delivery-proof', async (tx, organizationId) => {
        if(scope.role==='DRIVER'){
          const link=await tx.documentLink.findFirst({where:{organizationId,documentId,entityKind:'TRIP'}});
          if(!link)throw new NotFoundException();
          await requireDelivery(tx,request,link.entityId,link.stopSequence);
        }
        await enforce(tx, request, 'storage', bytes.byteLength);
        const versionRow = await tx.documentVersion.findFirst({
          where: { id: versionId, documentId, organizationId },
        });
        if (!versionRow || !versionRow.storageKey.startsWith('pending/')) {
          operationConflict('DOCUMENT_VERSION_IMMUTABLE', 'Belge sürümü başka bir işlemde güncellendi.');
        }

        const updatedVersion = await tx.documentVersion.update({
          where: { id: versionId },
          data: {
            sizeBytes: bytes.byteLength,
            contentHash,
            storageProvider: this.storage.providerId,
            storageKey,
            scanStatus: scanResult.scanStatus,
            quarantined: scanResult.quarantined,
            scanDetail: scanResult.detail,
            scannedAt: scanResult.scannedAt,
          },
        });

        const updatedDoc = await tx.document.update({
          where: { id: documentId },
          data: {
            status: 'ACTIVE',
            currentVersionNumber: versionRow.versionNumber,
            // Never auto-verify uploaded documents! Clear financial verification metadata on every new version.
            verificationStatus: 'UNVERIFIED',
            verificationSourceLevel: 'NONE',
            verifiedById: null,
            verifiedAt: null,
            verificationNote: null,
            verifiedAmount: null,
            verifiedCurrency: null,
            verifiedTaxBasis: null,
            version: { increment: 1 },
          },
          include: {
            versions: { orderBy: { versionNumber: 'desc' } },
            links: true,
            shares: true,
          },
        });

        await reverseValueLedgerEventsForDocument(
          tx,
          organizationId,
          documentId,
          scope.userId,
          'DOCUMENT_VERSION_SUPERSEDED',
          async evId => {
            await this.audit.record(request, 'VALUE_EVENT_REVERSED', { resourceId: evId }, tx);
          },
        );
        await this.audit.record(request, 'DOCUMENT_UPLOADED', { resourceId: documentId }, tx);
        await recordMeterEvent(tx, {
          idempotencyKey: `storage:${organizationId}:${versionId}`,
          organizationId,
          userId: scope.userId,
          category: 'storage',
          units: bytes.byteLength,
          unitLabel: 'byte',
          rateMinor: null,
          currency: null,
          basis: 'measured',
          source: `storage:${this.storage.providerId}`,
          sourceDate: new Date().toISOString(),
          isSharedOverhead: false,
        });
        return {
          document: serializeDocument(updatedDoc),
          version: serializeDocumentVersion(updatedVersion),
        };
      });
    } catch (error) {
      // Orphan file cleanup on DB rollback/failure
      await this.storage.delete(storageKey).catch(() => undefined);
      throw error;
    }
  }

  async verifyDocument(request: ApiRequest, documentId: string, input: DocumentVerificationInput) {
    return this.store.write(request, 'documents-verify', async (tx, organizationId) => {
      const doc = await tx.document.findUnique({
        where: { organizationId_id: { organizationId, id: documentId } },
        include: { links: { select: { entityKind: true, entityId: true } } },
      });
      if (!doc) throw new NotFoundException();
      if (doc.version !== input.version) {
        operationConflict('DOCUMENT_VERSION_CONFLICT', 'Belge başka bir işlemde güncellendi.');
      }
      if (doc.status === 'PENDING_UPLOAD' || doc.currentVersionNumber < 1) {
        operationConflict('DOCUMENT_NOT_UPLOADED', 'Dosyası yüklenmemiş belge doğrulanamaz.');
      }
      if (doc.status === 'CANCELLED' || doc.status === 'ANONYMIZED') {
        operationConflict('DOCUMENT_IMMUTABLE', 'İptal edilmiş veya anonimleştirilmiş belge doğrulanamaz.');
      }

      const FINANCIAL_EVIDENCE_CATEGORIES = new Set<string>([
        'INVOICE',
        'TRANSPORT_CONTRACT',
        'WAYBILL',
        'FUEL_RECEIPT',
        'TOLL_RECEIPT',
        'OTHER',
      ]);
      const FINANCIAL_EVIDENCE_ENTITY_KINDS = new Set<string>([
        'FREIGHT',
        'BOOKING',
        'TRIP',
        'INVOICE',
        'FINANCE_ENTRY',
        'WAIT_DISPUTE',
      ]);

      const settingFinancialMeta =
        input.verifiedAmount !== undefined && input.verifiedAmount !== null &&
        input.verifiedCurrency !== undefined && input.verifiedCurrency !== null &&
        input.verifiedTaxBasis !== undefined && input.verifiedTaxBasis !== null;
      const clearingFinancialMeta =
        input.verificationStatus !== 'VERIFIED' ||
        input.verifiedAmount === null ||
        input.verifiedCurrency === null ||
        input.verifiedTaxBasis === null;

      if (settingFinancialMeta) {
        if (input.verificationStatus !== 'VERIFIED' || input.verificationSourceLevel === 'NONE') {
          operationConflict('INVALID_VERIFICATION_PROVENANCE', 'Finansal doğrulama yalnızca VERIFIED ve geçerli doğrulama kaynağı ile yapılabilir.');
        }
        if (!FINANCIAL_EVIDENCE_CATEGORIES.has(doc.category)) {
          operationConflict('INVALID_FINANCIAL_EVIDENCE_CATEGORY', 'Bu belge kategorisi finansal kanıt tutarı doğrulaması için uygun değildir.');
        }
        if (!doc.links.some(l => FINANCIAL_EVIDENCE_ENTITY_KINDS.has(l.entityKind))) {
          operationConflict('EVIDENCE_NOT_LINKED_TO_TRANSACTION', 'Finansal tutar doğrulanmadan önce belge bir yük, rezervasyon, sefer veya fatura kaydına bağlanmalıdır.');
        }
        const amt = decimal(input.verifiedAmount!);
        if (amt.lte(0)) {
          operationConflict('INVALID_VERIFIED_AMOUNT', 'Doğrulanmış tutar sıfırdan büyük olmalıdır.');
        }
      }

      const updated = await tx.document.update({
        where: { id: doc.id },
        data: {
          verificationStatus: input.verificationStatus,
          verificationSourceLevel: input.verificationSourceLevel,
          verifiedById: request.scope!.userId,
          verifiedAt: new Date(),
          verificationNote: input.verificationNote ?? null,
          ...(settingFinancialMeta
            ? {
                verifiedAmount: decimal(input.verifiedAmount!).toFixed(4),
                verifiedCurrency: input.verifiedCurrency!,
                verifiedTaxBasis: input.verifiedTaxBasis!,
              }
            : clearingFinancialMeta
              ? {
                  verifiedAmount: null,
                  verifiedCurrency: null,
                  verifiedTaxBasis: null,
                }
              : {}),
          version: { increment: 1 },
        },
        include: { versions: { orderBy: { versionNumber: 'desc' } }, links: true, shares: true },
      });

      if (doc.verificationStatus === 'VERIFIED' && input.verificationStatus !== 'VERIFIED') {
        await reverseValueLedgerEventsForDocument(
          tx,
          organizationId,
          doc.id,
          request.scope!.userId,
          `DOCUMENT_VERIFICATION_${input.verificationStatus}`,
          async evId => {
            await this.audit.record(request, 'VALUE_EVENT_REVERSED', { resourceId: evId }, tx);
          },
        );
      }

      await this.audit.record(
        request,
        input.verificationStatus === 'REJECTED' ? 'DOCUMENT_REJECTED' : 'DOCUMENT_VERIFIED',
        { resourceId: doc.id },
        tx,
      );
      return serializeDocument(updated);
    });
  }

  async releaseQuarantine(
    request: ApiRequest,
    documentId: string,
    versionId: string,
    input: QuarantineReleaseInput,
  ) {
    const before = await this.store.write(request, 'documents-quarantine-release', async (tx, organizationId) => {
      const version = await tx.documentVersion.findFirst({
        where: { id: versionId, documentId, organizationId },
      });
      if (!version) throw new NotFoundException();
      if (version.storageKey.startsWith('pending/')) {
        operationConflict('DOCUMENT_NOT_UPLOADED', 'Henüz yüklenmemiş dosya karantinadan çıkarılamaz.');
      }
      if (version.scanStatus === 'INFECTED') {
        operationConflict('INFECTED_FILE_CANNOT_BE_RELEASED', 'Virüslü işaretlenen dosya karantinadan çıkarılamaz.');
      }
      if (!version.quarantined) operationConflict('ALREADY_RELEASED', 'Belge karantinada değil.');
      return version;
    });
    // Scan outside the DB transaction. Reauthorize and compare the exact version before release.
    const bytes = await this.storage.get(before.storageKey);
    if (sha256Hex(bytes) !== before.contentHash || !validateFileMagicBytes(bytes, before.mimeType).valid) {
      await this.audit.denied(request, documentId);
      throw new ForbiddenException({ code: 'DOCUMENT_INTEGRITY_FAILED' });
    }
    const result = await this.activeScanner().scan(bytes, before.mimeType);
    if (result.scanStatus === 'INFECTED') observe('MALWARE_DETECTED', request.requestId);
    else if (result.quarantined) observe('SCAN_UNAVAILABLE', request.requestId);
    if (result.scanStatus === 'INFECTED') {
      // A positive result dominates a parallel release for these same bytes.
      await this.store.db.documentVersion.updateMany({
        where: { id: before.id, organizationId: before.organizationId, documentId,
          storageKey: before.storageKey, contentHash: before.contentHash },
        data: { scanStatus: 'INFECTED', scannedAt: result.scannedAt, scanDetail: result.detail,
          quarantined: true, quarantineReleasedAt: null, quarantineReleasedById: null },
      });
    }
    if (result.scanStatus !== 'CLEAN' || result.quarantined) {
      await this.audit.denied(request, documentId);
      throw new ForbiddenException({ message: 'Karantinadan çıkış için temiz tarama sonucu gerekli.', code: this.isProductionMode()
        ? 'UNSCANNED_RELEASE_BLOCKED_IN_PRODUCTION' : 'CLEAN_SCAN_REQUIRED' });
    }
    return this.store.write(request, 'documents-quarantine-release', async (tx, organizationId) => {
      const version = await tx.documentVersion.findFirst({
        where: { id: versionId, documentId, organizationId, storageKey: before.storageKey,
          contentHash: before.contentHash, scanStatus: before.scanStatus, quarantined: true },
      });
      if (!version) throw new NotFoundException();
      const updatedVersion = await tx.documentVersion.update({
        where: { id: version.id, organizationId, documentId, storageKey: before.storageKey,
          contentHash: before.contentHash, scanStatus: before.scanStatus, quarantined: true },
        data: {
          scanStatus: 'CLEAN', scannedAt: result.scannedAt, quarantined: false,
          quarantineReleasedAt: new Date(),
          quarantineReleasedById: request.scope!.userId,
          scanDetail: `${result.detail} | RELEASED_BY_ADMIN: ${input.reason}`.trim().slice(0, 500),
        },
      });

      await this.audit.record(request, 'DOCUMENT_QUARANTINE_RELEASED', { resourceId: documentId }, tx);
      return serializeDocumentVersion(updatedVersion);
    });
  }

  async addLink(request: ApiRequest, documentId: string, input: DocumentLinkInput) {
    return this.store.write(request, 'write', async (tx, organizationId) => {
      const doc = await tx.document.findUnique({
        where: { organizationId_id: { organizationId, id: documentId } },
      });
      if (!doc) throw new NotFoundException();
      await this.assertLinkTargetOwned(tx, organizationId, input);

      const stopKey = input.stopSequence ?? 0;
      const existing = await tx.documentLink.findUnique({
        where: {
          organizationId_documentId_entityKind_entityId_stopKey: {
            organizationId,
            documentId,
            entityKind: input.entityKind,
            entityId: input.entityId,
            stopKey,
          },
        },
      });
      if (existing) return serializeDocumentLink(existing);

      const created = await tx.documentLink.create({
        data: {
          id: randomUUID(),
          organizationId,
          documentId,
          entityKind: input.entityKind,
          entityId: input.entityId,
          stopSequence: input.stopSequence ?? null,
          stopKey,
        },
      });
      return serializeDocumentLink(created);
    });
  }

  async createShare(request: ApiRequest, documentId: string, input: CreateDocumentShareInput) {
    return this.store.write(request, 'documents-share', async (tx, organizationId) => {
      const doc = await tx.document.findUnique({
        where: { organizationId_id: { organizationId, id: documentId } },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!doc) throw new NotFoundException();
      if (doc.status === 'CANCELLED' || doc.status === 'ANONYMIZED') {
        operationConflict('DOCUMENT_IMMUTABLE', 'İptal edilmiş veya anonimleştirilmiş belge paylaşılamaz.');
      }
      {
        const latestVer = doc.versions[0];
        if (!latestVer || latestVer.quarantined || latestVer.scanStatus !== 'CLEAN') {
          await this.audit.denied(request, documentId);
          throw new ForbiddenException({
            code: 'UNSCANNED_SHARE_BLOCKED_IN_PRODUCTION',
            message: 'Üretim ortamında taraması CLEAN olmayan belgeler başka organizasyonlarla paylaşılamaz.',
          });
        }
      }

      if (input.targetOrgId) {
        const org = await tx.organization.findUnique({ where: { id: input.targetOrgId }, select: { id: true } });
        if (!org) throw new NotFoundException();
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
      if (input.tripId) {
        const trip = await tx.trip.findUnique({
          where: { organizationId_id: { organizationId, id: input.tripId } },
          select: { id: true },
        });
        if (!trip) throw new NotFoundException();
      }

      const share = await tx.documentShare.create({
        data: {
          id: randomUUID(),
          documentId: doc.id,
          ownerOrgId: organizationId,
          targetOrgId: input.targetOrgId ?? null,
          bookingId: input.bookingId ?? null,
          tripId: input.tripId ?? null,
          allowDownload: input.allowDownload,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          grantedById: request.scope!.userId,
        },
      });
      await this.audit.record(request, 'DOCUMENT_SHARED', { resourceId: doc.id }, tx);
      return serializeDocumentShare(share);
    });
  }

  async revokeShare(request: ApiRequest, documentId: string, shareId: string) {
    return this.store.write(request, 'documents-share', async (tx, organizationId) => {
      const share = await tx.documentShare.findFirst({
        where: { id: shareId, documentId, ownerOrgId: organizationId },
      });
      if (!share) throw new NotFoundException();

      const now = new Date();
      const updated = share.revokedAt
        ? share
        : await tx.documentShare.update({
            where: { id: share.id },
            data: { revokedAt: now, revokedById: request.scope!.userId },
          });

      await tx.documentDownloadToken.updateMany({
        where: { shareId: share.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await this.audit.record(request, 'DOCUMENT_SHARE_REVOKED', { resourceId: documentId }, tx);
      return serializeDocumentShare(updated);
    });
  }

  async issueDownloadToken(request: ApiRequest, documentId: string, versionId?: string) {
    const scope = request.scope!;
    return this.store.db.$transaction(async tx => {
      const { doc, isOwner, activeShare } = await this.resolveAccessibleDocument(tx, request, documentId);
      if (!isOwner && (!activeShare || !activeShare.allowDownload)) {
        await this.audit.denied(request, documentId);
        throw new ForbiddenException();
      }
      if (doc.status === 'PENDING_UPLOAD' || doc.status === 'CANCELLED' || doc.status === 'ANONYMIZED') {
        operationConflict('DOCUMENT_UNAVAILABLE_FOR_DOWNLOAD', 'Bu belge indirilebilir durumda değil.');
      }

      const targetVersion = versionId
        ? doc.versions.find(v => v.id === versionId)
        : doc.versions[0];
      if (!targetVersion || targetVersion.storageKey.startsWith('pending/')) {
        throw new NotFoundException();
      }
      if (
        targetVersion.quarantined
        || targetVersion.scanStatus !== 'CLEAN'
      ) {
        await this.audit.denied(request, documentId);
        throw new ForbiddenException({
          code: 'QUARANTINE_BLOCKED',
          message: this.isProductionMode() && targetVersion.scanStatus !== 'CLEAN'
            ? 'Üretim ortamında zararlı yazılım taraması CLEAN olmayan dosyalar indirilemez.'
            : 'Tarama doğrulanmadan veya karantina kaldırılmadan dosya indirilemez.',
        });
      }

      const rawToken = randomBytes(32).toString('base64url');
      const tokenHash = hashOpaqueToken(rawToken);
      const expiresAt = new Date(Date.now() + 5 * 60_000);
      const maxUses = 1;

      await tx.documentDownloadToken.create({
        data: {
          id: randomUUID(),
          organizationId: doc.organizationId,
          documentId: doc.id,
          versionId: targetVersion.id,
          issuedToOrgId: scope.organizationId,
          issuedToUserId: scope.userId,
          shareId: activeShare?.id ?? null,
          tokenHash,
          expiresAt,
          maxUses,
        },
      });

      return {
        token: rawToken,
        downloadUrl: `/api/v1/documents/download/${rawToken}`,
        expiresAt: expiresAt.toISOString(),
        maxUses,
      };
    }, { isolationLevel: 'Serializable' });
  }

  async downloadByToken(request: ApiRequest, rawToken: string) {
    const userId = request.session?.userId;
    if (!userId) throw new ForbiddenException();
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();

    const meta = await this.store.db.$transaction(async tx => {
      const tokenRow = await tx.documentDownloadToken.findUnique({
        where: { tokenHash },
        include: {
          document: { include: { links: true } },
          version: true,
          share: true,
        },
      });
      if (!tokenRow) throw new NotFoundException();
      if (tokenRow.issuedToUserId !== userId) {
        await this.audit.denied(request, tokenRow.documentId);
        throw new ForbiddenException();
      }
      if (tokenRow.revokedAt || tokenRow.expiresAt <= now || tokenRow.usedCount >= tokenRow.maxUses) {
        await this.audit.denied(request, tokenRow.documentId);
        throw new ForbiddenException();
      }

      const role = await this.memberships.role(userId, tokenRow.issuedToOrgId, tx);
      if (!role) {
        await this.audit.denied(request, tokenRow.documentId);
        throw new NotFoundException();
      }
      if (role === 'DRIVER' || (role === 'VIEWER' && isViewerRestrictedDocument(tokenRow.document.category, tokenRow.document.links))) {
        await this.audit.denied(request, tokenRow.documentId);
        throw new ForbiddenException();
      }

      if (tokenRow.shareId) {
        const share = tokenRow.share;
        if (!share || share.revokedAt !== null || (share.expiresAt && share.expiresAt <= now) || !share.allowDownload) {
          await this.audit.denied(request, tokenRow.documentId);
          throw new ForbiddenException();
        }
      }

      if (tokenRow.document.status === 'CANCELLED' || tokenRow.document.status === 'ANONYMIZED') {
        await this.audit.denied(request, tokenRow.documentId);
        throw new ForbiddenException();
      }
      if (
        tokenRow.version.quarantined
        || tokenRow.version.scanStatus !== 'CLEAN'
      ) {
        await this.audit.denied(request, tokenRow.documentId);
        throw new ForbiddenException({
          code: 'QUARANTINE_BLOCKED',
          message: this.isProductionMode() && tokenRow.version.scanStatus !== 'CLEAN'
            ? 'Üretim ortamında zararlı yazılım taraması CLEAN olmayan dosyalar indirilemez.'
            : 'Karantinadaki dosya indirilemez.',
        });
      }

      return tokenRow;
    }, { isolationLevel: 'RepeatableRead' });

    const bytes = await this.storage.get(meta.version.storageKey);
    const actualHash = sha256Hex(new Uint8Array(bytes));
    if (actualHash !== meta.version.contentHash) {
      operationConflict('FILE_INTEGRITY_MISMATCH', 'Dosya bütünlük doğrulaması (SHA-256) başarısız.');
    }

    await this.store.db.$transaction(async tx => {
      const role = await this.memberships.role(userId, meta.issuedToOrgId, tx);
      if (!role || role === 'DRIVER' || (role === 'VIEWER' && isViewerRestrictedDocument(meta.document.category, meta.document.links))) {
        throw new ForbiddenException();
      }
      const updated = await tx.documentDownloadToken.updateMany({
        where: {
          id: meta.id,
          revokedAt: null,
          version: { quarantined: false, scanStatus: 'CLEAN', contentHash: meta.version.contentHash },
          document: { status: { notIn: ['CANCELLED', 'ANONYMIZED'] } },
          ...(meta.shareId ? { share: { revokedAt: null, allowDownload: true,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } } : {}),
          usedCount: { lt: meta.maxUses },
          expiresAt: { gt: new Date() },
        },
        data: { usedCount: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw new ForbiddenException();
      }
      await this.audit.record(
        request,
        'DOCUMENT_DOWNLOADED',
        { organizationId: meta.issuedToOrgId, actorId: userId, resourceId: meta.documentId },
        tx,
      );
    }, { isolationLevel: 'Serializable' });

    return {
      bytes,
      mimeType: meta.version.mimeType,
      fileName: safeAttachmentName(meta.version.originalFileName, meta.version.mimeType),
    };
  }

  async anonymizeDocument(request: ApiRequest, documentId: string, input: AnonymizeDocumentInput) {
    const storageKeysToDelete: string[] = [];

    const result = await this.store.write(request, 'documents-anonymize', async (tx, organizationId) => {
      const doc = await tx.document.findUnique({
        where: { organizationId_id: { organizationId, id: documentId } },
        include: {
          versions: true,
          cmrDocuments: { include: { revisions: true } },
          epodRecords: true,
        },
      });
      if (!doc) throw new NotFoundException();
      if (doc.version !== input.version) {
        operationConflict('DOCUMENT_VERSION_CONFLICT', 'Belge başka bir işlemde güncellendi.');
      }

      const now = new Date();
      const versionIds = doc.versions.map(v => v.id);

      // Purge ALL uploaded binary files (current AND historical versions) while preserving immutable SHA-256 contentHash
      for (const ver of doc.versions) {
        if (!ver.storageKey.startsWith('pending/') && !ver.storageKey.startsWith('PURGED_ANONYMIZED:')) {
          storageKeysToDelete.push(ver.storageKey);
        }
        await tx.documentVersion.update({
          where: { id: ver.id },
          data: {
            originalFileName: `anonymized-v${ver.versionNumber}`,
            storageKey: ver.storageKey.startsWith('pending/') ? ver.storageKey : `PURGED_ANONYMIZED:${ver.id}`,
            scanDetail: null,
          },
        });
      }

      // Immediately revoke all active shares and download tokens for this document
      await tx.documentShare.updateMany({
        where: { documentId: doc.id, ownerOrgId: organizationId, revokedAt: null },
        data: { revokedAt: now, revokedById: request.scope!.userId },
      });
      await tx.documentDownloadToken.updateMany({
        where: { documentId: doc.id, organizationId, revokedAt: null },
        data: { revokedAt: now },
      });

      const jobFilter: Prisma.DocumentExtractionJobWhereInput = {
        organizationId,
        OR: [
          { documentId: doc.id },
          ...(versionIds.length > 0 ? [{ versionId: { in: versionIds } }] : []),
        ],
      };
      await tx.documentExtractionJob.updateMany({
        where: jobFilter,
        data: { rawText: null },
      });
      const jobs = await tx.documentExtractionJob.findMany({
        where: jobFilter,
        select: { id: true },
      });
      if (jobs.length > 0) {
        await tx.documentExtractionField.updateMany({
          where: { organizationId, jobId: { in: jobs.map(j => j.id) } },
          data: {
            rawText: '[ANONYMIZED]',
            normalizedValue: '[ANONYMIZED]',
            correctedValue: null,
          },
        });
      }

      // Scrub PII on directly linked CMR revisions / signatures / ePOD records / ePOD photos / wait dispute notes while preserving hashes & audit logs
      for (const cmr of doc.cmrDocuments) {
        await tx.electronicSignatureRecord.updateMany({
          where: { organizationId, cmrId: cmr.id },
          data: {
            signerName: '[ANONYMIZED]',
            signerAuthority: '[ANONYMIZED]',
            ipAuditHash: null,
            drawnSvgOrDataRef: null,
          },
        });
        for (const rev of cmr.revisions) {
          const particulars = (rev.particulars ?? {}) as Record<string, unknown>;
          const scrubPartyContact = (party: unknown) =>
            party && typeof party === 'object'
              ? { ...(party as Record<string, unknown>), contact: '' }
              : party;
          await tx.cmrRevision.update({
            where: { id: rev.id },
            data: {
              particulars: {
                ...particulars,
                consignor: scrubPartyContact(particulars.consignor),
                carrier: scrubPartyContact(particulars.carrier),
                consignee: scrubPartyContact(particulars.consignee),
                driverName: '[ANONYMIZED]',
              } as Prisma.InputJsonValue,
            },
          });
        }
      }

      for (const epod of doc.epodRecords) {
        await tx.epodRecord.update({
          where: { id: epod.id },
          data: {
            recipientName: '[ANONYMIZED]',
            recipientRole: '[ANONYMIZED]',
            geoLat: null,
            geoLng: null,
            geoAccuracyM: null,
          },
        });
        await tx.electronicSignatureRecord.updateMany({
          where: { organizationId, epodId: epod.id },
          data: {
            signerName: '[ANONYMIZED]',
            signerAuthority: '[ANONYMIZED]',
            ipAuditHash: null,
            drawnSvgOrDataRef: null,
          },
        });
      }

      await tx.epodPhoto.updateMany({
        where: { documentId: doc.id, epod: { organizationId } },
        data: { caption: '[ANONYMIZED]' },
      });

      await tx.waitDisputeEvent.updateMany({
        where: { organizationId, documentId: doc.id },
        data: { note: '[ANONYMIZED]' },
      });

      await tx.electronicSignatureRecord.updateMany({
        where: { organizationId, documentVersionId: { in: versionIds } },
        data: {
          signerName: '[ANONYMIZED]',
          signerAuthority: '[ANONYMIZED]',
          ipAuditHash: null,
          drawnSvgOrDataRef: null,
        },
      });

      const updatedDoc = await tx.document.update({
        where: { id: doc.id },
        data: {
          status: 'ANONYMIZED',
          title: '[ANONYMIZED]',
          documentNumber: null,
          issuingAuthority: null,
          verificationNote: `ANONYMIZED: ${input.reason}`.slice(0, 500),
          anonymizedAt: now,
          version: { increment: 1 },
        },
        include: { versions: { orderBy: { versionNumber: 'desc' } }, links: true, shares: true },
      });

      await this.audit.record(request, 'DOCUMENT_ANONYMIZED', { resourceId: doc.id }, tx);
      return serializeDocument(updatedDoc);
    });

    for (const key of storageKeysToDelete) {
      await this.storage.delete(key).catch(() => undefined);
    }

    return result;
  }

  async listRetentionPolicies(request: ApiRequest) {
    const rows = await this.store.db.documentRetentionPolicy.findMany({
      where: this.store.scoped(request),
      orderBy: [{ category: 'asc' }],
    });
    return rows.map(serializeRetentionPolicy);
  }

  async upsertRetentionPolicy(request: ApiRequest, input: DocumentRetentionPolicyInput) {
    return this.store.write(request, 'documents-anonymize', async (tx, organizationId) => {
      const row = await tx.documentRetentionPolicy.upsert({
        where: { organizationId_category: { organizationId, category: input.category } },
        create: {
          id: randomUUID(),
          organizationId,
          category: input.category,
          retentionDays: input.retentionDays,
          anonymizePersonalDataAfterDays: input.anonymizePersonalDataAfterDays ?? null,
          legalBasisNote: input.legalBasisNote,
          updatedById: request.scope!.userId,
        },
        update: {
          retentionDays: input.retentionDays,
          anonymizePersonalDataAfterDays: input.anonymizePersonalDataAfterDays ?? null,
          legalBasisNote: input.legalBasisNote,
          updatedById: request.scope!.userId,
        },
      });
      return serializeRetentionPolicy(row);
    });
  }

  async listTrackingLinks(request: ApiRequest, tripId?: string) {
    const rows = await this.store.db.customerTrackingLink.findMany({
      where: {
        ...this.store.scoped(request),
        ...(tripId ? { tripId } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 50,
    });
    return rows.map(serializeTrackingLink);
  }

  async createTrackingLink(request: ApiRequest, input: CreateCustomerTrackingLinkInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const trip = await tx.trip.findUnique({
        where: { organizationId_id: { organizationId, id: input.tripId } },
        select: { id: true },
      });
      if (!trip) throw new NotFoundException();

      const ttl = Date.parse(input.expiresAt) - Date.now();
      if (!Number.isFinite(ttl) || ttl <= 0 || ttl > 30 * 86400000)
        operationConflict('TRACKING_EXPIRY', 'Takip bağlantısı en fazla 30 gün geçerli olabilir.');
      const rawToken = randomBytes(24).toString('base64url');
      const tokenHash = hashOpaqueToken(rawToken);
      const shared=await tx.sharedPlan.findUnique({where:{tripId:trip.id},select:{id:true,state:true}});
      if(shared?.state==='RELEASED')throw new NotFoundException();
      if(shared&&!input.bookingId)operationConflict('SHARED_TRACKING_RESTRICTED','Birleşik seferin tamamı paylaşılamaz.');
      if(input.bookingId && (!shared||!await tx.planBooking.findFirst({where:{
        planId:shared.id,bookingId:input.bookingId,booking:{carrierId:organizationId,status:'CONFIRMED'}
      }}))) throw new NotFoundException();
      const link = await tx.customerTrackingLink.create({
        data: {
          id: randomUUID(),
          organizationId,
          tripId: input.tripId,
          tokenHash,bookingId:input.bookingId,
          allowEpodSummary: input.allowEpodSummary,
          allowCmrStatus: input.allowCmrStatus,
          redactFinancials: true,
          redactDriverIdentity: true,
          expiresAt: new Date(input.expiresAt),
          createdById: request.scope!.userId,
        },
      });
      await this.audit.record(request, 'TRACKING_LINK_CREATED', { resourceId: link.id }, tx);
      return {
        link: serializeTrackingLink(link),
        token: rawToken,
        trackingPath: `/track#token=${rawToken}`,
      };
    });
  }

  async revokeTrackingLink(request: ApiRequest, id: string) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const link = await tx.customerTrackingLink.findFirst({
        where: { id, organizationId },
      });
      if (!link) throw new NotFoundException();
      const updated = link.revokedAt
        ? link
        : await tx.customerTrackingLink.update({
            where: { id: link.id },
            data: { revokedAt: new Date() },
          });
      await this.audit.record(request, 'TRACKING_LINK_REVOKED', { resourceId: link.id }, tx);
      return serializeTrackingLink(updated);
    });
  }

  async getPublicTrackingView(rawToken: string): Promise<CustomerTrackingPublicView> {
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();
    const link = await this.store.db.customerTrackingLink.findUnique({
      where: { tokenHash },
      include: {
        trip: {
          include: {
            cmrDocuments: { orderBy: { createdAt: 'desc' }, take: 1 },
            epodRecords: { where: { isCurrent: true }, orderBy: { stopSequence: 'asc' } },
          },
        },
      },
    });
    if (!link || link.revokedAt !== null || link.expiresAt <= now ||
      link.expiresAt.getTime() > link.createdAt.getTime() + 30 * 86400000 || link.trip.organizationId !== link.organizationId) {
      throw new NotFoundException();
    }

    if(link.bookingId){
      const bookingId=link.bookingId;
      const plan=await this.store.db.sharedPlan.findUnique({where:{tripId:link.tripId},select:{
        state:true,
        bookings:{where:{bookingId,booking:{carrierId:link.organizationId,status:'CONFIRMED'}},select:{booking:{select:{snapshot:true}}}},
        events:{orderBy:{version:'asc'},select:{detail:true,occurredAt:true}}
      }});
      if(!plan?.bookings.length || plan.state==='RELEASED')throw new NotFoundException();
      const data=plan.bookings[0].booking.snapshot as {listing:unknown;terms:unknown};
      const listing=marketTerms.parse(data.listing),bid=marketBidTerms.parse(data.terms);
      let {destinationCity,destinationCountry}=listing;
      let plannedDelivery=bid.deliveryAt;
      const accepted=plan.events.flatMap(row=>{
        const command=manifestCommand(row.detail);
        if(command?.action==='RESCHEDULE'&&(row.detail as {stop?:string}).stop==='D'+bookingId){
          plannedDelivery=command.retryAt??plannedDelivery;
          if(command.redirect){
            destinationCity=command.redirect.city;
            destinationCountry=command.redirect.country;
          }
        }
        const event=command?.event;
        return event?.stop.slice(1)===bookingId?[{event,at:row.occurredAt}]:[];
      });
      const deliveries=accepted.filter(x=>x.event.stop==='D'+bookingId);
      const proofs=new Set(deliveries.map(x=>x.event.evidenceId));
      const total=listing.shipment?.lines.reduce((n,l)=>n+l.quantity,0)??1;
      const delivered=deliveries.reduce((n,x)=>n+x.event.quantities.reduce((s,v)=>s+v,0),0)===total;
      const cmr=link.allowCmrStatus?await this.store.db.cmrDocument.findFirst({
        where:{organizationId:link.organizationId,bookingId,tripId:link.tripId},orderBy:{createdAt:'desc'}
      }):null;
      return {tripReference:'ML-'+link.id.slice(0,8),tripStatus:delivered?'DELIVERED':accepted.length?'IN_TRANSIT':'PLANNED',
        originCity:listing.originCity,originCountry:listing.originCountry,destinationCity,
        destinationCountry,plannedPickup:bid.pickupAt,plannedDelivery,
        deliveredAt:delivered?deliveries.at(-1)!.at.toISOString():null,
        cmrStatus:cmr?.status??null,cmrLegalValidityStatus:cmr?.legalValidityStatus??null,
        epodSummary:link.allowEpodSummary?link.trip.epodRecords.filter(e=>proofs.has(e.id)).map(e=>({
          stopSequence:1,deliveryStatus:e.deliveryStatus,verificationStatus:e.verificationStatus,
          deliveredAtUtc:e.deliveredAtUtc.toISOString(),reservations:null})):null,
        redactedFieldsNotice:['DRIVER_IDENTITY','DRIVER_LICENSE','ADR_PERSONAL_DOCUMENTS','FREIGHT_PRICE','INVOICES','CARRIER_COSTS','OTHER_BOOKINGS']};
    }
    const snap = (link.trip.snapshot ?? {}) as {
      originCity?: string;
      originCountry?: string;
      destinationCity?: string;
      destinationCountry?: string;
    };
    const latestCmr = link.trip.cmrDocuments[0] ?? null;

    return {
      tripReference: link.trip.reference,
      tripStatus: link.trip.status,
      originCity: snap.originCity ?? '',
      originCountry: snap.originCountry ?? 'TR',
      destinationCity: snap.destinationCity ?? '',
      destinationCountry: snap.destinationCountry ?? 'DE',
      plannedPickup: link.trip.plannedPickup.toISOString(),
      plannedDelivery: link.trip.plannedDelivery.toISOString(),
      deliveredAt: link.trip.deliveredAt?.toISOString() ?? null,
      cmrStatus: link.allowCmrStatus && latestCmr ? latestCmr.status : null,
      cmrLegalValidityStatus: link.allowCmrStatus && latestCmr ? latestCmr.legalValidityStatus : null,
      epodSummary: link.allowEpodSummary
        ? link.trip.epodRecords.map(e => ({
            stopSequence: e.stopSequence,
            deliveryStatus: e.deliveryStatus,
            verificationStatus: e.verificationStatus,
            deliveredAtUtc: e.deliveredAtUtc.toISOString(),
            reservations: null,
          }))
        : null,
      redactedFieldsNotice: [
        ...(link.redactDriverIdentity ? ['DRIVER_IDENTITY', 'DRIVER_LICENSE', 'ADR_PERSONAL_DOCUMENTS'] : []),
        ...(link.redactFinancials ? ['FREIGHT_PRICE', 'INVOICES', 'CARRIER_COSTS'] : []),
      ],
    };
  }
}
