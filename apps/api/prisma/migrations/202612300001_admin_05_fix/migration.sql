-- ADMIN-05-FIX Forward Migration:
-- F03: Authoritative runtime environment/account provenance across bid/booking/trip/meter triggers
--      (reads current_setting('freightos.app_env', true) + parent is_demo/is_test/is_admin flags)
--      plus explicit retention purge function fie_purge_expired_retention_v1().
-- Preserves all applied migration checksums untouched.

CREATE OR REPLACE FUNCTION ade_env_is_test_v1() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT lower(coalesce(current_setting('freightos.app_env', true), '')) IN ('test','ci','synthetic');
$$;

CREATE OR REPLACE FUNCTION ade_capture_bid_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := false;
  v_test boolean := ade_env_is_test_v1();
BEGIN
  SELECT coalesce((terms->>'isDemo')::boolean, false),
         (v_test OR coalesce((terms->>'isTest')::boolean, false))
    INTO v_demo, v_test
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
    coalesce(v_test, ade_env_is_test_v1()),
    false,
    jsonb_build_object('listingId', NEW."listingId", 'version', NEW.version)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_booking_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := false;
  v_test boolean := ade_env_is_test_v1();
BEGIN
  SELECT coalesce((terms->>'isDemo')::boolean, false),
         (v_test OR coalesce((terms->>'isTest')::boolean, false))
    INTO v_demo, v_test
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
    coalesce(v_test, ade_env_is_test_v1()),
    false,
    jsonb_build_object('listingId', NEW."listingId", 'status', NEW.status::text)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_trip_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := coalesce((NEW.snapshot->>'isDemo')::boolean, false);
  v_test boolean := (ade_env_is_test_v1() OR coalesce((NEW.snapshot->>'isTest')::boolean, false));
  v_admin boolean := coalesce((NEW.snapshot->>'isAdmin')::boolean, false);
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
    v_demo, v_test, v_admin,
    jsonb_build_object('status', NEW.status::text, 'version', NEW.version)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ade_capture_meter_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_demo boolean := coalesce((NEW.metadata->>'isDemo')::boolean, false);
  v_test boolean := (
    ade_env_is_test_v1()
    OR coalesce((NEW.metadata->>'isTest')::boolean, false)
    OR lower(coalesce(NEW.source, '')) LIKE '%test%'
    OR lower(coalesce(NEW.source, '')) LIKE '%fixture%'
  );
  v_admin boolean := coalesce((NEW.metadata->>'isAdmin')::boolean, false);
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
    v_demo, v_test, v_admin,
    NEW.currency,
    CASE WHEN NEW."costMinor" IS NOT NULL THEN (NEW."costMinor"::numeric / 100.0) ELSE NULL END,
    jsonb_build_object('basis', NEW.basis, 'shared', NEW."isSharedOverhead")
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

-- Explicit retention purge helper (deletes expired events and enqueues affected buckets)
CREATE OR REPLACE FUNCTION fie_purge_expired_retention_v1() RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  v_rec record;
  v_deleted int := 0;
BEGIN
  FOR v_rec IN
    SELECT DISTINCT tenant, (event_at AT TIME ZONE 'UTC')::date AS d
    FROM fie_lifecycle_events_v2
    WHERE retention_expires_at IS NOT NULL AND retention_expires_at < now()
  LOOP
    PERFORM fie_enqueue_bucket_v3(v_rec.tenant, v_rec.d, 'RETENTION_PURGE');
  END LOOP;

  WITH del AS (
    DELETE FROM fie_lifecycle_events_v2
    WHERE retention_expires_at IS NOT NULL AND retention_expires_at < now()
    RETURNING 1
  )
  SELECT count(*)::int INTO v_deleted FROM del;
  RETURN v_deleted;
END $$;
