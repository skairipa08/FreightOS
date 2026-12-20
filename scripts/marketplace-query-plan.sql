-- Run on the disposable test database after migrations. Rows roll back.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO "Organization" (id, name, activities, "marketplacePilot", "updatedAt")
VALUES (gen_random_uuid(), 'Kurgusal sorgu ölçümü', ARRAY['SHIPPER']::"Activity"[], true, now())
RETURNING id AS benchmark_owner \gset

INSERT INTO "MarketplaceListing" (
  id, "organizationId", status, title, "originCountry", "originCity",
  "destinationCountry", "destinationCity", "pickupStart", deadline,
  "weightKg", category, mode, currency, price, terms, "publishedAt", "updatedAt"
)
SELECT gen_random_uuid(), :'benchmark_owner', 'PUBLISHED', 'Kurgusal yük ' || n,
  CASE WHEN n % 5 = 0 THEN 'TR' ELSE 'DE' END, 'Kurgusal çıkış',
  CASE WHEN n % 7 = 0 THEN 'FR' ELSE 'NL' END, 'Kurgusal varış',
  now() + interval '8 days', now() + interval '7 days', 12000,
  'Ölçüm', 'FTL', CASE WHEN n % 3 = 0 THEN 'EUR' ELSE 'TRY' END,
  (n % 2000) + 500, '{}', now() - (n || ' seconds')::interval, now()
FROM generate_series(1, 50000) n;

ANALYZE "MarketplaceListing";

-- Representative open-market page with corridor and single-currency filters.
EXPLAIN (ANALYZE, BUFFERS)
SELECT l.id, l.title, l.terms, o.name
FROM "MarketplaceListing" l
JOIN "Organization" o ON o.id = l."organizationId"
WHERE l.status = 'PUBLISHED' AND l."recipientId" IS NULL AND o."marketplacePilot"
  AND l.deadline > now()
  AND l."originCountry" = 'TR' AND l."destinationCountry" = 'FR'
  AND l.currency = 'EUR' AND l.price >= 1000
ORDER BY l.price ASC NULLS LAST, l."createdAt" DESC, l.id ASC
LIMIT 20;

EXPLAIN (ANALYZE, BUFFERS)
SELECT count(*)
FROM "MarketplaceListing" l
JOIN "Organization" o ON o.id = l."organizationId"
WHERE l.status = 'PUBLISHED' AND l."recipientId" IS NULL AND o."marketplacePilot"
  AND l.deadline > now()
  AND l."originCountry" = 'TR' AND l."destinationCountry" = 'FR'
  AND l.currency = 'EUR' AND l.price >= 1000;

ROLLBACK;
