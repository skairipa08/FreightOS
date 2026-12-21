-- Additive migration: SPRINT-FIX-01 persistence for REC-01, DRV-01 and OPS-01
CREATE TABLE "RecurringLoadTemplateRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "originCity" VARCHAR(120) NOT NULL,
    "originCountry" CHAR(2) NOT NULL,
    "destinationCity" VARCHAR(120) NOT NULL,
    "destinationCountry" CHAR(2) NOT NULL,
    "cargoLabel" VARCHAR(120) NOT NULL,
    "weightKg" INTEGER NOT NULL,
    "routeCorridorCode" VARCHAR(80),
    "publicationMode" VARCHAR(24) NOT NULL DEFAULT 'DRAFT_ONLY',
    "status" VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    "frequency" VARCHAR(16) NOT NULL,
    "daysOfWeek" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "dayOfMonth" INTEGER,
    "pickupTimeHm" VARCHAR(5) NOT NULL,
    "timeZone" VARCHAR(64) NOT NULL DEFAULT 'Europe/Istanbul',
    "startDate" VARCHAR(10) NOT NULL,
    "endDate" VARCHAR(10),
    "excludedDates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "RecurringLoadTemplateRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecurringLoadTemplateRecord_organizationId_status_idx" ON "RecurringLoadTemplateRecord"("organizationId", "status");

CREATE TABLE "RecurringOccurrenceRecord" (
    "id" UUID NOT NULL,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "templateId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "localDate" VARCHAR(10) NOT NULL,
    "localTimeHm" VARCHAR(5) NOT NULL,
    "timeZone" VARCHAR(64) NOT NULL,
    "pickupAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "publicationState" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "requiresFreshCpieEvaluation" BOOLEAN NOT NULL DEFAULT true,
    "linkedFreightId" UUID,
    "originCity" VARCHAR(120) NOT NULL,
    "originCountry" CHAR(2) NOT NULL,
    "destinationCity" VARCHAR(120) NOT NULL,
    "destinationCountry" CHAR(2) NOT NULL,
    "weightKg" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RecurringOccurrenceRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RecurringOccurrenceRecord_idempotencyKey_key" ON "RecurringOccurrenceRecord"("idempotencyKey");
CREATE INDEX "RecurringOccurrenceRecord_organizationId_templateId_idx" ON "RecurringOccurrenceRecord"("organizationId", "templateId");
CREATE INDEX "RecurringOccurrenceRecord_pickupAtUtc_idx" ON "RecurringOccurrenceRecord"("pickupAtUtc");
ALTER TABLE "RecurringOccurrenceRecord" ADD CONSTRAINT "RecurringOccurrenceRecord_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "RecurringLoadTemplateRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VerifiedPartnerRelationRecord" (
    "id" UUID NOT NULL,
    "organizationAId" UUID NOT NULL,
    "organizationBId" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'VERIFIED',
    "verifiedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VerifiedPartnerRelationRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VerifiedPartnerRelationRecord_organizationAId_organizationBId_key" ON "VerifiedPartnerRelationRecord"("organizationAId", "organizationBId");
CREATE INDEX "VerifiedPartnerRelationRecord_organizationAId_status_idx" ON "VerifiedPartnerRelationRecord"("organizationAId", "status");
CREATE INDEX "VerifiedPartnerRelationRecord_organizationBId_status_idx" ON "VerifiedPartnerRelationRecord"("organizationBId", "status");

CREATE TABLE "DriverMarketplaceProfileRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "displayAlias" VARCHAR(60) NOT NULL,
    "regionCity" VARCHAR(80) NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "licenseClasses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "availableFromDate" VARCHAR(10) NOT NULL,
    "yearsExperience" INTEGER NOT NULL,
    "consentGranted" BOOLEAN NOT NULL DEFAULT true,
    "consentOwnerUserId" UUID NOT NULL,
    "consentRevokedAt" TIMESTAMPTZ(3),
    "visibility" VARCHAR(24) NOT NULL DEFAULT 'TENANT_ONLY',
    "publicReleaseGated" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "DriverMarketplaceProfileRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DriverMarketplaceProfileRecord_organizationId_visibility_idx" ON "DriverMarketplaceProfileRecord"("organizationId", "visibility");

CREATE TABLE "DriverJobPostingRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "corridorLabel" VARCHAR(120) NOT NULL,
    "requiredLicenses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visibility" VARCHAR(24) NOT NULL DEFAULT 'TENANT_ONLY',
    "expiresAtDate" VARCHAR(10) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    "publicReleaseGated" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "DriverJobPostingRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DriverJobPostingRecord_organizationId_status_idx" ON "DriverJobPostingRecord"("organizationId", "status");

CREATE TABLE "DriverJobApplicationRecord" (
    "id" UUID NOT NULL,
    "jobPostingId" UUID NOT NULL,
    "driverProfileId" UUID NOT NULL,
    "applicantOrganizationId" UUID NOT NULL,
    "postingOrganizationId" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
    "note" VARCHAR(400),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "DriverJobApplicationRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DriverJobApplicationRecord_jobPostingId_driverProfileId_key" ON "DriverJobApplicationRecord"("jobPostingId", "driverProfileId");
CREATE INDEX "DriverJobApplicationRecord_applicantOrganizationId_status_idx" ON "DriverJobApplicationRecord"("applicantOrganizationId", "status");
CREATE INDEX "DriverJobApplicationRecord_postingOrganizationId_status_idx" ON "DriverJobApplicationRecord"("postingOrganizationId", "status");
ALTER TABLE "DriverJobApplicationRecord" ADD CONSTRAINT "DriverJobApplicationRecord_jobPostingId_fkey" FOREIGN KEY ("jobPostingId") REFERENCES "DriverJobPostingRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverJobApplicationRecord" ADD CONSTRAINT "DriverJobApplicationRecord_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverMarketplaceProfileRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VehicleRentalInquiryRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "vehicleCategory" VARCHAR(32) NOT NULL,
    "regionCity" VARCHAR(80) NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "startDate" VARCHAR(10) NOT NULL,
    "endDate" VARCHAR(10) NOT NULL,
    "notes" VARCHAR(400),
    "status" VARCHAR(24) NOT NULL DEFAULT 'INQUIRY_OPEN',
    "publicReleaseGated" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "VehicleRentalInquiryRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VehicleRentalInquiryRecord_organizationId_status_idx" ON "VehicleRentalInquiryRecord"("organizationId", "status");

CREATE TABLE "OpsExceptionAckRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "exceptionKey" VARCHAR(200) NOT NULL,
    "acknowledgedByUserId" UUID NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpsExceptionAckRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpsExceptionAckRecord_organizationId_exceptionKey_key" ON "OpsExceptionAckRecord"("organizationId", "exceptionKey");
CREATE INDEX "OpsExceptionAckRecord_organizationId_acknowledgedAt_idx" ON "OpsExceptionAckRecord"("organizationId", "acknowledgedAt" DESC);
