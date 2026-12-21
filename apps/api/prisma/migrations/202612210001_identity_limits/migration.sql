CREATE TABLE "IdentityLimit" (
  "key" CHAR(64) PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "attempts" INTEGER NOT NULL
);
CREATE INDEX "IdentityLimit_expiresAt_idx" ON "IdentityLimit" ("expiresAt");

-- Older password-only sessions cannot establish proof of an enrolled factor.
UPDATE "Session" SET "revokedAt" = NOW()
WHERE "revokedAt" IS NULL AND "userId" IN (SELECT "userId" FROM "SecurityFactor" WHERE enabled);
