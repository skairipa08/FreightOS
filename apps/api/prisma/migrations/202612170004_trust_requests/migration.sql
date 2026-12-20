ALTER TYPE "AuditAction" ADD VALUE 'TRUST_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'TRUST_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'TRUST_EXPORTED';

CREATE TABLE "TrustRequest" (
  id UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"(id) ON DELETE RESTRICT,
  "userId" UUID NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('ACCESS','EXPORT','CLOSURE','VULNERABILITY')),
  summary VARCHAR(800) NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','REVIEW','HOLD','REJECTED','COMPLETED')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  "reviewerId" UUID REFERENCES "User"(id) ON DELETE RESTRICT,
  response VARCHAR(500),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CHECK ("reviewerId" IS NULL OR "reviewerId" <> "userId")
);
CREATE INDEX "TrustRequest_organizationId_userId_createdAt_idx" ON "TrustRequest" ("organizationId","userId","createdAt");
CREATE INDEX "TrustRequest_organizationId_status_createdAt_idx" ON "TrustRequest" ("organizationId",status,"createdAt");
CREATE UNIQUE INDEX "TrustRequest_active_closure" ON "TrustRequest" ("organizationId","userId")
  WHERE kind = 'CLOSURE' AND status IN ('OPEN','REVIEW','HOLD');
