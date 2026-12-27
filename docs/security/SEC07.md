# SEC-07 · Pilot marketplace integrity

## Progress and final report

Stacked on #79 at `09f334de3b72c541a3e04247d10229097d90ecc3`. Main was inspected separately at `9d56a07e2493c8f4a1cb72a89fe92f8f10309f86`. No concurrent development was incorporated. Code checkpoint `0edab94416c0f0a05ee8cca8ccb1c586920c63f5`. See the stacked PR for the documentation-inclusive HEAD, final hosted Quality and Security runs and independent review.

## Findings and evidence

Three High and one Medium addressed. Grouped by control in [FINDINGS](FINDINGS.md), mapped to [ASVS](ASVS_MATRIX.md). Paths below are relative to apps/api.

| ID | Evidence and impact | Change and regression |
| --- | --- | --- |
| SEC07-01 | src/marketplace-listings.ts:201, src/marketplace-bids.ts:113, src/marketplace-bookings.ts:195. A pilot flag or stale authority could allow unverified commitments. | Require current business verification on publication and both sides of trading. Reject shared actors. Re-read the selector's role, enabled account and current member decision including level 4 for carrier-capable selectors. test/marketplace.integration.test.ts:63,98,209–223 covers refusal and recovery. |
| SEC07-02 | src/marketplace-bids.ts:89, src/marketplace-bookings.ts:149. Reusing keys across commands or changing recorded terms could misrepresent consent. | Bind replay to command, tenant, party, version and terms. Compare canonical revisions on selection. prisma/migrations/202612270001_market_evidence/migration.sql:11 protects history and booking terms. test/marketplace.integration.test.ts:109,190–227 covers mutation, stale replay, competing selections and duplicate confirmation with one freight and no automatic finance entries. |
| SEC07-03 | src/organization-management.ts:117. Identity changes could leave stale trust in a different business. | Recheck session and fresh elevation. Invalidate previous verification and open an audited case within the same transaction. test/trust-requests.integration.test.ts:37,76–89 covers missing proof, unsolicited bank fields, forged signals, deduplication, self-review and independent review without automatic reinstatement. |
| SEC07-04 | src/marketplace-integrity.ts:16, src/marketplace-listings.ts:154,212. Revision bursts and repeat notifications could overload recipients. | One direct notice on first publication. Partial unique index permits reuse only after cancellation. test/marketplace.integration.test.ts:56,96,142,257–284 exercises cancellation, duplicates and both windows. |

The preliminary independent review led to four corrections included above. Publication requires business verification, dual-role selectors need the higher level, pause/resume cannot repeat direct notices and cancelled drafts release their freight link. PostgreSQL also needed an updated TrustRequest kind constraint for system signals.

## Boundaries

- Pilot defaults per actor across tenants in ten minutes are 15 listing or 30 bid revisions for review, 30 or 60 committed revisions for a hard limit. Retries of the original creation command do not spend another revision. Short synthetic counter seeds avoid load generation. These thresholds need operational calibration.
- Signals record reason and case reference in SecurityEvent and use TRUST_REQUESTED and the existing scoped human review queue. No automated fraud verdict, suspension, company approval or payout. An identity change requires new evidence. There is no external identity provider verification in this sprint.
- Trip assignment, ordered delivery and ePOD use existing access and stop sequencing. Consolidation exercises racing plans, independent proof, refusal, delivery and shared accounting. A foreign trip status write is denied. No public rating or payment-detail mutation route was identified. Fake reviews and bank fields are rejected. Pilot feedback confers no trading authority.
- Existing legal, verification and billing gates remain. Synthetic database fixtures explicitly supply business timestamps. Legacy isolated fixtures without any member review retain the prior isolated-only behavior. The downgrade case records actual synthetic level decisions.
- NO-GO persists for open trading, payments and production. Unverified areas include live company evidence, reviewer staffing, coordinated multi-account abuse, operational retention and privileged database administration. Preserve SEC-09 image, provenance, storage and key lifecycle blockers, existing exceptions and owner review. No dependency, policy, release or signing changes.

## Validation

Passed locally with the installed toolchain and ephemeral loopback PostgreSQL 17/PostGIS, synthetic seed and catalog. Commands from the repository root unless noted.

```text
pnpm --filter @freightos/contracts build
pnpm --filter api exec prisma generate
pnpm --filter api exec tsc --pretty false
pnpm --filter web exec tsc --noEmit --pretty false
pnpm --filter api exec eslint src/marketplace-*.ts src/organization-management.ts src/trust-security.ts src/trust-verification.ts test/marketplace.integration.test.ts test/trust-requests.integration.test.ts
pnpm --filter api exec prisma migrate deploy
# From apps/api in the isolated test environment
node --test --test-concurrency=1 dist/test/marketplace.integration.test.js dist/test/trust-requests.integration.test.js dist/test/billing.integration.test.js dist/test/verification.integration.test.js dist/test/matching.integration.test.js dist/test/consolidation.integration.test.js
```

One setup attempt stopped during catalog seed for an undetermined reason. The unchanged command succeeded on a fresh isolated database. Six integration tests passed with zero skips. The isolated run caught the old database kind constraint, cancelled-link uniqueness and a missing synthetic reviewer foreign key. All were corrected before submission. Hosted checks and independent review are recorded on the PR after push. No production tests, long load tests or external provider calls.
