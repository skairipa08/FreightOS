#!/bin/sh
# Fresh cluster bootstrap, after the vendor's PostGIS extension initialization.
(
set -eu
read_credential() {
  value="$(cat "/run/secrets/$1")"
  case "$value" in *[!a-fA-F0-9]*) exit 1;; esac
  test "${#value}" = 64 || exit 1
  printf %s "$value"
}
export MIGRATOR_SECRET="$(read_credential migrator)"
export RUNTIME_SECRET="$(read_credential runtime)"
export BACKUP_SECRET="$(read_credential reader)"
test -n "$MIGRATOR_SECRET" && test -n "$RUNTIME_SECRET" && test -n "$BACKUP_SECRET" || exit 1
for secret in "$MIGRATOR_SECRET" "$RUNTIME_SECRET" "$BACKUP_SECRET"; do
  test "$secret" != "$POSTGRES_PASSWORD"
done
test "$RUNTIME_SECRET" != "$MIGRATOR_SECRET"
test "$RUNTIME_SECRET" != "$BACKUP_SECRET"
test "$MIGRATOR_SECRET" != "$BACKUP_SECRET"
psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
BEGIN;
SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
SET LOCAL password_encryption = 'scram-sha-256';
\getenv migration MIGRATOR_SECRET
\getenv runtime RUNTIME_SECRET
\getenv reader BACKUP_SECRET
CREATE ROLE fos_migrate LOGIN PASSWORD :'migration';
CREATE ROLE fos_api LOGIN PASSWORD :'runtime';
CREATE ROLE fos_backup LOGIN PASSWORD :'reader';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO fos_migrate, fos_api, fos_backup;
GRANT CREATE ON DATABASE :"DBNAME" TO fos_migrate;
GRANT USAGE, CREATE ON SCHEMA public TO fos_migrate;
GRANT USAGE ON SCHEMA public TO fos_api, fos_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE fos_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO fos_api;
ALTER DEFAULT PRIVILEGES FOR ROLE fos_migrate IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO fos_api;
ALTER DEFAULT PRIVILEGES FOR ROLE fos_migrate IN SCHEMA public GRANT SELECT ON TABLES TO fos_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE fos_migrate IN SCHEMA public GRANT SELECT ON SEQUENCES TO fos_backup;
ALTER ROLE fos_backup SET default_transaction_read_only = on;
COMMIT;
SQL
)
