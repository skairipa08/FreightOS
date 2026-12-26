-- ADMIN-01-FIX: Immutable lifecycle events, observation snapshots, incremental rollups,
-- versioned dictionary history, retention/deletion propagation, and external benchmarks.

-- 1. Extend existing dictionary with taxonomy code, actor, reason and timestamp
ALTER TABLE fie_dictionary_v1
  ADD COLUMN IF NOT EXISTS product_code varchar(48),
  ADD COLUMN IF NOT EXISTS updated_by uuid,
  ADD COLUMN IF NOT EXISTS reason varchar(240),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS fie_dictionary_history_v2 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant uuid NOT NULL REFERENCES "Organization"(id) ON DELETE CASCADE,
  term text NOT NULL,
  previous_product text,
  previous_code varchar(48),
  new_product text NOT NULL,
  new_code varchar(48) NOT NULL,
  revision int NOT NULL,
  actor_id uuid NOT NULL,
  reason varchar(240),
  effective_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fie_dict_hist_tenant_term_idx
  ON fie_dictionary_history_v2(tenant, term, revision DESC);

-- 2. Immutable non-PII observation snapshots (per listing + revision)
CREATE TABLE IF NOT EXISTS fie_observation_snapshots_v2 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant uuid NOT NULL REFERENCES "Organization"(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES "MarketplaceListing"(id) ON DELETE CASCADE,
  revision int NOT NULL,
  source_key varchar(120),
  oc char(2) NOT NULL,
  dc char(2) NOT NULL,
  origin varchar(120) NOT NULL,
  destination varchar(120) NOT NULL,
  origin_district varchar(120),
  destination_district varchar(120),
  origin_osb varchar(120),
  destination_osb varchar(120),
  mode varchar(3) NOT NULL,
  vehicle varchar(32),
  trailer varchar(20),
  currency char(3) NOT NULL,
  quote_price numeric(11,2),
  weight_kg int,
  category_norm text NOT NULL,
  title_norm text NOT NULL,
  published_at timestamptz,
  status text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  observed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, revision)
);
CREATE INDEX IF NOT EXISTS fie_obs_tenant_listing_idx
  ON fie_observation_snapshots_v2(tenant, listing_id, revision DESC);

