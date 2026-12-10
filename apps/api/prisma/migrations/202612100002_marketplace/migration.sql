-- CreateEnum
CREATE TYPE "MarketplaceStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'PAUSED', 'RESERVED', 'BOOKED', 'EXPIRED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "MarketBidStatus" AS ENUM ('SUBMITTED', 'COUNTERED', 'REVISED', 'WITHDRAWN', 'REJECTED', 'SELECTED', 'ACCEPTED', 'EXPIRED', 'STALE');

-- CreateEnum
CREATE TYPE "MarketBookingStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED', 'EXPIRED');

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'MARKETPLACE_CHANGED';

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "marketplacePilot" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MarketplaceListing" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "recipientId" UUID,
    "freightId" UUID,
    "status" "MarketplaceStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" VARCHAR(120) NOT NULL,
    "originCountry" CHAR(2) NOT NULL,
    "originCity" VARCHAR(120) NOT NULL,
    "destinationCountry" CHAR(2) NOT NULL,
    "destinationCity" VARCHAR(120) NOT NULL,
    "pickupStart" TIMESTAMPTZ(3) NOT NULL,
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "weightKg" INTEGER NOT NULL,
    "category" VARCHAR(80) NOT NULL,
    "mode" VARCHAR(3) NOT NULL,
    "vehicleType" "VehicleType",
    "trailerKind" VARCHAR(20),
    "currency" CHAR(3) NOT NULL,
    "price" DECIMAL(11,2),
    "terms" JSONB NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketplaceListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketListingRevision" (
    "listingId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "terms" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketListingRevision_pkey" PRIMARY KEY ("listingId","version")
);

-- CreateTable
CREATE TABLE "FreightBid" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "carrierId" UUID NOT NULL,
    "status" "MarketBidStatus" NOT NULL DEFAULT 'SUBMITTED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "listingVersion" INTEGER NOT NULL,
    "authorParty" VARCHAR(8) NOT NULL,
    "validUntil" TIMESTAMPTZ(3) NOT NULL,
    "terms" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FreightBid_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketBidRevision" (
    "bidId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "listingVersion" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "authorParty" VARCHAR(8) NOT NULL,
    "requestKey" UUID NOT NULL,
    "terms" JSONB NOT NULL,
    "estimateId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketBidRevision_pkey" PRIMARY KEY ("bidId","version")
);

-- CreateTable
CREATE TABLE "MarketBidEvent" (
    "id" UUID NOT NULL,
    "bidId" UUID NOT NULL,
    "status" "MarketBidStatus" NOT NULL,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketBidEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransportBooking" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "bidId" UUID NOT NULL,
    "carrierId" UUID NOT NULL,
    "bidVersion" INTEGER NOT NULL,
    "listingVersion" INTEGER NOT NULL,
    "status" "MarketBookingStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "selectedBy" UUID NOT NULL,
    "selectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedBy" UUID,
    "confirmedAt" TIMESTAMPTZ(3),
    "freightId" UUID,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "TransportBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketBookingEvent" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "status" "MarketBookingStatus" NOT NULL,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketBookingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketEstimate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "listingVersion" INTEGER NOT NULL,
    "input" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketMessage" (
    "id" UUID NOT NULL,
    "bidId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "receiverId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "MarketMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketNotice" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "resourceId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "MarketNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedMarketListing" (
    "organizationId" UUID NOT NULL,
    "listingId" UUID NOT NULL,

    CONSTRAINT "SavedMarketListing_pkey" PRIMARY KEY ("organizationId","listingId")
);

-- CreateTable
CREATE TABLE "MarketTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "terms" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketplaceListing_organizationId_status_createdAt_idx" ON "MarketplaceListing"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceListing_recipientId_status_deadline_idx" ON "MarketplaceListing"("recipientId", "status", "deadline");

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_recipientId_publishedAt_id_idx" ON "MarketplaceListing"("status", "recipientId", "publishedAt", "id");

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_originCountry_destinationCountry__idx" ON "MarketplaceListing"("status", "originCountry", "destinationCountry", "pickupStart");

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_currency_price_idx" ON "MarketplaceListing"("status", "currency", "price");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceListing_organizationId_freightId_key" ON "MarketplaceListing"("organizationId", "freightId");

