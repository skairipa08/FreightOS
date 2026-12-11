-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'ROUTE_CALCULATED';
ALTER TYPE "AuditAction" ADD VALUE 'ROUTE_TOLL_OVERRIDDEN';

-- CreateTable
CREATE TABLE "LocationReference" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "source" VARCHAR(64) NOT NULL,
    "precision" VARCHAR(32) NOT NULL,
    "geocodingProvider" VARCHAR(32),
    "verificationStatus" VARCHAR(24) NOT NULL,
    "countryCode" CHAR(2),
    "city" VARCHAR(120),
    "postalCode" VARCHAR(24),
    "timeZone" VARCHAR(80),
    "confidence" DECIMAL(5,4),
    "originalAddress" VARCHAR(300),
    "normalizedAddress" VARCHAR(300),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "gateLat" DOUBLE PRECISION,
    "gateLng" DOUBLE PRECISION,
    "doorToDoorVerified" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LocationReference_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LocationReference_lat_chk" CHECK ("lat" IS NULL OR ("lat" >= -90 AND "lat" <= 90)),
    CONSTRAINT "LocationReference_lng_chk" CHECK ("lng" IS NULL OR ("lng" >= -180 AND "lng" <= 180)),
    CONSTRAINT "LocationReference_gateLat_chk" CHECK ("gateLat" IS NULL OR ("gateLat" >= -90 AND "gateLat" <= 90)),
    CONSTRAINT "LocationReference_gateLng_chk" CHECK ("gateLng" IS NULL OR ("gateLng" >= -180 AND "gateLng" <= 180))
);

-- CreateTable
CREATE TABLE "RouteProviderCapability" (
    "id" UUID NOT NULL,
    "providerId" VARCHAR(32) NOT NULL,
    "displayName" VARCHAR(120) NOT NULL,
    "isSyntheticTestOnly" BOOLEAN NOT NULL DEFAULT false,
    "capabilities" JSONB NOT NULL,
    "countryTollMatrix" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RouteProviderCapability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouteRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "requestKind" VARCHAR(32) NOT NULL,
    "providerUsed" VARCHAR(32),
    "dataSourceKind" VARCHAR(32) NOT NULL,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(32) NOT NULL,
    "criteria" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RouteRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouteSnapshot" (
    "id" UUID NOT NULL,
    "requestId" UUID,
    "organizationId" UUID NOT NULL,
    "vehicleId" UUID,
    "trailerId" UUID,
    "driverId" UUID,
    "listingId" UUID,
    "listingVersion" INTEGER,
    "freightId" UUID,
    "tripId" UUID,
    "providerId" VARCHAR(32),
    "providerVersion" VARCHAR(64),
    "dataSourceKind" VARCHAR(32) NOT NULL,
    "routeStatus" VARCHAR(32) NOT NULL,
    "vehicleProfileHash" VARCHAR(64) NOT NULL,
    "vehicleProfile" JSONB NOT NULL,
    "cpieEngineVersion" VARCHAR(20) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "totalDistanceKm" DECIMAL(12,3),
    "tollAmount" DECIMAL(20,4),
    "selectedAlternativeId" VARCHAR(120),
    "responseSnapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RouteSnapshot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RouteSnapshot_distance_nonneg_chk" CHECK ("totalDistanceKm" IS NULL OR "totalDistanceKm" >= 0)
);

-- CreateTable
CREATE TABLE "RouteAlternative" (
    "id" UUID NOT NULL,
    "snapshotId" UUID NOT NULL,
    "alternativeKey" VARCHAR(120) NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "isRecommended" BOOLEAN NOT NULL DEFAULT false,
    "objectivesMatched" TEXT[] NOT NULL,
    "totalDistanceKm" DECIMAL(12,3) NOT NULL,
    "emptyDistanceKm" DECIMAL(12,3) NOT NULL,
    "loadedDistanceKm" DECIMAL(12,3) NOT NULL,
    "totalDrivingMinutes" INTEGER NOT NULL,
    "totalCalendarMinutes" INTEGER NOT NULL,
    "geometryFingerprint" VARCHAR(64) NOT NULL,
    "countrySequence" TEXT[] NOT NULL,
    "routeConfidence" VARCHAR(40) NOT NULL,
    "tollCoverageStatus" VARCHAR(32) NOT NULL,
    "restrictionsChecked" BOOLEAN NOT NULL DEFAULT false,
    "restrictions" JSONB NOT NULL,

    CONSTRAINT "RouteAlternative_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RouteAlternative_dist_nonneg_chk" CHECK ("totalDistanceKm" >= 0 AND "emptyDistanceKm" >= 0 AND "loadedDistanceKm" >= 0 AND "totalDrivingMinutes" >= 0 AND "totalCalendarMinutes" >= 0)
);

