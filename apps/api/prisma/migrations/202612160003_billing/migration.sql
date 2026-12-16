-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'BILLING_CHANGED';

-- CreateTable
CREATE TABLE "BillingCatalog" (
    "version" SERIAL NOT NULL,
    "policy" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingCatalog_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "BillingEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "actorId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMPTZ(3),

    CONSTRAINT "BillingEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingClaim" (
    "identity" TEXT NOT NULL,
    "organizationId" UUID NOT NULL,

    CONSTRAINT "BillingClaim_pkey" PRIMARY KEY ("identity")
);

-- CreateTable
CREATE TABLE "BillingUsage" (
    "organizationId" UUID NOT NULL,
    "period" CHAR(7) NOT NULL,
    "api" INTEGER NOT NULL DEFAULT 0,
    "sms" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BillingUsage_pkey" PRIMARY KEY ("organizationId","period")
);

-- CreateIndex
CREATE INDEX "BillingEntry_organizationId_kind_createdAt_idx" ON "BillingEntry"("organizationId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "BillingEntry_kind_createdAt_idx" ON "BillingEntry"("kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BillingEntry_organizationId_key_key" ON "BillingEntry"("organizationId", "key");

-- AddForeignKey
ALTER TABLE "BillingEntry" ADD CONSTRAINT "BillingEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingClaim" ADD CONSTRAINT "BillingClaim_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingUsage" ADD CONSTRAINT "BillingUsage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BillingEntry" ADD FOREIGN KEY ("version") REFERENCES "BillingCatalog"("version");
ALTER TABLE "BillingUsage" ADD CHECK (api >= 0 AND sms >= 0);
CREATE INDEX "billing_publications" ON "MarketplaceListing" ("organizationId","publishedAt");
INSERT INTO "BillingCatalog" ("policy") VALUES ('{"currency":"TRY","annualDiscount":20,"pilotDays":120,"trialDays":30,"soloDays":365,"launch":null,"plans":[{"lane":"carrier","name":"Solo","max":1,"monthly":49900,"api":null,"sms":null,"storage":null,"features":["fleet","matching"]},{"lane":"carrier","name":"Fleet Starter","max":5,"monthly":150000,"api":null,"sms":null,"storage":null,"features":["fleet","matching"]},{"lane":"carrier","name":"Fleet Pro","max":10,"monthly":300000,"api":null,"sms":null,"storage":null,"features":["fleet","matching"]},{"lane":"carrier","name":"Fleet Business","max":30,"monthly":750000,"api":null,"sms":null,"storage":null,"features":["fleet","matching"]},{"lane":"carrier","name":"Enterprise","max":null,"monthly":null,"api":null,"sms":null,"storage":null,"features":["fleet","matching"]},{"lane":"shipper","name":"Free","max":5,"monthly":0,"api":null,"sms":null,"storage":null,"features":["publish"]},{"lane":"shipper","name":"Starter","max":50,"monthly":200000,"api":null,"sms":null,"storage":null,"features":["publish"]},{"lane":"shipper","name":"Pro","max":150,"monthly":400000,"api":null,"sms":null,"storage":null,"features":["publish"]},{"lane":"shipper","name":"Business","max":350,"monthly":750000,"api":null,"sms":null,"storage":null,"features":["publish"]},{"lane":"shipper","name":"Corporate","max":750,"monthly":1250000,"api":null,"sms":null,"storage":null,"features":["publish"]},{"lane":"shipper","name":"Enterprise","max":null,"monthly":null,"api":null,"sms":null,"storage":null,"features":["publish"]}],"codes":[],"legal":{"marketplace":false,"rfq":false,"freightPayments":false,"regulated":false},"premium":{"api":null,"sms":null,"storage":null,"features":["fleet","matching","publish"]}}');
