-- ADMIN-06: Minimal append-only membership history ledger for reliable growth & role-change reporting.
-- Preserves all existing migrations and NEVER fabricates past join/leave timestamps.

CREATE TABLE IF NOT EXISTS admin_membership_history_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type varchar(24) NOT NULL CHECK (event_type IN ('BASELINE_SNAPSHOT', 'JOINED', 'ROLE_CHANGED', 'LEFT')),
  user_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  role varchar(24),
  previous_role varchar(24),
  is_demo boolean NOT NULL DEFAULT false,
  is_test boolean NOT NULL DEFAULT false,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS amh_occurred_idx ON admin_membership_history_v1 (occurred_at DESC);
CREATE INDEX IF NOT EXISTS amh_org_occurred_idx ON admin_membership_history_v1 (organization_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS amh_user_occurred_idx ON admin_membership_history_v1 (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS amh_type_occurred_idx ON admin_membership_history_v1 (event_type, occurred_at DESC);

-- Prevent mutation or deletion of historical membership records (append-only invariant).
CREATE OR REPLACE FUNCTION amh_prevent_mutation_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'MEMBERSHIP_HISTORY_APPEND_ONLY: % is forbidden on admin_membership_history_v1', TG_OP;
END $$;

DROP TRIGGER IF EXISTS amh_immutable_trg_v1 ON admin_membership_history_v1;
CREATE TRIGGER amh_immutable_trg_v1
  BEFORE UPDATE OR DELETE ON admin_membership_history_v1
  FOR EACH ROW EXECUTE FUNCTION amh_prevent_mutation_v1();

-- Capture JOINED / ROLE_CHANGED / LEFT events automatically from OrganizationMembership.
CREATE OR REPLACE FUNCTION amh_capture_membership_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_is_test boolean := ade_env_is_test_v1();
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO admin_membership_history_v1 (event_type, user_id, organization_id, role, previous_role, is_demo, is_test, occurred_at)
    VALUES ('JOINED', NEW."userId", NEW."organizationId", NEW."role"::text, NULL, false, v_is_test, now());
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW."role" IS DISTINCT FROM OLD."role" THEN
      INSERT INTO admin_membership_history_v1 (event_type, user_id, organization_id, role, previous_role, is_demo, is_test, occurred_at)
      VALUES ('ROLE_CHANGED', NEW."userId", NEW."organizationId", NEW."role"::text, OLD."role"::text, false, v_is_test, now());
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO admin_membership_history_v1 (event_type, user_id, organization_id, role, previous_role, is_demo, is_test, occurred_at)
    VALUES ('LEFT', OLD."userId", OLD."organizationId", NULL, OLD."role"::text, false, v_is_test, now());
    RETURN OLD;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS amh_capture_membership_trg_v1 ON "OrganizationMembership";
CREATE TRIGGER amh_capture_membership_trg_v1
  AFTER INSERT OR UPDATE OR DELETE ON "OrganizationMembership"
  FOR EACH ROW EXECUTE FUNCTION amh_capture_membership_v1();

-- Clearly labeled one-time baseline snapshot of existing memberships (never pretends to be past join dates).
INSERT INTO admin_membership_history_v1 (event_type, user_id, organization_id, role, previous_role, is_demo, is_test, occurred_at)
SELECT 'BASELINE_SNAPSHOT', m."userId", m."organizationId", m."role"::text, NULL, false, ade_env_is_test_v1(), now()
FROM "OrganizationMembership" m
WHERE NOT EXISTS (
  SELECT 1 FROM admin_membership_history_v1 h
  WHERE h.event_type = 'BASELINE_SNAPSHOT'
    AND h.user_id = m."userId"
    AND h.organization_id = m."organizationId"
);
