-- Wave 3 (R4): Add canonical taxBasis column to FuelPriceRecord
ALTER TABLE "FuelPriceRecord" ADD COLUMN "taxBasis" VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN';

-- Backfill official EPDK retail pump series as VAT-inclusive
UPDATE "FuelPriceRecord"
SET "taxBasis" = 'INCLUSIVE'
WHERE "provider" IN ('EPDK_FUEL_PETROL', 'EPDK_FUEL_LPG');
