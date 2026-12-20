#!/bin/sh
set -eu

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
EPOCH="$(date -u +%s)"
TARGET_DIR="/backups/${STAMP}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
METRIC_DIR="${BACKUP_METRIC_DIR:-/backups}"

mkdir -p "${TARGET_DIR}"
umask 077

pg_dump --format=custom --no-owner --no-privileges --file="${TARGET_DIR}/database.dump"
tar -C /data/private-documents -czf "${TARGET_DIR}/private-documents.tar.gz" .

(
  cd "${TARGET_DIR}"
  sha256sum database.dump private-documents.tar.gz > SHA256SUMS
)

# Emit node_exporter textfile metric for FreightOSBackupStale alert rule.
if [ -d "${METRIC_DIR}" ]; then
  TMP_METRIC="${METRIC_DIR}/.freightos_backup.prom.$$"
  {
    echo "# HELP freightos_last_backup_timestamp_seconds Unix epoch of last completed FreightOS backup."
    echo "# TYPE freightos_last_backup_timestamp_seconds gauge"
    echo "freightos_last_backup_timestamp_seconds ${EPOCH}"
  } > "${TMP_METRIC}"
  mv "${TMP_METRIC}" "${METRIC_DIR}/freightos_backup.prom"
fi

find /backups -mindepth 1 -maxdepth 1 -type d -mtime +"${RETENTION_DAYS}" -exec rm -rf {} +
echo "BACKUP_OK ${STAMP}"
