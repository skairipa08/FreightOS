-- Finance Intelligence Center (Phase 01+):
-- Minimal additive extensions, CustomerRecord FKs + safe backfill,
-- booked FX columns, FinanceBudget, FinanceShipmentCost, PeriodFixedCost, ValueLedgerEvent.

-- 1. AuditAction enum extensions
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BUDGET_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BUDGET_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BUDGET_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FIXED_COST_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FIXED_COST_REVISED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FIXED_COST_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SHIPMENT_COST_UPSERTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VALUE_EVENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VALUE_EVENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VALUE_EVENT_REVERSED';

-- 2. Trip.customerId FK -> CustomerRecord(organizationId, id)
ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "customerId" UUID;
CREATE INDEX IF NOT EXISTS "Trip_organizationId_customerId_idx" ON "Trip"("organizationId", "customerId");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Trip_organizationId_customerId_fkey') THEN
    ALTER TABLE "Trip"
      ADD CONSTRAINT "Trip_organizationId_customerId_fkey"
      FOREIGN KEY ("organizationId", "customerId")
      REFERENCES "CustomerRecord"("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. ReceivableInvoice booked FX fields & safe FK to CustomerRecord
ALTER TABLE "ReceivableInvoice"
  ADD COLUMN IF NOT EXISTS "bookedCurrency" CHAR(3),
  ADD COLUMN IF NOT EXISTS "bookedFxRate" DECIMAL(18,8),
  ADD COLUMN IF NOT EXISTS "bookedFxRateDate" DATE,
  ADD COLUMN IF NOT EXISTS "bookedFxSource" VARCHAR(80);

-- Clean orphaned ReceivableInvoice.customerId before adding FK (never deletes rows)
UPDATE "ReceivableInvoice" r
SET "customerId" = NULL
WHERE r."customerId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "CustomerRecord" c
    WHERE c."organizationId" = r."organizationId" AND c."id" = r."customerId"
  );

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ReceivableInvoice_organizationId_customerId_fkey') THEN
    ALTER TABLE "ReceivableInvoice"
      ADD CONSTRAINT "ReceivableInvoice_organizationId_customerId_fkey"
      FOREIGN KEY ("organizationId", "customerId")
      REFERENCES "CustomerRecord"("organizationId", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- Safe unambiguous backfill for ReceivableInvoice.customerId by exact normalized name
WITH unique_customers AS (
  SELECT "organizationId", LOWER(BTRIM("name")) AS norm_name, MIN("id"::text)::uuid AS customer_id
  FROM "CustomerRecord"
  WHERE "archivedAt" IS NULL
  GROUP BY "organizationId", LOWER(BTRIM("name"))
  HAVING COUNT(*) = 1
)
UPDATE "ReceivableInvoice" r
SET "customerId" = u.customer_id
FROM unique_customers u
WHERE r."customerId" IS NULL
  AND r."organizationId" = u."organizationId"
  AND LOWER(BTRIM(r."customerName")) = u.norm_name;

-- Safe unambiguous backfill for Trip.customerId from snapshot.customerName
WITH unique_customers AS (
  SELECT "organizationId", LOWER(BTRIM("name")) AS norm_name, MIN("id"::text)::uuid AS customer_id
  FROM "CustomerRecord"
  WHERE "archivedAt" IS NULL
  GROUP BY "organizationId", LOWER(BTRIM("name"))
  HAVING COUNT(*) = 1
)
UPDATE "Trip" t
SET "customerId" = u.customer_id
FROM unique_customers u
WHERE t."customerId" IS NULL
  AND t."organizationId" = u."organizationId"
  AND NULLIF(LOWER(BTRIM(COALESCE(t."snapshot"->>'customerName', ''))), '') = u.norm_name;

-- 4. DocumentInvoice shipper booking linkage (reference only; never exposes carrier internal costs)
ALTER TABLE "DocumentInvoice"
  ADD COLUMN IF NOT EXISTS "bookingId" UUID,
  ADD COLUMN IF NOT EXISTS "carrierOrgId" UUID;
CREATE INDEX IF NOT EXISTS "DocumentInvoice_organizationId_bookingId_idx"
  ON "DocumentInvoice"("organizationId", "bookingId");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DocumentInvoice_bookingId_fkey') THEN
    ALTER TABLE "DocumentInvoice"
      ADD CONSTRAINT "DocumentInvoice_bookingId_fkey"
      FOREIGN KEY ("bookingId")
      REFERENCES "TransportBooking"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- 5. FinanceBudget
CREATE TABLE IF NOT EXISTS "FinanceBudget" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "scopeKind" VARCHAR(24) NOT NULL,
  "period" CHAR(7) NOT NULL,
  "corridorKey" VARCHAR(120) NOT NULL DEFAULT '',
  "carrierOrgKey" VARCHAR(64) NOT NULL DEFAULT '',
  "currency" CHAR(3) NOT NULL,
  "taxBasis" VARCHAR(10) NOT NULL DEFAULT 'NET',
  "budgetAmount" DECIMAL(20,4) NOT NULL,
  "alertThresholdPct" INTEGER NOT NULL DEFAULT 90,
  "note" VARCHAR(500),
  "version" INTEGER NOT NULL DEFAULT 1,
  "requestKey" UUID,
  "createdById" UUID NOT NULL,
  "archivedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceBudget_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceBudget_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FinanceBudget_amount_positive" CHECK ("budgetAmount" > 0),
  CONSTRAINT "FinanceBudget_threshold_range" CHECK ("alertThresholdPct" BETWEEN 1 AND 200),
  CONSTRAINT "FinanceBudget_scope_check" CHECK ("scopeKind" IN ('SHIPPER_FREIGHT', 'CARRIER_OPEX', 'CORRIDOR', 'CARRIER')),
  CONSTRAINT "FinanceBudget_taxBasis_check" CHECK ("taxBasis" IN ('NET', 'GROSS'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "FinanceBudget_organizationId_requestKey_key"
  ON "FinanceBudget"("organizationId", "requestKey");
CREATE UNIQUE INDEX IF NOT EXISTS "FinanceBudget_active_scope_unique"
  ON "FinanceBudget"("organizationId", "scopeKind", "period", "corridorKey", "carrierOrgKey", "currency", "taxBasis")
  WHERE "archivedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "FinanceBudget_organizationId_scopeKind_period_archivedAt_idx"
  ON "FinanceBudget"("organizationId", "scopeKind", "period", "archivedAt");
CREATE INDEX IF NOT EXISTS "FinanceBudget_organizationId_period_currency_idx"
  ON "FinanceBudget"("organizationId", "period", "currency");

-- 6. FinanceShipmentCost
CREATE TABLE IF NOT EXISTS "FinanceShipmentCost" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "freightId" UUID NOT NULL,
  "bookingKey" VARCHAR(64) NOT NULL DEFAULT '',
  "bookingId" UUID,
  "invoiceId" UUID,
  "carrierOrgId" UUID,
  "carrierName" VARCHAR(160) NOT NULL,
  "corridorKey" VARCHAR(120) NOT NULL,
  "facilityLabel" VARCHAR(120),
  "cargoCategory" VARCHAR(80),
  "palletCount" INTEGER,
  "weightKg" INTEGER NOT NULL,
  "agreedAmount" DECIMAL(20,4) NOT NULL,
  "contractedBenchmarkAmount" DECIMAL(20,4),
  "invoicedAmount" DECIMAL(20,4),
  "additionalChargesAmount" DECIMAL(20,4),
  "authorizedRevenueAmount" DECIMAL(20,4),
  "goodsValue" DECIMAL(20,4),
  "discrepancyAmount" DECIMAL(20,4),
  "currency" CHAR(3) NOT NULL,
  "taxBasis" VARCHAR(10) NOT NULL DEFAULT 'NET',
  "status" VARCHAR(20) NOT NULL DEFAULT 'CONTRACTED',
  "baselineSource" JSONB,
  "note" VARCHAR(500),
  "requestKey" UUID,
  "createdById" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceShipmentCost_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceShipmentCost_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FinanceShipmentCost_freight_fkey" FOREIGN KEY ("organizationId", "freightId") REFERENCES "FreightListing"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FinanceShipmentCost_booking_fkey" FOREIGN KEY ("bookingId") REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FinanceShipmentCost_invoice_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "DocumentInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FinanceShipmentCost_nonneg" CHECK ("agreedAmount" >= 0 AND "weightKg" > 0),
  CONSTRAINT "FinanceShipmentCost_status_check" CHECK ("status" IN ('CONTRACTED', 'INVOICED', 'RECONCILED', 'DISPUTED')),
  CONSTRAINT "FinanceShipmentCost_taxBasis_check" CHECK ("taxBasis" IN ('NET', 'GROSS'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "FinanceShipmentCost_org_freight_booking_key"
  ON "FinanceShipmentCost"("organizationId", "freightId", "bookingKey");
CREATE UNIQUE INDEX IF NOT EXISTS "FinanceShipmentCost_organizationId_requestKey_key"
  ON "FinanceShipmentCost"("organizationId", "requestKey");
CREATE INDEX IF NOT EXISTS "FinanceShipmentCost_organizationId_corridorKey_createdAt_idx"
  ON "FinanceShipmentCost"("organizationId", "corridorKey", "createdAt");
CREATE INDEX IF NOT EXISTS "FinanceShipmentCost_organizationId_carrierOrgId_createdAt_idx"
  ON "FinanceShipmentCost"("organizationId", "carrierOrgId", "createdAt");
CREATE INDEX IF NOT EXISTS "FinanceShipmentCost_organizationId_status_idx"
  ON "FinanceShipmentCost"("organizationId", "status");

-- 7. PeriodFixedCost
CREATE TABLE IF NOT EXISTS "PeriodFixedCost" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "vehicleId" UUID,
  "category" VARCHAR(32) NOT NULL,
  "period" CHAR(7) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "taxBasis" VARCHAR(10) NOT NULL DEFAULT 'NET',
  "amount" DECIMAL(20,4) NOT NULL,
  "allocationBasis" VARCHAR(24) NOT NULL,
  "externalRef" VARCHAR(120),
  "sourceLabel" VARCHAR(160) NOT NULL,
  "note" VARCHAR(500),
  "supersedesId" UUID,
  "version" INTEGER NOT NULL DEFAULT 1,
  "requestKey" UUID,
  "actorId" UUID NOT NULL,
  "reversedAt" TIMESTAMPTZ(3),
  "reversalReason" VARCHAR(240),
  "reversedBy" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PeriodFixedCost_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PeriodFixedCost_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PeriodFixedCost_vehicle_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "Vehicle"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PeriodFixedCost_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "PeriodFixedCost_allocation_check" CHECK ("allocationBasis" IN ('VEHICLE_DIRECT', 'FLEET_KM', 'FLEET_DAY')),
  CONSTRAINT "PeriodFixedCost_vehicle_required_direct" CHECK ("allocationBasis" <> 'VEHICLE_DIRECT' OR "vehicleId" IS NOT NULL),
  CONSTRAINT "PeriodFixedCost_taxBasis_check" CHECK ("taxBasis" IN ('NET', 'GROSS'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "PeriodFixedCost_organizationId_requestKey_key"
  ON "PeriodFixedCost"("organizationId", "requestKey");
CREATE UNIQUE INDEX IF NOT EXISTS "PeriodFixedCost_active_externalRef_unique"
  ON "PeriodFixedCost"("organizationId", "externalRef", "category", "period", "currency")
  WHERE "reversedAt" IS NULL AND "externalRef" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "PeriodFixedCost_organizationId_period_category_reversedAt_idx"
  ON "PeriodFixedCost"("organizationId", "period", "category", "reversedAt");
CREATE INDEX IF NOT EXISTS "PeriodFixedCost_organizationId_vehicleId_period_idx"
  ON "PeriodFixedCost"("organizationId", "vehicleId", "period");

-- 8. ValueLedgerEvent
CREATE TABLE IF NOT EXISTS "ValueLedgerEvent" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "eventKind" VARCHAR(24) NOT NULL,
  "category" VARCHAR(32) NOT NULL,
  "sourceKind" VARCHAR(24) NOT NULL,
  "sourceId" UUID NOT NULL,
  "dedupeKey" VARCHAR(180) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "baselineAmount" DECIMAL(20,4),
  "actualOrSelectedAmount" DECIMAL(20,4),
  "impactAmount" DECIMAL(20,4),
  "confidence" VARCHAR(16) NOT NULL,
  "methodologyVersion" VARCHAR(32) NOT NULL,
  "baselineSource" JSONB NOT NULL,
  "period" CHAR(7) NOT NULL,
  "occurredOn" DATE NOT NULL,
  "note" VARCHAR(500),
  "requestKey" UUID,
  "createdById" UUID NOT NULL,
  "verifiedById" UUID,
  "verifiedAt" TIMESTAMPTZ(3),
  "reversedAt" TIMESTAMPTZ(3),
  "reversalReason" VARCHAR(240),
  "reversedBy" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ValueLedgerEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ValueLedgerEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ValueLedgerEvent_kind_check" CHECK ("eventKind" IN ('VERIFIED_SAVING', 'ESTIMATED_IMPACT', 'AVOIDED_COST', 'PLATFORM_FEE_COST')),
  CONSTRAINT "ValueLedgerEvent_confidence_check" CHECK ("confidence" IN ('VERIFIED', 'ESTIMATED', 'UNAVAILABLE')),
  CONSTRAINT "ValueLedgerEvent_source_check" CHECK ("sourceKind" IN ('ROUTE_SNAPSHOT', 'MATCHING_SNAPSHOT', 'PILOT_DECISION', 'INVOICE', 'WAIT_DISPUTE', 'BOOKING', 'BILLING_ENTRY', 'MANUAL_EVIDENCE')),
  CONSTRAINT "ValueLedgerEvent_verified_consistency" CHECK ("eventKind" <> 'VERIFIED_SAVING' OR ("confidence" = 'VERIFIED' AND "impactAmount" IS NOT NULL)),
  CONSTRAINT "ValueLedgerEvent_category_check" CHECK ("category" IN ('ROUTE_TOLL', 'FUEL_OPTIMIZATION', 'EMPTY_KM_REDUCTION', 'CONSOLIDATION', 'BID_NEGOTIATION', 'WAIT_RECOVERY', 'INVOICE_ERROR_CAUGHT', 'PLATFORM_FEE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "ValueLedgerEvent_organizationId_dedupeKey_key"
  ON "ValueLedgerEvent"("organizationId", "dedupeKey");
CREATE UNIQUE INDEX IF NOT EXISTS "ValueLedgerEvent_organizationId_requestKey_key"
  ON "ValueLedgerEvent"("organizationId", "requestKey");
CREATE INDEX IF NOT EXISTS "ValueLedgerEvent_organizationId_period_eventKind_confidence_idx"
  ON "ValueLedgerEvent"("organizationId", "period", "eventKind", "confidence");
CREATE INDEX IF NOT EXISTS "ValueLedgerEvent_organizationId_sourceKind_sourceId_idx"
  ON "ValueLedgerEvent"("organizationId", "sourceKind", "sourceId");
