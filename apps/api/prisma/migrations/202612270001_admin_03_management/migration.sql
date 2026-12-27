-- ADMIN-03 Forward Migration: closes A03-02 (ledger integrity/locks/deferred schedules/invoices),
-- A03-04 (authoritative transactional domain event capture triggers), A03-06 (legacy quantity sanitization),
-- and adds functional management center tables (goals, decisions, recommendations, scenarios, CRM, reports).
-- Preserves all applied migration checksums untouched.

-- ============================================================================
-- 1. A03-02: Corporate Ledger Integrity, Period Locks, Invoices, Deferred Schedules
-- ============================================================================
ALTER TABLE corp_journal_entries_v1
  ADD COLUMN IF NOT EXISTS payload_hash char(64),
  ADD COLUMN IF NOT EXISTS reason varchar(240),
  ADD COLUMN IF NOT EXISTS approved_by uuid;

-- Strict positive FX rate with mandatory provenance
ALTER TABLE corp_journal_entries_v1
  DROP CONSTRAINT IF EXISTS corp_je_fx_provenance_check;
ALTER TABLE corp_journal_entries_v1
  ADD CONSTRAINT corp_je_fx_provenance_check CHECK (
    fx_rate IS NULL OR (fx_rate > 0 AND fx_source IS NOT NULL AND fx_date IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS corp_period_locks_v1 (
  period_month date NOT NULL,
  currency char(3) NOT NULL,
  reason varchar(240) NOT NULL,
  locked_by uuid NOT NULL,
  approved_by uuid,
  locked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (period_month, currency)
);

CREATE TABLE IF NOT EXISTS corp_invoices_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(160) UNIQUE NOT NULL,
  direction varchar(12) NOT NULL CHECK (direction IN ('RECEIVABLE','PAYABLE')),
  invoice_no varchar(64) NOT NULL,
  counterparty_name varchar(160) NOT NULL,
  organization_id uuid REFERENCES "Organization"(id) ON DELETE SET NULL,
  issue_date date NOT NULL,
  due_date date NOT NULL,
  currency char(3) NOT NULL,
  net_amount numeric(20,4) NOT NULL CHECK (net_amount >= 0),
  vat_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  gross_amount numeric(20,4) NOT NULL CHECK (gross_amount = net_amount + vat_amount),
  collected_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (collected_amount >= 0),
  refunded_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  status varchar(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PARTIAL','PAID','REFUNDED','CANCELLED')),
  is_annual_prepayment boolean NOT NULL DEFAULT false,
  deferred_months int,
  evidence_ref varchar(160),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS corp_inv_date_status_idx ON corp_invoices_v1(issue_date DESC, status, currency);

CREATE TABLE IF NOT EXISTS corp_deferred_schedules_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES corp_journal_entries_v1(id) ON DELETE RESTRICT,
  recognition_month date NOT NULL,
  currency char(3) NOT NULL,
  amount numeric(20,4) NOT NULL CHECK (amount >= 0),
  recognized boolean NOT NULL DEFAULT false,
  recognized_at timestamptz,
  UNIQUE (entry_id, recognition_month)
);

-- Enforce balanced journal entries at TRANSACTION COMMIT (DB-level invariant!)
CREATE OR REPLACE FUNCTION corp_check_journal_balance_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_entry_id uuid;
  v_debit numeric(20,4);
  v_credit numeric(20,4);
  v_count int;
BEGIN
  v_entry_id := COALESCE(NEW.entry_id, OLD.entry_id);
  SELECT count(*)::int, coalesce(sum(debit), 0), coalesce(sum(credit), 0)
    INTO v_count, v_debit, v_credit
  FROM corp_journal_lines_v1 WHERE entry_id = v_entry_id;

  IF v_count < 2 OR v_debit <> v_credit OR v_debit <= 0 THEN
    RAISE EXCEPTION 'CORP_JOURNAL_UNBALANCED: entry % has lines=%, debit=%, credit=%', v_entry_id, v_count, v_debit, v_credit;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS corp_je_balance_trg_v1 ON corp_journal_lines_v1;
CREATE CONSTRAINT TRIGGER corp_je_balance_trg_v1
  AFTER INSERT OR UPDATE OR DELETE ON corp_journal_lines_v1
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION corp_check_journal_balance_v1();

-- Block writes into locked accounting periods
CREATE OR REPLACE FUNCTION corp_check_period_lock_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM corp_period_locks_v1
    WHERE period_month = date_trunc('month', NEW.entry_date)::date
      AND currency = NEW.currency
  ) THEN
    RAISE EXCEPTION 'CORP_PERIOD_LOCKED: % % is locked', date_trunc('month', NEW.entry_date)::date, NEW.currency;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS corp_je_lock_trg_v1 ON corp_journal_entries_v1;
CREATE TRIGGER corp_je_lock_trg_v1
  BEFORE INSERT OR UPDATE ON corp_journal_entries_v1
  FOR EACH ROW EXECUTE FUNCTION corp_check_period_lock_v1();

-- ============================================================================
-- 2. A03-04: Authoritative Transactional Domain Event Capture Triggers
--    Ordinary app mutations automatically record idempotent events (no manual POST!)
-- ============================================================================
CREATE OR REPLACE FUNCTION ade_capture_user_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'USER:' || NEW.id::text || ':' || CASE WHEN TG_OP = 'INSERT' THEN 'CREATED' ELSE 'UPDATED:' || coalesce((extract(epoch FROM NEW."updatedAt") * 1000)::bigint::text, '0') END,
    'USER',
    CASE WHEN TG_OP = 'INSERT' THEN 'USER_CREATED'
         WHEN NEW."disabledAt" IS NOT NULL AND OLD."disabledAt" IS NULL THEN 'USER_DISABLED'
         WHEN NEW."emailVerifiedAt" IS NOT NULL AND OLD."emailVerifiedAt" IS NULL THEN 'USER_VERIFIED'
         ELSE 'USER_UPDATED' END,
    NULL,
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    false, false, false,
    jsonb_build_object('verified', NEW."emailVerifiedAt" IS NOT NULL, 'disabled', NEW."disabledAt" IS NOT NULL)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_user_trg_v1 ON "User";
CREATE TRIGGER ade_user_trg_v1
  AFTER INSERT OR UPDATE OF "emailVerifiedAt", "disabledAt" ON "User"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_user_v1();

CREATE OR REPLACE FUNCTION ade_capture_org_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'ORG:' || NEW.id::text || ':' || CASE WHEN TG_OP = 'INSERT' THEN 'CREATED' ELSE 'UPDATED' END,
    'ORGANIZATION',
    CASE WHEN TG_OP = 'INSERT' THEN 'ORG_CREATED' ELSE 'ORG_UPDATED' END,
    NEW.id,
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    false, false, false,
    jsonb_build_object('currency', NEW.currency)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_org_trg_v1 ON "Organization";
CREATE TRIGGER ade_org_trg_v1
  AFTER INSERT ON "Organization"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_org_v1();

CREATE OR REPLACE FUNCTION ade_capture_vehicle_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, payload
  ) VALUES (
    'VEHICLE:' || NEW.id::text || ':' || NEW.status::text || ':' || TG_OP,
    'VEHICLE',
    CASE WHEN TG_OP = 'INSERT' THEN 'VEHICLE_REGISTERED'
         WHEN NEW."archivedAt" IS NOT NULL AND OLD."archivedAt" IS NULL THEN 'VEHICLE_ARCHIVED'
         ELSE 'VEHICLE_STATUS_CHANGED' END,
    NEW."organizationId",
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    false, false, false,
    jsonb_build_object('type', NEW.type::text, 'status', NEW.status::text)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_vehicle_trg_v1 ON "Vehicle";
CREATE TRIGGER ade_vehicle_trg_v1
  AFTER INSERT OR UPDATE OF status, "archivedAt" ON "Vehicle"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_vehicle_v1();

CREATE OR REPLACE FUNCTION ade_capture_listing_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_domain_events_v1 (
    idempotency_key, domain, event_type, organization_id, entity_id,
    occurred_at, provenance, is_demo, is_test, is_admin, currency, amount_numeric, payload
  ) VALUES (
    'FREIGHT:' || NEW.id::text || ':v' || NEW.version::text || ':' || NEW.status::text,
    'FREIGHT',
    'LISTING_' || NEW.status::text,
    NEW."organizationId",
    NEW.id::text,
    COALESCE(NEW."updatedAt", now()),
    'LIVE_TRANSACTIONAL',
    coalesce((NEW.terms->>'isDemo')::boolean, false),
    false, false,
    NEW.currency,
    NEW.price,
    jsonb_build_object('mode', NEW.mode, 'version', NEW.version)
  ) ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ade_listing_trg_v1 ON "MarketplaceListing";
CREATE TRIGGER ade_listing_trg_v1
  AFTER INSERT OR UPDATE OF status, version ON "MarketplaceListing"
  FOR EACH ROW EXECUTE FUNCTION ade_capture_listing_v1();

-- ============================================================================
-- 3. A03-06: Sanitize legacy unsupported actual quantities on PICKED_UP/DELIVERED
-- ============================================================================
UPDATE fie_lifecycle_events_v2
SET weight_kg = NULL,
    measured_weight_kg = NULL,
    weight_known = false,
    quantity_basis = 'UNKNOWN',
    provenance = 'EXPLICIT_CORRECTION'
WHERE event_type IN ('PICKED_UP','PARTIAL_DELIVERY','DELIVERED')
  AND quantity_basis <> 'MEASURED_EVIDENCE'
  AND (weight_kg IS NOT NULL OR weight_known = true);

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT tenant, (event_at AT TIME ZONE 'UTC')::date AS d
    FROM fie_lifecycle_events_v2
    WHERE provenance = 'EXPLICIT_CORRECTION'
  LOOP
    PERFORM fie_enqueue_bucket_v3(r.tenant, r.d, 'A03_06_LEGACY_SANITIZE');
  END LOOP;
END $$;

-- ============================================================================
-- 4. ADMIN-03 Management Center Tables
-- ============================================================================
CREATE TABLE IF NOT EXISTS admin_goals_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(160) NOT NULL,
  metric_key varchar(48) NOT NULL,
  period_month date NOT NULL,
  target_value numeric(20,4) NOT NULL,
  current_value numeric(20,4),
  unit varchar(24) NOT NULL,
  owner_id uuid NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','AT_RISK','ACHIEVED','CANCELLED')),
  note varchar(400),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_decisions_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(180) NOT NULL,
  context varchar(800) NOT NULL,
  rationale varchar(800) NOT NULL,
  expected_impact varchar(400),
  owner_id uuid NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','APPROVED','EXECUTED','REVIEWED','ARCHIVED')),
  review_date date,
  outcome_note varchar(600),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_recommendations_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_key varchar(64) UNIQUE NOT NULL,
  title varchar(180) NOT NULL,
  category varchar(32) NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  sample_size int NOT NULL DEFAULT 0,
  confidence varchar(12) NOT NULL CHECK (confidence IN ('LOW','MEDIUM','HIGH')),
  estimated_impact varchar(240),
  owner_id uuid,
  status varchar(16) NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','ACCEPTED','DISMISSED','COMPLETED')),
  outcome_note varchar(400),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_scenarios_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL,
  currency char(3) NOT NULL,
  assumptions jsonb NOT NULL,
  results jsonb NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_feature_requests_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(180) NOT NULL,
  description varchar(1000) NOT NULL,
  segment varchar(48) NOT NULL DEFAULT 'GENERAL',
  priority varchar(12) NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  votes int NOT NULL DEFAULT 1,
  status varchar(16) NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','REVIEWING','PLANNED','SHIPPED','DECLINED')),
  owner_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_saved_views_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name varchar(100) NOT NULL,
  workspace varchar(32) NOT NULL,
  filters jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_sv_user_idx ON admin_saved_views_v1(user_id, workspace);

CREATE TABLE IF NOT EXISTS admin_scheduled_reports_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(140) NOT NULL,
  report_type varchar(32) NOT NULL CHECK (report_type IN ('CEO_DAILY','FINANCE_MONTHLY','GROWTH_WEEKLY','OPS_QUALITY')),
  cadence varchar(16) NOT NULL CHECK (cadence IN ('DAILY','WEEKLY','MONTHLY')),
  format varchar(8) NOT NULL CHECK (format IN ('CSV','XLSX','PDF')),
  internal_only boolean NOT NULL DEFAULT true CHECK (internal_only = true),
  enabled boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
