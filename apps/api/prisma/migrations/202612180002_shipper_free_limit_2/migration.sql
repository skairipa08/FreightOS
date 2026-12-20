-- PR-03 Finalize: Set shipper Free monthly listing limit to 2.
-- Retains 120-day pilot, 365-day Solo benefit, 20% annual discount and zero marketplace commission.
-- Additive only: inserts a new BillingCatalog version without mutating prior rows or granted rights.

INSERT INTO "BillingCatalog" ("policy")
SELECT jsonb_set(
  "policy",
  '{plans}',
  (
    SELECT jsonb_agg(
      CASE
        WHEN elem->>'lane' = 'shipper' AND elem->>'name' = 'Free' AND (elem->>'monthly')::int = 0
          THEN jsonb_set(elem, '{max}', '2'::jsonb)
        ELSE elem
      END
      ORDER BY ord
    )
    FROM jsonb_array_elements("policy"->'plans') WITH ORDINALITY AS t(elem, ord)
  )
)
FROM "BillingCatalog"
ORDER BY "version" DESC
LIMIT 1;
