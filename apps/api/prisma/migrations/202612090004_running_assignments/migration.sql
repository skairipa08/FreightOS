CREATE UNIQUE INDEX "Trip_running_motor_key" ON "Trip" ("organizationId", "vehicleId")
  WHERE "status" IN ('LOADING', 'IN_TRANSIT', 'DELIVERED');
CREATE UNIQUE INDEX "Trip_running_trailer_key" ON "Trip" ("organizationId", "trailerId")
  WHERE "status" IN ('LOADING', 'IN_TRANSIT', 'DELIVERED') AND "trailerId" IS NOT NULL;
CREATE UNIQUE INDEX "Trip_running_driver_key" ON "Trip" ("organizationId", "driverId")
  WHERE "status" IN ('LOADING', 'IN_TRANSIT', 'DELIVERED');
