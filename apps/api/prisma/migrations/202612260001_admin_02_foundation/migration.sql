-- ADMIN-02 Forward Migration: closes A02-01..A02-05 blockers and adds shared
-- domain events, corporate finance ledger, privacy audit, daily rollup v3,
-- durable outbox worker queues, and pilot outcome events.
-- Preserves applied migrations 202612240001_admin_fie and 202612250001_admin_fie_fix untouched.

-- ============================================================================
-- 1. A02-01 / A02-02: Extend fie_lifecycle_events_v2 & snapshots (non-destructive)
-- ============================================================================
ALTER TABLE fie_lifecycle_events_v2
  DROP CONSTRAINT IF EXISTS fie_lifecycle_events_v2_event_type_check;

ALTER TABLE fie_lifecycle_events_v2
  ADD CONSTRAINT fie_lifecycle_events_v2_event_type_check CHECK (
    event_type IN (
      'ADVERTISED','REVISED','REVERSAL','CORRECTION',
      'MATCHED','PICKED_UP','PARTIAL_DELIVERY','DELIVERED','CANCELLED'
    )
  );

ALTER TABLE fie_lifecycle_events_v2
  ADD COLUMN IF NOT EXISTS provenance varchar(32) NOT NULL DEFAULT 'BACKFILL_RECONSTRUCTED',
  ADD COLUMN IF NOT EXISTS event_source_table varchar(40) NOT NULL DEFAULT 'MarketplaceListing',
  ADD COLUMN IF NOT EXISTS quantity_basis varchar(24) NOT NULL DEFAULT 'DECLARED_LISTING',
  ADD COLUMN IF NOT EXISTS declared_weight_kg bigint,
  ADD COLUMN IF NOT EXISTS measured_weight_kg bigint,
  ADD COLUMN IF NOT EXISTS cargo_leg_type varchar(24) NOT NULL DEFAULT 'SINGLE',
  ADD COLUMN IF NOT EXISTS mixed_cargo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cargo_components jsonb,
  ADD COLUMN IF NOT EXISTS handling_codes text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS origin_geo_id varchar(24),
  ADD COLUMN IF NOT EXISTS destination_geo_id varchar(24),
  ADD COLUMN IF NOT EXISTS canonical_listing_id uuid,
  ADD COLUMN IF NOT EXISTS title_hash char(16),
  ADD COLUMN IF NOT EXISTS reverses_event_key text,
  ADD COLUMN IF NOT EXISTS is_current boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS retention_expires_at timestamptz;

UPDATE fie_lifecycle_events_v2
SET declared_weight_kg = weight_kg
WHERE declared_weight_kg IS NULL AND weight_kg IS NOT NULL
  AND event_type IN ('ADVERTISED','REVISED','MATCHED','CANCELLED');

UPDATE fie_lifecycle_events_v2
SET retention_expires_at = event_at + interval '36 months'
WHERE retention_expires_at IS NULL;

-- Strip raw title_norm from already-classified rows for PII minimization (A02-03)
UPDATE fie_lifecycle_events_v2
SET title_hash = coalesce(title_hash, substr(encode(sha256(convert_to(title_norm, 'UTF8')), 'hex'), 1, 16)),
    title_norm = CASE WHEN classification_pending = false THEN '' ELSE title_norm END;

ALTER TABLE fie_observation_snapshots_v2
  ADD COLUMN IF NOT EXISTS title_hash char(16),
  ADD COLUMN IF NOT EXISTS provenance varchar(32) NOT NULL DEFAULT 'BACKFILL_RECONSTRUCTED',
  ADD COLUMN IF NOT EXISTS origin_geo_id varchar(24),
  ADD COLUMN IF NOT EXISTS destination_geo_id varchar(24);

UPDATE fie_observation_snapshots_v2
SET title_hash = coalesce(title_hash, substr(encode(sha256(convert_to(title_norm, 'UTF8')), 'hex'), 1, 16)),
    title_norm = '';

CREATE INDEX IF NOT EXISTS fie_evt_canonical_idx
  ON fie_lifecycle_events_v2(tenant, canonical_listing_id) WHERE canonical_listing_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS fie_evt_day_type_idx
  ON fie_lifecycle_events_v2(tenant, ((event_at AT TIME ZONE 'UTC')::date), event_type);
CREATE INDEX IF NOT EXISTS fie_evt_retention_idx
  ON fie_lifecycle_events_v2(retention_expires_at) WHERE retention_expires_at IS NOT NULL;