-- CreateIndex
CREATE INDEX "FreightBid_carrierId_updatedAt_id_idx" ON "FreightBid"("carrierId", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "FreightBid_listingId_status_idx" ON "FreightBid"("listingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FreightBid_listingId_carrierId_key" ON "FreightBid"("listingId", "carrierId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketBidRevision_requestKey_key" ON "MarketBidRevision"("requestKey");

-- CreateIndex
CREATE INDEX "MarketBidEvent_bidId_createdAt_idx" ON "MarketBidEvent"("bidId", "createdAt");

-- CreateIndex
CREATE INDEX "TransportBooking_listingId_status_expiresAt_idx" ON "TransportBooking"("listingId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "TransportBooking_carrierId_selectedAt_id_idx" ON "TransportBooking"("carrierId", "selectedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TransportBooking_carrierId_freightId_key" ON "TransportBooking"("carrierId", "freightId");

-- CreateIndex
CREATE INDEX "MarketEstimate_organizationId_listingId_createdAt_idx" ON "MarketEstimate"("organizationId", "listingId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketMessage_bidId_createdAt_id_idx" ON "MarketMessage"("bidId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "MarketMessage_receiverId_readAt_idx" ON "MarketMessage"("receiverId", "readAt");

-- CreateIndex
CREATE INDEX "MarketMessage_actorId_createdAt_idx" ON "MarketMessage"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketNotice_organizationId_readAt_createdAt_idx" ON "MarketNotice"("organizationId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "MarketTemplate_organizationId_createdAt_idx" ON "MarketTemplate"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "MarketplaceListing" ADD CONSTRAINT "MarketplaceListing_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceListing" ADD CONSTRAINT "MarketplaceListing_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceListing" ADD CONSTRAINT "MarketplaceListing_organizationId_freightId_fkey" FOREIGN KEY ("organizationId", "freightId") REFERENCES "FreightListing"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketListingRevision" ADD CONSTRAINT "MarketListingRevision_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreightBid" ADD CONSTRAINT "FreightBid_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreightBid" ADD CONSTRAINT "FreightBid_carrierId_fkey" FOREIGN KEY ("carrierId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketBidRevision" ADD CONSTRAINT "MarketBidRevision_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "FreightBid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketBidRevision" ADD CONSTRAINT "MarketBidRevision_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "MarketEstimate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketBidEvent" ADD CONSTRAINT "MarketBidEvent_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "FreightBid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportBooking" ADD CONSTRAINT "TransportBooking_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportBooking" ADD CONSTRAINT "TransportBooking_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "FreightBid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportBooking" ADD CONSTRAINT "TransportBooking_carrierId_fkey" FOREIGN KEY ("carrierId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportBooking" ADD CONSTRAINT "TransportBooking_carrierId_freightId_fkey" FOREIGN KEY ("carrierId", "freightId") REFERENCES "FreightListing"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketBookingEvent" ADD CONSTRAINT "MarketBookingEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketEstimate" ADD CONSTRAINT "MarketEstimate_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketMessage" ADD CONSTRAINT "MarketMessage_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "FreightBid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketNotice" ADD CONSTRAINT "MarketNotice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedMarketListing" ADD CONSTRAINT "SavedMarketListing_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedMarketListing" ADD CONSTRAINT "SavedMarketListing_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketTemplate" ADD CONSTRAINT "MarketTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "TransportBooking_open_listing_key" ON "TransportBooking" ("listingId")
  WHERE "status" IN ('PENDING', 'CONFIRMED');
ALTER TABLE "MarketplaceListing" ADD CONSTRAINT "MarketplaceListing_other_recipient"
  CHECK ("recipientId" IS NULL OR "organizationId" <> "recipientId");
ALTER TABLE "TransportBooking" ADD CONSTRAINT "TransportBooking_confirmation_complete"
  CHECK (("status" = 'CONFIRMED') = ("confirmedBy" IS NOT NULL AND "confirmedAt" IS NOT NULL AND "freightId" IS NOT NULL));
ALTER TABLE "TransportBooking" ADD CONSTRAINT "TransportBooking_bid_revision_fkey"
  FOREIGN KEY ("bidId", "bidVersion") REFERENCES "MarketBidRevision" ("bidId", "version") ON DELETE RESTRICT;
ALTER TABLE "TransportBooking" ADD CONSTRAINT "TransportBooking_listing_revision_fkey"
  FOREIGN KEY ("listingId", "listingVersion") REFERENCES "MarketListingRevision" ("listingId", "version") ON DELETE RESTRICT;
