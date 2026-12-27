#!/bin/sh
# Only consume the authenticated bundle from recovery.mjs in an empty offline drill.
set -eu
umask 077
test "$POSTGRES_DB" = freightos_restore_drill
test ! -e /proc/net/route || test "$(wc -l < /proc/net/route)" -le 1
stage="$(mktemp -d)"
cd "$stage"
tar -xf - SHA256SUMS database.dump documents.sha256 documents.tar.gz
sha256sum -c SHA256SUMS >/dev/null
case "$1" in
  database)
    test "$(id -u)" = 70
    export PGHOST=/var/run/postgresql PGDATABASE=freightos_restore_drill PGUSER=fos_migrate
    test "$(psql -XAtqc "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tableowner=current_user")" = 0
    pg_restore --single-transaction --exit-on-error --schema=public --no-owner --no-privileges -d "$PGDATABASE" database.dump
    psql -X -v ON_ERROR_STOP=1 -c 'REVOKE ALL ON TABLE public._prisma_migrations FROM fos_api; REVOKE UPDATE, DELETE ON public."SecurityEvent" FROM fos_api; REVOKE ALL ON public."AuditLog" FROM fos_api; GRANT INSERT, SELECT (id) ON public."AuditLog" TO fos_api; REVOKE ALL ON FUNCTION public.sec95_maubymonth(text[], date, date, text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.sec95_maubymonth(text[], date, date, text) TO fos_api; REVOKE ALL ON FUNCTION public.sec95_newvsreturningbymonth(text[], date, date, text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.sec95_newvsreturningbymonth(text[], date, date, text) TO fos_api; REVOKE ALL ON FUNCTION public.sec95_cohortrows(text[], date, date, text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.sec95_cohortrows(text[], date, date, text) TO fos_api; REVOKE ALL ON FUNCTION public.sec95_activeloginstats(timestamptz, timestamptz, timestamptz, text[], text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.sec95_activeloginstats(timestamptz, timestamptz, timestamptz, text[], text) TO fos_api;' >/dev/null
    count="$(psql -XAtqc 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')"
    test "$count" -gt 0
    psql -XAtqc 'SELECT postgis_lib_version()'
    echo "RESTORED_DATABASE migrations=$count" ;;
  documents)
    test "$(id -u)" = 1000
    mkdir /backups/restored
    cd /backups/restored
    tar -xzf "$stage/documents.tar.gz"
    if test -s "$stage/documents.sha256"; then sha256sum -c "$stage/documents.sha256" >/dev/null; fi
    test -n "$FOS_ENV"
    test "$(cat .fos-environment)" = "$FOS_ENV"
    test "$(find . -type f | wc -l)" -eq "$(wc -l < "$stage/documents.sha256")"
    echo RESTORED_DOCUMENTS ;;
  *) exit 2 ;;
esac
