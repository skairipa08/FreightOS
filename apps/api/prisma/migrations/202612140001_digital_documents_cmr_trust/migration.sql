-- Sprint 10: Digital Documents, CMR/e-CMR, Electronic Proof of Delivery & Operational Trust

-- AlterEnum AuditAction
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_QUARANTINE_RELEASED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_SHARED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_SHARE_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_ANONYMIZED';
ALTER TYPE "AuditAction" ADD VALUE 'CMR_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CMR_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE 'CMR_SIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'CMR_AMENDED';
ALTER TYPE "AuditAction" ADD VALUE 'CMR_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'CMR_PDF_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'EPOD_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'EPOD_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'EXTRACTION_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'EXTRACTION_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'INVOICE_RECONCILED';
ALTER TYPE "AuditAction" ADD VALUE 'INVOICE_PAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'INVOICE_VOIDED';
ALTER TYPE "AuditAction" ADD VALUE 'DISPUTE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DISPUTE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRACKING_LINK_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRACKING_LINK_REVOKED';

-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM (
  'CMR', 'ECMR', 'POD', 'EPOD', 'WAYBILL', 'INVOICE', 'TRANSPORT_CONTRACT',
  'LOADING_PHOTO', 'UNLOADING_PHOTO', 'VEHICLE_REGISTRATION', 'TRAILER_REGISTRATION',
  'INSURANCE_CERTIFICATE', 'INSPECTION_CERTIFICATE', 'DRIVER_LICENSE', 'ADR_CERTIFICATE',
  'COMPETENCE_CERTIFICATE', 'TRANSPORT_PERMIT', 'CUSTOMS_TRANSIT', 'FUEL_RECEIPT',
  'TOLL_RECEIPT', 'OTHER'
);

CREATE TYPE "DocumentLifecycleStatus" AS ENUM (
  'PENDING_UPLOAD', 'ACTIVE', 'SUPERSEDED', 'ARCHIVED', 'CANCELLED', 'ANONYMIZED'
);

CREATE TYPE "DocumentVerificationStatus" AS ENUM (
  'UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED', 'VERIFICATION_UNAVAILABLE'
);

CREATE TYPE "DocumentVerificationSourceLevel" AS ENUM (
  'NONE', 'MANUAL_INTERNAL_REVIEW', 'OFFICIAL_AUTHORITY_VERIFIED'
);

CREATE TYPE "MalwareScanStatus" AS ENUM (
  'QUARANTINED', 'SCAN_UNAVAILABLE', 'CLEAN', 'INFECTED'
);

CREATE TYPE "DocumentEntityKind" AS ENUM (
  'ORGANIZATION', 'VEHICLE', 'TRAILER', 'DRIVER', 'FREIGHT', 'BOOKING',
  'TRIP', 'TRIP_STOP', 'FINANCE_ENTRY', 'INVOICE', 'WAIT_DISPUTE'
);

CREATE TYPE "CmrLifecycleStatus" AS ENUM (
  'DRAFT', 'ISSUED', 'PARTIALLY_SIGNED', 'SIGNED', 'AMENDED', 'CANCELLED'
);

CREATE TYPE "CmrLegalValidityStatus" AS ENUM (
  'DRAFT_NOT_VALID',
  'DIGITAL_CMR_OPERATIONAL_ONLY',
  'NOT_LEGALLY_VALID_ECMR_UNVERIFIED_COUNTRY',
  'NOT_LEGALLY_VALID_ECMR_DOMESTIC',
  'NOT_LEGALLY_VALID_ECMR_MISSING_ART5_AGREEMENT',
  'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE',
  'LEGALLY_VALID_ECMR'
);

CREATE TYPE "SignatureMethod" AS ENUM (
  'SIMPLE_DRAWN', 'USER_APPROVAL', 'QUALIFIED_ESIGNATURE'
);

CREATE TYPE "SignerPartyRole" AS ENUM (
  'CONSIGNOR', 'CARRIER', 'CONSIGNEE', 'DRIVER', 'CUSTOMS_AGENT'
);

CREATE TYPE "EpodDeliveryStatus" AS ENUM (
  'DELIVERED_CLEAN', 'DELIVERED_WITH_RESERVATIONS', 'PARTIAL_DELIVERY', 'REFUSED'
);

CREATE TYPE "EpodVerificationStatus" AS ENUM (
  'UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'DISPUTED'
);

CREATE TYPE "RequirementComplianceStatus" AS ENUM (
  'MISSING', 'UPLOADED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED',
  'EXPIRED', 'EXPIRING_SOON', 'NOT_APPLICABLE', 'VERIFICATION_UNAVAILABLE'
);

CREATE TYPE "ExtractionStatus" AS ENUM (
  'PENDING', 'EXTRACTED', 'NEEDS_REVIEW', 'APPROVED', 'REJECTED',
  'BLOCKED_ENGINE_UNAVAILABLE', 'FAILED'
);

