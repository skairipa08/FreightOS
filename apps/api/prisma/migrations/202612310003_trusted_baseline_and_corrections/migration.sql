-- Additive migration for Finance Center final audit remediation:
-- 1) Verified financial amount/currency/taxBasis metadata on Document (for trusted baseline/correction evidence).
-- 2) Explicit originalInvoiceId + isCreditNote linkage on DocumentInvoice (for credit notes & replacement invoices).
-- 3) Persisted baselineDocumentId, correctionDocumentId, correctionInvoiceId, correctionType,
--    reconciledAt, and reconciledById on FinanceShipmentCost with tenant-safe composite FKs.

ALTER TABLE "Document"
  ADD COLUMN IF NOT EXISTS "verifiedAmount" DECIMAL(20, 4),
  ADD COLUMN IF NOT EXISTS "verifiedCurrency" CHAR(3),
  ADD COLUMN IF NOT EXISTS "verifiedTaxBasis" VARCHAR(10);

ALTER TABLE "DocumentInvoice"
  ADD COLUMN IF NOT EXISTS "originalInvoiceId" UUID,
  ADD COLUMN IF NOT EXISTS "isCreditNote" BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'DocumentInvoice_org_originalInvoice_fkey'
  ) THEN
    ALTER TABLE "DocumentInvoice"
      ADD CONSTRAINT "DocumentInvoice_org_originalInvoice_fkey"
      FOREIGN KEY ("organizationId", "originalInvoiceId")
      REFERENCES "DocumentInvoice" ("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "DocumentInvoice_organizationId_originalInvoiceId_idx"
  ON "DocumentInvoice" ("organizationId", "originalInvoiceId");

ALTER TABLE "FinanceShipmentCost"
  ADD COLUMN IF NOT EXISTS "baselineDocumentId" UUID,
  ADD COLUMN IF NOT EXISTS "correctionDocumentId" UUID,
  ADD COLUMN IF NOT EXISTS "correctionInvoiceId" UUID,
  ADD COLUMN IF NOT EXISTS "correctionType" VARCHAR(24),
  ADD COLUMN IF NOT EXISTS "reconciledAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "reconciledById" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'FinanceShipmentCost_org_baselineDoc_fkey'
  ) THEN
    ALTER TABLE "FinanceShipmentCost"
      ADD CONSTRAINT "FinanceShipmentCost_org_baselineDoc_fkey"
      FOREIGN KEY ("organizationId", "baselineDocumentId")
      REFERENCES "Document" ("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'FinanceShipmentCost_org_correctionDoc_fkey'
  ) THEN
    ALTER TABLE "FinanceShipmentCost"
      ADD CONSTRAINT "FinanceShipmentCost_org_correctionDoc_fkey"
      FOREIGN KEY ("organizationId", "correctionDocumentId")
      REFERENCES "Document" ("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'FinanceShipmentCost_org_correctionInv_fkey'
  ) THEN
    ALTER TABLE "FinanceShipmentCost"
      ADD CONSTRAINT "FinanceShipmentCost_org_correctionInv_fkey"
      FOREIGN KEY ("organizationId", "correctionInvoiceId")
      REFERENCES "DocumentInvoice" ("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
