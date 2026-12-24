-- The listing identity survives revisions. No descriptions or coordinates are copied.
CREATE TABLE fie_publication_v1 (
 listing uuid PRIMARY KEY REFERENCES "MarketplaceListing"(id) ON DELETE CASCADE,
 tenant uuid NOT NULL,
 published timestamptz NOT NULL,
 revision int NOT NULL
);
CREATE INDEX fie_period ON fie_publication_v1(tenant,published);
CREATE FUNCTION fie_capture_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."publishedAt" IS NULL THEN
   DELETE FROM fie_publication_v1 WHERE listing=NEW.id;
 ELSE
   INSERT INTO fie_publication_v1 VALUES(NEW.id,NEW."organizationId",NEW."publishedAt",NEW.version)
   ON CONFLICT(listing) DO UPDATE SET published=excluded.published,tenant=excluded.tenant,revision=excluded.revision;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fie_capture AFTER INSERT OR UPDATE ON "MarketplaceListing"
 FOR EACH ROW EXECUTE FUNCTION fie_capture_v1();
INSERT INTO fie_publication_v1 SELECT id,"organizationId","publishedAt",version
 FROM "MarketplaceListing" WHERE "publishedAt" IS NOT NULL ON CONFLICT DO NOTHING;

CREATE TABLE fie_dictionary_v1 (
 tenant uuid REFERENCES "Organization"(id) ON DELETE CASCADE,
 term text NOT NULL, product text NOT NULL, revision int NOT NULL DEFAULT 1,
 PRIMARY KEY(tenant,term)
);
CREATE VIEW fie_features_v1 AS
 SELECT p.*,l."originCountry" AS oc,l."originCity" AS origin,
 l."destinationCountry" AS dc,l."destinationCity" AS destination,
 l.mode,l."vehicleType"::text AS vehicle,l."trailerKind" AS trailer,
 l.currency,l.price,NULLIF(l."weightKg",0) AS kg,
 coalesce(d.product,CASE
 WHEN words ~ '\m(elma|armut|meyve|sebze|domates)\M' THEN 'Yaş meyve ve sebze'
 WHEN words ~ '\m(çelik|demir|metal|sac)\M' THEN 'Metal'
 WHEN words ~ '\m(tekstil|kumaş|iplik)\M' THEN 'Tekstil'
 WHEN words ~ '\m(buğday|tahıl|arpa|mısır)\M' THEN 'Tahıl'
 ELSE 'Bilinmeyen' END) AS product,
 bids.first_bid,bids.offers,legs.accepted,legs.started,legs.delivered,
 CASE WHEN l.status='CANCELLED' THEN l."updatedAt" END AS cancelled
 FROM fie_publication_v1 p JOIN "MarketplaceListing" l ON l.id=p.listing AND l."organizationId"=p.tenant
 CROSS JOIN LATERAL (SELECT lower(translate(trim(l.category),'İI','iı')) AS term) category_key
 CROSS JOIN LATERAL (SELECT category_key.term || ' ' || lower(translate(l.title,'İI','iı')) AS words) tokens
 LEFT JOIN fie_dictionary_v1 d ON d.tenant=p.tenant AND d.term=category_key.term
 CROSS JOIN LATERAL (SELECT min("createdAt") first_bid,count(DISTINCT "carrierId") offers
 FROM "FreightBid" WHERE "listingId"=p.listing) bids
 CROSS JOIN LATERAL (SELECT min(b."confirmedAt") accepted,min(t."startedAt") started,
 CASE WHEN bool_and(t."deliveredAt" IS NOT NULL) THEN max(t."deliveredAt") END delivered
 FROM "TransportBooking" b LEFT JOIN "Trip" t ON t."organizationId"=b."carrierId" AND t."freightId"=b."freightId"
 WHERE b."listingId"=p.listing AND b.status='CONFIRMED') legs;