CREATE TYPE "InvoiceLifecycleStatus" AS ENUM (
  'DRAFT', 'ACTIVE', 'VOIDED', 'CANCELLED'
);

CREATE TYPE "InvoiceDirection" AS ENUM (
  'PAYABLE', 'RECEIVABLE'
);

CREATE TYPE "InvoicePaymentStatus" AS ENUM (
  'UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'DISPUTED'
);

CREATE TYPE "WaitDisputeStatus" AS ENUM (
  'DRAFT', 'EVIDENCE_COLLECTED', 'SUBMITTED', 'UNDER_REVIEW',
  'OBJECTED', 'RESOLVED_AGREED', 'CLOSED_UNRESOLVED'
);

-- AlterTable FinanceEntry composite key for InvoiceTripAllocation / WaitDisputeCase FK
CREATE UNIQUE INDEX "FinanceEntry_organizationId_id_key" ON "FinanceEntry"("organizationId", "id");

-- CreateTable Document
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "category" "DocumentCategory" NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "documentNumber" VARCHAR(80),
    "issuingAuthority" VARCHAR(120),
    "issueDate" DATE,
    "validFrom" DATE,
    "validUntil" DATE,
    "status" "DocumentLifecycleStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "verificationStatus" "DocumentVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verificationSourceLevel" "DocumentVerificationSourceLevel" NOT NULL DEFAULT 'NONE',
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMPTZ(3),
    "verificationNote" VARCHAR(500),
    "currentVersionNumber" INTEGER NOT NULL DEFAULT 0,
    "containsPersonalData" BOOLEAN NOT NULL DEFAULT false,
    "retentionUntil" TIMESTAMPTZ(3),
    "anonymizedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Document_version_nonneg_chk" CHECK ("currentVersionNumber" >= 0 AND "version" >= 1)
);

-- CreateTable DocumentVersion
CREATE TABLE "DocumentVersion" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "originalFileName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "storageProvider" VARCHAR(24) NOT NULL,
    "storageKey" VARCHAR(255) NOT NULL,
    "scanStatus" "MalwareScanStatus" NOT NULL DEFAULT 'QUARANTINED',
    "quarantined" BOOLEAN NOT NULL DEFAULT true,
    "quarantineReleasedAt" TIMESTAMPTZ(3),
    "quarantineReleasedById" UUID,
    "scanDetail" VARCHAR(500),
    "scannedAt" TIMESTAMPTZ(3),
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentVersion_size_nonneg_chk" CHECK ("sizeBytes" >= 0 AND "versionNumber" >= 1)
);

-- CreateTable DocumentLink
CREATE TABLE "DocumentLink" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "entityKind" "DocumentEntityKind" NOT NULL,
    "entityId" UUID NOT NULL,
    "stopSequence" INTEGER,
    "stopKey" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentLink_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentLink_stop_key_chk" CHECK ("stopKey" >= 0)
);

-- CreateTable DocumentShare
CREATE TABLE "DocumentShare" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "ownerOrgId" UUID NOT NULL,
    "targetOrgId" UUID,
    "bookingId" UUID,
    "tripId" UUID,
    "allowDownload" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "revokedById" UUID,
    "grantedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable DocumentDownloadToken
CREATE TABLE "DocumentDownloadToken" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "issuedToOrgId" UUID NOT NULL,
    "issuedToUserId" UUID NOT NULL,
    "shareId" UUID,
    "tokenHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "maxUses" INTEGER NOT NULL DEFAULT 1,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentDownloadToken_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentDownloadToken_uses_chk" CHECK ("usedCount" >= 0 AND "maxUses" >= 1)
);

-- CreateTable CmrDocument
CREATE TABLE "CmrDocument" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "freightId" UUID,
    "bookingId" UUID,
    "documentId" UUID,
    "cmrNumber" VARCHAR(48) NOT NULL,
    "status" "CmrLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "legalValidityStatus" "CmrLegalValidityStatus" NOT NULL DEFAULT 'DRAFT_NOT_VALID',
    "locale" "Locale" NOT NULL DEFAULT 'tr',
    "currentRevision" INTEGER NOT NULL DEFAULT 1,
    "art5ProcedureAgreed" BOOLEAN NOT NULL DEFAULT false,
    "art5AgreementAt" TIMESTAMPTZ(3),
    "isInternational" BOOLEAN NOT NULL DEFAULT true,
    "originCountry" CHAR(2) NOT NULL,
    "destinationCountry" CHAR(2) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelledReason" VARCHAR(240),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CmrDocument_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CmrDocument_rev_chk" CHECK ("currentRevision" >= 1 AND "version" >= 1)
);

-- CreateTable CmrRevision
CREATE TABLE "CmrRevision" (
    "id" UUID NOT NULL,
    "cmrId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "requestKey" UUID,
    "particulars" JSONB NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "amendmentReason" VARCHAR(240),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CmrRevision_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CmrRevision_rev_chk" CHECK ("revisionNumber" >= 1)
);

