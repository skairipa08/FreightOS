-- LD-05/06: Traffic, Weather Road Risk & Dynamic CPIE (additive migration)
-- Preserves all RC-04 and LD-01–04 tables, tenant boundaries, and closed production gates.

ALTER TYPE "LiveDataProviderId" ADD VALUE IF NOT EXISTS 'IBB_OPEN_DATA';
ALTER TYPE "LiveDataProviderId" ADD VALUE IF NOT EXISTS 'KGM_ROAD_CLOSURES';
ALTER TYPE "LiveDataProviderId" ADD VALUE IF NOT EXISTS 'TOMTOM_TRAFFIC';

ALTER TABLE "WeatherForecastSnapshot"
  ADD COLUMN "snowCmPerHr" DECIMAL(6, 2),
  ADD COLUMN "visibilityM" INTEGER,
  ADD COLUMN "icingRisk" VARCHAR(16),
  ADD COLUMN "headwindKmh" DECIMAL(6, 2),
  ADD COLUMN "roadRiskLevel" VARCHAR(16);

CREATE TABLE "TrafficObservationRecord" (
  "id" UUID NOT NULL,
  "provider" "LiveDataProviderId" NOT NULL,
  "observationKey" VARCHAR(180) NOT NULL,
  "observationKind" VARCHAR(24) NOT NULL,
  "region" VARCHAR(80) NOT NULL,
  "corridorRef" VARCHAR(48),
  "roadName" VARCHAR(240),
  "direction" VARCHAR(24) NOT NULL DEFAULT 'BIDIRECTIONAL',
  "trafficIndex" INTEGER,
  "trafficIndexAnadolu" INTEGER,
  "trafficIndexAvrupa" INTEGER,
  "severity" VARCHAR(16) NOT NULL DEFAULT 'INFO',
  "startKm" VARCHAR(24),
  "endKm" VARCHAR(24),
  "reason" VARCHAR(120),
  "description" VARCHAR(600),
  "observedAt" TIMESTAMPTZ(3) NOT NULL,
  "validUntil" TIMESTAMPTZ(3),
  "sourceUrl" VARCHAR(500) NOT NULL,
  "licenseTag" VARCHAR(120) NOT NULL,
  "checksumSha256" VARCHAR(64),
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "syncRunId" UUID NOT NULL,

  CONSTRAINT "TrafficObservationRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TrafficObservationRecord_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "LiveDataSyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TrafficObservationRecord_provider_observationKey_key"
  ON "TrafficObservationRecord"("provider", "observationKey");
CREATE INDEX "TrafficObservationRecord_observationKind_observedAt_idx"
  ON "TrafficObservationRecord"("observationKind", "observedAt" DESC);
CREATE INDEX "TrafficObservationRecord_region_observedAt_idx"
  ON "TrafficObservationRecord"("region", "observedAt" DESC);