-- ============================================================================
-- 2. Stable Turkish/ISO geographic ID helper (A02-05)
-- ============================================================================
CREATE OR REPLACE FUNCTION fie_geo_id_v3(p_country text, p_city text) RETURNS varchar(24) LANGUAGE sql IMMUTABLE AS $$
  SELECT upper(coalesce(nullif(trim(p_country), ''), 'XX')) || '-' ||
    CASE fie_norm_tr_v2(p_city)
      WHEN 'adana' THEN '01' WHEN 'adıyaman' THEN '02' WHEN 'afyonkarahisar' THEN '03'
      WHEN 'ağrı' THEN '04' WHEN 'amasya' THEN '05' WHEN 'ankara' THEN '06'
      WHEN 'antalya' THEN '07' WHEN 'artvin' THEN '08' WHEN 'aydın' THEN '09'
      WHEN 'balıkesir' THEN '10' WHEN 'bilecik' THEN '11' WHEN 'bingöl' THEN '12'
      WHEN 'bitlis' THEN '13' WHEN 'bolu' THEN '14' WHEN 'burdur' THEN '15'
      WHEN 'bursa' THEN '16' WHEN 'çanakkale' THEN '17' WHEN 'çankırı' THEN '18'
      WHEN 'çorum' THEN '19' WHEN 'denizli' THEN '20' WHEN 'diyarbakır' THEN '21'
      WHEN 'edirne' THEN '22' WHEN 'elazığ' THEN '23' WHEN 'erzincan' THEN '24'
      WHEN 'erzurum' THEN '25' WHEN 'eskişehir' THEN '26' WHEN 'gaziantep' THEN '27'
      WHEN 'giresun' THEN '28' WHEN 'gümüşhane' THEN '29' WHEN 'hakkari' THEN '30'
      WHEN 'hatay' THEN '31' WHEN 'ısparta' THEN '32' WHEN 'mersin' THEN '33'
      WHEN 'istanbul' THEN '34' WHEN 'izmir' THEN '35' WHEN 'kars' THEN '36'
      WHEN 'kastamonu' THEN '37' WHEN 'kayseri' THEN '38' WHEN 'kırklareli' THEN '39'
      WHEN 'kırşehir' THEN '40' WHEN 'kocaeli' THEN '41' WHEN 'konya' THEN '42'
      WHEN 'kütahya' THEN '43' WHEN 'malatya' THEN '44' WHEN 'manisa' THEN '45'
      WHEN 'kahramanmaraş' THEN '46' WHEN 'mardin' THEN '47' WHEN 'muğla' THEN '48'
      WHEN 'muş' THEN '49' WHEN 'nevşehir' THEN '50' WHEN 'niğde' THEN '51'
      WHEN 'ordu' THEN '52' WHEN 'rize' THEN '53' WHEN 'sakarya' THEN '54'
      WHEN 'samsun' THEN '55' WHEN 'siirt' THEN '56' WHEN 'sinop' THEN '57'
      WHEN 'sivas' THEN '58' WHEN 'tekirdağ' THEN '59' WHEN 'tokat' THEN '60'
      WHEN 'trabzon' THEN '61' WHEN 'tunceli' THEN '62' WHEN 'şanlıurfa' THEN '63'
      WHEN 'uşak' THEN '64' WHEN 'van' THEN '65' WHEN 'yozgat' THEN '66'
      WHEN 'zonguldak' THEN '67' WHEN 'aksaray' THEN '68' WHEN 'bayburt' THEN '69'
      WHEN 'karaman' THEN '70' WHEN 'kırıkkale' THEN '71' WHEN 'batman' THEN '72'
      WHEN 'şırnak' THEN '73' WHEN 'bartın' THEN '74' WHEN 'ardahan' THEN '75'
      WHEN 'ığdır' THEN '76' WHEN 'yalova' THEN '77' WHEN 'karabük' THEN '78'
      WHEN 'kilis' THEN '79' WHEN 'osmaniye' THEN '80' WHEN 'düzce' THEN '81'
      ELSE substr(upper(regexp_replace(fie_norm_tr_v2(p_city), '[^a-z0-9]+', '', 'g')), 1, 12)
    END;
$$;

-- ============================================================================
-- 3. A02-04: True daily grain rollup v3 + durable outbox queue + pipeline status
-- ============================================================================
CREATE TABLE IF NOT EXISTS fie_bucket_rollup_v3 (
  tenant uuid NOT NULL REFERENCES "Organization"(id) ON DELETE CASCADE,
  event_day date NOT NULL,
  event_type text NOT NULL,
  oc char(2) NOT NULL,
  dc char(2) NOT NULL,
  origin_geo_id varchar(24) NOT NULL,
  destination_geo_id varchar(24) NOT NULL,
  origin varchar(120) NOT NULL,
  destination varchar(120) NOT NULL,
  origin_district varchar(120) NOT NULL DEFAULT '',
  destination_district varchar(120) NOT NULL DEFAULT '',
  origin_osb varchar(120) NOT NULL DEFAULT '',
  destination_osb varchar(120) NOT NULL DEFAULT '',
  product_code varchar(48) NOT NULL,
  category_code varchar(32) NOT NULL,
  product_label varchar(160) NOT NULL,
  vehicle varchar(32) NOT NULL DEFAULT '',
  mode varchar(3) NOT NULL,
  currency char(3) NOT NULL,
  distinct_listings int NOT NULL,
  declared_weight_count int NOT NULL DEFAULT 0,
  declared_weight_kg double precision,
  measured_weight_count int NOT NULL DEFAULT 0,
  measured_weight_kg double precision,
  offer_count int NOT NULL DEFAULT 0,
  price_count int NOT NULL DEFAULT 0,
  price_sum numeric(20,2),
  match_minutes_count int NOT NULL DEFAULT 0,
  match_minutes_sum bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (
    tenant, event_day, event_type, origin_geo_id, destination_geo_id,
    origin_district, destination_district, origin_osb, destination_osb,
    product_code, vehicle, mode, currency
  )
);
CREATE INDEX IF NOT EXISTS fie_r3_tenant_day_type_idx
  ON fie_bucket_rollup_v3(tenant, event_day DESC, event_type);
CREATE INDEX IF NOT EXISTS fie_r3_global_day_type_idx
  ON fie_bucket_rollup_v3(event_day DESC, event_type, origin_geo_id, destination_geo_id, product_code);
CREATE INDEX IF NOT EXISTS fie_r3_tenant_product_idx
  ON fie_bucket_rollup_v3(tenant, category_code, product_code, event_day DESC);

CREATE TABLE IF NOT EXISTS fie_rollup_outbox_v2 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant uuid NOT NULL REFERENCES "Organization"(id) ON DELETE CASCADE,
  event_day date NOT NULL,
  reason varchar(64) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','DONE','FAILED')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS fie_outbox_pending_unique_idx
  ON fie_rollup_outbox_v2(tenant, event_day) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS fie_outbox_poll_idx
  ON fie_rollup_outbox_v2(status, next_attempt_at) WHERE status IN ('PENDING','FAILED');