-- CreateTable ElectronicSignatureRecord
CREATE TABLE "ElectronicSignatureRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "requestKey" UUID,
    "cmrId" UUID,
    "cmrRevisionId" UUID,
    "epodId" UUID,
    "documentVersionId" UUID,
    "targetContentHash" CHAR(64) NOT NULL,
    "signerPartyRole" "SignerPartyRole" NOT NULL,
    "signerName" VARCHAR(120) NOT NULL,
    "signerAuthority" VARCHAR(120) NOT NULL,
    "signerUserId" UUID,
    "signatureMethod" "SignatureMethod" NOT NULL,
    "providerId" VARCHAR(32) NOT NULL,
    "providerVerificationStatus" VARCHAR(32) NOT NULL,
    "consentStatement" VARCHAR(500) NOT NULL,
    "drawnSvgOrDataRef" TEXT,
    "signedAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "ipAuditHash" CHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ElectronicSignatureRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable EpodRecord
CREATE TABLE "EpodRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "stopSequence" INTEGER NOT NULL,
    "revisionNumber" INTEGER NOT NULL DEFAULT 1,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "parentEpodId" UUID,
    "documentId" UUID,
    "deliveryStatus" "EpodDeliveryStatus" NOT NULL,
    "verificationStatus" "EpodVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "recipientName" VARCHAR(120) NOT NULL,
    "recipientRole" VARCHAR(80) NOT NULL,
    "deliveredAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "expectedQuantity" DOUBLE PRECISION,
    "deliveredQuantity" DOUBLE PRECISION,
    "damagedQuantity" DOUBLE PRECISION,
    "missingQuantity" DOUBLE PRECISION,
    "unitLabel" VARCHAR(32),
    "reservations" VARCHAR(1000),
    "remarks" VARCHAR(1000),
    "geoConsentGiven" BOOLEAN NOT NULL DEFAULT false,
    "geoLat" DOUBLE PRECISION,
    "geoLng" DOUBLE PRECISION,
    "geoAccuracyM" DOUBLE PRECISION,
    "version" INTEGER NOT NULL DEFAULT 1,
    "recordedById" UUID NOT NULL,
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EpodRecord_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EpodRecord_qty_chk" CHECK (
      ("expectedQuantity" IS NULL OR "expectedQuantity" >= 0)
      AND ("deliveredQuantity" IS NULL OR "deliveredQuantity" >= 0)
      AND ("damagedQuantity" IS NULL OR "damagedQuantity" >= 0)
      AND ("missingQuantity" IS NULL OR "missingQuantity" >= 0)
    ),
    CONSTRAINT "EpodRecord_geo_consent_chk" CHECK (
      "geoConsentGiven" = true OR ("geoLat" IS NULL AND "geoLng" IS NULL AND "geoAccuracyM" IS NULL)
    )
);

-- CreateTable EpodPhoto
CREATE TABLE "EpodPhoto" (
    "id" UUID NOT NULL,
    "epodId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "caption" VARCHAR(240) NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EpodPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable DocumentRequirementRule
CREATE TABLE "DocumentRequirementRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "ruleKey" VARCHAR(80) NOT NULL,
    "ruleVersion" INTEGER NOT NULL DEFAULT 1,
    "scopeKind" VARCHAR(24) NOT NULL,
    "countryCode" CHAR(2),
    "requiredCategory" "DocumentCategory" NOT NULL,
    "conditionExpr" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "expiringWarningDays" INTEGER NOT NULL DEFAULT 30,
    "legalSource" VARCHAR(200) NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentRequirementRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentRequirementRule_scope_chk" CHECK (
      "scopeKind" IN ('COMPANY', 'VEHICLE', 'TRAILER', 'DRIVER', 'FREIGHT', 'ROUTE_COUNTRY')
      AND "expiringWarningDays" >= 1
    )
);

-- CreateTable DocumentExtractionJob
CREATE TABLE "DocumentExtractionJob" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "providerId" VARCHAR(40) NOT NULL,
    "modelVersion" VARCHAR(40) NOT NULL,
    "status" "ExtractionStatus" NOT NULL,
    "detectedCategory" "DocumentCategory",
    "rawText" TEXT,
    "pageCount" INTEGER NOT NULL DEFAULT 0,
    "errorCode" VARCHAR(80),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DocumentExtractionJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable DocumentExtractionField
CREATE TABLE "DocumentExtractionField" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "fieldKey" VARCHAR(80) NOT NULL,
    "rawText" VARCHAR(500) NOT NULL,
    "normalizedValue" VARCHAR(500),
    "pageNumber" INTEGER NOT NULL DEFAULT 1,
    "sourceRegion" VARCHAR(120),
    "extractionMethod" VARCHAR(40) NOT NULL,
    "engineConfidence" DOUBLE PRECISION,
    "approvalStatus" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "correctedValue" VARCHAR(500),
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DocumentExtractionField_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentExtractionField_approval_chk" CHECK (
      "approvalStatus" IN ('PENDING', 'APPROVED', 'CORRECTED', 'REJECTED')
    )
);

