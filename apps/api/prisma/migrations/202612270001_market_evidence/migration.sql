BEGIN;
ALTER TABLE "TrustRequest"
  ADD CONSTRAINT "TrustRequest_kind_v3_check"
  CHECK (kind IN ('ACCESS', 'EXPORT', 'CLOSURE', 'VULNERABILITY', 'PILOT_FEEDBACK', 'MARKET_SIGNAL'));
ALTER TABLE "TrustRequest" DROP CONSTRAINT "TrustRequest_kind_v2_check";
CREATE UNIQUE INDEX "MarketplaceListing_active_freight" ON "MarketplaceListing" ("organizationId","freightId")
  WHERE "status" <> 'CANCELLED';
DROP INDEX "MarketplaceListing_organizationId_freightId_key";
CREATE INDEX "MarketBidRevision_actorId_createdAt_idx" ON "MarketBidRevision" ("actorId","createdAt");
CREATE INDEX "MarketListingRevision_actorId_createdAt_idx" ON "MarketListingRevision" ("actorId","createdAt");

CREATE FUNCTION protect_market_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'MARKET_EVIDENCE_IMMUTABLE' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER bid_history BEFORE UPDATE OR DELETE ON "MarketBidRevision"
  FOR EACH ROW EXECUTE FUNCTION protect_market_evidence();
CREATE TRIGGER bid_decision BEFORE UPDATE OR DELETE ON "MarketBidEvent"
  FOR EACH ROW EXECUTE FUNCTION protect_market_evidence();
CREATE TRIGGER listing_history BEFORE UPDATE OR DELETE ON "MarketListingRevision"
  FOR EACH ROW EXECUTE FUNCTION protect_market_evidence();
CREATE TRIGGER booking_history BEFORE UPDATE OR DELETE ON "MarketBookingEvent"
  FOR EACH ROW EXECUTE FUNCTION protect_market_evidence();
CREATE TRIGGER booking_terms BEFORE UPDATE OF "snapshot","bidId","bidVersion","listingId","listingVersion","carrierId","selectedBy"
  ON "TransportBooking" FOR EACH ROW EXECUTE FUNCTION protect_market_evidence();
COMMIT;