CREATE TABLE IF NOT EXISTS fie_pipeline_status_v2 (
  worker_name varchar(64) PRIMARY KEY,
  last_run_at timestamptz,
  last_success_at timestamptz,
  last_processed_count int NOT NULL DEFAULT 0,
  last_error varchar(500),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Single-bucket atomic refresh (O(bucket), NEVER deletes/rebuilds whole tenant!)
CREATE OR REPLACE FUNCTION fie_refresh_bucket_v3(p_tenant uuid, p_day date) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM fie_bucket_rollup_v3 WHERE tenant = p_tenant AND event_day = p_day;

  INSERT INTO fie_bucket_rollup_v3 (
    tenant, event_day, event_type, oc, dc,
    origin_geo_id, destination_geo_id, origin, destination,
    origin_district, destination_district, origin_osb, destination_osb,
    product_code, category_code, product_label, vehicle, mode, currency,
    distinct_listings,
    declared_weight_count, declared_weight_kg,
    measured_weight_count, measured_weight_kg,
    offer_count, price_count, price_sum,
    match_minutes_count, match_minutes_sum, updated_at
  )
  SELECT
    tenant,
    (event_at AT TIME ZONE 'UTC')::date,
    event_type,
    oc,
    dc,
    coalesce(origin_geo_id, fie_geo_id_v3(oc, origin)),
    coalesce(destination_geo_id, fie_geo_id_v3(dc, destination)),
    origin,
    destination,
    coalesce(origin_district, ''),
    coalesce(destination_district, ''),
    coalesce(origin_osb, ''),
    coalesce(destination_osb, ''),
    product_code,
    category_code,
    product_label,
    coalesce(vehicle, ''),
    mode,
    currency,
    count(DISTINCT listing_id)::int,
    count(*) FILTER (WHERE declared_weight_kg IS NOT NULL AND declared_weight_kg > 0)::int,
    CASE WHEN count(*) FILTER (WHERE declared_weight_kg IS NOT NULL AND declared_weight_kg > 0) > 0
      THEN sum(declared_weight_kg) FILTER (WHERE declared_weight_kg IS NOT NULL AND declared_weight_kg > 0)::double precision
      ELSE NULL END,
    count(*) FILTER (WHERE measured_weight_kg IS NOT NULL AND measured_weight_kg > 0)::int,
    CASE WHEN count(*) FILTER (WHERE measured_weight_kg IS NOT NULL AND measured_weight_kg > 0) > 0
      THEN sum(measured_weight_kg) FILTER (WHERE measured_weight_kg IS NOT NULL AND measured_weight_kg > 0)::double precision
      ELSE NULL END,
    coalesce(sum(offer_count), 0)::int,
    count(quote_price)::int,
    sum(quote_price),
    count(match_minutes)::int,
    sum(match_minutes),
    now()
  FROM fie_lifecycle_events_v2
  WHERE tenant = p_tenant
    AND (event_at AT TIME ZONE 'UTC')::date = p_day
    AND is_current = true
    AND is_repost_duplicate = false
    AND is_demo = false
    AND event_type IN ('ADVERTISED','MATCHED','PICKED_UP','PARTIAL_DELIVERY','DELIVERED','CANCELLED')
  GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19;
END $$;

CREATE OR REPLACE FUNCTION fie_enqueue_bucket_v3(p_tenant uuid, p_day date, p_reason text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_tenant IS NULL OR p_day IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO fie_rollup_outbox_v2 (tenant, event_day, reason, status)
  VALUES (p_tenant, p_day, left(p_reason, 64), 'PENDING')
  ON CONFLICT (tenant, event_day) WHERE status = 'PENDING' DO NOTHING;
END $$;

-- Recursive canonical listing resolver (prevents repost chains & cycles)
CREATE OR REPLACE FUNCTION fie_resolve_canonical_v3(p_tenant uuid, p_listing_id uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_cur uuid := p_listing_id;
  v_next_text text;
  v_next uuid;
  v_depth int := 0;
  v_seen uuid[] := ARRAY[p_listing_id];
BEGIN
  LOOP
    EXIT WHEN v_depth >= 10;
    SELECT nullif(trim(coalesce(terms->>'repostOfListingId', '')), '') INTO v_next_text
    FROM "MarketplaceListing"
    WHERE id = v_cur AND "organizationId" = p_tenant;
    EXIT WHEN v_next_text IS NULL;
    BEGIN
      v_next := v_next_text::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      EXIT;
    END;
    EXIT WHEN v_next = ANY(v_seen);
    -- Ensure referenced listing exists in same tenant
    EXIT WHEN NOT EXISTS (SELECT 1 FROM "MarketplaceListing" WHERE id = v_next AND "organizationId" = p_tenant);
    v_cur := v_next;
    v_seen := array_append(v_seen, v_cur);
    v_depth := v_depth + 1;
  END LOOP;
  RETURN v_cur;
END $$;

-- Non-destructive A02-01/A02-02/A02-04 replacement of fie_sync_listing_v2
CREATE OR REPLACE FUNCTION fie_sync_listing_v2(p_listing_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  l record;
  v_cat_norm text;
  v_title_norm text;
  v_title_hash char(16);
  v_source_key varchar(120);
  v_canonical uuid;
  v_is_repost boolean := false;
  v_is_demo boolean := false;
  v_mixed boolean := false;
  v_o_dist varchar(120);
  v_d_dist varchar(120);
  v_o_osb varchar(120);
  v_d_osb varchar(120);
  v_o_geo varchar(24);
  v_d_geo varchar(24);
  v_offers int := 0;
  v_declared_kg bigint;
  v_adv record;
  v_leg record;
  v_match_min int;
  v_adv_day date;
  v_evt_day date;
  v_evidenced_kg bigint;
BEGIN
  SELECT * INTO l FROM "MarketplaceListing" WHERE id = p_listing_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_cat_norm := fie_norm_tr_v2(l.category);
  v_title_norm := fie_norm_tr_v2(l.title);
  v_title_hash := substr(encode(sha256(convert_to(v_title_norm, 'UTF8')), 'hex'), 1, 16);
  v_canonical := fie_resolve_canonical_v3(l."organizationId", l.id);
  v_source_key := nullif(trim(coalesce(l.terms->>'repostOfListingId', l.terms->>'sourceKey', l."freightId"::text, '')), '');
  v_is_demo := coalesce((l.terms->>'isDemo')::boolean, false);
  v_mixed := coalesce((l.terms->>'mixedCargo')::boolean, false);
  v_o_dist := nullif(trim(coalesce(l.terms->>'originDistrict', '')), '');
  v_d_dist := nullif(trim(coalesce(l.terms->>'destinationDistrict', '')), '');
  v_o_osb := nullif(trim(coalesce(l.terms->>'originOsb', '')), '');
  v_d_osb := nullif(trim(coalesce(l.terms->>'destinationOsb', '')), '');
  v_o_geo := fie_geo_id_v3(l."originCountry", l."originCity");
  v_d_geo := fie_geo_id_v3(l."destinationCountry", l."destinationCity");
  v_declared_kg := CASE WHEN l."weightKg" IS NOT NULL AND l."weightKg" > 0 THEN l."weightKg"::bigint ELSE NULL END;

  -- Repost check: linked canonical chain OR earlier published listing with same source_key
  IF v_canonical <> l.id THEN
    v_is_repost := true;
  ELSIF v_source_key IS NOT NULL AND l."publishedAt" IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM fie_lifecycle_events_v2 e
      WHERE e.tenant = l."organizationId"
        AND e.event_type = 'ADVERTISED'
        AND (e.source_key = v_source_key OR e.listing_id::text = v_source_key)
        AND e.listing_id <> l.id
        AND e.event_at <= l."publishedAt"
    ) INTO v_is_repost;
  END IF;

  -- Immutable observation snapshot per (listing_id, revision) with minimized PII (no raw title kept after hash)
  INSERT INTO fie_observation_snapshots_v2 (
    tenant, listing_id, revision, source_key,
    oc, dc, origin, destination,
    origin_district, destination_district, origin_osb, destination_osb,
    origin_geo_id, destination_geo_id,
    mode, vehicle, trailer, currency, quote_price, weight_kg,
    category_norm, title_norm, title_hash, published_at, status, is_demo, provenance
  ) VALUES (
    l."organizationId", l.id, l.version, v_source_key,
    l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
    v_o_dist, v_d_dist, v_o_osb, v_d_osb,
    v_o_geo, v_d_geo,
    l.mode, l."vehicleType"::text, l."trailerKind", l.currency, l.price,
    CASE WHEN v_declared_kg IS NOT NULL THEN v_declared_kg::int ELSE NULL END,
    v_cat_norm, '', v_title_hash, l."publishedAt", l.status::text, v_is_demo, 'AUTHORITATIVE_TRANSITION'
  )
  ON CONFLICT (listing_id, revision) DO NOTHING;

  -- Unpublished listing: append REVERSAL marker for any active advertised event without erasing history
  IF l."publishedAt" IS NULL THEN
    SELECT * INTO v_adv FROM fie_lifecycle_events_v2
    WHERE event_key = 'ADVERTISED:' || l.id::text AND is_current = true;
    IF FOUND THEN
      UPDATE fie_lifecycle_events_v2 SET is_current = false WHERE listing_id = l.id AND is_current = true;
      INSERT INTO fie_lifecycle_events_v2 (
        event_key, tenant, listing_id, event_type, event_at, revision,
        provenance, event_source_table, quantity_basis, reverses_event_key, is_current,
        oc, dc, origin, destination, origin_geo_id, destination_geo_id,
        mode, vehicle, currency, category_norm, title_norm, title_hash, classification_pending
      ) VALUES (
        'REVERSAL:UNPUBLISH:' || l.id::text || ':v' || l.version::text,
        l."organizationId", l.id, 'REVERSAL', now(), l.version,
        'AUTHORITATIVE_TRANSITION', 'MarketplaceListing', 'UNKNOWN', v_adv.event_key, false,
        v_adv.oc, v_adv.dc, v_adv.origin, v_adv.destination, v_adv.origin_geo_id, v_adv.destination_geo_id,
        v_adv.mode, v_adv.vehicle, v_adv.currency, v_adv.category_norm, '', v_adv.title_hash, false
      ) ON CONFLICT (event_key) DO NOTHING;
      PERFORM fie_enqueue_bucket_v3(l."organizationId", (v_adv.event_at AT TIME ZONE 'UTC')::date, 'UNPUBLISH');
    END IF;
    RETURN;
  END IF;

  v_adv_day := (l."publishedAt" AT TIME ZONE 'UTC')::date;
  SELECT count(DISTINCT "carrierId")::int INTO v_offers
  FROM "FreightBid" WHERE "listingId" = l.id;

  -- A02-01: Check if immutable ADVERTISED event already exists
  SELECT * INTO v_adv FROM fie_lifecycle_events_v2 WHERE event_key = 'ADVERTISED:' || l.id::text;
  IF NOT FOUND THEN
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, event_type, event_at, revision,
      provenance, event_source_table, quantity_basis,
      source_key, canonical_listing_id, is_repost_duplicate, is_demo, mixed_cargo,
      oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
      origin_geo_id, destination_geo_id,
      mode, vehicle, currency, quote_price, weight_kg, declared_weight_kg, measured_weight_kg, weight_known,
      offer_count, category_norm, title_norm, title_hash, classification_pending,
      retention_expires_at
    ) VALUES (
      'ADVERTISED:' || l.id::text, l."organizationId", l.id, 'ADVERTISED', l."publishedAt", l.version,
      'AUTHORITATIVE_TRANSITION', 'MarketplaceListing', 'DECLARED_LISTING',
      v_source_key, v_canonical, v_is_repost, v_is_demo, v_mixed,
      l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
      v_o_dist, v_d_dist, v_o_osb, v_d_osb,
      v_o_geo, v_d_geo,
      l.mode, l."vehicleType"::text, l.currency, l.price,
      v_declared_kg, v_declared_kg, NULL, (v_declared_kg IS NOT NULL),
      v_offers, v_cat_norm, v_title_norm, v_title_hash, true,
      l."publishedAt" + interval '36 months'
    ) ON CONFLICT (event_key) DO NOTHING;
    PERFORM fie_enqueue_bucket_v3(l."organizationId", v_adv_day, 'ADVERTISED');
  ELSE
    -- Only update offer_count in place; NEVER silently overwrite immutable event-time dimensions!
    IF v_adv.offer_count <> v_offers THEN
      UPDATE fie_lifecycle_events_v2 SET offer_count = v_offers WHERE event_key = v_adv.event_key;
      PERFORM fie_enqueue_bucket_v3(l."organizationId", (v_adv.event_at AT TIME ZONE 'UTC')::date, 'OFFER_COUNT');
    END IF;
    -- If immutable dimensions changed (weight/route/price/product/date), append an immutable REVISED event!
    IF (v_adv.declared_weight_kg IS DISTINCT FROM v_declared_kg)
       OR (v_adv.origin IS DISTINCT FROM l."originCity")
       OR (v_adv.destination IS DISTINCT FROM l."destinationCity")
       OR (v_adv.quote_price IS DISTINCT FROM l.price)
       OR (v_adv.category_norm IS DISTINCT FROM v_cat_norm)
       OR (v_adv.title_hash IS DISTINCT FROM v_title_hash)
    THEN
      INSERT INTO fie_lifecycle_events_v2 (
        event_key, tenant, listing_id, event_type, event_at, revision,
        provenance, event_source_table, quantity_basis, reverses_event_key,
        source_key, canonical_listing_id, is_repost_duplicate, is_demo, mixed_cargo,
        oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
        origin_geo_id, destination_geo_id,
        mode, vehicle, currency, quote_price, weight_kg, declared_weight_kg, measured_weight_kg, weight_known,
        category_norm, title_norm, title_hash, classification_pending,
        retention_expires_at
      ) VALUES (
        'REVISED:' || l.id::text || ':v' || l.version::text,
        l."organizationId", l.id, 'REVISED', l."updatedAt", l.version,
        'AUTHORITATIVE_TRANSITION', 'MarketplaceListing', 'DECLARED_LISTING', v_adv.event_key,
        v_source_key, v_canonical, v_is_repost, v_is_demo, v_mixed,
        l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
        v_o_dist, v_d_dist, v_o_osb, v_d_osb,
        v_o_geo, v_d_geo,
        l.mode, l."vehicleType"::text, l.currency, l.price,
        v_declared_kg, v_declared_kg, NULL, (v_declared_kg IS NOT NULL),
        v_cat_norm, v_title_norm, v_title_hash, true,
        l."updatedAt" + interval '36 months'
      ) ON CONFLICT (event_key) DO NOTHING;
      PERFORM fie_enqueue_bucket_v3(l."organizationId", (l."updatedAt" AT TIME ZONE 'UTC')::date, 'REVISED');
    END IF;
  END IF;

  -- CANCELLED event: append-only (never deletes historical ADVERTISED!)
  IF l.status = 'CANCELLED' THEN
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, event_type, event_at, revision,
      provenance, event_source_table, quantity_basis,
      source_key, canonical_listing_id, is_repost_duplicate, is_demo,
      oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
      origin_geo_id, destination_geo_id,
      mode, vehicle, currency, quote_price, weight_kg, declared_weight_kg, weight_known,
      category_norm, title_norm, title_hash, classification_pending,
      retention_expires_at
    ) VALUES (
      'CANCELLED:' || l.id::text, l."organizationId", l.id, 'CANCELLED', l."updatedAt", l.version,
      'AUTHORITATIVE_TRANSITION', 'MarketplaceListing', 'DECLARED_LISTING',
      v_source_key, v_canonical, v_is_repost, v_is_demo,
      l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
      v_o_dist, v_d_dist, v_o_osb, v_d_osb,
      v_o_geo, v_d_geo,
      l.mode, l."vehicleType"::text, l.currency, l.price,
      v_declared_kg, v_declared_kg, (v_declared_kg IS NOT NULL),
      v_cat_norm, v_title_norm, v_title_hash, true,
      l."updatedAt" + interval '36 months'
    ) ON CONFLICT (event_key) DO NOTHING;
    PERFORM fie_enqueue_bucket_v3(l."organizationId", (l."updatedAt" AT TIME ZONE 'UTC')::date, 'CANCELLED');
  END IF;

  -- MATCHED: append-only from confirmed booking (never deleted/rebuilt!)
  FOR v_leg IN
    SELECT b.id AS booking_id, b."confirmedAt"
    FROM "TransportBooking" b
    WHERE b."listingId" = l.id AND b.status = 'CONFIRMED' AND b."confirmedAt" IS NOT NULL
  LOOP
    v_match_min := CASE WHEN v_leg."confirmedAt" >= l."publishedAt"
      THEN round(extract(epoch FROM (v_leg."confirmedAt" - l."publishedAt")) / 60)::int
      ELSE NULL END;
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, booking_id, event_type, event_at, revision,
      provenance, event_source_table, quantity_basis,
      source_key, canonical_listing_id, is_repost_duplicate, is_demo,
      oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
      origin_geo_id, destination_geo_id,
      mode, vehicle, currency, quote_price, weight_kg, declared_weight_kg, weight_known, match_minutes,
      category_norm, title_norm, title_hash, classification_pending,
      retention_expires_at
    ) VALUES (
      'MATCHED:' || v_leg.booking_id::text, l."organizationId", l.id, v_leg.booking_id,
      'MATCHED', v_leg."confirmedAt", l.version,
      'AUTHORITATIVE_TRANSITION', 'TransportBooking', 'DECLARED_LISTING',
      v_source_key, v_canonical, v_is_repost, v_is_demo,
      l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
      v_o_dist, v_d_dist, v_o_osb, v_d_osb,
      v_o_geo, v_d_geo,
      l.mode, l."vehicleType"::text, l.currency, l.price,
      v_declared_kg, v_declared_kg, (v_declared_kg IS NOT NULL), v_match_min,
      v_cat_norm, v_title_norm, v_title_hash, true,
      v_leg."confirmedAt" + interval '36 months'
    ) ON CONFLICT (event_key) DO NOTHING;
    PERFORM fie_enqueue_bucket_v3(l."organizationId", (v_leg."confirmedAt" AT TIME ZONE 'UTC')::date, 'MATCHED');
  END LOOP;

  -- A02-02: PICKED_UP requires AUTHORITATIVE TripStatusEvent(next='IN_TRANSIT'). NO startedAt fallback!
  -- Weight on PICKED_UP stays NULL/UNKNOWN unless evidenced by measurement!
  FOR v_leg IN
    SELECT b.id AS booking_id, t.id AS trip_id, min(se."recordedAt") AS picked_at
    FROM "TransportBooking" b
    JOIN "Trip" t ON t."organizationId" = b."carrierId" AND t."freightId" = b."freightId"
    JOIN "TripStatusEvent" se ON se."tripId" = t.id AND se.next = 'IN_TRANSIT'
    WHERE b."listingId" = l.id AND b.status = 'CONFIRMED'
    GROUP BY b.id, t.id
  LOOP
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, booking_id, trip_id, event_type, event_at, revision,
      provenance, event_source_table, quantity_basis,
      source_key, canonical_listing_id, is_repost_duplicate, is_demo,
      oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
      origin_geo_id, destination_geo_id,
      mode, vehicle, currency, quote_price, weight_kg, declared_weight_kg, measured_weight_kg, weight_known,
      category_norm, title_norm, title_hash, classification_pending,
      retention_expires_at
    ) VALUES (
      'PICKED_UP:' || v_leg.trip_id::text, l."organizationId", l.id, v_leg.booking_id, v_leg.trip_id,
      'PICKED_UP', v_leg.picked_at, l.version,
      'AUTHORITATIVE_TRANSITION', 'TripStatusEvent', 'UNKNOWN',
      v_source_key, v_canonical, v_is_repost, v_is_demo,
      l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
      v_o_dist, v_d_dist, v_o_osb, v_d_osb,
      v_o_geo, v_d_geo,
      l.mode, l."vehicleType"::text, l.currency, l.price,
      NULL, v_declared_kg, NULL, false,
      v_cat_norm, v_title_norm, v_title_hash, true,
      v_leg.picked_at + interval '36 months'
    ) ON CONFLICT (event_key) DO NOTHING;
    PERFORM fie_enqueue_bucket_v3(l."organizationId", (v_leg.picked_at AT TIME ZONE 'UTC')::date, 'PICKED_UP');
  END LOOP;

  -- A02-02: DELIVERED records ONLY evidenced measured weight (NULL/UNKNOWN if none; NEVER copies listing weight!)
  FOR v_leg IN
    SELECT b.id AS booking_id, t.id AS trip_id, t."deliveredAt", t.snapshot
    FROM "TransportBooking" b
    JOIN "Trip" t ON t."organizationId" = b."carrierId" AND t."freightId" = b."freightId"
    WHERE b."listingId" = l.id AND b.status = 'CONFIRMED' AND t."deliveredAt" IS NOT NULL
  LOOP
    v_evidenced_kg := CASE
      WHEN (v_leg.snapshot->>'measuredWeightKg') ~ '^\d+$' AND (v_leg.snapshot->>'measuredWeightKg')::bigint > 0
      THEN (v_leg.snapshot->>'measuredWeightKg')::bigint
      ELSE NULL END;
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, booking_id, trip_id, event_type, event_at, revision,
      provenance, event_source_table, quantity_basis,
      source_key, canonical_listing_id, is_repost_duplicate, is_demo,
      oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
      origin_geo_id, destination_geo_id,
      mode, vehicle, currency, quote_price, weight_kg, declared_weight_kg, measured_weight_kg, weight_known,
      category_norm, title_norm, title_hash, classification_pending,
      retention_expires_at
    ) VALUES (
      'DELIVERED:' || v_leg.trip_id::text, l."organizationId", l.id, v_leg.booking_id, v_leg.trip_id,
      'DELIVERED', v_leg."deliveredAt", l.version,
      'AUTHORITATIVE_TRANSITION', 'Trip',
      CASE WHEN v_evidenced_kg IS NOT NULL THEN 'MEASURED_EVIDENCE' ELSE 'UNKNOWN' END,
      v_source_key, v_canonical, v_is_repost, v_is_demo,
      l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
      v_o_dist, v_d_dist, v_o_osb, v_d_osb,
      v_o_geo, v_d_geo,
      l.mode, l."vehicleType"::text, l.currency, l.price,
      v_evidenced_kg, v_declared_kg, v_evidenced_kg, (v_evidenced_kg IS NOT NULL),
      v_cat_norm, v_title_norm, v_title_hash, true,
      v_leg."deliveredAt" + interval '36 months'
    ) ON CONFLICT (event_key) DO NOTHING;
    v_evt_day := (v_leg."deliveredAt" AT TIME ZONE 'UTC')::date;
    PERFORM fie_enqueue_bucket_v3(l."organizationId", v_evt_day, 'DELIVERED');
  END LOOP;
