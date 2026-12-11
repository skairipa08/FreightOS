-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'MATCHING_EVALUATED';

-- AlterTable
ALTER TABLE "Vehicle"
ADD COLUMN "lastKnownCity" VARCHAR(120),
ADD COLUMN "lastKnownCountry" CHAR(2),
ADD COLUMN "lastKnownLat" DOUBLE PRECISION,
ADD COLUMN "lastKnownLng" DOUBLE PRECISION,
ADD COLUMN "locationRecordedAt" TIMESTAMPTZ(3),
ADD COLUMN "locationSource" VARCHAR(32);

-- CreateTable
CREATE TABLE "MatchingPolicyVersion" (
    "id" UUID NOT NULL,
    "version" VARCHAR(32) NOT NULL,
    "weights" JSONB NOT NULL,
    "experimental" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchingPolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchingRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "policyVersion" VARCHAR(32) NOT NULL,
    "criteria" JSONB NOT NULL,
    "candidateCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchingSnapshot" (
    "id" UUID NOT NULL,
    "requestId" UUID,
    "organizationId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "listingVersion" INTEGER NOT NULL,
    "vehicleId" UUID NOT NULL,
    "trailerId" UUID,
    "driverId" UUID,
    "policyVersion" VARCHAR(32) NOT NULL,
    "eligibilityStatus" VARCHAR(16) NOT NULL,
    "operationalScore" DECIMAL(5,2),
    "estimateId" UUID,
    "evidence" CHAR(1) NOT NULL,
    "sourceCoverage" VARCHAR(16) NOT NULL,
    "reasons" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchingSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MatchingPolicyVersion_version_key" ON "MatchingPolicyVersion"("version");

-- CreateIndex
CREATE INDEX "MatchingRequest_organizationId_createdAt_idx" ON "MatchingRequest"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "MatchingSnapshot_organizationId_listingId_createdAt_idx" ON "MatchingSnapshot"("organizationId", "listingId", "createdAt");

-- CreateIndex
CREATE INDEX "MatchingSnapshot_organizationId_createdAt_idx" ON "MatchingSnapshot"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_recipientId_deadline_weightKg_idx" ON "MarketplaceListing"("status", "recipientId", "deadline", "weightKg");

-- AddForeignKey
ALTER TABLE "MatchingRequest" ADD CONSTRAINT "MatchingRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchingSnapshot" ADD CONSTRAINT "MatchingSnapshot_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MatchingRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchingSnapshot" ADD CONSTRAINT "MatchingSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchingSnapshot" ADD CONSTRAINT "MatchingSnapshot_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
