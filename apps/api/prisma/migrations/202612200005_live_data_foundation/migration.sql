-- LD-01: FreightOS Live Data Foundation (additive platform reference tables)
-- No existing tenant tables, financial columns, or production gates are modified.

CREATE TYPE "LiveDataProviderId" AS ENUM (
  'TCMB_FX',
  'EPDK_FUEL_PETROL',
  'EPDK_FUEL_LPG',
  'KGM_TOLLS',
  'GEOFABRIK_OSM',
  'VALHALLA_ROUTING',
  'OPEN_METEO',
  'MET_NORWAY',
  'HERE_ROUTING',
  'PTV_ROUTING'
);

CREATE TYPE "LiveDataFreshness" AS ENUM (
  'LIVE',
  'FRESH',
  'STALE',
  'PARTIAL',
  'DEGRADED',
  'UNAVAILABLE',
  'BLOCKED_LICENSE',
  'BLOCKED_CREDENTIALS',
  'DEMO_ONLY'
);

CREATE TYPE "LiveDataSyncStatus" AS ENUM (
  'SUCCEEDED',
  'PARTIAL',
  'FAILED',
  'SKIPPED'
);

CREATE TYPE "LiveDataFuelCategory" AS ENUM (
  'DIESEL',
  'GASOLINE_95',
  'LPG_AUTOGAS',
  'LPG_BULK',
  'LPG_CYLINDER',
  'OTHER'
);

CREATE TYPE "LiveDataVerificationLevel" AS ENUM (
  'OFFICIAL_API',
  'OFFICIAL_XML',
  'OFFICIAL_PDF_PARSED',
  'OFFICIAL_METADATA',
  'NEEDS_REVIEW'
);