-- 3. Versioned, idempotent lifecycle events (decoupled from live mutable joins on read)
CREATE TABLE IF NOT EXISTS fie_lifecycle_events_v2 (
  event_key text PRIMARY KEY,
  tenant uuid NOT NULL REFERENCES "Organization"(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES "MarketplaceListing"(id) ON DELETE CASCADE,
  booking_id uuid,
  trip_id uuid,
  event_type text NOT NULL CHECK (
    event_type IN ('ADVERTISED','MATCHED','PICKED_UP','PARTIAL_DELIVERY','DELIVERED','CANCELLED')
  ),
  event_at timestamptz NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  revision int NOT NULL DEFAULT 1,
  leg_index int NOT NULL DEFAULT 1,
  leg_count int NOT NULL DEFAULT 1,
  source_key varchar(120),
  is_repost_duplicate boolean NOT NULL DEFAULT false,
  is_demo boolean NOT NULL DEFAULT false,
  oc char(2) NOT NULL,
  dc char(2) NOT NULL,
  origin varchar(120) NOT NULL,
  destination varchar(120) NOT NULL,
  origin_district varchar(120),
  destination_district varchar(120),
  origin_osb varchar(120),
  destination_osb varchar(120),
  mode varchar(3) NOT NULL,
  vehicle varchar(32),
  currency char(3) NOT NULL,
  quote_price numeric(11,2),
  weight_kg bigint,
  weight_known boolean NOT NULL DEFAULT false,
  offer_count int NOT NULL DEFAULT 0,
  match_minutes int,
  category_norm text NOT NULL DEFAULT '',
  title_norm text NOT NULL DEFAULT '',
  product_code varchar(48) NOT NULL DEFAULT 'BILINMEYEN',
  category_code varchar(32) NOT NULL DEFAULT 'BILINMEYEN',
  product_label varchar(160) NOT NULL DEFAULT 'Bilinmeyen',
  taxonomy_version varchar(16) NOT NULL DEFAULT '2.0.0',
  classification_pending boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS fie_evt_tenant_date_type_idx
  ON fie_lifecycle_events_v2(tenant, event_at DESC, event_type);
CREATE INDEX IF NOT EXISTS fie_evt_tenant_route_idx
  ON fie_lifecycle_events_v2(tenant, origin, destination, product_code, event_at DESC);
CREATE INDEX IF NOT EXISTS fie_evt_pending_idx
  ON fie_lifecycle_events_v2(tenant, classification_pending) WHERE classification_pending = true;
CREATE INDEX IF NOT EXISTS fie_evt_listing_idx
  ON fie_lifecycle_events_v2(listing_id, event_type);

-- 4. Incremental pre-aggregated rollups (fast indexed filtering before LIMIT)
CREATE TABLE IF NOT EXISTS fie_daily_rollup_v2 (
  tenant uuid NOT NULL REFERENCES "Organization"(id) ON DELETE CASCADE,
  event_month date NOT NULL,
  event_type text NOT NULL,
  oc char(2) NOT NULL,
  dc char(2) NOT NULL,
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
  known_weight_count int NOT NULL,
  known_weight_kg double precision,
  offer_count int NOT NULL,
  price_count int NOT NULL,
  price_sum numeric(20,2),
  match_minutes_count int NOT NULL,
  match_minutes_sum bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (
    tenant, event_month, event_type, oc, dc, origin, destination,
    origin_district, destination_district, origin_osb, destination_osb,
    product_code, vehicle, mode, currency
  )
);
CREATE INDEX IF NOT EXISTS fie_rollup_tenant_month_idx
  ON fie_daily_rollup_v2(tenant, event_month DESC, event_type);
CREATE INDEX IF NOT EXISTS fie_rollup_tenant_city_idx
  ON fie_daily_rollup_v2(tenant, origin, destination, event_month DESC);
CREATE INDEX IF NOT EXISTS fie_rollup_tenant_product_idx
  ON fie_daily_rollup_v2(tenant, category_code, product_code, event_month DESC);
CREATE INDEX IF NOT EXISTS fie_rollup_global_month_idx
  ON fie_daily_rollup_v2(event_month DESC, event_type, origin, destination, product_code);

-- 5. External public benchmarks table (strictly separated from platform observations)
CREATE TABLE IF NOT EXISTS fie_external_benchmarks_v1 (
  fingerprint char(64) PRIMARY KEY,
  source_id varchar(40) NOT NULL,
  dataset_version varchar(40) NOT NULL,
  period_month date NOT NULL,
  region_code varchar(20) NOT NULL,
  commodity_code varchar(40),
  metric_name varchar(60) NOT NULL,
  metric_value numeric(20,6),
  unit varchar(24) NOT NULL,
  license varchar(160) NOT NULL,
  source_url varchar(500) NOT NULL,
  imported_by uuid NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fie_bench_source_period_idx
  ON fie_external_benchmarks_v1(source_id, period_month DESC, region_code);

-- Helper: Turkish lowercase normalization for deterministic SQL classification key
CREATE OR REPLACE FUNCTION fie_norm_tr_v2(raw text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT trim(regexp_replace(
    regexp_replace(lower(translate(coalesce(raw, ''), 'İI', 'iı')), E'[\u0307]', '', 'g'),
    '[^a-zçğıöşü0-9]+', ' ', 'g'
  ));
$$;

-- Helper: incremental rollup refresh for a single tenant (bounded, idempotent)
CREATE OR REPLACE FUNCTION fie_refresh_rollup_v2(p_tenant uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM fie_daily_rollup_v2 WHERE tenant = p_tenant;
  INSERT INTO fie_daily_rollup_v2 (
    tenant, event_month, event_type, oc, dc, origin, destination,
    origin_district, destination_district, origin_osb, destination_osb,
    product_code, category_code, product_label, vehicle, mode, currency,
    distinct_listings, known_weight_count, known_weight_kg,
    offer_count, price_count, price_sum,
    match_minutes_count, match_minutes_sum, updated_at
  )
  SELECT
    tenant,
    date_trunc('month', event_at AT TIME ZONE 'UTC')::date,
    event_type,
    oc,
    dc,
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
    count(*) FILTER (WHERE weight_known AND weight_kg IS NOT NULL)::int,
    CASE WHEN count(*) FILTER (WHERE weight_known AND weight_kg IS NOT NULL) > 0
      THEN sum(weight_kg) FILTER (WHERE weight_known AND weight_kg IS NOT NULL)::double precision
      ELSE NULL END,
    coalesce(sum(offer_count), 0)::int,
    count(quote_price)::int,
    sum(quote_price),
    count(match_minutes)::int,
    sum(match_minutes),
    now()
  FROM fie_lifecycle_events_v2
  WHERE is_repost_duplicate = false
    AND is_demo = false
    AND tenant = p_tenant
  GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17;
END $$;

-- Helper: synchronize one listing's observation snapshot and lifecycle events idempotently
CREATE OR REPLACE FUNCTION fie_sync_listing_v2(p_listing_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  l record;
  v_cat_norm text;
  v_title_norm text;
  v_source_key varchar(120);
  v_is_repost boolean := false;
  v_is_demo boolean := false;
  v_o_dist varchar(120);
  v_d_dist varchar(120);
  v_o_osb varchar(120);
  v_d_osb varchar(120);
  v_offers int := 0;
  v_leg_count int := 0;
  v_delivered_count int := 0;
  v_leg_rec record;
  v_alloc_kg bigint;
  v_total_weight_kg bigint;
  v_match_min int;
  v_existing record;
  v_pending boolean := true;
  v_prod_code varchar(48) := 'BILINMEYEN';
  v_cat_code varchar(32) := 'BILINMEYEN';
  v_prod_label varchar(160) := 'Bilinmeyen';
BEGIN
  SELECT * INTO l FROM "MarketplaceListing" WHERE id = p_listing_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_cat_norm := fie_norm_tr_v2(l.category);
  v_title_norm := fie_norm_tr_v2(l.title);
  v_source_key := nullif(trim(coalesce(l.terms->>'repostOfListingId', l.terms->>'sourceKey', l."freightId"::text, '')), '');
  v_is_demo := coalesce((l.terms->>'isDemo')::boolean, false);
  v_o_dist := nullif(trim(coalesce(l.terms->>'originDistrict', '')), '');
  v_d_dist := nullif(trim(coalesce(l.terms->>'destinationDistrict', '')), '');
  v_o_osb := nullif(trim(coalesce(l.terms->>'originOsb', '')), '');
  v_d_osb := nullif(trim(coalesce(l.terms->>'destinationOsb', '')), '');
  v_total_weight_kg := CASE WHEN l."weightKg" IS NOT NULL AND l."weightKg" > 0 THEN l."weightKg"::bigint ELSE NULL END;

  -- Repost deduplication: if another earlier published listing shares the same tenant + source_key
  IF v_source_key IS NOT NULL AND l."publishedAt" IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM fie_lifecycle_events_v2 e
      WHERE e.tenant = l."organizationId"
        AND e.event_type = 'ADVERTISED'
        AND (e.source_key = v_source_key OR e.listing_id::text = v_source_key)
        AND e.listing_id <> l.id
        AND e.event_at <= l."publishedAt"
    ) INTO v_is_repost;
  END IF;

  -- Preserve existing classification if text did not change
  SELECT category_norm, title_norm, product_code, category_code, product_label, classification_pending
    INTO v_existing
  FROM fie_lifecycle_events_v2
  WHERE event_key = 'ADVERTISED:' || l.id::text;

  IF FOUND AND v_existing.category_norm = v_cat_norm AND v_existing.title_norm = v_title_norm THEN
    v_prod_code := v_existing.product_code;
    v_cat_code := v_existing.category_code;
    v_prod_label := v_existing.product_label;
    v_pending := v_existing.classification_pending;
  END IF;

  -- Immutable observation snapshot per (listing_id, revision)
  INSERT INTO fie_observation_snapshots_v2 (
    tenant, listing_id, revision, source_key,
    oc, dc, origin, destination,
    origin_district, destination_district, origin_osb, destination_osb,
    mode, vehicle, trailer, currency, quote_price, weight_kg,
    category_norm, title_norm, published_at, status, is_demo
  ) VALUES (
    l."organizationId", l.id, l.version, v_source_key,
    l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
    v_o_dist, v_d_dist, v_o_osb, v_d_osb,
    l.mode, l."vehicleType"::text, l."trailerKind", l.currency, l.price,
    CASE WHEN l."weightKg" IS NOT NULL AND l."weightKg" > 0 THEN l."weightKg" ELSE NULL END,
    v_cat_norm, v_title_norm, l."publishedAt", l.status::text, v_is_demo
  )
  ON CONFLICT (listing_id, revision) DO NOTHING;

  -- If unpublished, remove lifecycle events for this listing
  IF l."publishedAt" IS NULL THEN
    DELETE FROM fie_lifecycle_events_v2 WHERE listing_id = l.id;
    PERFORM fie_refresh_rollup_v2(l."organizationId");
    RETURN;
  END IF;

  SELECT count(DISTINCT "carrierId")::int INTO v_offers
  FROM "FreightBid" WHERE "listingId" = l.id;

  -- ADVERTISED event keyed by actual publishedAt
  INSERT INTO fie_lifecycle_events_v2 (
    event_key, tenant, listing_id, event_type, event_at, revision,
    source_key, is_repost_duplicate, is_demo,
    oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
    mode, vehicle, currency, quote_price, weight_kg, weight_known, offer_count,
    category_norm, title_norm, product_code, category_code, product_label, classification_pending
  ) VALUES (
    'ADVERTISED:' || l.id::text, l."organizationId", l.id, 'ADVERTISED', l."publishedAt", l.version,
    v_source_key, v_is_repost, v_is_demo,
    l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
    v_o_dist, v_d_dist, v_o_osb, v_d_osb,
    l.mode, l."vehicleType"::text, l.currency, l.price,
    v_total_weight_kg, (v_total_weight_kg IS NOT NULL), v_offers,
    v_cat_norm, v_title_norm, v_prod_code, v_cat_code, v_prod_label, v_pending
  )
  ON CONFLICT (event_key) DO UPDATE SET
    event_at = EXCLUDED.event_at,
    revision = EXCLUDED.revision,
    source_key = EXCLUDED.source_key,
    is_repost_duplicate = EXCLUDED.is_repost_duplicate,
    is_demo = EXCLUDED.is_demo,
    oc = EXCLUDED.oc,
    dc = EXCLUDED.dc,
    origin = EXCLUDED.origin,
    destination = EXCLUDED.destination,
    origin_district = EXCLUDED.origin_district,
    destination_district = EXCLUDED.destination_district,
    origin_osb = EXCLUDED.origin_osb,
    destination_osb = EXCLUDED.destination_osb,
    mode = EXCLUDED.mode,
    vehicle = EXCLUDED.vehicle,
    currency = EXCLUDED.currency,
    quote_price = EXCLUDED.quote_price,
    weight_kg = EXCLUDED.weight_kg,
    weight_known = EXCLUDED.weight_known,
    offer_count = EXCLUDED.offer_count,
    category_norm = EXCLUDED.category_norm,
    title_norm = EXCLUDED.title_norm,
    product_code = EXCLUDED.product_code,
    category_code = EXCLUDED.category_code,
    product_label = EXCLUDED.product_label,
    classification_pending = EXCLUDED.classification_pending;

  -- CANCELLED event keyed by actual cancellation timestamp (listing.updatedAt when status='CANCELLED')
  IF l.status = 'CANCELLED' THEN
    INSERT INTO fie_lifecycle_events_v2 (
      event_key, tenant, listing_id, event_type, event_at, revision,
      source_key, is_repost_duplicate, is_demo,
      oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
      mode, vehicle, currency, quote_price, weight_kg, weight_known,
      category_norm, title_norm, product_code, category_code, product_label, classification_pending
    ) VALUES (
      'CANCELLED:' || l.id::text, l."organizationId", l.id, 'CANCELLED', l."updatedAt", l.version,
      v_source_key, v_is_repost, v_is_demo,
      l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
      v_o_dist, v_d_dist, v_o_osb, v_d_osb,
      l.mode, l."vehicleType"::text, l.currency, l.price,
      v_total_weight_kg, (v_total_weight_kg IS NOT NULL),
      v_cat_norm, v_title_norm, v_prod_code, v_cat_code, v_prod_label, v_pending
    )
    ON CONFLICT (event_key) DO UPDATE SET
      weight_kg = EXCLUDED.weight_kg,
      weight_known = EXCLUDED.weight_known,
      product_code = EXCLUDED.product_code,
      category_code = EXCLUDED.category_code,
      product_label = EXCLUDED.product_label,
      classification_pending = EXCLUDED.classification_pending;
  ELSE
    DELETE FROM fie_lifecycle_events_v2 WHERE event_key = 'CANCELLED:' || l.id::text;
  END IF;

  -- Rebuild MATCHED / PICKED_UP / PARTIAL_DELIVERY / DELIVERED from confirmed bookings & legs
  DELETE FROM fie_lifecycle_events_v2
  WHERE listing_id = l.id AND event_type IN ('MATCHED','PICKED_UP','PARTIAL_DELIVERY','DELIVERED');

  SELECT count(*)::int, count(*) FILTER (WHERE t."deliveredAt" IS NOT NULL)::int
    INTO v_leg_count, v_delivered_count
  FROM "TransportBooking" b
  LEFT JOIN "Trip" t ON t."organizationId" = b."carrierId" AND t."freightId" = b."freightId"
  WHERE b."listingId" = l.id AND b.status = 'CONFIRMED';

  IF v_leg_count > 0 THEN
    -- Earliest confirmed booking -> MATCHED (deduplicated per listing)
    SELECT b.id, b."confirmedAt" INTO v_leg_rec
    FROM "TransportBooking" b
    WHERE b."listingId" = l.id AND b.status = 'CONFIRMED' AND b."confirmedAt" IS NOT NULL
    ORDER BY b."confirmedAt" ASC, b.id ASC LIMIT 1;

    IF FOUND THEN
      v_match_min := CASE WHEN v_leg_rec."confirmedAt" >= l."publishedAt"
        THEN round(extract(epoch FROM (v_leg_rec."confirmedAt" - l."publishedAt")) / 60)::int
        ELSE NULL END;
      INSERT INTO fie_lifecycle_events_v2 (
        event_key, tenant, listing_id, booking_id, event_type, event_at, revision,
        leg_count, source_key, is_repost_duplicate, is_demo,
        oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
        mode, vehicle, currency, quote_price, weight_kg, weight_known, match_minutes,
        category_norm, title_norm, product_code, category_code, product_label, classification_pending
      ) VALUES (
        'MATCHED:' || l.id::text, l."organizationId", l.id, v_leg_rec.id, 'MATCHED', v_leg_rec."confirmedAt", l.version,
        v_leg_count, v_source_key, v_is_repost, v_is_demo,
        l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
        v_o_dist, v_d_dist, v_o_osb, v_d_osb,
        l.mode, l."vehicleType"::text, l.currency, l.price,
        v_total_weight_kg, (v_total_weight_kg IS NOT NULL), v_match_min,
        v_cat_norm, v_title_norm, v_prod_code, v_cat_code, v_prod_label, v_pending
      ) ON CONFLICT (event_key) DO NOTHING;
    END IF;

    -- PICKED_UP requires actual IN_TRANSIT/DELIVERED/COMPLETED transition (NOT loading start alone)
    SELECT b.id AS booking_id, t.id AS trip_id,
      coalesce(
        (SELECT min(se."recordedAt") FROM "TripStatusEvent" se WHERE se."tripId" = t.id AND se.next = 'IN_TRANSIT'),
        CASE WHEN t.status IN ('IN_TRANSIT','DELIVERED','COMPLETED') THEN t."startedAt" END
      ) AS picked_at
      INTO v_leg_rec
    FROM "TransportBooking" b
    JOIN "Trip" t ON t."organizationId" = b."carrierId" AND t."freightId" = b."freightId"
    WHERE b."listingId" = l.id AND b.status = 'CONFIRMED'
      AND (
        EXISTS (SELECT 1 FROM "TripStatusEvent" se WHERE se."tripId" = t.id AND se.next = 'IN_TRANSIT')
        OR (t.status IN ('IN_TRANSIT','DELIVERED','COMPLETED') AND t."startedAt" IS NOT NULL)
      )
    ORDER BY 3 ASC NULLS LAST LIMIT 1;

    IF FOUND AND v_leg_rec.picked_at IS NOT NULL THEN
      INSERT INTO fie_lifecycle_events_v2 (
        event_key, tenant, listing_id, booking_id, trip_id, event_type, event_at, revision,
        leg_count, source_key, is_repost_duplicate, is_demo,
        oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
        mode, vehicle, currency, quote_price, weight_kg, weight_known,
        category_norm, title_norm, product_code, category_code, product_label, classification_pending
      ) VALUES (
        'PICKED_UP:' || l.id::text, l."organizationId", l.id, v_leg_rec.booking_id, v_leg_rec.trip_id,
        'PICKED_UP', v_leg_rec.picked_at, l.version,
        v_leg_count, v_source_key, v_is_repost, v_is_demo,
        l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
        v_o_dist, v_d_dist, v_o_osb, v_d_osb,
        l.mode, l."vehicleType"::text, l.currency, l.price,
        v_total_weight_kg, (v_total_weight_kg IS NOT NULL),
        v_cat_norm, v_title_norm, v_prod_code, v_cat_code, v_prod_label, v_pending
      ) ON CONFLICT (event_key) DO NOTHING;
    END IF;

    -- Partial vs full delivery (multi-leg safe: never double-count total weight!)
    IF v_delivered_count > 0 AND v_delivered_count < v_leg_count THEN
      v_alloc_kg := CASE WHEN v_total_weight_kg IS NOT NULL
        THEN round((v_total_weight_kg::numeric * v_delivered_count::numeric) / v_leg_count::numeric)::bigint
        ELSE NULL END;
      SELECT max(t."deliveredAt") AS del_at INTO v_leg_rec
      FROM "TransportBooking" b
      JOIN "Trip" t ON t."organizationId" = b."carrierId" AND t."freightId" = b."freightId"
      WHERE b."listingId" = l.id AND b.status = 'CONFIRMED' AND t."deliveredAt" IS NOT NULL;

      INSERT INTO fie_lifecycle_events_v2 (
        event_key, tenant, listing_id, event_type, event_at, revision,
        leg_index, leg_count, source_key, is_repost_duplicate, is_demo,
        oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
        mode, vehicle, currency, quote_price, weight_kg, weight_known,
        category_norm, title_norm, product_code, category_code, product_label, classification_pending
      ) VALUES (
        'PARTIAL_DELIVERY:' || l.id::text || ':' || v_delivered_count::text,
        l."organizationId", l.id, 'PARTIAL_DELIVERY', v_leg_rec.del_at, l.version,
        v_delivered_count, v_leg_count, v_source_key, v_is_repost, v_is_demo,
        l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
        v_o_dist, v_d_dist, v_o_osb, v_d_osb,
        l.mode, l."vehicleType"::text, l.currency, l.price,
        v_alloc_kg, (v_alloc_kg IS NOT NULL),
        v_cat_norm, v_title_norm, v_prod_code, v_cat_code, v_prod_label, v_pending
      ) ON CONFLICT (event_key) DO NOTHING;
    ELSIF v_delivered_count = v_leg_count THEN
      SELECT max(t."deliveredAt") AS del_at INTO v_leg_rec
      FROM "TransportBooking" b
      JOIN "Trip" t ON t."organizationId" = b."carrierId" AND t."freightId" = b."freightId"
      WHERE b."listingId" = l.id AND b.status = 'CONFIRMED' AND t."deliveredAt" IS NOT NULL;

      IF v_leg_rec.del_at IS NOT NULL THEN
        INSERT INTO fie_lifecycle_events_v2 (
          event_key, tenant, listing_id, event_type, event_at, revision,
          leg_index, leg_count, source_key, is_repost_duplicate, is_demo,
          oc, dc, origin, destination, origin_district, destination_district, origin_osb, destination_osb,
          mode, vehicle, currency, quote_price, weight_kg, weight_known,
          category_norm, title_norm, product_code, category_code, product_label, classification_pending
        ) VALUES (
          'DELIVERED:' || l.id::text, l."organizationId", l.id, 'DELIVERED', v_leg_rec.del_at, l.version,
          v_leg_count, v_leg_count, v_source_key, v_is_repost, v_is_demo,
          l."originCountry", l."destinationCountry", l."originCity", l."destinationCity",
          v_o_dist, v_d_dist, v_o_osb, v_d_osb,
          l.mode, l."vehicleType"::text, l.currency, l.price,
          v_total_weight_kg, (v_total_weight_kg IS NOT NULL),
          v_cat_norm, v_title_norm, v_prod_code, v_cat_code, v_prod_label, v_pending
        ) ON CONFLICT (event_key) DO NOTHING;
      END IF;
    END IF;
  END IF;

  PERFORM fie_refresh_rollup_v2(l."organizationId");
END $$;

-- Triggers for incremental event capture and deletion propagation
CREATE OR REPLACE FUNCTION fie_trg_listing_v2() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Rows cascade automatically from MarketplaceListing FK; refresh rollup for deleted tenant
    PERFORM fie_refresh_rollup_v2(OLD."organizationId");
    RETURN OLD;
  END IF;
  PERFORM fie_sync_listing_v2(NEW.id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS fie_listing_sync_v2 ON "MarketplaceListing";
CREATE TRIGGER fie_listing_sync_v2
  AFTER INSERT OR UPDATE OR DELETE ON "MarketplaceListing"
  FOR EACH ROW EXECUTE FUNCTION fie_trg_listing_v2();

CREATE OR REPLACE FUNCTION fie_trg_bid_v2() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_listing_id uuid;
BEGIN
  v_listing_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."listingId" ELSE NEW."listingId" END;
  PERFORM fie_sync_listing_v2(v_listing_id);
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS fie_bid_sync_v2 ON "FreightBid";
CREATE TRIGGER fie_bid_sync_v2
  AFTER INSERT OR UPDATE OR DELETE ON "FreightBid"
  FOR EACH ROW EXECUTE FUNCTION fie_trg_bid_v2();

CREATE OR REPLACE FUNCTION fie_trg_booking_v2() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_listing_id uuid;
BEGIN
  v_listing_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."listingId" ELSE NEW."listingId" END;
  PERFORM fie_sync_listing_v2(v_listing_id);
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS fie_booking_sync_v2 ON "TransportBooking";
CREATE TRIGGER fie_booking_sync_v2
  AFTER INSERT OR UPDATE OR DELETE ON "TransportBooking"
  FOR EACH ROW EXECUTE FUNCTION fie_trg_booking_v2();

CREATE OR REPLACE FUNCTION fie_trg_trip_v2() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_rec record;
  v_freight_id uuid;
  v_org_id uuid;
BEGIN
  v_freight_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."freightId" ELSE NEW."freightId" END;
  v_org_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."organizationId" ELSE NEW."organizationId" END;
  FOR v_rec IN
    SELECT DISTINCT b."listingId" FROM "TransportBooking" b
    WHERE b."carrierId" = v_org_id AND b."freightId" = v_freight_id
  LOOP
    PERFORM fie_sync_listing_v2(v_rec."listingId");
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS fie_trip_sync_v2 ON "Trip";
CREATE TRIGGER fie_trip_sync_v2
  AFTER INSERT OR UPDATE OF status, "startedAt", "deliveredAt" OR DELETE ON "Trip"
  FOR EACH ROW EXECUTE FUNCTION fie_trg_trip_v2();

CREATE OR REPLACE FUNCTION fie_trg_trip_status_evt_v2() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_rec record;
BEGIN
  IF NEW.next = 'IN_TRANSIT' THEN
    FOR v_rec IN
      SELECT DISTINCT b."listingId"
      FROM "Trip" t
      JOIN "TransportBooking" b ON b."carrierId" = t."organizationId" AND b."freightId" = t."freightId"
      WHERE t.id = NEW."tripId"
    LOOP
      PERFORM fie_sync_listing_v2(v_rec."listingId");
    END LOOP;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS fie_trip_status_evt_sync_v2 ON "TripStatusEvent";
CREATE TRIGGER fie_trip_status_evt_sync_v2
  AFTER INSERT ON "TripStatusEvent"
  FOR EACH ROW EXECUTE FUNCTION fie_trg_trip_status_evt_v2();

-- Backfill existing published listings idempotently (no fabricated historical events)
DO $$
DECLARE
  v_id uuid;
BEGIN
  FOR v_id IN SELECT id FROM "MarketplaceListing" WHERE "publishedAt" IS NOT NULL LOOP
    PERFORM fie_sync_listing_v2(v_id);
  END LOOP;
END $$;
