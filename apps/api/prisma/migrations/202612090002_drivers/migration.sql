-- CreateEnum
CREATE TYPE "DriverStatus" AS ENUM ('AVAILABLE', 'ON_LEAVE', 'OUT_OF_SERVICE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'DRIVER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DRIVER_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DRIVER_ARCHIVED';

-- CreateTable
CREATE TABLE "Driver" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "firstName" VARCHAR(80) NOT NULL,
    "lastName" VARCHAR(80) NOT NULL,
    "workEmail" VARCHAR(254),
    "workPhone" VARCHAR(32),
    "licenseClass" VARCHAR(24) NOT NULL,
    "licenseExpires" DATE,
    "status" "DriverStatus" NOT NULL DEFAULT 'AVAILABLE',
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Driver_organizationId_archivedAt_status_id_idx" ON "Driver"("organizationId", "archivedAt", "status", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_organizationId_id_key" ON "Driver"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "Driver" ADD CONSTRAINT "Driver_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
