-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'FINANCE_RECONCILED';

-- CreateTable
CREATE TABLE "FinanceReconciliation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "estimateId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinanceReconciliation_organizationId_tripId_createdAt_idx" ON "FinanceReconciliation"("organizationId", "tripId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceReconciliation_organizationId_tripId_fingerprint_key" ON "FinanceReconciliation"("organizationId", "tripId", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEstimate_organizationId_id_key" ON "FinancialEstimate"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "FinanceReconciliation" ADD CONSTRAINT "FinanceReconciliation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceReconciliation" ADD CONSTRAINT "FinanceReconciliation_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceReconciliation" ADD CONSTRAINT "FinanceReconciliation_organizationId_estimateId_fkey" FOREIGN KEY ("organizationId", "estimateId") REFERENCES "FinancialEstimate"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "FinanceEntry_active_freight_key" ON "FinanceEntry" ("organizationId", "tripId")
  WHERE "kind" = 'REVENUE' AND "category" = 'FREIGHT' AND "reversedAt" IS NULL;

ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_amount_nonnegative" CHECK ("amount" >= 0);
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_reversal_complete" CHECK (
  ("reversedAt" IS NULL AND "reversalReason" IS NULL AND "reversedBy" IS NULL)
  OR ("reversedAt" IS NOT NULL AND "reversalReason" IS NOT NULL AND "reversedBy" IS NOT NULL)
);
