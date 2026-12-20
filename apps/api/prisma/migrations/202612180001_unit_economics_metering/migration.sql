-- PR-03: Additive unit economics metering & supplier bill reconciliation tables.
-- Zero destructive changes to existing tables or granted rights.

CREATE TABLE "ServiceMeterEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "userId" UUID,
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "category" VARCHAR(24) NOT NULL,
    "units" NUMERIC(18,4) NOT NULL,
    "unitLabel" VARCHAR(24) NOT NULL,
    "rateMinor" INTEGER,
    "costMinor" BIGINT,
    "currency" CHAR(3),
    "basis" VARCHAR(16) NOT NULL,
    "source" VARCHAR(80) NOT NULL,
    "sourceDate" TIMESTAMPTZ(3) NOT NULL,
    "period" CHAR(7) NOT NULL,
    "isSharedOverhead" BOOLEAN NOT NULL DEFAULT false,
    "billReference" VARCHAR(64),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceMeterEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ServiceMeterEvent_category_check" CHECK ("category" IN ('routing', 'traffic', 'sms', 'storage', 'compute', 'support')),
    CONSTRAINT "ServiceMeterEvent_basis_check" CHECK ("basis" IN ('measured', 'allocated', 'estimated')),
    CONSTRAINT "ServiceMeterEvent_units_check" CHECK ("units" >= 0),
    CONSTRAINT "ServiceMeterEvent_rate_check" CHECK ("rateMinor" IS NULL OR "rateMinor" >= 0),
    CONSTRAINT "ServiceMeterEvent_cost_check" CHECK ("costMinor" IS NULL OR "costMinor" >= 0),
    CONSTRAINT "ServiceMeterEvent_rate_currency_check" CHECK (
        ("rateMinor" IS NULL AND "costMinor" IS NULL)
        OR ("rateMinor" IS NOT NULL AND "costMinor" IS NOT NULL AND "currency" IS NOT NULL)
    )
);

CREATE TABLE "SupplierBill" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(64) NOT NULL,
    "provider" VARCHAR(80) NOT NULL,
    "category" VARCHAR(24) NOT NULL,
    "period" CHAR(7) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "billedMinor" BIGINT NOT NULL,
    "matchedMinor" BIGINT NOT NULL DEFAULT 0,
    "varianceMinor" BIGINT NOT NULL DEFAULT 0,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "billDate" TIMESTAMPTZ(3) NOT NULL,
    "recordedBy" UUID NOT NULL,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierBill_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierBill_category_check" CHECK ("category" IN ('routing', 'traffic', 'sms', 'storage', 'compute', 'support', 'other')),
    CONSTRAINT "SupplierBill_status_check" CHECK ("status" IN ('PENDING', 'RECONCILED', 'DISCREPANCY')),
    CONSTRAINT "SupplierBill_billed_check" CHECK ("billedMinor" >= 0),
    CONSTRAINT "SupplierBill_matched_check" CHECK ("matchedMinor" >= 0)
);

CREATE UNIQUE INDEX "ServiceMeterEvent_idempotencyKey_key" ON "ServiceMeterEvent"("idempotencyKey");
CREATE INDEX "ServiceMeterEvent_period_category_idx" ON "ServiceMeterEvent"("period", "category");
CREATE INDEX "ServiceMeterEvent_organizationId_period_idx" ON "ServiceMeterEvent"("organizationId", "period");
CREATE INDEX "ServiceMeterEvent_isSharedOverhead_period_idx" ON "ServiceMeterEvent"("isSharedOverhead", "period");
CREATE INDEX "ServiceMeterEvent_billReference_idx" ON "ServiceMeterEvent"("billReference");

CREATE UNIQUE INDEX "SupplierBill_reference_key" ON "SupplierBill"("reference");
CREATE INDEX "SupplierBill_period_status_idx" ON "SupplierBill"("period", "status");

ALTER TABLE "ServiceMeterEvent"
    ADD CONSTRAINT "ServiceMeterEvent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