END $$;

-- Update DELETE trigger to enqueue ONLY affected day buckets (O(days) instead of whole tenant!)
CREATE OR REPLACE FUNCTION fie_trg_listing_v2() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_day date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Before FK cascade removed events, enqueue affected day(s) from publishedAt/updatedAt
    IF OLD."publishedAt" IS NOT NULL THEN
      PERFORM fie_enqueue_bucket_v3(OLD."organizationId", (OLD."publishedAt" AT TIME ZONE 'UTC')::date, 'LISTING_DELETED');
    END IF;
    IF OLD."updatedAt" IS NOT NULL THEN
      PERFORM fie_enqueue_bucket_v3(OLD."organizationId", (OLD."updatedAt" AT TIME ZONE 'UTC')::date, 'LISTING_DELETED');
    END IF;
    -- Also keep v2 rollup in sync for any legacy readers
    PERFORM fie_refresh_rollup_v2(OLD."organizationId");
    RETURN OLD;
  END IF;
  PERFORM fie_sync_listing_v2(NEW.id);
  RETURN NEW;
END $$;

-- ============================================================================
-- 4. A02-03: Privacy query release audit & budget tracking
-- ============================================================================
CREATE TABLE IF NOT EXISTS platform_privacy_audit_v2 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  purpose varchar(24) NOT NULL,
  filter_hash char(64) NOT NULL,
  period_grain varchar(12) NOT NULL,
  row_count int NOT NULL,
  has_suppressed boolean NOT NULL DEFAULT false,
  queried_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS priv_audit_actor_time_idx
  ON platform_privacy_audit_v2(actor_id, queried_at DESC);

