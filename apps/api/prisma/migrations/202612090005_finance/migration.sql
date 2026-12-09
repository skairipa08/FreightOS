-- CreateEnum
CREATE TYPE "FinanceProfileKind" AS ENUM ('COMPANY', 'VEHICLE', 'DRIVER', 'CONSUMPTION');

-- CreateEnum
CREATE TYPE "FinanceEntryKind" AS ENUM ('COST', 'REVENUE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'FINANCE_PROFILE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'FINANCE_ESTIMATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'FINANCE_ENTRY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'FINANCE_ENTRY_REVERSED';

-- CreateTable
CREATE TABLE "FinanceProfile" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" "FinanceProfileKind" NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "version" INTEGER NOT NULL,
    "scopeKey" VARCHAR(150) NOT NULL,
    "vehicleId" UUID,
    "driverId" UUID,
    "effectiveOn" DATE NOT NULL,
    "configuration" JSONB NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialEstimate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "freightId" UUID NOT NULL,
    "tripId" UUID,
    "actorId" UUID NOT NULL,
    "engineVersion" VARCHAR(20) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "revenue" DECIMAL(20,4) NOT NULL,
    "knownCost" DECIMAL(20,4) NOT NULL,
    "totalCost" DECIMAL(20,4),
    "profit" DECIMAL(20,4),
    "input" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialEstimateLine" (
    "id" UUID NOT NULL,
    "estimateId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "category" VARCHAR(32) NOT NULL,
    "amount" DECIMAL(20,4),
    "details" JSONB NOT NULL,

    CONSTRAINT "FinancialEstimateLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "kind" "FinanceEntryKind" NOT NULL,
    "category" VARCHAR(32) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "transactionOn" DATE NOT NULL,
    "externalRef" VARCHAR(120),
    "actorId" UUID NOT NULL,
    "details" JSONB NOT NULL,
    "reversedAt" TIMESTAMPTZ(3),
    "reversalReason" VARCHAR(240),
    "reversedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinanceProfile_organizationId_kind_effectiveOn_idx" ON "FinanceProfile"("organizationId", "kind", "effectiveOn");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceProfile_organizationId_kind_scopeKey_version_key" ON "FinanceProfile"("organizationId", "kind", "scopeKey", "version");

-- CreateIndex
CREATE INDEX "FinancialEstimate_organizationId_tripId_createdAt_idx" ON "FinancialEstimate"("organizationId", "tripId", "createdAt");

-- CreateIndex
CREATE INDEX "FinancialEstimate_organizationId_freightId_createdAt_idx" ON "FinancialEstimate"("organizationId", "freightId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEstimateLine_estimateId_position_key" ON "FinancialEstimateLine"("estimateId", "position");

-- CreateIndex
CREATE INDEX "FinanceEntry_organizationId_tripId_kind_transactionOn_idx" ON "FinanceEntry"("organizationId", "tripId", "kind", "transactionOn");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEntry_organizationId_kind_externalRef_key" ON "FinanceEntry"("organizationId", "kind", "externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_organizationId_id_key" ON "Trip"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "FinanceProfile" ADD CONSTRAINT "FinanceProfile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceProfile" ADD CONSTRAINT "FinanceProfile_organizationId_vehicleId_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "Vehicle"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceProfile" ADD CONSTRAINT "FinanceProfile_organizationId_driverId_fkey" FOREIGN KEY ("organizationId", "driverId") REFERENCES "Driver"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEstimate" ADD CONSTRAINT "FinancialEstimate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEstimate" ADD CONSTRAINT "FinancialEstimate_organizationId_freightId_fkey" FOREIGN KEY ("organizationId", "freightId") REFERENCES "FreightListing"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEstimate" ADD CONSTRAINT "FinancialEstimate_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEstimateLine" ADD CONSTRAINT "FinancialEstimateLine_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "FinancialEstimate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
