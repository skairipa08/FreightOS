CREATE TABLE "VerificationReview" (
    "id" UUID PRIMARY KEY,
    "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT,
    "subjectId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
    "reviewerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "level" SMALLINT NOT NULL CHECK ("level" BETWEEN 0 AND 5),
    "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('APPROVED','REJECTED','SUSPICIOUS')),
    "scope" VARCHAR(180) NOT NULL,
    "evidenceRef" VARCHAR(100) NOT NULL,
    "reviewedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),
    CHECK ("subjectId" <> "reviewerId"),
    CHECK (("status" = 'APPROVED' AND "expiresAt" IS NOT NULL AND "expiresAt" > "reviewedAt")
        OR ("status" <> 'APPROVED' AND "expiresAt" IS NULL))
);
CREATE UNIQUE INDEX "VerificationReview_organizationId_subjectId_revision_key"
  ON "VerificationReview" ("organizationId", "subjectId", "revision");
CREATE INDEX "VerificationReview_organizationId_reviewedAt_idx"
  ON "VerificationReview" ("organizationId", "reviewedAt");
