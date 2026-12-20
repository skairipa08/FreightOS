BEGIN;
ALTER TABLE "TrustRequest"
  ADD CONSTRAINT "TrustRequest_kind_v2_check"
  CHECK (kind IN ('ACCESS', 'EXPORT', 'CLOSURE', 'VULNERABILITY', 'PILOT_FEEDBACK'));
ALTER TABLE "TrustRequest" DROP CONSTRAINT "TrustRequest_kind_check";
COMMIT;
