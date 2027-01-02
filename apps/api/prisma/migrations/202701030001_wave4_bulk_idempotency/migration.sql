-- Wave 4 (R5): Add persistent idempotency table for bulk operations
CREATE TABLE "BulkOperationIdempotency" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scope" VARCHAR(80) NOT NULL,
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "payloadHash" VARCHAR(64) NOT NULL,
    "responseJson" JSONB NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BulkOperationIdempotency_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BulkOperationIdempotency_organizationId_scope_idempotencyKe_key"
    ON "BulkOperationIdempotency"("organizationId", "scope", "idempotencyKey");

CREATE INDEX "BulkOperationIdempotency_organizationId_scope_createdAt_idx"
    ON "BulkOperationIdempotency"("organizationId", "scope", "createdAt" DESC);