-- CreateTable DocumentInvoice
CREATE TABLE "DocumentInvoice" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "status" "InvoiceLifecycleStatus" NOT NULL DEFAULT 'ACTIVE',
    "requestKey" UUID,
    "direction" "InvoiceDirection" NOT NULL,
    "issuerName" VARCHAR(160) NOT NULL,
    "issuerNormalized" VARCHAR(160) NOT NULL,
    "invoiceNumber" VARCHAR(80) NOT NULL,
    "invoiceNumberNormalized" VARCHAR(80) NOT NULL,
    "invoiceDate" DATE NOT NULL,
    "dueDate" DATE,
    "currency" CHAR(3) NOT NULL,
    "taxBasis" VARCHAR(10) NOT NULL DEFAULT 'NET',
    "netAmount" DECIMAL(20,4) NOT NULL,
    "taxAmount" DECIMAL(20,4) NOT NULL,
    "grossAmount" DECIMAL(20,4) NOT NULL,
    "fxRateDate" DATE,
    "fxRate" DECIMAL(18,8),
    "paymentStatus" "InvoicePaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "paidAmount" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "paymentProofDocumentId" UUID,
    "contentHash" CHAR(64) NOT NULL,
    "voidedAt" TIMESTAMPTZ(3),
    "voidReason" VARCHAR(240),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DocumentInvoice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentInvoice_tax_basis_chk" CHECK ("taxBasis" IN ('NET', 'GROSS')),
    CONSTRAINT "DocumentInvoice_amounts_chk" CHECK (
      "netAmount" >= 0
      AND "taxAmount" >= 0
      AND "grossAmount" >= 0
      AND "netAmount" + "taxAmount" = "grossAmount"
      AND "paidAmount" >= 0
      AND "paidAmount" <= "grossAmount"
    )
);

-- CreateTable InvoiceTripAllocation
CREATE TABLE "InvoiceTripAllocation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "requestKey" UUID,
    "financeEntryId" UUID,
    "postedToLedger" BOOLEAN NOT NULL DEFAULT false,
    "category" VARCHAR(32) NOT NULL,
    "allocatedNetAmount" DECIMAL(20,4) NOT NULL,
    "allocatedTaxAmount" DECIMAL(20,4) NOT NULL,
    "allocatedGrossAmount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceTripAllocation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvoiceTripAllocation_amounts_chk" CHECK (
      "allocatedNetAmount" >= 0
      AND "allocatedTaxAmount" >= 0
      AND "allocatedGrossAmount" > 0
      AND "allocatedNetAmount" + "allocatedTaxAmount" = "allocatedGrossAmount"
    )
);

-- CreateTable WaitDisputeCase
CREATE TABLE "WaitDisputeCase" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "bookingId" UUID,
    "routeSnapshotId" UUID,
    "linkedFinanceEntryId" UUID,
    "status" "WaitDisputeStatus" NOT NULL DEFAULT 'DRAFT',
    "contractFreeWaitMinutes" INTEGER NOT NULL,
    "totalRecordedWaitMinutes" INTEGER NOT NULL DEFAULT 0,
    "billableWaitMinutes" INTEGER NOT NULL DEFAULT 0,
    "rateAmount" DECIMAL(20,4) NOT NULL,
    "rateUnit" VARCHAR(16) NOT NULL DEFAULT 'HOURLY',
    "currency" CHAR(3) NOT NULL,
    "claimedAmount" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "legalDisclaimer" VARCHAR(80) NOT NULL DEFAULT 'EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WaitDisputeCase_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WaitDisputeCase_checks" CHECK (
      "contractFreeWaitMinutes" >= 0
      AND "totalRecordedWaitMinutes" >= 0
      AND "billableWaitMinutes" >= 0
      AND "rateAmount" >= 0
      AND "claimedAmount" >= 0
      AND "rateUnit" IN ('HOURLY', 'DAILY')
    )
);

-- CreateTable WaitDisputeEvent
CREATE TABLE "WaitDisputeEvent" (
    "id" UUID NOT NULL,
    "disputeId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "eventKind" VARCHAR(32) NOT NULL,
    "waitKind" VARCHAR(32) NOT NULL,
    "occurredAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "endAtUtc" TIMESTAMPTZ(3),
    "durationMinutes" INTEGER,
    "countsAsLegalRest" BOOLEAN NOT NULL DEFAULT false,
    "partyRole" "SignerPartyRole" NOT NULL,
    "note" VARCHAR(500),
    "documentId" UUID,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaitDisputeEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WaitDisputeEvent_checks" CHECK (
      "eventKind" IN ('ARRIVED', 'LOADING_START', 'LOADING_END', 'UNLOADING_START', 'UNLOADING_END', 'DELAY_LOGGED', 'PARTY_APPROVED', 'OBJECTION_RAISED', 'EVIDENCE_ATTACHED', 'STATUS_CHANGED')
      AND "waitKind" IN ('BORDER_CROSSING', 'CUSTOMS', 'LOADING', 'UNLOADING', 'PORT', 'FERRY', 'TERMINAL', 'OPERATIONAL_WAIT')
      AND ("durationMinutes" IS NULL OR "durationMinutes" >= 0)
    )
);