CREATE TABLE "LiveDataSyncRun" (
  "id" UUID NOT NULL,
  "providerId" "LiveDataProviderId" NOT NULL,
  "sourceUrl" VARCHAR(500) NOT NULL,
  "status" "LiveDataSyncStatus" NOT NULL,
  "freshnessStatus" "LiveDataFreshness" NOT NULL,
  "httpStatus" INTEGER,
  "startedAt" TIMESTAMPTZ(3) NOT NULL,
  "finishedAt" TIMESTAMPTZ(3) NOT NULL,
  "durationMs" INTEGER NOT NULL,
  "recordsFetched" INTEGER NOT NULL DEFAULT 0,
  "recordsPersisted" INTEGER NOT NULL DEFAULT 0,
  "recordsRejected" INTEGER NOT NULL DEFAULT 0,
  "checksumSha256" VARCHAR(64),
  "sourcePublishedAt" TIMESTAMPTZ(3),
  "validUntil" TIMESTAMPTZ(3),
  "licenseTag" VARCHAR(120) NOT NULL,
  "isNonCommercialDev" BOOLEAN NOT NULL DEFAULT false,
  "errorCode" VARCHAR(80),
  "errorMessage" VARCHAR(500),
  "estimatedCostMinor" INTEGER,
  "costCurrency" VARCHAR(3),
  "metadata" JSONB,

  CONSTRAINT "LiveDataSyncRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LiveDataSyncRun_providerId_startedAt_idx" ON "LiveDataSyncRun"("providerId", "startedAt" DESC);
CREATE INDEX "LiveDataSyncRun_providerId_status_finishedAt_idx" ON "LiveDataSyncRun"("providerId", "status", "finishedAt" DESC);

CREATE TABLE "LiveDataCacheEntry" (
  "id" UUID NOT NULL,
  "providerId" "LiveDataProviderId" NOT NULL,
  "cacheKey" VARCHAR(240) NOT NULL,
  "payloadSha256" VARCHAR(64) NOT NULL,
  "payload" JSONB NOT NULL,
  "licenseTag" VARCHAR(120) NOT NULL,
  "sourcePublishedAt" TIMESTAMPTZ(3),
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "staleUntil" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "LiveDataCacheEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveDataCacheEntry_providerId_cacheKey_key" ON "LiveDataCacheEntry"("providerId", "cacheKey");
CREATE INDEX "LiveDataCacheEntry_expiresAt_idx" ON "LiveDataCacheEntry"("expiresAt");

CREATE TABLE "FxRateRecord" (
  "id" UUID NOT NULL,
  "provider" "LiveDataProviderId" NOT NULL,
  "bulletinNo" VARCHAR(40),
  "rateDate" DATE NOT NULL,
  "currencyCode" VARCHAR(3) NOT NULL,
  "quoteCurrency" VARCHAR(3) NOT NULL DEFAULT 'TRY',
  "unit" INTEGER NOT NULL DEFAULT 1,
  "forexBuying" DECIMAL(18, 6),
  "forexSelling" DECIMAL(18, 6),
  "banknoteBuying" DECIMAL(18, 6),
  "banknoteSelling" DECIMAL(18, 6),
  "sourceUrl" VARCHAR(500) NOT NULL,
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "syncRunId" UUID NOT NULL,

  CONSTRAINT "FxRateRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FxRateRecord_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "LiveDataSyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FxRateRecord_provider_rateDate_currencyCode_key" ON "FxRateRecord"("provider", "rateDate", "currencyCode");
CREATE INDEX "FxRateRecord_currencyCode_rateDate_idx" ON "FxRateRecord"("currencyCode", "rateDate" DESC);

CREATE TABLE "FuelPriceRecord" (
  "id" UUID NOT NULL,
  "provider" "LiveDataProviderId" NOT NULL,
  "effectiveDate" DATE NOT NULL,
  "provincePlateCode" INTEGER NOT NULL DEFAULT 0,
  "provinceName" VARCHAR(80),
  "brand" VARCHAR(120) NOT NULL DEFAULT '',
  "fuelTypeRaw" VARCHAR(160) NOT NULL,
  "fuelCategory" "LiveDataFuelCategory" NOT NULL,
  "unit" VARCHAR(40) NOT NULL,
  "priceTry" DECIMAL(18, 6) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'TRY',
  "sourceUrl" VARCHAR(500) NOT NULL,
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "syncRunId" UUID NOT NULL,

  CONSTRAINT "FuelPriceRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FuelPriceRecord_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "LiveDataSyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FuelPriceRecord_provider_effectiveDate_provincePlateCode_br_key" ON "FuelPriceRecord"("provider", "effectiveDate", "provincePlateCode", "brand", "fuelTypeRaw");
CREATE INDEX "FuelPriceRecord_fuelCategory_effectiveDate_idx" ON "FuelPriceRecord"("fuelCategory", "effectiveDate" DESC);
CREATE INDEX "FuelPriceRecord_provincePlateCode_effectiveDate_idx" ON "FuelPriceRecord"("provincePlateCode", "effectiveDate" DESC);

CREATE TABLE "TollTariffRecord" (
  "id" UUID NOT NULL,
  "provider" "LiveDataProviderId" NOT NULL,
  "sourceDocument" VARCHAR(200) NOT NULL,
  "sourceUrl" VARCHAR(500) NOT NULL,
  "sourceLastModified" TIMESTAMPTZ(3),
  "sourceSha256" VARCHAR(64) NOT NULL,
  "corridorName" VARCHAR(180) NOT NULL,
  "entryPlaza" VARCHAR(160) NOT NULL,
  "exitPlaza" VARCHAR(160) NOT NULL,
  "vehicleClass" INTEGER NOT NULL,
  "vehicleClassLabel" VARCHAR(120) NOT NULL,
  "amountTry" DECIMAL(18, 2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'TRY',
  "effectiveYear" INTEGER NOT NULL,
  "effectiveFrom" DATE,
  "isBotConcession" BOOLEAN NOT NULL DEFAULT false,
  "verificationLevel" "LiveDataVerificationLevel" NOT NULL,
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "syncRunId" UUID NOT NULL,

  CONSTRAINT "TollTariffRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TollTariffRecord_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "LiveDataSyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TollTariffRecord_provider_effectiveYear_corridorName_entryP_key" ON "TollTariffRecord"("provider", "effectiveYear", "corridorName", "entryPlaza", "exitPlaza", "vehicleClass");
CREATE INDEX "TollTariffRecord_corridorName_vehicleClass_idx" ON "TollTariffRecord"("corridorName", "vehicleClass");
CREATE INDEX "TollTariffRecord_effectiveYear_isBotConcession_idx" ON "TollTariffRecord"("effectiveYear", "isBotConcession");

CREATE TABLE "OsmDatasetSnapshot" (
  "id" UUID NOT NULL,
  "provider" "LiveDataProviderId" NOT NULL,
  "region" VARCHAR(80) NOT NULL,
  "artifactName" VARCHAR(160) NOT NULL,
  "downloadUrl" VARCHAR(500) NOT NULL,
  "checksumMd5" VARCHAR(32),
  "sizeBytes" BIGINT,
  "lastModifiedAt" TIMESTAMPTZ(3),
  "engineVersion" VARCHAR(40),
  "licenseTag" VARCHAR(120) NOT NULL,
  "localTilesReady" BOOLEAN NOT NULL DEFAULT false,
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "syncRunId" UUID NOT NULL,

  CONSTRAINT "OsmDatasetSnapshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OsmDatasetSnapshot_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "LiveDataSyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OsmDatasetSnapshot_provider_region_artifactName_checksumMd5_key" ON "OsmDatasetSnapshot"("provider", "region", "artifactName", "checksumMd5");
CREATE INDEX "OsmDatasetSnapshot_region_fetchedAt_idx" ON "OsmDatasetSnapshot"("region", "fetchedAt" DESC);

CREATE TABLE "WeatherForecastSnapshot" (
  "id" UUID NOT NULL,
  "provider" "LiveDataProviderId" NOT NULL,
  "gridLat" DECIMAL(6, 2) NOT NULL,
  "gridLon" DECIMAL(6, 2) NOT NULL,
  "forecastIssuedAt" TIMESTAMPTZ(3),
  "validAt" TIMESTAMPTZ(3) NOT NULL,
  "temperatureC" DECIMAL(6, 2),
  "precipitationMm" DECIMAL(8, 2),
  "windSpeedKmh" DECIMAL(6, 2),
  "windDirectionDeg" DECIMAL(6, 2),
  "elevationM" DECIMAL(8, 2),
  "licenseTag" VARCHAR(120) NOT NULL,
  "isNonCommercialDev" BOOLEAN NOT NULL DEFAULT false,
  "sourceUrl" VARCHAR(500) NOT NULL,
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "syncRunId" UUID NOT NULL,

  CONSTRAINT "WeatherForecastSnapshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WeatherForecastSnapshot_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "LiveDataSyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "WeatherForecastSnapshot_provider_gridLat_gridLon_validAt_key" ON "WeatherForecastSnapshot"("provider", "gridLat", "gridLon", "validAt");
CREATE INDEX "WeatherForecastSnapshot_validAt_idx" ON "WeatherForecastSnapshot"("validAt" DESC);