-- CreateTable
CREATE TABLE "RouteLeg" (
    "id" UUID NOT NULL,
    "alternativeId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "legKind" VARCHAR(32) NOT NULL,
    "payloadKg" INTEGER NOT NULL,
    "isLoaded" BOOLEAN NOT NULL,
    "distanceKm" DECIMAL(12,3) NOT NULL,
    "drivingMinutes" INTEGER NOT NULL,
    "calendarDurationMinutes" INTEGER NOT NULL,
    "departureAt" TIMESTAMPTZ(3) NOT NULL,
    "arrivalAt" TIMESTAMPTZ(3) NOT NULL,
    "geometryFingerprint" VARCHAR(64) NOT NULL,
    "geometry" JSONB NOT NULL,
    "countryBreakdown" JSONB NOT NULL,

    CONSTRAINT "RouteLeg_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RouteLeg_dist_nonneg_chk" CHECK ("distanceKm" >= 0 AND "drivingMinutes" >= 0 AND "calendarDurationMinutes" >= 0 AND "payloadKg" >= 0)
);

-- CreateTable
CREATE TABLE "RouteSegment" (
    "id" UUID NOT NULL,
    "legId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "roadName" VARCHAR(160),
    "roadClass" VARCHAR(24) NOT NULL,
    "isTollRoad" BOOLEAN,
    "distanceKm" DECIMAL(12,3) NOT NULL,
    "drivingMinutes" INTEGER NOT NULL,
    "estimatedArrivalAt" TIMESTAMPTZ(3) NOT NULL,
    "trafficDelayIncluded" BOOLEAN NOT NULL DEFAULT false,
    "elevationGainM" INTEGER,
    "averageGradePct" DOUBLE PRECISION,
    "weatherSampleAtIso" TIMESTAMPTZ(3) NOT NULL,
    "borderWaitMinutes" INTEGER,

    CONSTRAINT "RouteSegment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RouteSegment_dist_nonneg_chk" CHECK ("distanceKm" >= 0 AND "drivingMinutes" >= 0)
);

-- CreateTable
CREATE TABLE "TollChargeEvent" (
    "id" UUID NOT NULL,
    "alternativeId" UUID NOT NULL,
    "chargeEventId" VARCHAR(120) NOT NULL,
    "chargeKey" VARCHAR(120) NOT NULL,
    "country" CHAR(2) NOT NULL,
    "operator" VARCHAR(120) NOT NULL,
    "chargeType" VARCHAR(32) NOT NULL,
    "segmentId" VARCHAR(120),
    "crossingAt" TIMESTAMPTZ(3),
    "vehicleClass" VARCHAR(80) NOT NULL,
    "amount" DECIMAL(20,4),
    "currency" CHAR(3) NOT NULL,
    "normalizedAmount" DECIMAL(20,4),
    "normalizedCurrency" CHAR(3) NOT NULL,
    "taxBasis" VARCHAR(16) NOT NULL,
    "tariffVersion" VARCHAR(64) NOT NULL,
    "source" VARCHAR(120) NOT NULL,
    "calculatedAt" TIMESTAMPTZ(3) NOT NULL,
    "coverageStatus" VARCHAR(32) NOT NULL,
    "vignetteOwnership" VARCHAR(32) NOT NULL,
    "manualOverride" JSONB,
    "originalAutoSnapshot" JSONB,

    CONSTRAINT "TollChargeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouteEconomicEstimate" (
    "id" UUID NOT NULL,
    "snapshotId" UUID NOT NULL,
    "alternativeId" UUID NOT NULL,
    "comparable" BOOLEAN NOT NULL,
    "economicScope" VARCHAR(16) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "revenue" DECIMAL(20,4),
    "fuelLitres" DECIMAL(14,4),
    "fuelCost" DECIMAL(20,4),
    "tollCost" DECIMAL(20,4),
    "knownCost" DECIMAL(20,4),
    "totalCost" DECIMAL(20,4),
    "profit" DECIMAL(20,4),
    "evidence" CHAR(1) NOT NULL,
    "coverage" VARCHAR(16) NOT NULL,
    "cpieEngineVersion" VARCHAR(20) NOT NULL,
    "lines" JSONB NOT NULL,
    "countryAllocation" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RouteEconomicEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouteCacheEntry" (
    "cacheKey" VARCHAR(120) NOT NULL,
    "organizationId" UUID NOT NULL,
    "providerId" VARCHAR(32) NOT NULL,
    "providerVersion" VARCHAR(64) NOT NULL,
    "vehicleProfileHash" VARCHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RouteCacheEntry_pkey" PRIMARY KEY ("cacheKey")
);

-- CreateTable
CREATE TABLE "RoutingProviderLog" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "providerId" VARCHAR(32) NOT NULL,
    "operation" VARCHAR(32) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER NOT NULL,
    "fallbackUsed" BOOLEAN NOT NULL DEFAULT false,
    "errorCode" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoutingProviderLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoutingProviderUsage" (
    "organizationId" UUID NOT NULL,
    "dayUtc" CHAR(10) NOT NULL,
    "providerId" VARCHAR(32) NOT NULL,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "cacheHits" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RoutingProviderUsage_pkey" PRIMARY KEY ("organizationId","dayUtc","providerId")
);