-- CreateTable CustomerTrackingLink
CREATE TABLE "CustomerTrackingLink" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "allowEpodSummary" BOOLEAN NOT NULL DEFAULT true,
    "allowCmrStatus" BOOLEAN NOT NULL DEFAULT true,
    "redactFinancials" BOOLEAN NOT NULL DEFAULT true,
    "redactDriverIdentity" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerTrackingLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable DocumentRetentionPolicy
CREATE TABLE "DocumentRetentionPolicy" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "category" "DocumentCategory" NOT NULL,
    "retentionDays" INTEGER NOT NULL,
    "anonymizePersonalDataAfterDays" INTEGER,
    "legalBasisNote" VARCHAR(300) NOT NULL,
    "updatedById" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DocumentRetentionPolicy_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentRetentionPolicy_days_chk" CHECK (
      "retentionDays" >= 1
      AND ("anonymizePersonalDataAfterDays" IS NULL OR "anonymizePersonalDataAfterDays" >= 1)
    )
);

-- CreateTable DocumentIdempotencyKey
CREATE TABLE "DocumentIdempotencyKey" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scope" VARCHAR(48) NOT NULL,
    "requestKey" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentIdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- Unique & Regular Indexes
CREATE UNIQUE INDEX "Document_organizationId_id_key" ON "Document"("organizationId", "id");
CREATE INDEX "Document_organizationId_category_status_idx" ON "Document"("organizationId", "category", "status");
CREATE INDEX "Document_organizationId_validUntil_idx" ON "Document"("organizationId", "validUntil");
CREATE INDEX "Document_organizationId_createdAt_idx" ON "Document"("organizationId", "createdAt");

CREATE UNIQUE INDEX "DocumentVersion_storageKey_key" ON "DocumentVersion"("storageKey");
CREATE UNIQUE INDEX "DocumentVersion_documentId_versionNumber_key" ON "DocumentVersion"("documentId", "versionNumber");
CREATE UNIQUE INDEX "DocumentVersion_organizationId_id_key" ON "DocumentVersion"("organizationId", "id");
CREATE INDEX "DocumentVersion_organizationId_contentHash_idx" ON "DocumentVersion"("organizationId", "contentHash");

CREATE UNIQUE INDEX "DocumentLink_organizationId_documentId_entityKind_entityId_stopKey_key"
  ON "DocumentLink"("organizationId", "documentId", "entityKind", "entityId", "stopKey");
CREATE INDEX "DocumentLink_organizationId_entityKind_entityId_idx" ON "DocumentLink"("organizationId", "entityKind", "entityId");

CREATE INDEX "DocumentShare_targetOrgId_revokedAt_idx" ON "DocumentShare"("targetOrgId", "revokedAt");
CREATE INDEX "DocumentShare_documentId_revokedAt_idx" ON "DocumentShare"("documentId", "revokedAt");

CREATE UNIQUE INDEX "DocumentDownloadToken_tokenHash_key" ON "DocumentDownloadToken"("tokenHash");
CREATE INDEX "DocumentDownloadToken_organizationId_documentId_idx" ON "DocumentDownloadToken"("organizationId", "documentId");
CREATE INDEX "DocumentDownloadToken_expiresAt_idx" ON "DocumentDownloadToken"("expiresAt");

CREATE UNIQUE INDEX "CmrDocument_organizationId_id_key" ON "CmrDocument"("organizationId", "id");
CREATE UNIQUE INDEX "CmrDocument_organizationId_cmrNumber_key" ON "CmrDocument"("organizationId", "cmrNumber");
CREATE INDEX "CmrDocument_organizationId_tripId_idx" ON "CmrDocument"("organizationId", "tripId");

CREATE UNIQUE INDEX "CmrRevision_cmrId_revisionNumber_key" ON "CmrRevision"("cmrId", "revisionNumber");
CREATE UNIQUE INDEX "CmrRevision_organizationId_id_key" ON "CmrRevision"("organizationId", "id");
CREATE UNIQUE INDEX "CmrRevision_organizationId_requestKey_key" ON "CmrRevision"("organizationId", "requestKey");

CREATE UNIQUE INDEX "ElectronicSignatureRecord_organizationId_requestKey_key"
  ON "ElectronicSignatureRecord"("organizationId", "requestKey");
