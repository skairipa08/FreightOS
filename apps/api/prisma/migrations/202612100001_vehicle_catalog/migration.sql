-- CreateEnum
CREATE TYPE "CatalogKind" AS ENUM ('VARIANT', 'CANDIDATE', 'CURVE', 'OBSERVATION', 'RANGE');

-- CreateEnum
CREATE TYPE "CatalogEvidence" AS ENUM ('A', 'B', 'C', 'U');

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "catalogVariantId" UUID,
ADD COLUMN     "registeredTechnical" JSONB;

-- CreateTable
CREATE TABLE "CatalogSource" (
    "id" UUID NOT NULL,
    "sourceKey" VARCHAR(120) NOT NULL,
    "revision" CHAR(64) NOT NULL,
    "version" VARCHAR(80) NOT NULL,
    "permission" VARCHAR(20) NOT NULL,
    "metadata" JSONB NOT NULL,

    CONSTRAINT "CatalogSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogImportBatch" (
    "id" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "fileHash" CHAR(64) NOT NULL,
    "importedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "accepted" INTEGER NOT NULL DEFAULT 0,
    "quarantined" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CatalogImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogRecord" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "key" VARCHAR(120) NOT NULL,
    "revision" CHAR(64) NOT NULL,
    "kind" "CatalogKind" NOT NULL,
    "evidence" "CatalogEvidence" NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "manufacturer" VARCHAR(80),
    "family" VARCHAR(80),
    "category" "VehicleType",
    "variantKey" VARCHAR(120),
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogReviewEvent" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "rowHash" CHAR(64) NOT NULL,
    "evidence" "CatalogEvidence",
    "reason" VARCHAR(120) NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogReviewEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogSource_sourceKey_revision_key" ON "CatalogSource"("sourceKey", "revision");

-- CreateIndex
CREATE INDEX "CatalogImportBatch_importedAt_idx" ON "CatalogImportBatch"("importedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogImportBatch_sourceId_fileHash_key" ON "CatalogImportBatch"("sourceId", "fileHash");

-- CreateIndex
CREATE INDEX "CatalogRecord_kind_category_key_idx" ON "CatalogRecord"("kind", "category", "key");

-- CreateIndex
CREATE INDEX "CatalogRecord_variantKey_kind_idx" ON "CatalogRecord"("variantKey", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogRecord_key_revision_key" ON "CatalogRecord"("key", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogReviewEvent_batchId_rowNumber_key" ON "CatalogReviewEvent"("batchId", "rowNumber");

-- CreateIndex
CREATE INDEX "Vehicle_catalogVariantId_idx" ON "Vehicle"("catalogVariantId");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_catalogVariantId_fkey" FOREIGN KEY ("catalogVariantId") REFERENCES "CatalogRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogImportBatch" ADD CONSTRAINT "CatalogImportBatch_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "CatalogSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogRecord" ADD CONSTRAINT "CatalogRecord_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "CatalogImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogReviewEvent" ADD CONSTRAINT "CatalogReviewEvent_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "CatalogImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CatalogRecord" ADD CONSTRAINT "CatalogRecord_review_required"
  CHECK (("evidence" <> 'U' OR "kind" = 'CANDIDATE') AND (("kind" = 'VARIANT') = ("category" IS NOT NULL)));
