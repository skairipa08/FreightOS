-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('TRACTOR', 'RIGID', 'VAN', 'TRAILER');

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('AVAILABLE', 'MAINTENANCE', 'OUT_OF_SERVICE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'VEHICLE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'VEHICLE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'VEHICLE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'VEHICLE_ODOMETER_RECORDED';

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "plate" VARCHAR(24) NOT NULL,
    "plateCountry" CHAR(2) NOT NULL,
    "plateKey" VARCHAR(24) NOT NULL,
    "make" VARCHAR(80) NOT NULL,
    "model" VARCHAR(80) NOT NULL,
    "modelYear" INTEGER,
    "type" "VehicleType" NOT NULL,
    "equipment" VARCHAR(80),
    "payloadKg" INTEGER,
    "volumeM3" DOUBLE PRECISION,
    "pallets" INTEGER,
    "odometerKm" INTEGER,
    "status" "VehicleStatus" NOT NULL DEFAULT 'AVAILABLE',
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleOdometerRecord" (
    "id" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "previousKm" INTEGER,
    "km" INTEGER NOT NULL,
    "reason" VARCHAR(240),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleOdometerRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Vehicle_organizationId_archivedAt_status_id_idx" ON "Vehicle"("organizationId", "archivedAt", "status", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_organizationId_plateCountry_plateKey_key" ON "Vehicle"("organizationId", "plateCountry", "plateKey");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_organizationId_id_key" ON "Vehicle"("organizationId", "id");

-- CreateIndex
CREATE INDEX "VehicleOdometerRecord_vehicleId_createdAt_id_idx" ON "VehicleOdometerRecord"("vehicleId", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleOdometerRecord" ADD CONSTRAINT "VehicleOdometerRecord_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
