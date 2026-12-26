-- ADMIN-05-FIX2 Forward Migration:
-- F09: Indexed, bounded, lock-safe retention purge helper (FOR UPDATE SKIP LOCKED).
-- Preserves all applied migration checksums untouched.

CREATE INDEX IF NOT EXISTS fie_evt_retention_expired_idx
  ON fie_lifecycle_events_v2 (retention_expires_at, event_key)
  WHERE retention_expires_at IS NOT NULL;

CREATE OR REPLACE FUNCTION fie_purge_expired_retention_v2(p_batch_size int DEFAULT 200)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  v_limit int := LEAST(GREATEST(coalesce(p_batch_size, 200), 1), 500);
  v_keys text[];
  v_rec record;
  v_deleted int := 0;
BEGIN
  -- Lock a bounded batch of expired rows without blocking concurrent writers
  SELECT array_agg(s.event_key)
    INTO v_keys
  FROM (
    SELECT event_key
    FROM fie_lifecycle_events_v2
    WHERE retention_expires_at IS NOT NULL
      AND retention_expires_at < now()
    ORDER BY retention_expires_at ASC, event_key ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  ) s;

  IF v_keys IS NULL OR array_length(v_keys, 1) IS NULL THEN
    RETURN 0;
  END IF;

  -- Enqueue every affected tenant/day bucket BEFORE deletion
  FOR v_rec IN
    SELECT DISTINCT tenant, (event_at AT TIME ZONE 'UTC')::date AS d
    FROM fie_lifecycle_events_v2
    WHERE event_key = ANY(v_keys)
  LOOP
    PERFORM fie_enqueue_bucket_v3(v_rec.tenant, v_rec.d, 'RETENTION_PURGE');
  END LOOP;

  WITH del AS (
    DELETE FROM fie_lifecycle_events_v2
    WHERE event_key = ANY(v_keys)
    RETURNING 1
  )
  SELECT count(*)::int INTO v_deleted FROM del;

  RETURN v_deleted;
END $$;

-- Keep v1 entrypoint delegating to bounded v2 (backwards compatible)
CREATE OR REPLACE FUNCTION fie_purge_expired_retention_v1()
RETURNS int LANGUAGE sql AS $$
  SELECT fie_purge_expired_retention_v2(200);
$$;
