-- PR-05 additive migration: mobile driver portal, SMS sandbox links, Excel import/export & ZIP portability
-- Safe rollback: DROP TABLE "DataExportJob", "DataImportJob", "CustomerRecord", "SmsDispatchLog", "DriverTripEvent", "DriverAccessLink";

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DRIVER_LINK_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DRIVER_LINK_EXCHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DRIVER_LINK_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DRIVER_EVENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SMS_SANDBOX_DISPATCHED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DATA_IMPORT_PREVIEWED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DATA_IMPORT_COMMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DATA_EXPORT_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DATA_EXPORT_READY';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DATA_EXPORT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DATA_EXPORT_FAILED';

CREATE TYPE "DriverLinkEventType" AS ENUM (
  'ARRIVED_PICKUP',
  'LOADING_COMPLETE',
  'DEPARTED_PICKUP',
  'ARRIVED_DELIVERY',
  'DELIVERY_COMPLETE',
  'WAITING_START',
  'WAITING_END',
  'NOTE'
);

CREATE TYPE "SmsDispatchPurpose" AS ENUM ('DRIVER_LINK', 'DOCUMENT_LINK');
CREATE TYPE "SmsDispatchStatus" AS ENUM ('SANDBOX_QUEUED', 'BLOCKED_PROVIDER', 'FAILED');
CREATE TYPE "ImportDatasetKind" AS ENUM ('VEHICLES', 'DRIVERS', 'TRIPS', 'CUSTOMERS', 'FINANCE');
CREATE TYPE "ImportJobStatus" AS ENUM ('PREVIEWED', 'COMMITTED', 'FAILED');
CREATE TYPE "ExportJobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED', 'EXPIRED');

CREATE TABLE "DriverAccessLink" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "tripId" UUID NOT NULL,
  "driverId" UUID,
  "createdById" UUID NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "sessionHash" CHAR(64),
  "recipientName" VARCHAR(120),
  "recipientPhoneMasked" VARCHAR(32),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "exchangedAt" TIMESTAMPTZ(3),
  "lastUsedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "revokedById" UUID,
  "exchangeCount" INTEGER NOT NULL DEFAULT 0,
  "maxExchanges" INTEGER NOT NULL DEFAULT 20,
  "idempotencyKey" VARCHAR(160),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DriverAccessLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DriverAccessLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DriverAccessLink_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DriverAccessLink_tokenHash_key" ON "DriverAccessLink"("tokenHash");
CREATE UNIQUE INDEX "DriverAccessLink_sessionHash_key" ON "DriverAccessLink"("sessionHash");
CREATE UNIQUE INDEX "DriverAccessLink_organizationId_id_key" ON "DriverAccessLink"("organizationId", "id");
CREATE UNIQUE INDEX "DriverAccessLink_organizationId_idempotencyKey_key" ON "DriverAccessLink"("organizationId", "idempotencyKey");
CREATE INDEX "DriverAccessLink_organizationId_tripId_createdAt_idx" ON "DriverAccessLink"("organizationId", "tripId", "createdAt");
CREATE INDEX "DriverAccessLink_expiresAt_idx" ON "DriverAccessLink"("expiresAt");

CREATE TABLE "DriverTripEvent" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "tripId" UUID NOT NULL,
  "accessLinkId" UUID NOT NULL,
  "idempotencyKey" VARCHAR(160) NOT NULL,
  "eventType" "DriverLinkEventType" NOT NULL,
  "occurredAtUtc" TIMESTAMPTZ(3) NOT NULL,
  "receivedAtUtc" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" VARCHAR(500),
  "geoConsentGiven" BOOLEAN NOT NULL DEFAULT false,
  "geoLat" DOUBLE PRECISION,
  "geoLng" DOUBLE PRECISION,
  "geoAccuracyM" DOUBLE PRECISION,
  "documentId" UUID,
  "epodId" UUID,
  "waitingMinutes" INTEGER,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DriverTripEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DriverTripEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DriverTripEvent_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DriverTripEvent_accessLinkId_fkey" FOREIGN KEY ("accessLinkId") REFERENCES "DriverAccessLink"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DriverTripEvent_organizationId_idempotencyKey_key" ON "DriverTripEvent"("organizationId", "idempotencyKey");
CREATE INDEX "DriverTripEvent_organizationId_tripId_occurredAtUtc_idx" ON "DriverTripEvent"("organizationId", "tripId", "occurredAtUtc");
CREATE INDEX "DriverTripEvent_accessLinkId_createdAt_idx" ON "DriverTripEvent"("accessLinkId", "createdAt");

