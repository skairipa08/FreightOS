-- LD-03/04: National Toll & Fuel Intelligence (additive migration)
-- Preserves all LD-01/02 tables, tenant data, financial columns, and closed production gates.

ALTER TYPE "LiveDataProviderId" ADD VALUE IF NOT EXISTS 'MANUAL_OFFICIAL_IMPORT';
ALTER TYPE "LiveDataProviderId" ADD VALUE IF NOT EXISTS 'FUEL_OPERATOR_AUTHORIZED';

CREATE TYPE "FuelPriceGranularity" AS ENUM (
  'NATIONAL',
  'PROVINCE',
  'DISTRICT',
  'STATION'
);

CREATE TYPE "TollAssetType" AS ENUM (
  'BRIDGE',
  'PLAZA',
  'BARRIER',
  'SEGMENT'
);

-- Extend FuelPriceRecord with geographic granularity, freshness, authorization & provenance
ALTER TABLE "FuelPriceRecord"
  ADD COLUMN "districtName" VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN "granularity" "FuelPriceGranularity" NOT NULL DEFAULT 'PROVINCE',
  ADD COLUMN "freshnessStatus" "LiveDataFreshness" NOT NULL DEFAULT 'LIVE',
  ADD COLUMN "isAuthorizedCommercial" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "sourceSha256" VARCHAR(64),
  ADD COLUMN "provenanceNote" VARCHAR(300);

DROP INDEX IF EXISTS "FuelPriceRecord_provider_effectiveDate_provincePlateCode_br_key";
CREATE UNIQUE INDEX "FuelPriceRecord_provider_effectiveDate_province_dist_brand_key"
  ON "FuelPriceRecord"("provider", "effectiveDate", "provincePlateCode", "districtName", "brand", "fuelTypeRaw");
CREATE INDEX "FuelPriceRecord_freshnessStatus_isAuthorizedCommercial_idx"
  ON "FuelPriceRecord"("freshnessStatus", "isAuthorizedCommercial");

-- Extend TollTariffRecord with operator, version, direction, VAT basis & bridge-inclusion dedup
ALTER TABLE "TollTariffRecord"
  ADD COLUMN "corridorCode" VARCHAR(64) NOT NULL DEFAULT '',
  ADD COLUMN "operatorCode" VARCHAR(64) NOT NULL DEFAULT 'KGM',
  ADD COLUMN "tariffVersion" VARCHAR(40) NOT NULL DEFAULT 'KGM_2026_01',
  ADD COLUMN "direction" VARCHAR(24) NOT NULL DEFAULT 'BIDIRECTIONAL',
  ADD COLUMN "effectiveTo" DATE,
  ADD COLUMN "taxBasis" VARCHAR(16) NOT NULL DEFAULT 'INCLUSIVE',
  ADD COLUMN "bridgeIncludedMode" VARCHAR(16) NOT NULL DEFAULT 'STANDALONE',
  ADD COLUMN "includedBridgeCode" VARCHAR(64),
  ADD COLUMN "isFullCorridor" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isUTurnPenalty" BOOLEAN NOT NULL DEFAULT false;

DROP INDEX IF EXISTS "TollTariffRecord_provider_effectiveYear_corridorName_entryP_key";
CREATE UNIQUE INDEX "TollTariffRecord_provider_ver_corridor_entry_exit_dir_cls_key"
  ON "TollTariffRecord"("provider", "tariffVersion", "corridorName", "entryPlaza", "exitPlaza", "direction", "vehicleClass");
CREATE INDEX "TollTariffRecord_corridorCode_vehicleClass_effectiveFrom_idx"
  ON "TollTariffRecord"("corridorCode", "vehicleClass", "effectiveFrom");

-- Spatial PostGIS toll gates, bridges & plaza anchors mapped to Valhalla dataset
CREATE TABLE "TollAssetLocation" (
  "id" UUID NOT NULL,
  "assetCode" VARCHAR(120) NOT NULL,
  "assetType" "TollAssetType" NOT NULL,
  "operatorCode" VARCHAR(64) NOT NULL,
  "corridorCode" VARCHAR(64) NOT NULL,
  "corridorName" VARCHAR(180) NOT NULL,
  "plazaName" VARCHAR(160) NOT NULL,
  "direction" VARCHAR(24) NOT NULL DEFAULT 'BIDIRECTIONAL',
  "osmType" VARCHAR(16) NOT NULL,
  "osmId" BIGINT NOT NULL,
  "osmWayIds" BIGINT[] NOT NULL DEFAULT ARRAY[]::BIGINT[],
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "geom" geometry(Point, 4326),
  "matchedDatasetId" VARCHAR(120) NOT NULL,
  "matchConfidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "sourceProvenance" VARCHAR(240) NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "TollAssetLocation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TollAssetLocation_assetCode_key" ON "TollAssetLocation"("assetCode");
CREATE INDEX "TollAssetLocation_corridorCode_assetType_idx" ON "TollAssetLocation"("corridorCode", "assetType");
CREATE INDEX "TollAssetLocation_osmId_idx" ON "TollAssetLocation"("osmId");
CREATE INDEX "TollAssetLocation_geom_gist_idx" ON "TollAssetLocation" USING GIST ("geom");

-- Independent OSM missing toll=yes gap audit findings
CREATE TABLE "TollOsmGapFinding" (
  "id" UUID NOT NULL,
  "datasetId" VARCHAR(120) NOT NULL,
  "corridorRef" VARCHAR(24) NOT NULL,
  "corridorCode" VARCHAR(64) NOT NULL,
  "corridorName" VARCHAR(180) NOT NULL,
  "totalKm" DOUBLE PRECISION NOT NULL,
  "tollYesKm" DOUBLE PRECISION NOT NULL,
  "tollNoKm" DOUBLE PRECISION NOT NULL,
  "tollMissingKm" DOUBLE PRECISION NOT NULL,
  "missingTagPct" DOUBLE PRECISION NOT NULL,
  "tollMissingWays" INTEGER NOT NULL,
  "severity" VARCHAR(16) NOT NULL,
  "sampleMissingWayIds" BIGINT[] NOT NULL DEFAULT ARRAY[]::BIGINT[],
  "detectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "TollOsmGapFinding_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TollOsmGapFinding_datasetId_corridorRef_key" ON "TollOsmGapFinding"("datasetId", "corridorRef");
CREATE INDEX "TollOsmGapFinding_severity_missingTagPct_idx" ON "TollOsmGapFinding"("severity", "missingTagPct" DESC);
