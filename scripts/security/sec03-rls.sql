-- Disposable database only. Reuse the same physical session across transactions.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'sec03_rls_fixture' THEN
    RAISE EXCEPTION 'Dedicated SEC-03 fixture database required';
  END IF;
END $$;
CREATE ROLE sec03_reader NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE TABLE fixture_rows (tenant text NOT NULL, amount numeric(16,2) NOT NULL);
INSERT INTO fixture_rows VALUES ('north', 11.11), ('south', 22.22);
ALTER TABLE fixture_rows ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_rows ON fixture_rows
  USING (tenant = current_setting('fixture.tenant', true))
  WITH CHECK (tenant = current_setting('fixture.tenant', true));
GRANT SELECT, INSERT ON fixture_rows TO sec03_reader;
SET ROLE sec03_reader;
BEGIN;
SET LOCAL fixture.tenant = 'north';
DO $$ BEGIN
  IF (SELECT array_agg(amount) FROM fixture_rows) IS DISTINCT FROM ARRAY[11.11] THEN
    RAISE EXCEPTION 'North scope failed';
  END IF;
  BEGIN
    INSERT INTO fixture_rows VALUES ('south', 1);
    RAISE EXCEPTION 'Foreign row accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
COMMIT;
DO $$ BEGIN
  IF EXISTS (SELECT FROM fixture_rows) THEN RAISE EXCEPTION 'Scope survived commit'; END IF;
END $$;
BEGIN;
SET LOCAL fixture.tenant = 'south';
DO $$ BEGIN
  IF (SELECT array_agg(amount) FROM fixture_rows) IS DISTINCT FROM ARRAY[22.22] THEN
    RAISE EXCEPTION 'South scope failed';
  END IF;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT FROM fixture_rows) THEN RAISE EXCEPTION 'Scope survived rollback'; END IF;
END $$;
