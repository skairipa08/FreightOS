import {
  addWaitDisputeEventInputSchema,
  amendCmrInputSchema,
  anonymizeDocumentInputSchema,
  approveExtractionInputSchema,
  cancelCmrInputSchema,
  cmrParticularsSchema,
  createCmrFromTripInputSchema,
  createCmrInputSchema,
  createCustomerTrackingLinkInputSchema,
  createDocumentInputSchema,
  createDocumentInvoiceInputSchema,
  createDocumentShareInputSchema,
  createDocumentVersionInputSchema,
  createEpodInputSchema,
  createRequirementRuleInputSchema,
  createWaitDisputeInputSchema,
  documentLinkInputSchema,
  documentRetentionPolicyInputSchema,
  documentVerificationInputSchema,
  evaluateRequirementsInputSchema,
  issueCmrInputSchema,
  quarantineReleaseInputSchema,
  reconcileInvoiceInputSchema,
  recordInvoicePaymentInputSchema,
  signCmrInputSchema,
  startExtractionInputSchema,
  updateWaitDisputeStatusInputSchema,
  verifyEpodInputSchema,
  voidInvoiceInputSchema,
  type CmrDocumentView,
  type DocumentExtractionJobView,
  type DocumentInvoiceView,
  type DocumentView,
  type EpodRecordView,
  type WaitDisputeCaseView,
} from '@freightos/contracts';
import {
  WAIT_DISPUTE_LEGAL_DISCLAIMER,
  buildAmendedCmrRevision,
  canTransitionEpodVerification,
  canTransitionWaitDisputeStatus,
  computeCmrRevisionContentHash,
  computeCmrSignedLifecycleStatus,
  computeInvoicePaymentStatus,
  computeWaitDisputeTotals,
  evaluateEcmrLegalStatus,
  evaluateRequirementRules,
  hasOverlappingWaitInterval,
  normalizeInvoicePartyOrNumber,
  sha256Hex,
  validateEpodSubmission,
  validateFileMagicBytes,
  validateInvoiceAllocations,
  validateInvoiceTotals,
} from '@freightos/documents';
import { ApiError } from '../private-workspace/api-client';
import { demoId } from './fixtures';
import { check, pageOf, record, type DemoRequest } from './operations';

