#!/bin/sh
set -eu

BACKUP_DIR="${1:?Kullanim: restore-drill.sh /backups/<TIMESTAMP>}"
DRILL_DB="${DRILL_DB:-freightos_restore_drill}"

(
  cd "${BACKUP_DIR}"
  sha256sum -c SHA256SUMS
)

createdb "${DRILL_DB}"
trap 'dropdb --if-exists "${DRILL_DB}"' EXIT

pg_restore --no-owner --no-privileges --dbname="${DRILL_DB}" "${BACKUP_DIR}/database.dump"

MIGRATION_COUNT="$(psql -Atqc 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL' "${DRILL_DB}")"
echo "RESTORE_DRILL_OK migrations=${MIGRATION_COUNT} backup=${BACKUP_DIR}"