CREATE INDEX "ElectronicSignatureRecord_cmrRevisionId_idx" ON "ElectronicSignatureRecord"("cmrRevisionId");
CREATE INDEX "ElectronicSignatureRecord_epodId_idx" ON "ElectronicSignatureRecord"("epodId");

CREATE UNIQUE INDEX "EpodRecord_organizationId_id_key" ON "EpodRecord"("organizationId", "id");
CREATE UNIQUE INDEX "EpodRecord_organizationId_tripId_stopSequence_revisionNumber_key"
  ON "EpodRecord"("organizationId", "tripId", "stopSequence", "revisionNumber");
CREATE INDEX "EpodRecord_organizationId_tripId_isCurrent_idx" ON "EpodRecord"("organizationId", "tripId", "isCurrent");
-- Partial unique index ensuring only one active ePOD per (organizationId, tripId, stopSequence)
CREATE UNIQUE INDEX "EpodRecord_active_stop_key"
  ON "EpodRecord"("organizationId", "tripId", "stopSequence")
  WHERE "isCurrent" = true;

CREATE INDEX "EpodPhoto_epodId_sortOrder_idx" ON "EpodPhoto"("epodId", "sortOrder");

CREATE UNIQUE INDEX "DocumentRequirementRule_ruleKey_ruleVersion_key" ON "DocumentRequirementRule"("ruleKey", "ruleVersion");
CREATE INDEX "DocumentRequirementRule_organizationId_scopeKind_isActive_idx"
  ON "DocumentRequirementRule"("organizationId", "scopeKind", "isActive");

CREATE UNIQUE INDEX "DocumentExtractionJob_organizationId_id_key" ON "DocumentExtractionJob"("organizationId", "id");
CREATE UNIQUE INDEX "DocumentExtractionJob_organizationId_contentHash_providerId_modelVersion_key"
  ON "DocumentExtractionJob"("organizationId", "contentHash", "providerId", "modelVersion");
CREATE INDEX "DocumentExtractionJob_organizationId_documentId_createdAt_idx"
  ON "DocumentExtractionJob"("organizationId", "documentId", "createdAt");

CREATE INDEX "DocumentExtractionField_jobId_idx" ON "DocumentExtractionField"("jobId");

CREATE UNIQUE INDEX "DocumentInvoice_organizationId_id_key" ON "DocumentInvoice"("organizationId", "id");
CREATE UNIQUE INDEX "DocumentInvoice_organizationId_requestKey_key" ON "DocumentInvoice"("organizationId", "requestKey");
CREATE INDEX "DocumentInvoice_organizationId_status_invoiceDate_idx"
  ON "DocumentInvoice"("organizationId", "status", "invoiceDate");
-- Partial unique indexes preventing active duplicate invoices while allowing void/re-upload
CREATE UNIQUE INDEX "DocumentInvoice_active_issuer_num_key"
  ON "DocumentInvoice"("organizationId", "issuerNormalized", "invoiceNumberNormalized", "currency")
  WHERE "status" NOT IN ('VOIDED', 'CANCELLED');
CREATE UNIQUE INDEX "DocumentInvoice_active_content_hash_key"
  ON "DocumentInvoice"("organizationId", "contentHash")
  WHERE "status" NOT IN ('VOIDED', 'CANCELLED');

CREATE UNIQUE INDEX "InvoiceTripAllocation_financeEntryId_key" ON "InvoiceTripAllocation"("financeEntryId");
CREATE UNIQUE INDEX "InvoiceTripAllocation_organizationId_financeEntryId_key" ON "InvoiceTripAllocation"("organizationId", "financeEntryId");
CREATE UNIQUE INDEX "InvoiceTripAllocation_invoiceId_tripId_category_key"
  ON "InvoiceTripAllocation"("invoiceId", "tripId", "category");
CREATE UNIQUE INDEX "InvoiceTripAllocation_organizationId_requestKey_key"
  ON "InvoiceTripAllocation"("organizationId", "requestKey");
CREATE INDEX "InvoiceTripAllocation_organizationId_tripId_idx" ON "InvoiceTripAllocation"("organizationId", "tripId");

CREATE UNIQUE INDEX "WaitDisputeCase_linkedFinanceEntryId_key" ON "WaitDisputeCase"("linkedFinanceEntryId");
CREATE UNIQUE INDEX "WaitDisputeCase_organizationId_linkedFinanceEntryId_key" ON "WaitDisputeCase"("organizationId", "linkedFinanceEntryId");
CREATE UNIQUE INDEX "WaitDisputeCase_organizationId_id_key" ON "WaitDisputeCase"("organizationId", "id");
CREATE INDEX "WaitDisputeCase_organizationId_tripId_idx" ON "WaitDisputeCase"("organizationId", "tripId");

CREATE INDEX "WaitDisputeEvent_disputeId_occurredAtUtc_idx" ON "WaitDisputeEvent"("disputeId", "occurredAtUtc");

