ALTER TABLE "DriverMarketplaceProfileRecord"
  ADD COLUMN "availableUntilDate" VARCHAR(10),
  ADD CONSTRAINT "driver_availability_order" CHECK (
    "availableUntilDate" IS NULL OR "availableUntilDate" >= "availableFromDate"
  );
