-- PR-06 additive migration: receivables, partial payments, FX metadata, ACCOUNTANT role & compliance alerts
-- Safe rollback: DROP TABLE "ComplianceAlert", "ReceivablePayment", "ReceivableInvoice";

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECEIVABLE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECEIVABLE_PAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECEIVABLE_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'COMPLIANCE_ALERT_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'COMPLIANCE_ALERT_ACKNOWLEDGED';

CREATE TYPE "ReceivableStatus" AS ENUM ('OPEN', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED');
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD', 'OTHER');
CREATE TYPE "ComplianceSubjectKind" AS ENUM ('VEHICLE_DOC', 'DRIVER_LICENSE', 'DRIVER_DOC', 'RECEIVABLE_OVERDUE');
CREATE TYPE "ComplianceSeverity" AS ENUM ('EXPIRED', 'CRITICAL', 'WARNING', 'INFO');
CREATE TYPE "AlertDeliveryStatus" AS ENUM ('LOGGED', 'SANDBOX_QUEUED', 'DELIVERY_FAILED');

CREATE TABLE "ReceivableInvoice" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "customerId" UUID,
  "tripId" UUID,
  "invoiceRef" VARCHAR(64) NOT NULL,
  "customerName" VARCHAR(160) NOT NULL,
  "amount" DECIMAL(20,4) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "issuedOn" DATE NOT NULL,
  "dueOn" DATE NOT NULL,
  "status" "ReceivableStatus" NOT NULL DEFAULT 'OPEN',
  "notes" VARCHAR(500),
  "cancelledAt" TIMESTAMPTZ(3),
  "cancelReason" VARCHAR(240),
  "createdById" UUID NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ReceivableInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReceivableInvoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ReceivableInvoice_organizationId_id_key" ON "ReceivableInvoice"("organizationId", "id");
CREATE UNIQUE INDEX "ReceivableInvoice_organizationId_invoiceRef_key" ON "ReceivableInvoice"("organizationId", "invoiceRef");
CREATE INDEX "ReceivableInvoice_organizationId_status_dueOn_idx" ON "ReceivableInvoice"("organizationId", "status", "dueOn");
CREATE INDEX "ReceivableInvoice_organizationId_customerName_idx" ON "ReceivableInvoice"("organizationId", "customerName");

CREATE TABLE "ReceivablePayment" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "receivableId" UUID NOT NULL,
  "idempotencyKey" VARCHAR(160) NOT NULL,
  "amount" DECIMAL(20,4) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "paidOn" DATE NOT NULL,
  "method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
  "reference" VARCHAR(80),
  "fxRate" DECIMAL(18,8),
  "fxRateDate" DATE,
  "fxSource" VARCHAR(80),
  "fxDifference" DECIMAL(20,4),
  "note" VARCHAR(240),
  "recordedById" UUID NOT NULL,
  "reversedAt" TIMESTAMPTZ(3),
  "reversalReason" VARCHAR(240),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReceivablePayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReceivablePayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ReceivablePayment_organizationId_receivableId_fkey" FOREIGN KEY ("organizationId", "receivableId") REFERENCES "ReceivableInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ReceivablePayment_organizationId_id_key" ON "ReceivablePayment"("organizationId", "id");
CREATE UNIQUE INDEX "ReceivablePayment_organizationId_idempotencyKey_key" ON "ReceivablePayment"("organizationId", "idempotencyKey");
CREATE INDEX "ReceivablePayment_organizationId_receivableId_paidOn_idx" ON "ReceivablePayment"("organizationId", "receivableId", "paidOn");

CREATE TABLE "ComplianceAlert" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "dedupeKey" VARCHAR(180) NOT NULL,
  "subjectKind" "ComplianceSubjectKind" NOT NULL,
  "subjectId" UUID NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "dueDate" DATE NOT NULL,
  "daysRemaining" INTEGER NOT NULL,
  "severity" "ComplianceSeverity" NOT NULL,
  "deliveryStatus" "AlertDeliveryStatus" NOT NULL DEFAULT 'SANDBOX_QUEUED',
  "deliveryError" VARCHAR(240),
  "acknowledgedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ComplianceAlert_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ComplianceAlert_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ComplianceAlert_organizationId_dedupeKey_key" ON "ComplianceAlert"("organizationId", "dedupeKey");
CREATE INDEX "ComplianceAlert_organizationId_severity_dueDate_idx" ON "ComplianceAlert"("organizationId", "severity", "dueDate");
