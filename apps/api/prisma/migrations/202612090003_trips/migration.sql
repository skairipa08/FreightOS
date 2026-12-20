-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('DRAFT', 'PLANNED', 'LOADING', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'TRIP_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRIP_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRIP_STATUS_CHANGED';

-- CreateTable
CREATE TABLE "Trip" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "reference" VARCHAR(24) NOT NULL,
    "freightId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "trailerId" UUID,
    "driverId" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "vehiclePlate" VARCHAR(24) NOT NULL,
    "trailerPlate" VARCHAR(24),
    "driverName" VARCHAR(161) NOT NULL,
    "requiredEquipment" VARCHAR(80),
    "warnings" TEXT[],
    "plannedPickup" TIMESTAMPTZ(3) NOT NULL,
    "plannedDelivery" TIMESTAMPTZ(3) NOT NULL,
    "startedAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "startKm" INTEGER,
    "endKm" INTEGER,
    "note" VARCHAR(1000),
    "status" "TripStatus" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripStatusEvent" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "previous" "TripStatus",
    "next" "TripStatus" NOT NULL,
    "reason" VARCHAR(240),
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripStatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Trip_organizationId_status_plannedPickup_id_idx" ON "Trip"("organizationId", "status", "plannedPickup", "id");

-- CreateIndex
CREATE INDEX "Trip_organizationId_vehicleId_plannedPickup_plannedDelivery_idx" ON "Trip"("organizationId", "vehicleId", "plannedPickup", "plannedDelivery");

-- CreateIndex
CREATE INDEX "Trip_organizationId_trailerId_plannedPickup_plannedDelivery_idx" ON "Trip"("organizationId", "trailerId", "plannedPickup", "plannedDelivery");

-- CreateIndex
CREATE INDEX "Trip_organizationId_driverId_plannedPickup_plannedDelivery_idx" ON "Trip"("organizationId", "driverId", "plannedPickup", "plannedDelivery");

-- CreateIndex
CREATE INDEX "Trip_organizationId_freightId_idx" ON "Trip"("organizationId", "freightId");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_organizationId_reference_key" ON "Trip"("organizationId", "reference");

-- CreateIndex
CREATE INDEX "TripStatusEvent_tripId_recordedAt_id_idx" ON "TripStatusEvent"("tripId", "recordedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FreightListing_organizationId_id_key" ON "FreightListing"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_organizationId_freightId_fkey" FOREIGN KEY ("organizationId", "freightId") REFERENCES "FreightListing"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_organizationId_vehicleId_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "Vehicle"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_organizationId_trailerId_fkey" FOREIGN KEY ("organizationId", "trailerId") REFERENCES "Vehicle"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_organizationId_driverId_fkey" FOREIGN KEY ("organizationId", "driverId") REFERENCES "Driver"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripStatusEvent" ADD CONSTRAINT "TripStatusEvent_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An open load has a single trip. Terminal trips keep their snapshots.
CREATE UNIQUE INDEX "Trip_open_freight_key" ON "Trip" ("organizationId", "freightId")
  WHERE "status" NOT IN ('COMPLETED', 'CANCELLED');

ALTER TABLE "Trip" ADD CONSTRAINT "Trip_planned_interval_check" CHECK ("plannedPickup" < "plannedDelivery");
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_distinct_vehicles_check" CHECK ("vehicleId" <> "trailerId");
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_odometer_check"
  CHECK (("startKm" IS NULL OR "startKm" >= 0) AND ("endKm" IS NULL OR "endKm" >= 0)
    AND ("startKm" IS NULL OR "endKm" IS NULL OR "startKm" <= "endKm"));
