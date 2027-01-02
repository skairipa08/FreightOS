-- Wave 5 (R6): Enterprise-scale composite performance indexes (additive, zero data mutation)

-- Trip sorting and overview/finance_overview indexes
CREATE INDEX IF NOT EXISTS "Trip_organizationId_status_deliveredAt_id_idx"
  ON "Trip"("organizationId", "status", "deliveredAt", "id");
CREATE INDEX IF NOT EXISTS "Trip_organizationId_status_updatedAt_id_idx"
  ON "Trip"("organizationId", "status", "updatedAt", "id");
CREATE INDEX IF NOT EXISTS "Trip_organizationId_createdAt_id_idx"
  ON "Trip"("organizationId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Trip_organizationId_plannedDelivery_id_idx"
  ON "Trip"("organizationId", "plannedDelivery", "id");

-- FinanceEntry ledger & maintenance summary indexes
CREATE INDEX IF NOT EXISTS "FinanceEntry_organizationId_transactionOn_id_idx"
  ON "FinanceEntry"("organizationId", "transactionOn", "id");
CREATE INDEX IF NOT EXISTS "FinanceEntry_organizationId_category_reversedAt_transactio_idx"
  ON "FinanceEntry"("organizationId", "category", "reversedAt", "transactionOn");

-- Vehicle & Driver sorting indexes
CREATE INDEX IF NOT EXISTS "Vehicle_organizationId_archivedAt_plate_id_idx"
  ON "Vehicle"("organizationId", "archivedAt", "plate", "id");
CREATE INDEX IF NOT EXISTS "Vehicle_organizationId_archivedAt_createdAt_id_idx"
  ON "Vehicle"("organizationId", "archivedAt", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Driver_organizationId_archivedAt_lastName_firstName_id_idx"
  ON "Driver"("organizationId", "archivedAt", "lastName", "firstName", "id");
CREATE INDEX IF NOT EXISTS "Driver_organizationId_archivedAt_createdAt_id_idx"
  ON "Driver"("organizationId", "archivedAt", "createdAt", "id");

-- DocumentVersion, TransportBooking & RouteSnapshot hot-path indexes
CREATE INDEX IF NOT EXISTS "DocumentVersion_organizationId_documentId_quarantined_idx"
  ON "DocumentVersion"("organizationId", "documentId", "quarantined");
CREATE INDEX IF NOT EXISTS "TransportBooking_carrierId_status_idx"
  ON "TransportBooking"("carrierId", "status");
CREATE INDEX IF NOT EXISTS "RouteSnapshot_organizationId_routeStatus_createdAt_idx"
  ON "RouteSnapshot"("organizationId", "routeStatus", "createdAt");
