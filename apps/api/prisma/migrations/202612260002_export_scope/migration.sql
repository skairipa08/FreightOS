BEGIN;
-- Historical jobs have no verifiable document opt-in or clean scan timestamp.
ALTER TABLE "DataExportJob" ADD COLUMN "includeDocuments" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DataImportJob" ADD COLUMN "cleanScanAt" TIMESTAMPTZ(3);
-- Older manual overrides need a clean rescan. Preserve their audit history.
UPDATE "DocumentVersion" SET "quarantined" = true
WHERE "scanStatus" <> 'CLEAN' AND NOT "quarantined";
COMMIT;
