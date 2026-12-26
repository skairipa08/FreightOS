-- ADMIN-05 Forward Audit Closure Migration:
-- - A05-04: Enforce period lock on BOTH OLD.entry_id and NEW.entry_id on corp_journal_lines_v1 UPDATE
-- - A05-05: Propagate authoritative is_demo provenance on bid/booking/trip/meter triggers (no blind false!)
-- Preserves all applied migration checksums untouched.

CREATE OR REPLACE FUNCTION corp_check_line_period_lock_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') AND EXISTS (
    SELECT 1 FROM corp_journal_entries_v1 e
    JOIN corp_period_locks_v1 pl
      ON pl.period_month = date_trunc('month', e.entry_date)::date
     AND pl.currency = e.currency
    WHERE e.id = OLD.entry_id
  ) THEN
    RAISE EXCEPTION 'CORP_PERIOD_LOCKED: OLD line entry % is in a locked period', OLD.entry_id;
  END IF;

  IF TG_OP IN ('INSERT','UPDATE') AND EXISTS (
    SELECT 1 FROM corp_journal_entries_v1 e
    JOIN corp_period_locks_v1 pl
      ON pl.period_month = date_trunc('month', e.entry_date)::date
     AND pl.currency = e.currency
    WHERE e.id = NEW.entry_id
  ) THEN
    RAISE EXCEPTION 'CORP_PERIOD_LOCKED: NEW line entry % is in a locked period', NEW.entry_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END $$;

CREATE OR REPLACE FUNCTION ade_capture_bid_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := false;
BEGIN
  SELECT coalesce((terms->>'isDemo')::boolean, false) INTO v_demo
  FROM "MarketplaceListing" WHERE id = NEW."listingId";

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
    coalesce(v_demo, false),
    false, false,
    jsonb_build_object('listingId', NEW."listingId", 'version', NEW.version)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_booking_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := false;
BEGIN
  SELECT coalesce((terms->>'isDemo')::boolean, false) INTO v_demo
  FROM "MarketplaceListing" WHERE id = NEW."listingId";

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
    coalesce(v_demo, false),
    false, false,
    jsonb_build_object('listingId', NEW."listingId", 'status', NEW.status::text)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_trip_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := coalesce((NEW.snapshot->>'isDemo')::boolean, false);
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
    v_demo,
    false, false,
    jsonb_build_object('status', NEW.status::text, 'version', NEW.version)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_meter_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := coalesce((NEW.metadata->>'isDemo')::boolean, false);
  v_test boolean := (lower(coalesce(NEW.source, '')) LIKE '%test%' OR lower(coalesce(NEW.source, '')) LIKE '%fixture%');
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
    v_demo, v_test, false,
    NEW.currency,
    CASE WHEN NEW."costMinor" IS NOT NULL THEN (NEW."costMinor"::numeric / 100.0) ELSE NULL END,
    jsonb_build_object('basis', NEW.basis, 'shared', NEW."isSharedOverhead")
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;
