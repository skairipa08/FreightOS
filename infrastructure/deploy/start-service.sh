#!/bin/sh
set -eu
umask 077
case "$1" in
  migrate) role=fos_migrate; file=migrator ;;
  api) role=fos_api; file=runtime ;;
  *) exit 2 ;;
esac
password="$(cat "/run/secrets/$file")"
case "$password" in *[!a-fA-F0-9]*) exit 1;; esac
test "${#password}" = 64
export DATABASE_URL="postgresql://$role:$password@database:5432/$POSTGRES_DB?schema=public"
if [ "$1" = migrate ]; then
  ./apps/api/node_modules/.bin/prisma migrate deploy --schema apps/api/prisma/schema.prisma
  printf '%s\n' 'REVOKE ALL ON TABLE public._prisma_migrations FROM fos_api; REVOKE UPDATE, DELETE ON public."SecurityEvent" FROM fos_api; REVOKE ALL ON public."AuditLog" FROM fos_api; GRANT INSERT, SELECT (id) ON public."AuditLog" TO fos_api;' |
    ./apps/api/node_modules/.bin/prisma db execute --stdin --schema apps/api/prisma/schema.prisma
  exit $?
fi
SECURITY_MFA_KEY="$(cat /run/secrets/mfa)"
export SECURITY_MFA_KEY
test "${#SECURITY_MFA_KEY}" = 64
test "$SECURITY_MFA_KEY" != "$password"
# A provider bundle is data, never sourced as a shell program.
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    ''|'#'*) continue ;;
    HERE_API_KEY=*|PTV_API_KEY=*|CUSTOM_ROUTING_API_KEY=*|RESEND_API_KEY=*|EMAIL_WEBHOOK_TOKEN=*|EMAIL_WEBHOOK_SIGNING_KEY=*|TWILIO_AUTH_TOKEN=*|NETGSM_PASSWORD=*) export "$line" ;;
    *) echo 'Unsupported provider secret name' >&2; exit 1 ;;
  esac
done < /run/secrets/providers
for name in BILLING_ADMIN_USER_IDS ROUTING_PRIMARY_PROVIDER ROUTING_FALLBACK_PROVIDER CUSTOM_ROUTING_BASE_URL MET_NORWAY_CONTACT EMAIL_FROM_ADDRESS EMAIL_WEBHOOK_URL NETGSM_USERCODE NETGSM_MSGHEADER TWILIO_ACCOUNT_SID TWILIO_FROM_NUMBER PROVIDER_UNIT_COST_CURRENCY PROVIDER_UNIT_COST_ROUTING_MINOR PROVIDER_UNIT_COST_TRAFFIC_MINOR PROVIDER_UNIT_COST_WEATHER_MINOR PROVIDER_UNIT_COST_SMS_MINOR PROVIDER_UNIT_COST_EMAIL_MINOR PROVIDER_UNIT_COST_STORAGE_MINOR; do
  if [ -z "$(printenv "$name")" ]; then unset "$name"; fi
done
exec node apps/api/dist/src/main.js
