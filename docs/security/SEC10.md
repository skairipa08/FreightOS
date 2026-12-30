# SEC-10 incident runbook and progress

Base #82 `2403582f339d62b80ce1694ba40a04fcbc74e0eb`. Code `e61d4f2ce44e2a143fceb53ae0d9d091aa556622`. SEC-09 review found no material regression. Preserve NO-GO and all inherited prerequisites. See the stacked PR for the documentation-inclusive SHA, independent review and CI.

## Triage

Within a 60-second window, five access denials for one actor or three refund/reversal attempts for one actor in one organization trigger a review ticket in the private log. Denials before membership resolution use a separate actor-only counter. Payment signals require a resolved organization. Correlation keys stay in process memory with a maximum of 4,096 entries. The existing global alerts remain independent.

For REPEATED_DENIAL and PAYMENT_ADJUSTMENTS, match the request ID against the authorized audit trail and confirm the committed outcome before taking action. These signals neither establish fraud nor suspend an account.

Is a user losing access, is a privileged or financial change unexpected, or is quarantine failing? Filter the private JSON stream by security.alert and category, then join security.observed by server requestId and time to authorized audit records. Observations can precede rollback. Verify committed state with a scoped incident operator before attributing actions. Do not forward raw records, scan details or identifiers to tickets. Open a redacted incident with UTC interval, category, count, environment and evidence custodian.

Per process, one alert per category per 60 seconds, fixed one-minute counting windows. Proposed synthetic defaults favor single high-impact events and bursts for ordinary actions. They count observations including export lifecycle stages, not distinct people or completed operations. No automated lockouts. Counters reset on restart.

| Category | Threshold | Response |
|---|---:|---|
| quarantine | 1 | Page security. Keep infected files isolated, verify no share, preserve digest and re-scan only with fresh signatures. |
| audit_failure | 1 | Page operations. Check audit writer privileges and DB health. Pause affected writes through approved controls if evidence is missing. |
| auth / denial | 5 each | Ticket identity team. Check login/MFA failures or denied scope. Revoke affected sessions, rotate compromised credentials and verify prior proof fails. |
| privilege | 1 | Confirm elevation, role change, factor recovery or session revocation with account owner. Remove unauthorized grants and invalidate sessions. |
| export / finance | 10 / 20 | Check recipient and authorization, stop unauthorized transfer. Reconcile ledger totals, preserve entries and use reviewed reversals only. |
| provider | 3 | Check SMS failures, scanner quarantine or unavailable routing. Keep fallback closed, rotate affected provider key with owner and verify old access revoked. |

Escalate confirmed exposure immediately to security and privacy owners. Preserve evidence under legal hold. After containment restore an isolated clean generation per SEC09, verify roles, financial decimals and document hashes, obtain owner authorization before resumption and record follow-up. Never restore compromised keys or sessions into service.

## Access and gaps

Deployment and offline restore revoke API update/delete on both event tables. AuditLog permits insert and returning ID only. SecurityEvent reads still support scoped account alerts and device checks. Privileged owners, backups, forged inserts by a compromised writer and actor FK changes remain outside this protection. Review existing grants before rollout. Proposed 30 days restricted hot logs, 180 days encrypted immutable audit archive subject to legal approval, weekly access review and audited expiry after holds. No automatic purge. Keep device and approval state separate from retention deletion.

BLOCKED before pilot — nominate primary and backup on-call, privacy officer and evidence custodian. Approve destinations, secure central forwarding, cross-replica aggregation, clock health, collector loss detection, immutable storage, retention and escalation acknowledgement. No external notifications or live key rotation. Pino and existing health rules suffice locally. Defer CrowdSec until ingress attribution, Falco until host sensor approval, Wazuh until a managed collector is selected and OpenBao until key custody is assigned.

## Evidence

- `pnpm --filter api exec tsc && pnpm --filter api exec node --test dist/test/security-monitor.unit.test.js dist/test/documents.unit.test.js` passed 10 tests after independent review. All six previously direct AuditLog writes now share the monitored helper. Injected driver, export and billing write failures rethrow the original error and emit one deduplicated warning. In-memory Pino channel verified all eight thresholds, redaction, deduplication and rearming.
- `DRILL_WEB_IMAGE=freightos-sec01-web:local DRILL_POSTGIS_IMAGE=freightos-security-postgis:fix3 DRILL_API_IMAGE=freightos-sec01-api:local python scripts/security/recovery-drill.py` passed with local images in 38 seconds excluding teardown, 37 migrations, prohibited reads and mutation checks before and after restore, wrong key, tamper, document and decimal rollback.
- Quality runs accounts.integration.test.ts for synthetic revoke-others, reset race, rejection of old credentials, password rotation and logout. Security repeats recovery with current images. Real incident delivery and operational recovery remain untested.
