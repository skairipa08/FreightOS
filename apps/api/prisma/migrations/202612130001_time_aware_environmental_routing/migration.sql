-- Sprint 09.5: Time-Aware Routing, Environmental Intelligence & Immutable Snapshot Revisions

-- AlterTable RouteSnapshot
ALTER TABLE "RouteSnapshot"
  ADD COLUMN "parentSnapshotId" UUID,
  ADD COLUMN "revisionNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "revisionReason" VARCHAR(64),
  ADD COLUMN "recalculationIterations" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "recalculationConverged" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "trafficCoverageStatus" VARCHAR(32),
  ADD COLUMN "weatherCoverageStatus" VARCHAR(32),
  ADD COLUMN "driverComplianceStatus" VARCHAR(48);

ALTER TABLE "RouteSnapshot"
  ADD CONSTRAINT "RouteSnapshot_revision_positive_chk" CHECK ("revisionNumber" >= 1),
  ADD CONSTRAINT "RouteSnapshot_recalc_iter_positive_chk" CHECK ("recalculationIterations" >= 1);

ALTER TABLE "RouteSnapshot"
  ADD CONSTRAINT "RouteSnapshot_parentSnapshotId_fkey"
  FOREIGN KEY ("parentSnapshotId") REFERENCES "RouteSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "RouteSnapshot_parentSnapshotId_idx" ON "RouteSnapshot"("parentSnapshotId");

-- AlterTable RouteSegment
ALTER TABLE "RouteSegment"
  ADD COLUMN "entryAtUtc" TIMESTAMPTZ(3),
  ADD COLUMN "exitAtUtc" TIMESTAMPTZ(3),
  ADD COLUMN "localTimeZone" VARCHAR(64),
  ADD COLUMN "bearingDeg" DOUBLE PRECISION,
  ADD COLUMN "payloadKg" INTEGER,
  ADD COLUMN "grossWeightKg" INTEGER,
  ADD COLUMN "trafficDelayMinutes" INTEGER,
  ADD COLUMN "waitMinutes" INTEGER,
  ADD COLUMN "breakMinutes" INTEGER,
  ADD COLUMN "restMinutes" INTEGER,
  ADD COLUMN "ferryMinutes" INTEGER,
  ADD COLUMN "weatherSnapshot" JSONB,
  ADD COLUMN "riskFlags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "RouteSegment"
  ADD CONSTRAINT "RouteSegment_time_nonneg_chk" CHECK (
    ("trafficDelayMinutes" IS NULL OR "trafficDelayMinutes" >= 0)
    AND ("waitMinutes" IS NULL OR "waitMinutes" >= 0)
    AND ("breakMinutes" IS NULL OR "breakMinutes" >= 0)
    AND ("restMinutes" IS NULL OR "restMinutes" >= 0)
    AND ("ferryMinutes" IS NULL OR "ferryMinutes" >= 0)
    AND ("payloadKg" IS NULL OR "payloadKg" >= 0)
    AND ("grossWeightKg" IS NULL OR "grossWeightKg" >= 0)
    AND ("bearingDeg" IS NULL OR ("bearingDeg" >= 0 AND "bearingDeg" <= 360))
  );

-- AlterTable RoutingProviderUsage
ALTER TABLE "RoutingProviderUsage"
  ADD COLUMN "operationBreakdown" JSONB NOT NULL DEFAULT '{}'::jsonb;
