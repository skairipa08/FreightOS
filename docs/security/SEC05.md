# SEC-05 financial and database integrity

Base PR #75 at 729e19f80e760bf269b00e722bc9fa7841af863a. Main 2826ee7376e62f5d3b221d2c31a98d29cd56da07 stayed separate. Code checkpoint 954264ebd33739a744ad4858af037b1920642fcf. The PR records final hosted checks and review by SHA.

## Progress and scope

1. Reviewed the previous handoff and pricing inventory. No outstanding SEC-04 code correction. Kept scanner policies and financial pricing unchanged.
2. Traced quote revenue from listing or freight in finance-estimates.ts, server-calculated lines and frozen estimates, ledger quantities and reversals, reconciliation, subscription catalog versions and entitlements in billing.ts, and calibration approval. Existing tests cover immutable history, missing FX and costs, duplicate charges, stale offers and quota races.
3. Applied [six corrections](FINDINGS.md) and [control checks](ASVS_MATRIX.md). Preliminary independent review identified pending legacy jobs, incomplete trip previews and ambiguous decimal text. Added regressions for all three.

## Local evidence

- Built contracts and CPIE with pnpm --filter @freightos/contracts build and pnpm --filter @freightos/cpie build. Ran pnpm --filter api exec tsc --pretty false and targeted ESLint. Local tests preceded final validation message edits.
- pnpm --filter api exec node --test dist/test/cpie.test.js dist/test/pr06.unit.test.js dist/test/billing.unit.test.js dist/test/pilot.unit.test.js passed 25/25. The initial root invocation missed the billing fixture and was repeated from the package.
- node scripts/security/sec05-properties.cjs with existing fast-check 5.0.1 passed 5,000 integer-oracle comparisons at seed 260005.
- Docker disconnected after migration. Removed only the verified owned container when reachable. Used isolated native PostgreSQL 17 on loopback, initialized PostGIS before migration after a missing geometry type on first attempt. Ran pnpm --filter api exec prisma migrate deploy, synthetic seed and catalog fixtures, then from apps/api ran node --test --test-concurrency=1 dist/test/pr05.integration.test.js dist/test/pr06.integration.test.js dist/test/finance.integration.test.js dist/test/pilot.integration.test.js dist/test/billing.integration.test.js. Passed 14/14. Expanded import and direct constraint tests and reran the first two files, 8/8 passed.
- Both runs stopped the private cluster, copied it into a fresh directory, restarted that copy and compared counts, numeric checksums and both constraint names. Latest restored snapshot matched four payments and seven ledger rows. Checksums do not represent combined currency totals. Transaction rollback was verified with an injected audit failure. Direct SQL constraints were exercised through Prisma. No pgTAP or production access.

## Review and release limits

The migration applies both checks atomically and fails on incompatible history. Before rollout, owners must reconcile historical invalid FX and older noncanonical ledger JSON. No financial history was rewritten. Re-preview pending finance files with a new key. Use explicit currency, document and collection fields for revenue. Use a decimal comma for ambiguous three-place text. PENALTY and OTHER lack an approved ledger mapping and require manual classification. No automatic conversion or source verification against live providers.

Restore only into a separate cluster and verify reconciliation before switching. No live rollback, failover or historical backfill tested. Retain owner review, signature readiness, provenance, image dispositions and all SEC-09 NO-GO conditions. No merge or deployment.