-- CreateIndex
CREATE INDEX "LocationReference_organizationId_countryCode_city_idx" ON "LocationReference"("organizationId", "countryCode", "city");

-- CreateIndex
CREATE INDEX "LocationReference_organizationId_createdAt_idx" ON "LocationReference"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RouteProviderCapability_providerId_key" ON "RouteProviderCapability"("providerId");

-- CreateIndex
CREATE INDEX "RouteRequest_organizationId_createdAt_idx" ON "RouteRequest"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RouteSnapshot_organizationId_id_key" ON "RouteSnapshot"("organizationId", "id");

-- CreateIndex
CREATE INDEX "RouteSnapshot_organizationId_tripId_createdAt_idx" ON "RouteSnapshot"("organizationId", "tripId", "createdAt");

-- CreateIndex
CREATE INDEX "RouteSnapshot_organizationId_listingId_createdAt_idx" ON "RouteSnapshot"("organizationId", "listingId", "createdAt");

-- CreateIndex
CREATE INDEX "RouteSnapshot_organizationId_createdAt_idx" ON "RouteSnapshot"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RouteAlternative_snapshotId_alternativeKey_key" ON "RouteAlternative"("snapshotId", "alternativeKey");

-- CreateIndex
CREATE INDEX "RouteAlternative_snapshotId_idx" ON "RouteAlternative"("snapshotId");

-- CreateIndex
CREATE UNIQUE INDEX "RouteLeg_alternativeId_sequence_key" ON "RouteLeg"("alternativeId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "RouteSegment_legId_sequence_key" ON "RouteSegment"("legId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "TollChargeEvent_alternativeId_chargeEventId_key" ON "TollChargeEvent"("alternativeId", "chargeEventId");

-- CreateIndex
CREATE INDEX "TollChargeEvent_alternativeId_country_idx" ON "TollChargeEvent"("alternativeId", "country");

-- CreateIndex
CREATE UNIQUE INDEX "RouteEconomicEstimate_alternativeId_key" ON "RouteEconomicEstimate"("alternativeId");

-- CreateIndex
CREATE INDEX "RouteEconomicEstimate_snapshotId_idx" ON "RouteEconomicEstimate"("snapshotId");

-- CreateIndex
CREATE INDEX "RouteCacheEntry_organizationId_expiresAt_idx" ON "RouteCacheEntry"("organizationId", "expiresAt");

-- CreateIndex
CREATE INDEX "RouteCacheEntry_expiresAt_idx" ON "RouteCacheEntry"("expiresAt");

-- CreateIndex
CREATE INDEX "RoutingProviderLog_organizationId_createdAt_idx" ON "RoutingProviderLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "RoutingProviderLog_providerId_createdAt_idx" ON "RoutingProviderLog"("providerId", "createdAt");

-- AddForeignKey
ALTER TABLE "LocationReference" ADD CONSTRAINT "LocationReference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteRequest" ADD CONSTRAINT "RouteRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSnapshot" ADD CONSTRAINT "RouteSnapshot_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "RouteRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSnapshot" ADD CONSTRAINT "RouteSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSnapshot" ADD CONSTRAINT "RouteSnapshot_organizationId_vehicleId_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "Vehicle"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSnapshot" ADD CONSTRAINT "RouteSnapshot_organizationId_trailerId_fkey" FOREIGN KEY ("organizationId", "trailerId") REFERENCES "Vehicle"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSnapshot" ADD CONSTRAINT "RouteSnapshot_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSnapshot" ADD CONSTRAINT "RouteSnapshot_organizationId_freightId_fkey" FOREIGN KEY ("organizationId", "freightId") REFERENCES "FreightListing"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSnapshot" ADD CONSTRAINT "RouteSnapshot_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "Trip"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteAlternative" ADD CONSTRAINT "RouteAlternative_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "RouteSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteLeg" ADD CONSTRAINT "RouteLeg_alternativeId_fkey" FOREIGN KEY ("alternativeId") REFERENCES "RouteAlternative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteSegment" ADD CONSTRAINT "RouteSegment_legId_fkey" FOREIGN KEY ("legId") REFERENCES "RouteLeg"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TollChargeEvent" ADD CONSTRAINT "TollChargeEvent_alternativeId_fkey" FOREIGN KEY ("alternativeId") REFERENCES "RouteAlternative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteEconomicEstimate" ADD CONSTRAINT "RouteEconomicEstimate_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "RouteSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteEconomicEstimate" ADD CONSTRAINT "RouteEconomicEstimate_alternativeId_fkey" FOREIGN KEY ("alternativeId") REFERENCES "RouteAlternative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteCacheEntry" ADD CONSTRAINT "RouteCacheEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoutingProviderLog" ADD CONSTRAINT "RoutingProviderLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoutingProviderUsage" ADD CONSTRAINT "RoutingProviderUsage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
