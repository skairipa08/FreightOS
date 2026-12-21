-- Additive migration: SPRINT-FIX-04 closure (recurring routes, durable scheduler, DRAFT freight workflow, unique linkedFreightId, versioned OPS ack)
ALTER TYPE "FreightStatus" ADD VALUE IF NOT EXISTS 'DRAFT';

ALTER TABLE "RecurringLoadTemplateRecord"
  ADD COLUMN IF NOT EXISTS "templateKind" VARCHAR(16) NOT NULL DEFAULT 'LOAD',
  ADD COLUMN IF NOT EXISTS "originLat" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "originLng" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "destinationLat" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "destinationLng" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "vehicleType" VARCHAR(24),
  ADD COLUMN IF NOT EXISTS "waypoints" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "defaultRateAmount" DECIMAL(11,2),
  ADD COLUMN IF NOT EXISTS "defaultCurrency" CHAR(3),
  ADD COLUMN IF NOT EXISTS "schedulerLastRunAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "schedulerLastWindowEnd" VARCHAR(10),
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS "RecurringLoadTemplateRecord_status_schedulerLastWindowEnd_idx"
  ON "RecurringLoadTemplateRecord"("status", "schedulerLastWindowEnd");

ALTER TABLE "RecurringOccurrenceRecord"
  ADD COLUMN IF NOT EXISTS "dstAdjustment" VARCHAR(32) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "cpieSnapshotId" UUID,
  ADD COLUMN IF NOT EXISTS "cpieValidatedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "cpieEvaluationStatus" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "explicitRateAmount" DECIMAL(11,2),
  ADD COLUMN IF NOT EXISTS "explicitCurrency" CHAR(3),
  ADD COLUMN IF NOT EXISTS "approvedByUserId" UUID,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "publishedAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX IF NOT EXISTS "RecurringOccurrenceRecord_linkedFreightId_key"
  ON "RecurringOccurrenceRecord"("linkedFreightId");

ALTER TABLE "OpsExceptionAckRecord"
  ALTER COLUMN "exceptionKey" TYPE VARCHAR(240),
  ADD COLUMN IF NOT EXISTS "entityId" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "eventVersion" VARCHAR(120);

-- Referential integrity: bind operational tables to Organization where not yet constrained
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RecurringLoadTemplateRecord_organizationId_fkey') THEN
    ALTER TABLE "RecurringLoadTemplateRecord"
      ADD CONSTRAINT "RecurringLoadTemplateRecord_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RecurringOccurrenceRecord_organizationId_fkey') THEN
    ALTER TABLE "RecurringOccurrenceRecord"
      ADD CONSTRAINT "RecurringOccurrenceRecord_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DriverMarketplaceProfileRecord_organizationId_fkey') THEN
    ALTER TABLE "DriverMarketplaceProfileRecord"
      ADD CONSTRAINT "DriverMarketplaceProfileRecord_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DriverJobPostingRecord_organizationId_fkey') THEN
    ALTER TABLE "DriverJobPostingRecord"
      ADD CONSTRAINT "DriverJobPostingRecord_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VehicleRentalInquiryRecord_organizationId_fkey') THEN
    ALTER TABLE "VehicleRentalInquiryRecord"
      ADD CONSTRAINT "VehicleRentalInquiryRecord_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OpsExceptionAckRecord_organizationId_fkey') THEN
    ALTER TABLE "OpsExceptionAckRecord"
      ADD CONSTRAINT "OpsExceptionAckRecord_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
