# SEC-02 identity and session review

Stacked on accepted 854b2cdf647e8c1fa7a04ee878173b7c34bf31d5 (PR #56). Fetched main 484ba73e5bbc0b28848c4d40538d1649c49a0d54 is already an ancestor. Review the stacked PR checks at the exact published head. No production changes or main policy edits.

## Trust boundaries

- Browser requests use strict HttpOnly cookies with production Secure and scoped paths. Mutation middleware requires a configured Origin. Request logs record method, status and request ID. Account events use opaque identifiers. No raw login payloads, QR material or recovery values belong in logs.
- Argon2id uses 19456 KiB, two passes and one lane with library salts. Unknown logins perform dummy verification. Registration and recovery return generic acknowledgements. Mail transport latency remains unmeasured. Reset tokens have 30 minutes, verification tokens 24 hours. Both require correct purpose, expiry and atomic consumption. Reset ends all sessions and leaves enrolled MFA enforced.
- Login is distinct from ten-minute privileged elevation. Only eligible verified platform administrators can enroll. All enrolled accounts need password plus factor on subsequent login. AES-256-GCM uses a 32-byte key, 12-byte random nonce, 20-byte seed, 16-byte tag and user ID as associated data. The existing 48-byte envelope stays compatible. Recovery consumes one of eight hashed codes and revokes other sessions. Deployment owners must inject a stable dedicated random key and protect backups. Never regenerate it on restart.
- Login, elevation and password change rotate bearer tokens. The database migration revokes pre-existing sessions of enrolled users. Concurrent sessions are allowed without a fixed cap. Absolute lifetime is eight hours. A 30-minute API inactivity deadline uses writes at most once per minute. Other background API requests may extend it. Password change checks the current password and requires an enrolled user's session to be under ten minutes old. Membership is resolved each request. Role changes clear elevations and approvals. Closure revokes sessions.
- Invitation acceptance binds the email and consumes once. Driver grants rotate one session per successful exchange within the configured count. Public tracking remains a reusable bearer capability until expiry or revocation (documents.ts:1398). Link leakage in external browser or proxy logs remains untested.
- Production limits per 15 minutes use PostgreSQL and the existing local layer. Login has 10 attempts per peer and per email. Other account, security and driver exchanges share 30 per peer with 10 per supplied email. Forwarded addresses are untrusted. A shared proxy can exhaust the peer budget. Validate topology and client attribution before production. Database errors fail closed. No customer or production inputs used.

## Reproducible evidence

- pnpm --filter @freightos/contracts build, pnpm --filter api exec tsc and pnpm --filter web exec tsc --noEmit succeeded. Targeted lint found an unused import, removed and rechecked.
- node --test apps/api/dist/test/unit.test.js passed 7. In apps/api after isolated PostGIS migration, synthetic seed and catalog seed, node --test --test-concurrency=1 dist/test/accounts.integration.test.js dist/test/security.integration.test.js dist/test/pr05.integration.test.js dist/test/integration.test.js passed 17. Focused security, pr05 and billing run passed 4. Final accounts run passed 5. Overlapping counts are separate runs. Initial setup rejected workspace-local mail and lacked catalog data. Corrected with temporary external directories and the standard seed. Owned database fixtures removed.
- python scripts/security/test-gates.py passed 5. Saved external and Valhalla reports replayed with 385 reviewed findings, all release-blocking. Caddy's unversioned Go main module is accepted only alongside inventory on its named image. SEC01-EX01 unchanged.
- Reviewed Semgrep bytes stored read-only at .sec00/snapshots/<SHA256>/semgrep-rules.yaml with scripts/security/semgrep-rules.sha256. The [license](https://semgrep.dev/legal/rules-license/) restricts redistribution. Hosted CI without the private copy fetches the registry and requires byte identity. Upstream drift will stop CI. No rules embedded in public history.
- See [ledger](FINDINGS.md), [individual ASVS coverage](ASVS_MATRIX.md) and [release blockers](SEC09_RELEASE_BLOCKERS.md). Independent acceptance pending. No SEC-03 work.

## Validation correction

At bce10f07937084e07cdad1d36d4ef6bbf21627e7 Security passed. Quality reached the document quarantine integration test, which temporarily switches NODE_ENV for the quarantine decision. Reading that mutable variable again for authentication denied the synthetic session with 401 before the expected quarantine 403. Identity checks and rotated cookie flags now use validated startup configuration. The original test and production restrictions are unchanged. API compilation, targeted ESLint and 17 tests passed with node --test --test-concurrency=1 dist/test/documents.integration.test.js dist/test/accounts.integration.test.js dist/test/security.integration.test.js in the isolated fixture. See PR checks for the corrected revision.

## SEC-02-FIX

[Review corrections, updated policy and tests](SEC02_FIX.md) supersede the earlier activity, factor replacement, password and ingress descriptions above.
