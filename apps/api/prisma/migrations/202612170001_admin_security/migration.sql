CREATE TABLE "SecurityFactor" (
 "userId" UUID PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE, secret TEXT NOT NULL,
 enabled BOOLEAN NOT NULL DEFAULT false, recovery TEXT[] NOT NULL,
 "lastStep" INTEGER NOT NULL DEFAULT -1, failures INTEGER NOT NULL DEFAULT 0,
 "lockedUntil" TIMESTAMPTZ(3), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE TABLE "SecurityElevation" (
 "sessionId" UUID PRIMARY KEY REFERENCES "Session"(id) ON DELETE CASCADE,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE TABLE "SecurityEvent" (
 id UUID PRIMARY KEY, "actorId" UUID NOT NULL, "userId" UUID NOT NULL,
 "organizationId" UUID, kind TEXT NOT NULL, reference TEXT,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SecurityEvent_userId_createdAt_idx" ON "SecurityEvent" ("userId","createdAt");
CREATE TABLE "SecurityApproval" (
 id UUID PRIMARY KEY, "organizationId" UUID NOT NULL REFERENCES "Organization"(id),
 "requestedBy" UUID NOT NULL REFERENCES "User"(id), "approvedBy" UUID REFERENCES "User"(id),
 kind TEXT NOT NULL, payload JSONB NOT NULL, digest TEXT NOT NULL,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL, state TEXT NOT NULL DEFAULT 'PENDING',
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
 CHECK ("requestedBy" <> "approvedBy"),
 CHECK (state IN ('PENDING','APPROVED','REJECTED','CONSUMED'))
);
CREATE INDEX "SecurityApproval_organizationId_state_expiresAt_idx" ON "SecurityApproval" ("organizationId",state,"expiresAt");
