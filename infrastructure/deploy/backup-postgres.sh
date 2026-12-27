#!/bin/sh
# Invoked only through recovery.mjs with writers quiesced. stdout is binary.
set -eu
umask 077
test "$PGUSER" = fos_backup
test "$PGHOST" = database
test "$FOS_WRITERS_STOPPED" = yes
test ! -t 1
export PGPASSWORD="$(cat /run/secrets/reader)"
test -n "$PGPASSWORD"
test -n "$FOS_ENV"
test -f /data/private-documents/.fos-environment
test ! -L /data/private-documents/.fos-environment
test "$(cat /data/private-documents/.fos-environment)" = "$FOS_ENV"
cd /work
pg_dump --no-owner --no-privileges --format=custom --schema=public --exclude-table=public.spatial_ref_sys --file=database.dump
unset PGPASSWORD
pg_restore --list database.dump >/dev/null
cd /data/private-documents
find . ! -type f ! -type d -print > /work/unsafe
test ! -s /work/unsafe
find . -type f -exec sha256sum '{}' + > /work/documents.sha256
tar -czf /work/documents.tar.gz .
cd /work
sha256sum database.dump documents.sha256 documents.tar.gz > SHA256SUMS
tar -cf - SHA256SUMS database.dump documents.sha256 documents.tar.gz
