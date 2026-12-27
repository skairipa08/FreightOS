CREATE TABLE "TripLocationCursor" (
  "tripId" UUID PRIMARY KEY REFERENCES "Trip"("id") ON DELETE CASCADE,
  "sessionDigest" CHAR(64) NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL,
  "retired" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "stopped" BOOLEAN NOT NULL
);
