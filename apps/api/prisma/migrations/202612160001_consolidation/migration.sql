-- CreateEnum
CREATE TYPE "PlanState" AS ENUM ('DRAFT', 'RESERVED', 'CONFIRMED', 'RUNNING', 'DELIVERED', 'COMPLETED', 'RELEASED');

-- CreateTable
CREATE TABLE "SharedPlan" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "trailerId" UUID,
    "tripId" UUID,
    "state" "PlanState" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "snapshot" JSONB NOT NULL,
    "starts" TIMESTAMPTZ(3) NOT NULL,
    "ends" TIMESTAMPTZ(3) NOT NULL,
    "expires" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SharedPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanBooking" (
    "planId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,

    CONSTRAINT "PlanBooking_pkey" PRIMARY KEY ("planId","bookingId")
);

-- CreateTable
CREATE TABLE "PlanEvent" (
    "planId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "detail" JSONB NOT NULL,

    CONSTRAINT "PlanEvent_pkey" PRIMARY KEY ("planId","version")
);

-- CreateIndex
CREATE UNIQUE INDEX "SharedPlan_tripId_key" ON "SharedPlan"("tripId");

-- CreateIndex
CREATE INDEX "SharedPlan_organizationId_state_starts_ends_idx" ON "SharedPlan"("organizationId", "state", "starts", "ends");

-- CreateIndex
CREATE INDEX "PlanBooking_bookingId_idx" ON "PlanBooking"("bookingId");

-- AddForeignKey
ALTER TABLE "SharedPlan" ADD CONSTRAINT "SharedPlan_organizationId_vehicleId_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "Vehicle"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharedPlan" ADD CONSTRAINT "SharedPlan_organizationId_driverId_fkey" FOREIGN KEY ("organizationId", "driverId") REFERENCES "Driver"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharedPlan" ADD CONSTRAINT "SharedPlan_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanBooking" ADD CONSTRAINT "PlanBooking_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SharedPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanBooking" ADD CONSTRAINT "PlanBooking_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanEvent" ADD CONSTRAINT "PlanEvent_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SharedPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SharedPlan" ADD CONSTRAINT "plan_window" CHECK ("starts" < "ends" AND "version" > 0);
ALTER TABLE "SharedPlan" ADD CONSTRAINT "plan_trailer" FOREIGN KEY ("organizationId","trailerId") REFERENCES "Vehicle" ("organizationId","id");
