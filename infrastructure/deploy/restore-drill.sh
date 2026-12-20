#!/bin/sh
set -eu

BACKUP_DIR="${1:?Kullanim: restore-drill.sh /backups/<TIMESTAMP>}"
DRILL_DB="${DRILL_DB:-freightos_restore_drill}"
DRILL_DOCS_DIR="$(mktemp -d)"

cleanup() {
  dropdb --if-exists "${DRILL_DB}" || true
  rm -rf "${DRILL_DOCS_DIR}"
}
trap cleanup EXIT

(
  cd "${BACKUP_DIR}"
  sha256sum -c SHA256SUMS
)

createdb "${DRILL_DB}"
pg_restore --no-owner --no-privileges --dbname="${DRILL_DB}" "${BACKUP_DIR}/database.dump"

MIGRATION_COUNT="$(psql -Atqc 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL' "${DRILL_DB}")"
POSTGIS_VERSION="$(psql -Atqc 'SELECT PostGIS_Version()' "${DRILL_DB}" 2>/dev/null || echo 'MISSING')"

tar -C "${DRILL_DOCS_DIR}" -xzf "${BACKUP_DIR}/private-documents.tar.gz"
DOC_COUNT="$(find "${DRILL_DOCS_DIR}" -type f | wc -l | tr -d ' ')"

echo "RESTORE_DRILL_OK migrations=${MIGRATION_COUNT} postgis=${POSTGIS_VERSION} docs=${DOC_COUNT} backup=${BACKUP_DIR}"
