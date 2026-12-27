-- 36th migration: Auditable DocumentInvoicePayment ledger + ReceivableInvoice.documentInvoiceId
-- Preserves existing historical paidAmount values without fabricating fake payment dates.

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'INVOICE_PAYMENT_REVERSED';

ALTER TABLE "ReceivableInvoice"
  ADD COLUMN IF NOT EXISTS "documentInvoiceId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ReceivableInvoice_organizationId_documentInvoiceId_fkey') THEN
    ALTER TABLE "ReceivableInvoice"
      ADD CONSTRAINT "ReceivableInvoice_organizationId_documentInvoiceId_fkey"
      FOREIGN KEY ("organizationId", "documentInvoiceId")
      REFERENCES "DocumentInvoice"("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "ReceivableInvoice_org_documentInvoiceId_key"
  ON "ReceivableInvoice"("organizationId", "documentInvoiceId")
  WHERE "documentInvoiceId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "DocumentInvoicePayment" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "invoiceId" UUID NOT NULL,
  "requestKey" UUID NOT NULL,
  "amount" DECIMAL(20,4) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "paidOn" DATE NOT NULL,
  "proofDocumentId" UUID,
  "note" VARCHAR(240),
  "recordedById" UUID NOT NULL,
  "reversedAt" TIMESTAMPTZ(3),
  "reversalReason" VARCHAR(240),
  "reversedBy" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentInvoicePayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentInvoicePayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentInvoicePayment_invoice_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "DocumentInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentInvoicePayment_proof_fkey" FOREIGN KEY ("organizationId", "proofDocumentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentInvoicePayment_amount_positive" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "DocumentInvoicePayment_organizationId_requestKey_key"
  ON "DocumentInvoicePayment"("organizationId", "requestKey");
CREATE INDEX IF NOT EXISTS "DocumentInvoicePayment_organizationId_invoiceId_paidOn_idx"
  ON "DocumentInvoicePayment"("organizationId", "invoiceId", "paidOn");
CREATE INDEX IF NOT EXISTS "DocumentInvoicePayment_organizationId_paidOn_idx"
  ON "DocumentInvoicePayment"("organizationId", "paidOn");