CREATE TABLE "SmsDispatchLog" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "tripId" UUID,
  "driverAccessLinkId" UUID,
  "documentId" UUID,
  "createdById" UUID NOT NULL,
  "idempotencyKey" VARCHAR(160) NOT NULL,
  "purpose" "SmsDispatchPurpose" NOT NULL,
  "phoneMasked" VARCHAR(32) NOT NULL,
  "provider" VARCHAR(32) NOT NULL DEFAULT 'SANDBOX',
  "status" "SmsDispatchStatus" NOT NULL DEFAULT 'SANDBOX_QUEUED',
  "messagePreview" VARCHAR(320) NOT NULL,
  "errorDetail" VARCHAR(240),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SmsDispatchLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SmsDispatchLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SmsDispatchLog_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SmsDispatchLog_driverAccessLinkId_fkey" FOREIGN KEY ("driverAccessLinkId") REFERENCES "DriverAccessLink"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SmsDispatchLog_organizationId_idempotencyKey_key" ON "SmsDispatchLog"("organizationId", "idempotencyKey");
CREATE INDEX "SmsDispatchLog_organizationId_tripId_createdAt_idx" ON "SmsDispatchLog"("organizationId", "tripId", "createdAt");

CREATE TABLE "CustomerRecord" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "taxNumber" VARCHAR(40),
  "city" VARCHAR(120),
  "country" CHAR(2),
  "contactName" VARCHAR(120),
  "email" VARCHAR(254),
  "phone" VARCHAR(32),
  "notes" VARCHAR(500),
  "externalCode" VARCHAR(64),
  "archivedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CustomerRecord_organizationId_id_key" ON "CustomerRecord"("organizationId", "id");
CREATE INDEX "CustomerRecord_organizationId_name_idx" ON "CustomerRecord"("organizationId", "name");
CREATE INDEX "CustomerRecord_organizationId_taxNumber_idx" ON "CustomerRecord"("organizationId", "taxNumber");

CREATE TABLE "DataImportJob" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "dataset" "ImportDatasetKind" NOT NULL,
  "status" "ImportJobStatus" NOT NULL DEFAULT 'PREVIEWED',
  "fileName" VARCHAR(160) NOT NULL,
  "fileHash" CHAR(64) NOT NULL,
  "idempotencyKey" VARCHAR(160) NOT NULL,
  "mapping" JSONB NOT NULL DEFAULT '{}',
  "totalRows" INTEGER NOT NULL DEFAULT 0,
  "validRows" INTEGER NOT NULL DEFAULT 0,
  "duplicateRows" INTEGER NOT NULL DEFAULT 0,
  "errorRows" INTEGER NOT NULL DEFAULT 0,
  "committedRows" INTEGER NOT NULL DEFAULT 0,
  "errors" JSONB NOT NULL DEFAULT '[]',
  "previewRows" JSONB NOT NULL DEFAULT '[]',
  "committedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DataImportJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DataImportJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DataImportJob_organizationId_id_key" ON "DataImportJob"("organizationId", "id");
CREATE UNIQUE INDEX "DataImportJob_organizationId_idempotencyKey_key" ON "DataImportJob"("organizationId", "idempotencyKey");
CREATE INDEX "DataImportJob_organizationId_dataset_createdAt_idx" ON "DataImportJob"("organizationId", "dataset", "createdAt");

CREATE TABLE "DataExportJob" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "requestedById" UUID NOT NULL,
  "trustRequestId" UUID,
  "status" "ExportJobStatus" NOT NULL DEFAULT 'QUEUED',
  "storageKey" VARCHAR(256),
  "fileName" VARCHAR(160),
  "sizeBytes" INTEGER,
  "contentHash" CHAR(64),
  "manifest" JSONB,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "errorDetail" VARCHAR(500),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "readyAt" TIMESTAMPTZ(3),
  "downloadedAt" TIMESTAMPTZ(3),
  "downloadCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DataExportJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DataExportJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DataExportJob_organizationId_id_key" ON "DataExportJob"("organizationId", "id");
CREATE INDEX "DataExportJob_organizationId_status_createdAt_idx" ON "DataExportJob"("organizationId", "status", "createdAt");
CREATE INDEX "DataExportJob_expiresAt_idx" ON "DataExportJob"("expiresAt");
