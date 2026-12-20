-- Sprint 11: Pilot Readiness, Real Data Validation & CPIE Calibration

-- AlterEnum AuditAction
ALTER TYPE "AuditAction" ADD VALUE 'PILOT_DECISION_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'PILOT_DECISION_OUTCOME_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'CPIE_CALIBRATION_PROPOSED';
ALTER TYPE "AuditAction" ADD VALUE 'CPIE_CALIBRATION_REVIEWED';

-- CreateTable PilotDecisionRecord
CREATE TABLE "PilotDecisionRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "corridorPreset" VARCHAR(32) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "taxBasis" VARCHAR(10) NOT NULL,
    "vehicleId" UUID NOT NULL,
    "trailerId" UUID,
    "driverId" UUID,
    "recommendationStatus" VARCHAR(40) NOT NULL,
    "recommendedScenarioKey" VARCHAR(32),
    "outcome" VARCHAR(32),
    "outcomeReason" VARCHAR(300),
    "linkedTripId" UUID,
    "economicCoveragePct" DECIMAL(5,2) NOT NULL,
    "evaluationDurationMs" INTEGER,
    "userCorrectedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "falsePositiveFlagged" BOOLEAN NOT NULL DEFAULT false,
    "requestPayload" JSONB NOT NULL,
    "responseSummary" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PilotDecisionRecord_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PilotDecisionRecord_coverage_check" CHECK ("economicCoveragePct" >= 0 AND "economicCoveragePct" <= 100),
    CONSTRAINT "PilotDecisionRecord_duration_check" CHECK ("evaluationDurationMs" IS NULL OR "evaluationDurationMs" >= 0)
);

-- CreateTable CpieCalibrationProposal
CREATE TABLE "CpieCalibrationProposal" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "targetScope" VARCHAR(40) NOT NULL,
    "proposedValue" DECIMAL(12,6) NOT NULL,
    "unit" VARCHAR(24) NOT NULL,
    "evidenceTripIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "evidenceCount" INTEGER NOT NULL,
    "errorCategories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rationale" VARCHAR(500) NOT NULL,
    "snapshotDetails" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewNote" VARCHAR(400),

    CONSTRAINT "CpieCalibrationProposal_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CpieCalibrationProposal_version_check" CHECK ("versionNumber" >= 1),
    CONSTRAINT "CpieCalibrationProposal_status_check" CHECK ("status" IN ('PROPOSED', 'APPROVED', 'REJECTED'))
);

-- CreateIndex
CREATE INDEX "PilotDecisionRecord_organizationId_createdAt_idx" ON "PilotDecisionRecord"("organizationId", "createdAt");
CREATE INDEX "PilotDecisionRecord_organizationId_actorId_idx" ON "PilotDecisionRecord"("organizationId", "actorId");
CREATE UNIQUE INDEX "CpieCalibrationProposal_organizationId_targetScope_versionNumber_key" ON "CpieCalibrationProposal"("organizationId", "targetScope", "versionNumber");
CREATE INDEX "CpieCalibrationProposal_organizationId_status_createdAt_idx" ON "CpieCalibrationProposal"("organizationId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "PilotDecisionRecord" ADD CONSTRAINT "PilotDecisionRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CpieCalibrationProposal" ADD CONSTRAINT "CpieCalibrationProposal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
