-- Replace unconditional unique index on ValueLedgerEvent(organizationId, dedupeKey)
-- with an active-only partial unique index so reversed historical audit records remain
-- immutable while allowing corrected replacement events for the same canonical source.
DROP INDEX IF EXISTS "ValueLedgerEvent_organizationId_dedupeKey_key";

CREATE INDEX IF NOT EXISTS "ValueLedgerEvent_organizationId_dedupeKey_idx"
  ON "ValueLedgerEvent" ("organizationId", "dedupeKey");

CREATE UNIQUE INDEX IF NOT EXISTS "ValueLedgerEvent_active_org_dedupe_uidx"
  ON "ValueLedgerEvent" ("organizationId", "dedupeKey")
  WHERE "reversedAt" IS NULL;
