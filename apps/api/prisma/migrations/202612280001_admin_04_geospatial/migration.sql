-- ADMIN-04 Forward Migration: closes A04-02 (reliable event flags, unique transition IDs,
-- bid/booking/trip/service-cost capture), A04-03 (fair queue ordering index), A04-04 (period lock
-- on journal lines), and A04-05 (tenant-isolated recommendations).
-- Preserves all applied migration checksums untouched.

-- ============================================================================
-- 1. A04-02: Reliable event flags + unique transition keys + remaining sources
-- ============================================================================
CREATE OR REPLACE FUNCTION ade_capture_vehicle_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_ts bigint := (extract(epoch FROM COALESCE(NEW."updatedAt", now())) * 1000)::bigint;
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'VEHICLE:' || NEW.id::text || ':' || NEW.status::text || ':' || TG_OP || ':' || v_ts::text,
    'VEHICLE',
    CASE WHEN TG_OP = 'INSERT' THEN 'VEHICLE_REGISTERED'
         WHEN NEW."archivedAt" IS NOT NULL AND OLD."archivedAt" IS NULL THEN 'VEHICLE_ARCHIVED'
         ELSE 'VEHICLE_STATUS_CHANGED' END,
    NEW."organizationId",
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    false,
    false,
    false,
    jsonb_build_object('type', NEW.type::text, 'status', NEW.status::text)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_user_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_is_test boolean := (lower(coalesce(NEW.email, '')) LIKE '%.test' OR lower(coalesce(NEW.email, '')) LIKE '%@example.com');
  v_ts bigint := (extract(epoch FROM COALESCE(NEW."updatedAt", now())) * 1000)::bigint;
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'USER:' || NEW.id::text || ':' || CASE WHEN TG_OP = 'INSERT' THEN 'CREATED' ELSE 'UPDATED:' || v_ts::text END,
    'USER',
    CASE WHEN TG_OP = 'INSERT' THEN 'USER_CREATED'
         WHEN NEW."disabledAt" IS NOT NULL AND OLD."disabledAt" IS NULL THEN 'USER_DISABLED'
         WHEN NEW."emailVerifiedAt" IS NOT NULL AND OLD."emailVerifiedAt" IS NULL THEN 'USER_VERIFIED'
         ELSE 'USER_UPDATED' END,
    NULL,
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    false,
    v_is_test,
    false,
    jsonb_build_object('verified', NEW."emailVerifiedAt" IS NOT NULL, 'disabled', NEW."disabledAt" IS NOT NULL)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_bid_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'BID:' || NEW.id::text || ':v' || NEW.version::text || ':' || NEW.status::text,
    'FREIGHT',
    'BID_' || NEW.status::text,
    NEW."carrierId",
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    false, false, false,
    jsonb_build_object('listingId', NEW."listingId", 'version', NEW.version)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_bid_trg_v1 ON "FreightBid";
CREATE TRIGGER ade_bid_trg_v1
  AFTER INSERT OR UPDATE OF status, version ON "FreightBid"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_bid_v1();

CREATE OR REPLACE FUNCTION ade_capture_booking_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'BOOKING:' || NEW.id::text || ':' || NEW.status::text,
    'FREIGHT',
    'BOOKING_' || NEW.status::text,
    NEW."carrierId",
    NEW.id::text,
    COALESCE(NEW."confirmedAt", NEW."selectedAt", now()),
    'LIVE_TRANSACTIONAL',
    false, false, false,
    jsonb_build_object('listingId', NEW."listingId", 'status', NEW.status::text)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_booking_trg_v1 ON "TransportBooking";
CREATE TRIGGER ade_booking_trg_v1
  AFTER INSERT OR UPDATE OF status ON "TransportBooking"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_booking_v1();

CREATE OR REPLACE FUNCTION ade_capture_trip_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'TRIP:' || NEW.id::text || ':v' || NEW.version::text || ':' || NEW.status::text,
    'FREIGHT',
    'SHIPMENT_' || NEW.status::text,
    NEW."organizationId",
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    false, false, false,
    jsonb_build_object('status', NEW.status::text, 'version', NEW.version)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_trip_trg_v1 ON "Trip";
CREATE TRIGGER ade_trip_trg_v1
  AFTER INSERT OR UPDATE OF status, version ON "Trip"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_trip_v1();

CREATE OR REPLACE FUNCTION ade_capture_meter_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, currency, amount_numeric, payload
  ) VALUES (
    'METER:' || NEW."idempotencyKey",
    'SERVICE_COST',
    'COST_' || NEW.category,
    NEW."organizationId",
    NEW.id::text,
    NEW."sourceDate",
    'LIVE_TRANSACTIONAL',
    false, false, false,
    NEW.currency,
    CASE WHEN NEW."costMinor" IS NOT NULL THEN (NEW."costMinor"::numeric / 100.0) ELSE NULL END,
    jsonb_build_object('basis', NEW.basis, 'shared', NEW."isSharedOverhead")
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_meter_trg_v1 ON "ServiceMeterEvent";
CREATE TRIGGER ade_meter_trg_v1
  AFTER INSERT ON "ServiceMeterEvent"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_meter_v1();

-- ============================================================================
-- 2. A04-03: Fair FIFO pending classification index (eliminates starvation)
-- ============================================================================
CREATE INDEX IF NOT EXISTS fie_evt_pending_fifo_idx
  ON fie_lifecycle_events_v2(observed_at ASC, event_key) WHERE classification_pending = true;

-- ============================================================================
-- 3. A04-04: Block journal LINE mutations inside locked accounting periods
-- ============================================================================
CREATE OR REPLACE FUNCTION corp_check_line_period_lock_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_entry_id uuid := COALESCE(NEW.entry_id, OLD.entry_id);
BEGIN
  IF EXISTS (
    SELECT 1 FROM corp_journal_entries_v1 e
    JOIN corp_period_locks_v1 pl
      ON pl.period_month = date_trunc('month', e.entry_date)::date
     AND pl.currency = e.currency
    WHERE e.id = v_entry_id
  ) THEN
    RAISE EXCEPTION 'CORP_PERIOD_LOCKED: line mutation forbidden on locked entry %', v_entry_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS corp_jl_lock_trg_v1 ON corp_journal_lines_v1;
CREATE TRIGGER corp_jl_lock_trg_v1
  BEFORE INSERT OR UPDATE OR DELETE ON corp_journal_lines_v1
  FOR EACH ROW EXECUTE FUNCTION corp_check_line_period_lock_v1();

-- ============================================================================
-- 4. A04-05: Tenant-isolated recommendations (prevent cross-tenant overwrite)
-- ============================================================================
ALTER TABLE admin_recommendations_v1
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES "Organization"(id) ON DELETE CASCADE;

ALTER TABLE admin_recommendations_v1
  DROP CONSTRAINT IF EXISTS admin_recommendations_v1_rule_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS admin_rec_org_rule_idx
  ON admin_recommendations_v1(coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), rule_key);