CREATE UNIQUE INDEX "CustomerTrackingLink_tokenHash_key" ON "CustomerTrackingLink"("tokenHash");
CREATE INDEX "CustomerTrackingLink_organizationId_tripId_idx" ON "CustomerTrackingLink"("organizationId", "tripId");
CREATE INDEX "CustomerTrackingLink_expiresAt_idx" ON "CustomerTrackingLink"("expiresAt");

CREATE UNIQUE INDEX "DocumentRetentionPolicy_organizationId_category_key"
  ON "DocumentRetentionPolicy"("organizationId", "category");

CREATE UNIQUE INDEX "DocumentIdempotencyKey_organizationId_scope_requestKey_key"
  ON "DocumentIdempotencyKey"("organizationId", "scope", "requestKey");
CREATE INDEX "DocumentIdempotencyKey_organizationId_resourceId_idx"
  ON "DocumentIdempotencyKey"("organizationId", "resourceId");

-- Foreign Keys
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentVersion"
  ADD CONSTRAINT "DocumentVersion_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentVersion_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentLink"
  ADD CONSTRAINT "DocumentLink_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentLink_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentShare"
  ADD CONSTRAINT "DocumentShare_ownerOrgId_fkey"
  FOREIGN KEY ("ownerOrgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentShare_ownerOrgId_documentId_fkey"
  FOREIGN KEY ("ownerOrgId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentShare_targetOrgId_fkey"
  FOREIGN KEY ("targetOrgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentShare_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentShare_ownerOrgId_tripId_fkey"
  FOREIGN KEY ("ownerOrgId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentDownloadToken"
  ADD CONSTRAINT "DocumentDownloadToken_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentDownloadToken_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentDownloadToken_organizationId_versionId_fkey"
  FOREIGN KEY ("organizationId", "versionId") REFERENCES "DocumentVersion"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentDownloadToken_shareId_fkey"
  FOREIGN KEY ("shareId") REFERENCES "DocumentShare"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CmrDocument"
  ADD CONSTRAINT "CmrDocument_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CmrDocument_organizationId_tripId_fkey"
  FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CmrDocument_organizationId_freightId_fkey"
  FOREIGN KEY ("organizationId", "freightId") REFERENCES "FreightListing"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CmrDocument_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CmrDocument_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CmrRevision"
  ADD CONSTRAINT "CmrRevision_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CmrRevision_organizationId_cmrId_fkey"
  FOREIGN KEY ("organizationId", "cmrId") REFERENCES "CmrDocument"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ElectronicSignatureRecord"
  ADD CONSTRAINT "ElectronicSignatureRecord_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ElectronicSignatureRecord_organizationId_cmrId_fkey"
  FOREIGN KEY ("organizationId", "cmrId") REFERENCES "CmrDocument"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ElectronicSignatureRecord_organizationId_cmrRevisionId_fkey"
  FOREIGN KEY ("organizationId", "cmrRevisionId") REFERENCES "CmrRevision"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ElectronicSignatureRecord_organizationId_epodId_fkey"
  FOREIGN KEY ("organizationId", "epodId") REFERENCES "EpodRecord"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ElectronicSignatureRecord_organizationId_documentVersionId_fkey"
  FOREIGN KEY ("organizationId", "documentVersionId") REFERENCES "DocumentVersion"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EpodRecord"
  ADD CONSTRAINT "EpodRecord_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "EpodRecord_organizationId_tripId_fkey"
  FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "EpodRecord_parentEpodId_fkey"
  FOREIGN KEY ("parentEpodId") REFERENCES "EpodRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "EpodRecord_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EpodPhoto"
  ADD CONSTRAINT "EpodPhoto_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "EpodPhoto_organizationId_epodId_fkey"
  FOREIGN KEY ("organizationId", "epodId") REFERENCES "EpodRecord"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "EpodPhoto_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentRequirementRule"
  ADD CONSTRAINT "DocumentRequirementRule_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentExtractionJob"
  ADD CONSTRAINT "DocumentExtractionJob_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentExtractionJob_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentExtractionJob_organizationId_versionId_fkey"
  FOREIGN KEY ("organizationId", "versionId") REFERENCES "DocumentVersion"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentExtractionField"
  ADD CONSTRAINT "DocumentExtractionField_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentExtractionField_organizationId_jobId_fkey"
  FOREIGN KEY ("organizationId", "jobId") REFERENCES "DocumentExtractionJob"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DocumentInvoice"
  ADD CONSTRAINT "DocumentInvoice_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentInvoice_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentInvoice_organizationId_paymentProofDocumentId_fkey"
  FOREIGN KEY ("organizationId", "paymentProofDocumentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InvoiceTripAllocation"
  ADD CONSTRAINT "InvoiceTripAllocation_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InvoiceTripAllocation_organizationId_invoiceId_fkey"
  FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "DocumentInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InvoiceTripAllocation_organizationId_tripId_fkey"
  FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InvoiceTripAllocation_organizationId_financeEntryId_fkey"
  FOREIGN KEY ("organizationId", "financeEntryId") REFERENCES "FinanceEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WaitDisputeCase"
  ADD CONSTRAINT "WaitDisputeCase_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitDisputeCase_organizationId_tripId_fkey"
  FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitDisputeCase_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitDisputeCase_organizationId_routeSnapshotId_fkey"
  FOREIGN KEY ("organizationId", "routeSnapshotId") REFERENCES "RouteSnapshot"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitDisputeCase_organizationId_linkedFinanceEntryId_fkey"
  FOREIGN KEY ("organizationId", "linkedFinanceEntryId") REFERENCES "FinanceEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WaitDisputeEvent"
  ADD CONSTRAINT "WaitDisputeEvent_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitDisputeEvent_organizationId_disputeId_fkey"
  FOREIGN KEY ("organizationId", "disputeId") REFERENCES "WaitDisputeCase"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitDisputeEvent_organizationId_documentId_fkey"
  FOREIGN KEY ("organizationId", "documentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerTrackingLink"
  ADD CONSTRAINT "CustomerTrackingLink_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerTrackingLink_organizationId_tripId_fkey"
  FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentRetentionPolicy"
  ADD CONSTRAINT "DocumentRetentionPolicy_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DocumentIdempotencyKey"
  ADD CONSTRAINT "DocumentIdempotencyKey_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Baseline System Document Requirement Rules (TR / EU road freight baseline)
INSERT INTO "DocumentRequirementRule" (
  "id", "organizationId", "ruleKey", "ruleVersion", "scopeKind", "countryCode",
  "requiredCategory", "conditionExpr", "expiringWarningDays", "legalSource", "effectiveFrom", "isActive"
) VALUES
  ('a1000001-0000-4000-8000-000000000001', NULL, 'SYS_COMPANY_TRANSPORT_PERMIT', 1, 'COMPANY', NULL, 'TRANSPORT_PERMIT', '{}'::jsonb, 30, 'EU Regulation 1071/2009 & TR Karayolu Taşıma Yönetmeliği (K1/C2)', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000002', NULL, 'SYS_VEHICLE_REGISTRATION', 1, 'VEHICLE', NULL, 'VEHICLE_REGISTRATION', '{"vehicleTypes":["TRACTOR","RIGID","VAN"]}'::jsonb, 30, 'EU Directive 1999/37/EC Registration Documents', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000003', NULL, 'SYS_VEHICLE_INSPECTION', 1, 'VEHICLE', NULL, 'INSPECTION_CERTIFICATE', '{"vehicleTypes":["TRACTOR","RIGID","VAN"]}'::jsonb, 30, 'EU Directive 2014/45/EU Roadworthiness Inspection', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000004', NULL, 'SYS_VEHICLE_INSURANCE', 1, 'VEHICLE', NULL, 'INSURANCE_CERTIFICATE', '{"vehicleTypes":["TRACTOR","RIGID","VAN"]}'::jsonb, 30, 'EU Motor Insurance Directive 2009/103/EC & CMR Carrier Liability', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000005', NULL, 'SYS_TRAILER_REGISTRATION', 1, 'TRAILER', NULL, 'TRAILER_REGISTRATION', '{"requiresTrailer":true}'::jsonb, 30, 'EU Directive 1999/37/EC Trailer Registration', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000006', NULL, 'SYS_TRAILER_INSPECTION', 1, 'TRAILER', NULL, 'INSPECTION_CERTIFICATE', '{"requiresTrailer":true}'::jsonb, 30, 'EU Directive 2014/45/EU Trailer Roadworthiness Inspection', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000007', NULL, 'SYS_DRIVER_LICENSE', 1, 'DRIVER', NULL, 'DRIVER_LICENSE', '{}'::jsonb, 30, 'EU Directive 2006/126/EC Driving Licences', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000008', NULL, 'SYS_DRIVER_COMPETENCE', 1, 'DRIVER', NULL, 'COMPETENCE_CERTIFICATE', '{}'::jsonb, 30, 'EU Directive 2022/2561 Driver CPC / SRC', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000009', NULL, 'SYS_DRIVER_ADR_CERTIFICATE', 1, 'DRIVER', NULL, 'ADR_CERTIFICATE', '{"adrRequired":true}'::jsonb, 30, 'UNECE ADR Chapter 8.2 Driver Training Certificate', '2026-01-01', true),
  ('a1000001-0000-4000-8000-000000000010', NULL, 'SYS_FREIGHT_INTERNATIONAL_CMR', 1, 'FREIGHT', NULL, 'CMR', '{"internationalOnly":true}'::jsonb, 30, 'UNECE CMR Convention Art. 4 & Art. 6', '2026-01-01', true);