function toCents(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function fromCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

function formatMoney(raw: string): string {
  return fromCents(toCents(raw));
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function refreshCmrLegal(cmr: CmrDocumentView): CmrDocumentView {
  const rev = cmr.revisions?.find(r => r.revisionNumber === cmr.currentRevision) ?? cmr.revisions?.[0];
  if (!rev) return cmr;
  const legal = evaluateEcmrLegalStatus({
    lifecycleStatus: cmr.status,
    isInternational: cmr.isInternational,
    originCountry: cmr.originCountry,
    destinationCountry: cmr.destinationCountry,
    art5ProcedureAgreed: cmr.art5ProcedureAgreed,
    particulars: rev.particulars,
    signaturesOnCurrentRevision: (rev.signatures ?? []).map(s => ({
      signerPartyRole: s.signerPartyRole,
      signatureMethod: s.signatureMethod,
      providerVerificationStatus: s.providerVerificationStatus,
    })),
  });
  return {
    ...cmr,
    legalValidityStatus: legal.legalValidityStatus,
    legalEvaluation: legal,
  };
}

export function demoDocuments(req: DemoRequest): unknown {
  const { state, query, area, id, action, detail, entryId, organizationId, body, method, now } = req;
  const actorId = demoId(10);

  if (area === 'documents') {
    if (id === 'retention-policies') {
      const policies = state.retentionPolicies.filter(p => p.organizationId === organizationId);
      if (!method) return policies;
      const input = documentRetentionPolicyInputSchema.parse(body);
      const existing = state.retentionPolicies.find(
        p => p.organizationId === organizationId && p.category === input.category,
      );
      if (existing) {
        existing.retentionDays = input.retentionDays;
        existing.anonymizePersonalDataAfterDays = input.anonymizePersonalDataAfterDays ?? null;
        existing.legalBasisNote = input.legalBasisNote;
        existing.updatedById = actorId;
        existing.updatedAt = now;
        return existing;
      }
      const created = {
        id: crypto.randomUUID(),
        organizationId,
        category: input.category,
        retentionDays: input.retentionDays,
        anonymizePersonalDataAfterDays: input.anonymizePersonalDataAfterDays ?? null,
        legalBasisNote: input.legalBasisNote,
        updatedById: actorId,
        updatedAt: now,
      };
      state.retentionPolicies.push(created);
      return created;
    }

    if (id === 'extractions' && detail === 'approve' && method === 'POST') {
      const job = record(state.extractions.find(j => j.id === action && j.organizationId === organizationId));
      const input = approveExtractionInputSchema.parse(body);
      const updatedFields = (job.fields ?? []).map(f => {
        const rev = input.fields.find(x => x.fieldId === f.id);
        if (!rev) return f;
        return {
          ...f,
          approvalStatus: rev.approvalStatus,
          correctedValue: rev.correctedValue ?? null,
          reviewedById: actorId,
          reviewedAt: now,
        };
      });
      job.fields = updatedFields;
      job.status = updatedFields.every(f => f.approvalStatus === 'REJECTED') ? 'REJECTED' : 'APPROVED';
      job.updatedAt = now;
      return job;
    }

    if (!id && !method) {
      let rows = state.documents.filter(d => d.organizationId === organizationId);
      const cat = query.get('category');
      const st = query.get('status');
      const vst = query.get('verificationStatus');
      const ek = query.get('entityKind');
      const eid = query.get('entityId');
      const expDays = query.get('expiringWithinDays');
      const search = (query.get('search') ?? '').trim().toLowerCase();

      if (cat) rows = rows.filter(d => d.category === cat);
      if (st) rows = rows.filter(d => d.status === st);
      if (vst) rows = rows.filter(d => d.verificationStatus === vst);
      if (ek || eid) {
        rows = rows.filter(d =>
          (d.links ?? []).some(l => (!ek || l.entityKind === ek) && (!eid || l.entityId === eid)),
        );
      }
      if (expDays) {
        const cutoff = new Date(Date.now() + Number(expDays) * 86_400_000).toISOString().slice(0, 10);
        rows = rows.filter(d => d.validUntil && d.validUntil <= cutoff);
      }
      if (search) {
        rows = rows.filter(
          d =>
            d.title.toLowerCase().includes(search)
            || (d.documentNumber ?? '').toLowerCase().includes(search)
            || (d.issuingAuthority ?? '').toLowerCase().includes(search),
        );
      }
      return pageOf(rows, query);
    }

    if (!id && method === 'POST') {
      const input = createDocumentInputSchema.parse(body);
      const docId = crypto.randomUUID();
      const versionId = crypto.randomUUID();
      const version = {
        id: versionId,
        documentId: docId,
        versionNumber: 1,
        originalFileName: input.originalFileName,
        mimeType: input.mimeType,
        sizeBytes: 0,
        contentHash: '0'.repeat(64),
        storageProvider: 'DEMO_SESSION',
        scanStatus: 'QUARANTINED' as const,
        quarantined: true,
        quarantineReleasedAt: null,
        quarantineReleasedById: null,
        scanDetail: 'Pending upload',
        scannedAt: null,
        uploadedById: actorId,
        createdAt: now,
      };
      const doc: DocumentView = {
        id: docId,
        organizationId,
        category: input.category,
        title: input.title,
        documentNumber: input.documentNumber ?? null,
        issuingAuthority: input.issuingAuthority ?? null,
        issueDate: input.issueDate ?? null,
        validFrom: input.validFrom ?? null,
        validUntil: input.validUntil ?? null,
        status: 'PENDING_UPLOAD',
        verificationStatus: 'UNVERIFIED',
        verificationSourceLevel: 'NONE',
        verifiedById: null,
        verifiedAt: null,
        verificationNote: null,
        verifiedAmount: null,
        verifiedCurrency: null,
        verifiedTaxBasis: null,
        currentVersionNumber: 0,
        containsPersonalData: input.containsPersonalData,
        retentionUntil: null,
        anonymizedAt: null,
        version: 1,
        createdById: actorId,
        createdAt: now,
        updatedAt: now,
        versions: [version],
        links: input.links.map(l => ({
          id: crypto.randomUUID(),
          documentId: docId,
          entityKind: l.entityKind,
          entityId: l.entityId,
          stopSequence: l.stopSequence ?? null,
          createdAt: now,
        })),
        shares: [],
      };
      state.documents.unshift(doc);
      return {
        document: doc,
        version,
        uploadPath: `/api/v1/documents/${doc.id}/versions/${version.id}/upload`,
      };
    }

    const doc = record(state.documents.find(d => d.id === id && d.organizationId === organizationId));

    if (!action && !method) return doc;

    if (action === 'versions' && !detail && method === 'POST') {
      check(doc.status !== 'CANCELLED' && doc.status !== 'ANONYMIZED', 'DOCUMENT_IMMUTABLE');
      const input = createDocumentVersionInputSchema.parse(body);
      const nextNum = (doc.versions?.[0]?.versionNumber ?? doc.currentVersionNumber) + 1;
      const version = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        versionNumber: nextNum,
        originalFileName: input.originalFileName,
        mimeType: input.mimeType,
        sizeBytes: 0,
        contentHash: '0'.repeat(64),
        storageProvider: 'DEMO_SESSION',
        scanStatus: 'QUARANTINED' as const,
        quarantined: true,
        quarantineReleasedAt: null,
        quarantineReleasedById: null,
        scanDetail: 'Pending upload',
        scannedAt: null,
        uploadedById: actorId,
        createdAt: now,
      };
      doc.versions = [version, ...(doc.versions ?? [])];
      return {
        document: doc,
        version,
        uploadPath: `/api/v1/documents/${doc.id}/versions/${version.id}/upload`,
      };
    }

    if (action === 'versions' && entryId === 'upload' && method === 'POST') {
      const ver = record(doc.versions?.find(v => v.id === detail));
      const payload = body as { base64?: string; mimeType?: string };
      const bytes = payload.base64 ? base64ToBytes(payload.base64) : new Uint8Array();
      const magic = validateFileMagicBytes(bytes, ver.mimeType);
      if (!magic.valid) throw new ApiError(400, magic.reason ?? 'Invalid file signature');
      ver.sizeBytes = bytes.byteLength;
      ver.contentHash = sha256Hex(bytes);
      ver.scanStatus = 'SCAN_UNAVAILABLE';
      ver.quarantined = true;
      ver.scanDetail = 'Demo scanner unavailable — clean scan required';
      doc.status = 'ACTIVE';
      doc.currentVersionNumber = ver.versionNumber;
      doc.verificationStatus = 'UNVERIFIED';
      doc.verificationSourceLevel = 'NONE';
      doc.verifiedById = null;
      doc.verifiedAt = null;
      doc.version += 1;
      doc.updatedAt = now;
      return { document: doc, version: ver };
    }

    if (action === 'versions' && entryId === 'quarantine-release' && method === 'POST') {
      const ver = record(doc.versions?.find(v => v.id === detail));
      const input = quarantineReleaseInputSchema.parse(body);
      check(ver.scanStatus === 'CLEAN', 'CLEAN_SCAN_REQUIRED');
      ver.quarantined = false;
      ver.quarantineReleasedAt = now;
      ver.quarantineReleasedById = actorId;
      ver.scanDetail = `${ver.scanDetail ?? ''} | RELEASED: ${input.reason}`.trim();
      return ver;
    }

    if (action === 'verify' && method === 'POST') {
      const input = documentVerificationInputSchema.parse(body);
      check(doc.version === input.version, 'DOCUMENT_VERSION_CONFLICT');
      check(doc.status !== 'PENDING_UPLOAD', 'DOCUMENT_NOT_UPLOADED');
      doc.verificationStatus = input.verificationStatus;
      doc.verificationSourceLevel = input.verificationSourceLevel;
      doc.verificationNote = input.verificationNote ?? null;
      doc.verifiedById = actorId;
      doc.verifiedAt = now;
      doc.version += 1;
      doc.updatedAt = now;
      return doc;
    }

    if (action === 'links' && method === 'POST') {
      const input = documentLinkInputSchema.parse(body);
      const link = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        entityKind: input.entityKind,
        entityId: input.entityId,
        stopSequence: input.stopSequence ?? null,
        createdAt: now,
      };
      doc.links = [...(doc.links ?? []), link];
      return link;
    }

    if (action === 'shares' && !detail && method === 'POST') {
      const input = createDocumentShareInputSchema.parse(body);
      const latest = doc.versions?.[0];
      check(latest?.scanStatus === 'CLEAN' && !latest.quarantined, 'QUARANTINE_BLOCKED');
      const share = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        ownerOrgId: organizationId,
        targetOrgId: input.targetOrgId ?? null,
        bookingId: input.bookingId ?? null,
        tripId: input.tripId ?? null,
        allowDownload: input.allowDownload,
        expiresAt: input.expiresAt ?? null,
        revokedAt: null,
        revokedById: null,
        grantedById: actorId,
        createdAt: now,
      };
      doc.shares = [share, ...(doc.shares ?? [])];
      return share;
    }

    if (action === 'shares' && entryId === 'revoke' && method === 'POST') {
      const share = record(doc.shares?.find(s => s.id === detail));
      share.revokedAt = now;
      share.revokedById = actorId;
      return share;
    }

    if (action === 'download-token' && method === 'POST') {
      const ver = doc.versions?.[0];
      if (!ver) throw new ApiError(404, 'No version');
      if (ver.quarantined || ver.scanStatus !== 'CLEAN') {
        throw new ApiError(403, 'Quarantined file cannot be downloaded', undefined, 'QUARANTINE_BLOCKED');
      }
      const token = crypto.randomUUID();
      return {
        token,
        downloadUrl: `/api/v1/documents/download/${token}`,
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
        maxUses: 1,
      };
    }

    if (action === 'anonymize' && method === 'POST') {
      const input = anonymizeDocumentInputSchema.parse(body);
      check(doc.version === input.version, 'DOCUMENT_VERSION_CONFLICT');
      doc.status = 'ANONYMIZED';
      doc.title = '[ANONYMIZED]';
      doc.documentNumber = null;
      doc.verificationNote = `ANONYMIZED: ${input.reason}`;
      doc.anonymizedAt = now;
      doc.version += 1;
      doc.updatedAt = now;
      return doc;
    }

    if (action === 'extractions' && !method) {
      return state.extractions.filter(j => j.documentId === doc.id && j.organizationId === organizationId);
    }

    if (action === 'extract' && method === 'POST') {
      const input = startExtractionInputSchema.parse(body);
      const ver = doc.versions?.[0];
      if (!ver) throw new ApiError(404, 'Version missing');
      // This demo returns predefined fields only. No uploaded bytes are read.
      if (ver.quarantined || ver.scanStatus === 'INFECTED') throw new ApiError(403, 'QUARANTINE_BLOCKED');
      if (!input.preferFixture) {
        const blockedJob: DocumentExtractionJobView = {
          id: crypto.randomUUID(),
          organizationId,
          documentId: doc.id,
          versionId: ver.id,
          contentHash: ver.contentHash,
          providerId: 'LOCAL_TESSERACT_OCR',
          modelVersion: 'unavailable',
          status: 'BLOCKED_ENGINE_UNAVAILABLE',
          detectedCategory: doc.category,
          rawText: null,
          pageCount: 0,
          errorCode: 'OCR_ENGINE_UNAVAILABLE',
          createdById: actorId,
          createdAt: now,
          updatedAt: now,
          fields: [],
        };
        state.extractions.unshift(blockedJob);
        return blockedJob;
      }

      const jobId = crypto.randomUUID();
      const fixtureJob: DocumentExtractionJobView = {
        id: jobId,
        organizationId,
        documentId: doc.id,
        versionId: ver.id,
        contentHash: ver.contentHash,
        providerId: 'DEMO_FIXTURE_EXTRACTOR',
        modelVersion: '1.0-demo',
        status: 'NEEDS_REVIEW',
        detectedCategory: doc.category,
        rawText: 'DEMO ENERGY CO. | INV FUEL-2026-0099 | DATE 2026-12-10 | NET 250.00 EUR | TAX 50.00 EUR | GROSS 300.00 EUR',
        pageCount: 1,
        errorCode: null,
        createdById: actorId,
        createdAt: now,
        updatedAt: now,
        fields: [
          { id: crypto.randomUUID(), jobId, fieldKey: 'issuerName', rawText: 'DEMO ENERGY CO.', normalizedValue: 'Demo Energy Co.', pageNumber: 1, sourceRegion: 'header', extractionMethod: 'FIXTURE', engineConfidence: null, approvalStatus: 'PENDING', correctedValue: null, reviewedById: null, reviewedAt: null },
          { id: crypto.randomUUID(), jobId, fieldKey: 'invoiceNumber', rawText: 'FUEL-2026-0099', normalizedValue: 'FUEL-2026-0099', pageNumber: 1, sourceRegion: 'header', extractionMethod: 'FIXTURE', engineConfidence: null, approvalStatus: 'PENDING', correctedValue: null, reviewedById: null, reviewedAt: null },
          { id: crypto.randomUUID(), jobId, fieldKey: 'invoiceDate', rawText: '2026-12-10', normalizedValue: '2026-12-10', pageNumber: 1, sourceRegion: 'header', extractionMethod: 'FIXTURE', engineConfidence: null, approvalStatus: 'PENDING', correctedValue: null, reviewedById: null, reviewedAt: null },
          { id: crypto.randomUUID(), jobId, fieldKey: 'netAmount', rawText: '250.00', normalizedValue: '250.00', pageNumber: 1, sourceRegion: 'totals', extractionMethod: 'FIXTURE', engineConfidence: null, approvalStatus: 'PENDING', correctedValue: null, reviewedById: null, reviewedAt: null },
          { id: crypto.randomUUID(), jobId, fieldKey: 'taxAmount', rawText: '50.00', normalizedValue: '50.00', pageNumber: 1, sourceRegion: 'totals', extractionMethod: 'FIXTURE', engineConfidence: null, approvalStatus: 'PENDING', correctedValue: null, reviewedById: null, reviewedAt: null },
          { id: crypto.randomUUID(), jobId, fieldKey: 'grossAmount', rawText: '300.00', normalizedValue: '300.00', pageNumber: 1, sourceRegion: 'totals', extractionMethod: 'FIXTURE', engineConfidence: null, approvalStatus: 'PENDING', correctedValue: null, reviewedById: null, reviewedAt: null },
        ],
      };
      state.extractions.unshift(fixtureJob);
      return fixtureJob;
    }
  }

  if (area === 'cmr') {
    if (!id && !method) {
      const tripId = query.get('tripId');
      return state.cmrs.filter(c => c.organizationId === organizationId && (!tripId || c.tripId === tripId));
    }
    if (!id && method === 'POST') {
      const input = createCmrInputSchema.parse(body);
      const cmrId = crypto.randomUUID();
      const revId = crypto.randomUUID();
      const cmr: CmrDocumentView = refreshCmrLegal({
        id: cmrId,
        organizationId,
        tripId: input.tripId,
        freightId: input.freightId ?? null,
        bookingId: input.bookingId ?? null,
        documentId: null,
        cmrNumber: `DEMO-CMR-${String(state.cmrs.length + 1).padStart(4, '0')}`,
        status: 'DRAFT',
        legalValidityStatus: 'DRAFT_NOT_VALID',
        locale: input.locale,
        currentRevision: 1,
        art5ProcedureAgreed: input.art5ProcedureAgreed,
        art5AgreementAt: input.art5ProcedureAgreed ? now : null,
        isInternational: input.isInternational,
        originCountry: input.originCountry,
        destinationCountry: input.destinationCountry,
        cancelledAt: null,
        cancelledReason: null,
        version: 1,
        createdById: actorId,
        createdAt: now,
        updatedAt: now,
        revisions: [
          {
            id: revId,
            cmrId,
            revisionNumber: 1,
            particulars: input.particulars,
            contentHash: computeCmrRevisionContentHash(input.particulars),
            amendmentReason: null,
            createdById: actorId,
            createdAt: now,
            signatures: [],
          },
        ],
      });
      state.cmrs.unshift(cmr);
      return cmr;
    }
    if (id === 'from-trip' && method === 'POST') {
      const trip = record(state.trips.find(t => t.id === action && t.organizationId === organizationId));
      const input = createCmrFromTripInputSchema.parse(body);
      const cmrId = crypto.randomUUID();
      const revId = crypto.randomUUID();
      const particulars = cmrParticularsSchema.parse({
        placeOfIssue: trip.snapshot.originCity,
        dateOfIssue: now.slice(0, 10),
        consignor: { name: 'Demo Consignor', address: 'Origin Hub', city: trip.snapshot.originCity, country: trip.snapshot.originCountry },
        carrier: { name: 'Marmara Atlas Transport', address: 'Carrier Hub', city: 'İstanbul', country: 'TR' },
        placeOfTakingOver: `${trip.snapshot.originCity}, ${trip.snapshot.originCountry}`,
        dateOfTakingOver: trip.plannedPickup.slice(0, 10),
        placeOfDelivery: `${trip.snapshot.destinationCity}, ${trip.snapshot.destinationCountry}`,
        consignee: { name: 'Demo Consignee', address: 'Destination Hub', city: trip.snapshot.destinationCity, country: trip.snapshot.destinationCountry },
        goodsNatureAndMethodOfPacking: trip.snapshot.cargo,
        numberOfPackages: 20,
        marksAndNumbers: trip.reference,
        grossWeightKg: trip.snapshot.weightKg,
        carrierChargesAndTerms: 'Prepaid / DAP',
        customsAndFormalitiesInstructions: 'Standard road transit',
        cmrConventionParamountStatement: true,
        vehicleRegistrationPlate: trip.vehiclePlate,
        trailerRegistrationPlate: trip.trailerPlate ?? null,
        driverName: trip.driverName,
        ...(input.overrides ?? {}),
      });
      const cmr: CmrDocumentView = refreshCmrLegal({
        id: cmrId,
        organizationId,
        tripId: trip.id,
        freightId: trip.freightId,
        bookingId: input.bookingId ?? null,
        documentId: null,
        cmrNumber: `DEMO-CMR-${String(state.cmrs.length + 1).padStart(4, '0')}`,
        status: 'DRAFT',
        legalValidityStatus: 'DRAFT_NOT_VALID',
        locale: input.locale,
        currentRevision: 1,
        art5ProcedureAgreed: input.art5ProcedureAgreed,
        art5AgreementAt: input.art5ProcedureAgreed ? now : null,
        isInternational: trip.snapshot.originCountry !== trip.snapshot.destinationCountry,
        originCountry: trip.snapshot.originCountry,
        destinationCountry: trip.snapshot.destinationCountry,
        cancelledAt: null,
        cancelledReason: null,
        version: 1,
        createdById: actorId,
        createdAt: now,
        updatedAt: now,
        revisions: [
          {
            id: revId,
            cmrId,
            revisionNumber: 1,
            particulars,
            contentHash: computeCmrRevisionContentHash(particulars),
            amendmentReason: null,
            createdById: actorId,
            createdAt: now,
            signatures: [],
          },
        ],
      });
      state.cmrs.unshift(cmr);
      return cmr;
    }

    const cmrIdx = state.cmrs.findIndex(c => c.id === id && c.organizationId === organizationId);
    const cmr = record(cmrIdx >= 0 ? state.cmrs[cmrIdx] : undefined);
    if (!action && !method) return refreshCmrLegal(cmr);

    if (action === 'issue' && method === 'POST') {
      const input = issueCmrInputSchema.parse(body);
      check(cmr.version === input.version, 'CMR_VERSION_CONFLICT');
      check(cmr.status === 'DRAFT' || cmr.status === 'AMENDED', 'INVALID_CMR_TRANSITION');
      cmr.status = 'ISSUED';
      if (input.art5ProcedureAgreed !== undefined) {
        cmr.art5ProcedureAgreed = input.art5ProcedureAgreed;
        cmr.art5AgreementAt = input.art5ProcedureAgreed ? now : null;
      }
      cmr.version += 1;
      cmr.updatedAt = now;
      state.cmrs[cmrIdx] = refreshCmrLegal(cmr);
      return state.cmrs[cmrIdx];
    }

    if (action === 'amend' && method === 'POST') {
      const input = amendCmrInputSchema.parse(body);
      check(cmr.version === input.version, 'CMR_VERSION_CONFLICT');
      const draft = buildAmendedCmrRevision({
        currentStatus: cmr.status,
        currentRevision: cmr.currentRevision,
        nextParticulars: input.particulars,
        amendmentReason: input.amendmentReason,
      });
      cmr.status = draft.nextStatus;
      cmr.currentRevision = draft.revisionNumber;
      if (input.art5ProcedureAgreed !== undefined) {
        cmr.art5ProcedureAgreed = input.art5ProcedureAgreed;
      }
      cmr.version += 1;
      cmr.updatedAt = now;
      cmr.revisions = [
        {
          id: crypto.randomUUID(),
          cmrId: cmr.id,
          revisionNumber: draft.revisionNumber,
          particulars: draft.particulars,
          contentHash: draft.contentHash,
          amendmentReason: draft.amendmentReason,
          createdById: actorId,
          createdAt: now,
          signatures: [],
        },
        ...(cmr.revisions ?? []),
      ];
      state.cmrs[cmrIdx] = refreshCmrLegal(cmr);
      return state.cmrs[cmrIdx];
    }

    if (action === 'cancel' && method === 'POST') {
      const input = cancelCmrInputSchema.parse(body);
      check(cmr.version === input.version, 'CMR_VERSION_CONFLICT');
      cmr.status = 'CANCELLED';
      cmr.cancelledAt = now;
      cmr.cancelledReason = input.reason;
      cmr.version += 1;
      cmr.updatedAt = now;
      state.cmrs[cmrIdx] = refreshCmrLegal(cmr);
      return state.cmrs[cmrIdx];
    }

    if (action === 'sign' && method === 'POST') {
      const input = signCmrInputSchema.parse(body);
      check(cmr.version === input.version, 'CMR_VERSION_CONFLICT');
      check(cmr.status !== 'DRAFT' && cmr.status !== 'CANCELLED', 'CMR_CANNOT_SIGN');
      const rev = record(cmr.revisions?.find(r => r.revisionNumber === cmr.currentRevision));
      const sig = {
        id: crypto.randomUUID(),
        organizationId,
        cmrId: cmr.id,
        cmrRevisionId: rev.id,
        epodId: null,
        documentVersionId: null,
        targetContentHash: rev.contentHash,
        signerPartyRole: input.signerPartyRole,
        signerName: input.signerName,
        signerAuthority: input.signerAuthority,
        signerUserId: actorId,
        signatureMethod: input.signatureMethod,
        providerId: input.signatureMethod === 'QUALIFIED_ESIGNATURE' ? 'BLOCKED_EXTERNAL_PROVIDER' : 'INTERNAL_DEMO',
        providerVerificationStatus: input.signatureMethod === 'QUALIFIED_ESIGNATURE' ? 'BLOCKED_EXTERNAL_PROVIDER' : 'OPERATIONAL_ONLY',
        consentStatement: input.consentStatement,
        drawnSvgOrDataRef: input.drawnSvgOrDataRef ?? null,
        signedAtUtc: now,
        createdAt: now,
      };
      rev.signatures = [...(rev.signatures ?? []), sig];
      cmr.status = computeCmrSignedLifecycleStatus({
        currentStatus: cmr.status,
        signaturesOnCurrentRevision: rev.signatures,
      });
      cmr.version += 1;
      cmr.updatedAt = now;
      state.cmrs[cmrIdx] = refreshCmrLegal(cmr);
      return state.cmrs[cmrIdx];
    }
  }

  if (area === 'trips' && action === 'epod') {
    const trip = record(state.trips.find(t => t.id === id && t.organizationId === organizationId));
    if (!detail && !method) {
      return state.epods.filter(e => e.tripId === trip.id && e.organizationId === organizationId);
    }
    if (!detail && method === 'POST') {
      const input = createEpodInputSchema.parse(body);
      const val = validateEpodSubmission(input);
      if (!val.valid) throw new ApiError(409, val.errors.join(', '), undefined, val.errors[0]);
      const prevs = state.epods.filter(e => e.tripId === trip.id && e.stopSequence === input.stopSequence);
      let prevMax = 0;
      for (const prev of prevs) {
        prev.isCurrent = false;
        if (prev.revisionNumber > prevMax) prevMax = prev.revisionNumber;
      }
      const epodId = crypto.randomUUID();
      const created: EpodRecordView = {
        id: epodId,
        organizationId,
        tripId: trip.id,
        stopSequence: input.stopSequence,
        revisionNumber: prevMax + 1,
        isCurrent: true,
        parentEpodId: prevs[0]?.id ?? null,
        documentId: null,
        deliveryStatus: input.deliveryStatus,
        verificationStatus: val.initialVerificationStatus,
        recipientName: input.recipientName,
        recipientRole: input.recipientRole,
        deliveredAtUtc: input.deliveredAtUtc,
        expectedQuantity: input.expectedQuantity ?? null,
        deliveredQuantity: input.deliveredQuantity ?? null,
        damagedQuantity: input.damagedQuantity ?? null,
        missingQuantity: input.missingQuantity ?? null,
        unitLabel: input.unitLabel ?? null,
        reservations: input.reservations ?? null,
        remarks: input.remarks ?? null,
        geoConsentGiven: val.sanitizedGeo.geoConsentGiven,
        geoLat: val.sanitizedGeo.geoLat,
        geoLng: val.sanitizedGeo.geoLng,
        geoAccuracyM: val.sanitizedGeo.geoAccuracyM,
        version: 1,
        recordedById: actorId,
        verifiedById: null,
        verifiedAt: null,
        createdAt: now,
        updatedAt: now,
        photos: input.photos.map((ph, idx) => ({
          id: crypto.randomUUID(),
          epodId,
          documentId: ph.documentId,
          caption: ph.caption ?? '',
          sortOrder: ph.sortOrder ?? idx,
          createdAt: now,
        })),
        signatures: input.signature ? [{
          id: crypto.randomUUID(),
          organizationId,
          cmrId: null,
          cmrRevisionId: null,
          epodId,
          documentVersionId: null,
          targetContentHash: sha256Hex(`${trip.id}:${input.stopSequence}:${input.recipientName}`),
          signerPartyRole: 'CONSIGNEE',
          signerName: input.recipientName,
          signerAuthority: input.recipientRole,
          signerUserId: actorId,
          signatureMethod: input.signature.signatureMethod,
          providerId: 'INTERNAL_DEMO',
          providerVerificationStatus: 'OPERATIONAL_ONLY',
          consentStatement: input.signature.consentStatement,
          drawnSvgOrDataRef: input.signature.drawnSvgOrDataRef ?? null,
          signedAtUtc: now,
          createdAt: now,
        }] : [],
      };
      state.epods.unshift(created);
      return created;
    }
    if (entryId === 'verify' && method) {
      const epod = record(state.epods.find(e => e.id === detail && e.tripId === trip.id));
      const input = verifyEpodInputSchema.parse(body);
      check(epod.version === input.version, 'EPOD_VERSION_CONFLICT');
      check(canTransitionEpodVerification(epod.verificationStatus, input.verificationStatus), 'INVALID_EPOD_VERIFICATION_TRANSITION');
      epod.verificationStatus = input.verificationStatus;
      if (input.remarks) epod.remarks = input.remarks;
      epod.verifiedById = actorId;
      epod.verifiedAt = now;
      epod.version += 1;
      epod.updatedAt = now;
      return epod;
    }
  }

  if (area === 'document-requirements') {
    if (id === 'rules' && !method) {
      return state.requirementRules.filter(r => r.organizationId === null || r.organizationId === organizationId);
    }
    if (id === 'rules' && method === 'POST') {
      const input = createRequirementRuleInputSchema.parse(body);
      const rule = {
        id: crypto.randomUUID(),
        organizationId,
        ruleKey: input.ruleKey,
        ruleVersion: input.ruleVersion,
        scopeKind: input.scopeKind,
        countryCode: input.countryCode ?? null,
        requiredCategory: input.requiredCategory,
        conditionExpr: input.conditionExpr,
        expiringWarningDays: input.expiringWarningDays,
        legalSource: input.legalSource,
        effectiveFrom: input.effectiveFrom,
        isActive: input.isActive,
      };
      state.requirementRules.push(rule);
      return rule;
    }
    if (id === 'evaluate' && method === 'POST') {
      const input = evaluateRequirementsInputSchema.parse(body);
      const todayUtc = input.todayUtc ?? now.slice(0, 10);
      const plannedTransportDate = input.plannedTransportDate ?? todayUtc;
      const veh = input.vehicleId ? state.vehicles.find(v => v.id === input.vehicleId) : undefined;
      const trl = input.trailerId ? state.vehicles.find(v => v.id === input.trailerId) : undefined;
      const drv = input.driverId ? state.drivers.find(d => d.id === input.driverId) : undefined;

      return evaluateRequirementRules({
        rules: state.requirementRules.filter(r => r.organizationId === null || r.organizationId === organizationId),
        documents: state.documents
          .filter(d => d.organizationId === organizationId)
          .map(d => ({
            id: d.id,
            category: d.category,
            status: d.status,
            verificationStatus: d.verificationStatus,
            verificationSourceLevel: d.verificationSourceLevel,
            validFrom: d.validFrom,
            validUntil: d.validUntil,
            currentVersionNumber: d.currentVersionNumber,
            links: (d.links ?? []).map(l => ({ entityKind: l.entityKind, entityId: l.entityId })),
          })),
        context: {
          organizationId,
          todayUtc,
          plannedTransportDate,
          vehicle: veh ? { id: veh.id, type: veh.type } : null,
          trailer: trl ? { id: trl.id, type: 'TRAILER' } : null,
          driver: drv ? { id: drv.id } : null,
          freight: input.freightId ? { id: input.freightId, adrRequired: input.adrRequired, isInternational: input.isInternational } : null,
          routeCountries: input.routeCountries ?? [],
          adrRequired: input.adrRequired ?? false,
          isInternational: input.isInternational ?? false,
        },
        evaluatedAtUtc: now,
      });
    }
  }

  if (area === 'finance' && id === 'invoices') {
    if (!action && !method) {
      return state.invoices.filter(i => i.organizationId === organizationId);
    }
    if (action === 'trips' && entryId === 'comparison' && !method) {
      const trip = record(state.trips.find(t => t.id === detail && t.organizationId === organizationId));
      const est = state.estimates.find(e => e.tripId === trip.id);
      const postedCostsCents = state.entries
        .filter(e => e.tripId === trip.id && e.kind === 'COST' && !e.reversedAt)
        .reduce((sum, e) => sum + toCents(e.amount), 0);
      const invoicedCostsCents = state.invoices
        .filter(i => i.organizationId === organizationId && i.status === 'ACTIVE' && i.direction === 'PAYABLE')
        .flatMap(i => i.allocations ?? [])
        .filter(a => a.tripId === trip.id)
        .reduce((sum, a) => sum + toCents(a.allocatedGrossAmount), 0);

      const estTotalCents = est?.result.totalCost ? toCents(est.result.totalCost) : null;
      return {
        tripId: trip.id,
        currency: 'EUR' as const,
        estimatedTotalCost: estTotalCents !== null ? fromCents(estTotalCents) : null,
        estimatedFuelCost: null,
        actualPostedCost: fromCents(postedCostsCents),
        actualInvoicedCost: fromCents(invoicedCostsCents),
        varianceAmount: estTotalCents !== null ? fromCents(invoicedCostsCents - estTotalCents) : null,
        doubleCountGuardPassed: true,
      };
    }
    if ((action === 'reconcile' || !action) && method === 'POST') {
      const input = createDocumentInvoiceInputSchema.parse(body);
      const doc = record(state.documents.find(d => d.id === input.documentId && d.organizationId === organizationId));
      const totalsCheck = validateInvoiceTotals({
        netAmount: input.netAmount,
        taxAmount: input.taxAmount,
        grossAmount: input.grossAmount,
      });
      check(totalsCheck.valid, totalsCheck.errors[0]);
      const allocCheck = validateInvoiceAllocations({
        invoiceNet: input.netAmount,
        invoiceTax: input.taxAmount,
        invoiceGross: input.grossAmount,
        existingAllocations: [],
        newAllocations: input.allocations,
      });
      check(allocCheck.valid, allocCheck.errors[0]);

      for (const alloc of input.allocations) {
        if (alloc.postToLedger) {
          const trip = record(state.trips.find(t => t.id === alloc.tripId));
          check(trip.status === 'COMPLETED', 'TRIP_INCOMPLETE');
        }
      }

      const issuerNormalized = normalizeInvoicePartyOrNumber(input.issuerName);
      const invoiceNumberNormalized = normalizeInvoicePartyOrNumber(input.invoiceNumber);
      const contentHash = doc.versions?.[0]?.contentHash ?? 'f'.repeat(64);
      const hasDuplicate = state.invoices.some(
        existing =>
          existing.organizationId === organizationId
          && existing.status !== 'VOIDED'
          && existing.status !== 'CANCELLED'
          && ((existing.issuerNormalized === issuerNormalized
            && existing.invoiceNumberNormalized === invoiceNumberNormalized
            && existing.currency === input.currency)
            || existing.contentHash === contentHash),
      );
      check(!hasDuplicate, 'DUPLICATE_INVOICE');

      const invoiceId = crypto.randomUUID();
      const inv: DocumentInvoiceView = {
        id: invoiceId,
        organizationId,
        documentId: doc.id,
        status: 'ACTIVE',
        direction: input.direction,
        issuerName: input.issuerName,
        issuerNormalized,
        invoiceNumber: input.invoiceNumber,
        invoiceNumberNormalized,
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate ?? null,
        currency: input.currency,
        taxBasis: input.taxBasis,
        netAmount: formatMoney(input.netAmount),
        taxAmount: formatMoney(input.taxAmount),
        grossAmount: formatMoney(input.grossAmount),
        fxRateDate: input.fxRateDate ?? null,
        fxRate: input.fxRate ?? null,
        paymentStatus: computeInvoicePaymentStatus({
          grossAmount: input.grossAmount,
          paidAmount: '0.00',
          dueDate: input.dueDate ?? null,
          todayUtc: now.slice(0, 10),
        }),
        paidAmount: '0.00',
        originalInvoiceId: input.originalInvoiceId ?? null,
        isCreditNote: input.isCreditNote ?? false,
        bookingId: input.bookingId ?? null,
        carrierOrgId: input.carrierOrgId ?? null,
        paymentProofDocumentId: null,
        contentHash,
        voidedAt: null,
        voidReason: null,
        createdById: actorId,
        createdAt: now,
        updatedAt: now,
        allocations: input.allocations.map(a => ({
          id: crypto.randomUUID(),
          organizationId,
          invoiceId,
          tripId: a.tripId,
          financeEntryId: null,
          postedToLedger: a.postToLedger,
          category: a.category,
          allocatedNetAmount: formatMoney(a.allocatedNetAmount),
          allocatedTaxAmount: formatMoney(a.allocatedTaxAmount),
          allocatedGrossAmount: formatMoney(a.allocatedGrossAmount),
          currency: input.currency,
          createdById: actorId,
          createdAt: now,
        })),
      };
      state.invoices.unshift(inv);
      return inv;
    }

    const inv = record(state.invoices.find(i => i.id === action && i.organizationId === organizationId));
    if (detail === 'reconcile' && method === 'POST') {
      const input = reconcileInvoiceInputSchema.parse(body);
      const allocCheck = validateInvoiceAllocations({
        invoiceNet: inv.netAmount,
        invoiceTax: inv.taxAmount,
        invoiceGross: inv.grossAmount,
        existingAllocations: inv.allocations ?? [],
        newAllocations: input.allocations,
      });
      check(allocCheck.valid, allocCheck.errors[0]);
      inv.allocations = [
        ...(inv.allocations ?? []),
        ...input.allocations.map(a => ({
          id: crypto.randomUUID(),
          organizationId,
          invoiceId: inv.id,
          tripId: a.tripId,
          financeEntryId: null,
          postedToLedger: a.postToLedger,
          category: a.category,
          allocatedNetAmount: formatMoney(a.allocatedNetAmount),
          allocatedTaxAmount: formatMoney(a.allocatedTaxAmount),
          allocatedGrossAmount: formatMoney(a.allocatedGrossAmount),
          currency: inv.currency,
          createdById: actorId,
          createdAt: now,
        })),
      ];
      return inv;
    }
    if (detail === 'payments' && method === 'POST') {
      const input = recordInvoicePaymentInputSchema.parse(body);
      const nextPaidCents = toCents(inv.paidAmount) + toCents(input.paymentAmount);
      check(nextPaidCents <= toCents(inv.grossAmount), 'INVOICE_PAID_AMOUNT_OUT_OF_RANGE');
      inv.paidAmount = fromCents(nextPaidCents);
      inv.paymentProofDocumentId = input.paymentProofDocumentId ?? inv.paymentProofDocumentId;
      inv.paymentStatus = computeInvoicePaymentStatus({
        grossAmount: inv.grossAmount,
        paidAmount: inv.paidAmount,
        dueDate: inv.dueDate,
        todayUtc: now.slice(0, 10),
      });
      inv.updatedAt = now;
      return inv;
    }
    if (detail === 'void' && method === 'POST') {
      const input = voidInvoiceInputSchema.parse(body);
      inv.status = 'VOIDED';
      inv.voidedAt = now;
      inv.voidReason = input.reason;
      inv.updatedAt = now;
      return inv;
    }
  }

  if (area === 'wait-disputes') {
    if (!id && !method) {
      const tripId = query.get('tripId');
      return state.waitDisputes.filter(w => w.organizationId === organizationId && (!tripId || w.tripId === tripId));
    }
    if (!id && method === 'POST') {
      const input = createWaitDisputeInputSchema.parse(body);
      const created: WaitDisputeCaseView = {
        id: crypto.randomUUID(),
        organizationId,
        tripId: input.tripId,
        bookingId: input.bookingId ?? null,
        routeSnapshotId: input.routeSnapshotId ?? null,
        linkedFinanceEntryId: null,
        status: 'DRAFT',
        contractFreeWaitMinutes: input.contractFreeWaitMinutes,
        totalRecordedWaitMinutes: 0,
        billableWaitMinutes: 0,
        rateAmount: formatMoney(input.rateAmount),
        rateUnit: input.rateUnit,
        currency: input.currency,
        claimedAmount: '0.00',
        legalDisclaimer: WAIT_DISPUTE_LEGAL_DISCLAIMER,
        version: 1,
        createdById: actorId,
        createdAt: now,
        updatedAt: now,
        events: [],
      };
      state.waitDisputes.unshift(created);
      return created;
    }
    const dispute = record(state.waitDisputes.find(w => w.id === id && w.organizationId === organizationId));
    if (!action && !method) return dispute;
    if (action === 'events' && method === 'POST') {
      const input = addWaitDisputeEventInputSchema.parse(body);
      const existing = dispute.events ?? [];
      check(
        !hasOverlappingWaitInterval(existing, {
          occurredAtUtc: input.occurredAtUtc,
          endAtUtc: input.endAtUtc ?? null,
        }),
        'OVERLAPPING_WAIT_INTERVAL',
      );
      const ev = {
        id: crypto.randomUUID(),
        disputeId: dispute.id,
        eventKind: input.eventKind,
        waitKind: input.waitKind,
        occurredAtUtc: input.occurredAtUtc,
        endAtUtc: input.endAtUtc ?? null,
        durationMinutes: input.durationMinutes ?? null,
        countsAsLegalRest: input.countsAsLegalRest,
        partyRole: input.partyRole,
        note: input.note ?? null,
        documentId: input.documentId ?? null,
        actorId,
        createdAt: now,
      };
      dispute.events = [...existing, ev];
      const totals = computeWaitDisputeTotals({
        contractFreeWaitMinutes: dispute.contractFreeWaitMinutes,
        events: dispute.events,
        rateAmount: dispute.rateAmount ?? '0',
        rateUnit: dispute.rateUnit,
      });
      dispute.totalRecordedWaitMinutes = totals.totalRecordedWaitMinutes;
      dispute.billableWaitMinutes = totals.billableWaitMinutes;
      dispute.claimedAmount = totals.claimedAmount;
      if (dispute.status === 'DRAFT') dispute.status = 'EVIDENCE_COLLECTED';
      dispute.version += 1;
      dispute.updatedAt = now;
      return dispute;
    }
    if (action === 'status' && method === 'PATCH') {
      const input = updateWaitDisputeStatusInputSchema.parse(body);
      check(dispute.version === input.version, 'DISPUTE_VERSION_CONFLICT');
      check(canTransitionWaitDisputeStatus(dispute.status, input.status), 'INVALID_DISPUTE_TRANSITION');
      dispute.status = input.status;
      dispute.version += 1;
      dispute.updatedAt = now;
      return dispute;
    }
    if (action === 'post-fee' && method === 'POST') {
      check(dispute.status === 'RESOLVED_AGREED', 'DISPUTE_NOT_RESOLVED_AGREED');
      check(!dispute.linkedFinanceEntryId, 'WAIT_FEE_ALREADY_POSTED');
      dispute.linkedFinanceEntryId = crypto.randomUUID();
      dispute.version += 1;
      dispute.updatedAt = now;
      return dispute;
    }
  }

  if (area === 'tracking-links' && !method) {
    const tripId = query.get('tripId');
    return state.trackingLinks.filter(l => l.organizationId === organizationId && (!tripId || l.tripId === tripId));
  }

  if (area === 'tracking') {
    if (!id && method === 'POST') {
      const input = createCustomerTrackingLinkInputSchema.parse(body);
      const link = {
        id: crypto.randomUUID(),
        organizationId,
        tripId: input.tripId,
        allowEpodSummary: input.allowEpodSummary,
        allowCmrStatus: input.allowCmrStatus,
        redactFinancials: true,
        redactDriverIdentity: true,
        expiresAt: input.expiresAt,
        revokedAt: null,
        createdById: actorId,
        createdAt: now,
      };
      state.trackingLinks.unshift(link);
      const token = crypto.randomUUID();
      return { link, token, trackingPath: `/api/v1/tracking/${token}` };
    }
    if (action === 'revoke' && method === 'POST') {
      const link = record(state.trackingLinks.find(l => l.id === id && l.organizationId === organizationId));
      link.revokedAt = now;
      return link;
    }
  }

  return undefined;
}