-- ============================================================================
-- 5. ADMIN-02 Shared Domain Events (versioned, idempotent, excludes demo/test/admin)
-- ============================================================================
CREATE TABLE IF NOT EXISTS admin_domain_events_v1 (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(160) UNIQUE NOT NULL,
  schema_version int NOT NULL DEFAULT 1,
  domain varchar(32) NOT NULL CHECK (
    domain IN ('USER','ORGANIZATION','VEHICLE','FREIGHT','SUBSCRIPTION','PAYMENT','EXPENSE','PRODUCT_USAGE','SERVICE_COST','PILOT_OUTCOME')
  ),
  event_type varchar(64) NOT NULL,
  actor_id uuid,
  organization_id uuid REFERENCES "Organization"(id) ON DELETE SET NULL,
  entity_id varchar(120),
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  provenance varchar(32) NOT NULL DEFAULT 'LIVE_TRANSACTIONAL' CHECK (
    provenance IN ('LIVE_TRANSACTIONAL','BACKFILL','MANUAL_WITH_EVIDENCE','CORRECTION','REVERSAL')
  ),
  reverses_event_id uuid REFERENCES admin_domain_events_v1(event_id) ON DELETE RESTRICT,
  is_demo boolean NOT NULL DEFAULT false,
  is_test boolean NOT NULL DEFAULT false,
  is_admin boolean NOT NULL DEFAULT false,
  currency char(3),
  amount_numeric numeric(20,4),
  tax_basis varchar(16) NOT NULL DEFAULT 'UNSPECIFIED' CHECK (tax_basis IN ('NET','GROSS','EXEMPT','UNSPECIFIED')),
  fx_rate numeric(18,8),
  fx_source varchar(80),
  fx_date date,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS ade_domain_time_idx
  ON admin_domain_events_v1(domain, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ade_org_time_idx
  ON admin_domain_events_v1(organization_id, occurred_at DESC) WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ade_business_idx
  ON admin_domain_events_v1(domain, occurred_at DESC) WHERE is_demo = false AND is_test = false AND is_admin = false;

-- ============================================================================
-- 6. ADMIN-02 FreightOS Corporate Finance Ledger (STRICTLY separate from tenant GMV!)
-- ============================================================================
CREATE TABLE IF NOT EXISTS corp_ledger_accounts_v1 (
  code varchar(24) PRIMARY KEY,
  name varchar(120) NOT NULL,
  account_type varchar(16) NOT NULL CHECK (account_type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
  normal_side varchar(8) NOT NULL CHECK (normal_side IN ('DEBIT','CREDIT')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO corp_ledger_accounts_v1 (code, name, account_type, normal_side) VALUES
  ('1000', 'Banka / Nakit', 'ASSET', 'DEBIT'),
  ('1200', 'Ticari Alacaklar', 'ASSET', 'DEBIT'),
  ('1800', 'KDV İndirilecek', 'ASSET', 'DEBIT'),
  ('2000', 'Ticari Borçlar', 'LIABILITY', 'CREDIT'),
  ('2400', 'Ertelenmiş Gelirler (Yıllık Peşin)', 'LIABILITY', 'CREDIT'),
  ('2800', 'Kurucu Avansı / Borçlar', 'LIABILITY', 'CREDIT'),
  ('3000', 'Kurucu Sermayesi', 'EQUITY', 'CREDIT'),
  ('4000', 'SaaS Abonelik Geliri', 'REVENUE', 'CREDIT'),
  ('4100', 'Hizmet / Kullanım Geliri', 'REVENUE', 'CREDIT'),
  ('5000', 'Altyapı ve Cloud Gideri', 'EXPENSE', 'DEBIT'),
  ('5100', 'Harita / API / Sağlayıcı Gideri', 'EXPENSE', 'DEBIT'),
  ('5200', 'Pazarlama ve Satış Gideri', 'EXPENSE', 'DEBIT'),
  ('5300', 'Personel ve Danışmanlık Gideri', 'EXPENSE', 'DEBIT'),
  ('5400', 'Hukuk, Muhasebe ve İdari Gider', 'EXPENSE', 'DEBIT')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS corp_journal_entries_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(160) UNIQUE NOT NULL,
  entry_date date NOT NULL,
  cash_date date,
  description varchar(300) NOT NULL,
  currency char(3) NOT NULL,
  tax_basis varchar(16) NOT NULL CHECK (tax_basis IN ('NET','GROSS','EXEMPT')),
  fx_rate numeric(18,8),
  fx_source varchar(80),
  fx_date date,
  is_founder_funded boolean NOT NULL DEFAULT false,
  is_refund boolean NOT NULL DEFAULT false,
  is_annual_prepayment boolean NOT NULL DEFAULT false,
  deferred_months int,
  evidence_ref varchar(160),
  reverses_entry_id uuid REFERENCES corp_journal_entries_v1(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS corp_je_date_idx ON corp_journal_entries_v1(entry_date DESC, currency);
CREATE INDEX IF NOT EXISTS corp_je_cash_date_idx ON corp_journal_entries_v1(cash_date DESC) WHERE cash_date IS NOT NULL;

CREATE TABLE IF NOT EXISTS corp_journal_lines_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES corp_journal_entries_v1(id) ON DELETE RESTRICT,
  account_code varchar(24) NOT NULL REFERENCES corp_ledger_accounts_v1(code) ON DELETE RESTRICT,
  debit numeric(20,4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(20,4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  organization_id uuid REFERENCES "Organization"(id) ON DELETE SET NULL,
  feature_key varchar(48),
  memo varchar(200),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX IF NOT EXISTS corp_jl_entry_idx ON corp_journal_lines_v1(entry_id);
CREATE INDEX IF NOT EXISTS corp_jl_acct_idx ON corp_journal_lines_v1(account_code);

CREATE TABLE IF NOT EXISTS corp_budgets_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL,
  account_code varchar(24) NOT NULL REFERENCES corp_ledger_accounts_v1(code) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  budget_amount numeric(20,4) NOT NULL CHECK (budget_amount >= 0),
  note varchar(200),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_month, account_code, currency)
);

CREATE TABLE IF NOT EXISTS corp_reconciliations_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL,
  currency char(3) NOT NULL,
  statement_balance numeric(20,4) NOT NULL,
  ledger_balance numeric(20,4) NOT NULL,
  variance numeric(20,4) NOT NULL,
  status varchar(16) NOT NULL CHECK (status IN ('MATCHED','VARIANCE','PENDING')),
  evidence_ref varchar(160),
  reconciled_by uuid NOT NULL,
  reconciled_at timestamptz NOT NULL DEFAULT now()
);

-- Metered cost allocation ledger (distinguishes MEASURED / ALLOCATED / UNKNOWN)
CREATE TABLE IF NOT EXISTS admin_cost_allocations_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(160) UNIQUE NOT NULL,
  period_month date NOT NULL,
  target_level varchar(16) NOT NULL CHECK (target_level IN ('USER','ORGANIZATION','VEHICLE','FEATURE')),
  target_id varchar(120) NOT NULL,
  category varchar(32) NOT NULL,
  cost_basis varchar(16) NOT NULL CHECK (cost_basis IN ('MEASURED','ALLOCATED','UNKNOWN')),
  allocation_rule_version varchar(32),
  currency char(3),
  amount_numeric numeric(20,4),
  source_ref varchar(160),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aca_period_level_idx
  ON admin_cost_allocations_v1(period_month DESC, target_level, cost_basis);

-- Backfill geographic IDs on existing events and populate daily rollup v3 idempotently
UPDATE fie_lifecycle_events_v2
SET origin_geo_id = fie_geo_id_v3(oc, origin),
    destination_geo_id = fie_geo_id_v3(dc, destination)
WHERE origin_geo_id IS NULL OR destination_geo_id IS NULL;

-- Strip false startedAt-only PICKED_UP rows from pre-ADMIN-02 backfill (A02-02)
-- Mark them non-current with REVERSAL note rather than deleting audit trail.
UPDATE fie_lifecycle_events_v2 e
SET is_current = false,
    weight_kg = NULL,
    measured_weight_kg = NULL,
    weight_known = false,
    quantity_basis = 'UNKNOWN',
    provenance = 'REVERSAL'
WHERE e.event_type = 'PICKED_UP'
  AND e.trip_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "TripStatusEvent" se WHERE se."tripId" = e.trip_id AND se.next = 'IN_TRANSIT'
  );

-- Populate v3 daily buckets strictly for existing real event days (never fabricating missing days)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT tenant, (event_at AT TIME ZONE 'UTC')::date AS d
    FROM fie_lifecycle_events_v2
    WHERE is_current = true
  LOOP
    PERFORM fie_refresh_bucket_v3(r.tenant, r.d);
  END LOOP;
END $$;

INSERT INTO fie_pipeline_status_v2 (worker_name, last_success_at, last_processed_count)
VALUES ('fie_outbox_v3', now(), 0)
ON CONFLICT (worker_name) DO NOTHING;
