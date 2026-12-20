#!/bin/sh
set -eu

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET_DIR="/backups/${STAMP}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

mkdir -p "${TARGET_DIR}"
umask 077

pg_dump --format=custom --no-owner --no-privileges --file="${TARGET_DIR}/database.dump"
tar -C /data/private-documents -czf "${TARGET_DIR}/private-documents.tar.gz" .

(
  cd "${TARGET_DIR}"
  sha256sum database.dump private-documents.tar.gz > SHA256SUMS
)

find /backups -mindepth 1 -maxdepth 1 -type d -mtime +"${RETENTION_DAYS}" -exec rm -rf {} +
echo "BACKUP_OK ${STAMP}"
