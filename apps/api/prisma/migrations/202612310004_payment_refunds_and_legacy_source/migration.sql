-- 49th migration: Immutable actual payment refund ledger + legacy payment source tracking
-- Separates actual cash refunds (separate gross cash movement on real refundedOn date)
-- from erroneous payment entry reversals (DocumentInvoicePayment.reversedAt).

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'INVOICE_PAYMENT_REFUNDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'INVOICE_LEGACY_PAYMENT_RESOLVED';

ALTER TABLE "DocumentInvoicePayment"
  ADD COLUMN IF NOT EXISTS "sourceKind" VARCHAR(24) NOT NULL DEFAULT 'PAYMENT';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'DocumentInvoicePayment_sourceKind_check'
  ) THEN
    ALTER TABLE "DocumentInvoicePayment"
      ADD CONSTRAINT "DocumentInvoicePayment_sourceKind_check"
      CHECK ("sourceKind" IN ('PAYMENT', 'LEGACY_RESOLVED'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "DocumentInvoicePayment_organizationId_id_key"
  ON "DocumentInvoicePayment"("organizationId", "id");

CREATE TABLE IF NOT EXISTS "DocumentInvoicePaymentRefund" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "invoiceId" UUID NOT NULL,
  "paymentId" UUID NOT NULL,
  "requestKey" UUID NOT NULL,
  "amount" DECIMAL(20,4) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "refundedOn" DATE NOT NULL,
  "reason" VARCHAR(240) NOT NULL,
  "proofDocumentId" UUID,
  "recordedById" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentInvoicePaymentRefund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentInvoicePaymentRefund_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentInvoicePaymentRefund_invoice_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "DocumentInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentInvoicePaymentRefund_payment_fkey" FOREIGN KEY ("organizationId", "paymentId") REFERENCES "DocumentInvoicePayment"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentInvoicePaymentRefund_proof_fkey" FOREIGN KEY ("organizationId", "proofDocumentId") REFERENCES "Document"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentInvoicePaymentRefund_amount_positive" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "DocumentInvoicePaymentRefund_organizationId_requestKey_key"
  ON "DocumentInvoicePaymentRefund"("organizationId", "requestKey");
CREATE INDEX IF NOT EXISTS "DocumentInvoicePaymentRefund_organizationId_paymentId_refundedOn_idx"
  ON "DocumentInvoicePaymentRefund"("organizationId", "paymentId", "refundedOn");
CREATE INDEX IF NOT EXISTS "DocumentInvoicePaymentRefund_organizationId_invoiceId_refundedOn_idx"
  ON "DocumentInvoicePaymentRefund"("organizationId", "invoiceId", "refundedOn");
CREATE INDEX IF NOT EXISTS "DocumentInvoicePaymentRefund_organizationId_refundedOn_idx"
  ON "DocumentInvoicePaymentRefund"("organizationId", "refundedOn");
