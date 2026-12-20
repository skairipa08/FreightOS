# Sprint 11.5.3 release gate · 13 December 2026

## Revision and scope

The entry checkout D:/FreightOS remains on sprint/08.5-matching-hardening at 2a4954bdcf7b875ef9db106a823ddf3feb1111e0. The existing codex/sprint-11.5.3 worktree started at codex/sprint-11.5.2, 51ea10361891b4c3cb7335b40d2f42c0689c51cc. [Draft PR #13](https://github.com/skairipa08/FreightOS/pull/13) targets that baseline. Resolve the closure revision with `git rev-parse 'codex/sprint-11.5.3^{/docs: record Sprint 11.5.3 release evidence}'`.

[Run 49112868639](https://github.com/skairipa08/FreightOS/actions/runs/49112868639) failed in tests/e2e/matching.spec.ts:104:89 and tests/e2e/pilot-readiness.spec.ts:96:78. Sprint 11.5.1 moved the comparison heading and leg costs inside a closed native details element. The shared marketplace-matching.tsx still renders the TR/EN/DE labels and incremental result. fb99e25 opens Cost comparison, allows the missing-input suffix, scopes both assertions and checks loaded cost too. No timeouts, skips, calculation or translation changes.

## Quality evidence

| Gate | VERIFIED_LOCAL on Windows |
|---|---|
| Targeted Chromium first | 2/2, included in the public suite |
| pnpm lint | 2/2 tasks, two existing TanStack Table compiler warnings |
| pnpm build | 7/7 after stopping the API that held Prisma's DLL |
| pnpm typecheck | 12/12 tasks |
| pnpm test | 93/93 |
| pnpm test:e2e | 25/25 |
| pnpm test:integration | 44/44 across 11 files |
| pnpm test:migration | 17 migrations on clean schema and staged Sprint 03 through 11.5 upgrade, including legacy trip and assignment checks |
| pnpm test:e2e:backend | 8/8 |

Final runs had zero failures and zero skips. Browser processes warned about NO_COLOR with FORCE_COLOR. Disposable PostgreSQL 17 ran on loopback port 55153 and was stopped. Local PostGIS was absent. The first integration attempt returned 500 at marketplace.integration.test.ts:122 on message reread. The first backend suite passed 7/8, with finance.spec.ts:171 missing the unpaid label after a confirmed UNPAID response. The targeted traced finance case and both affected full suites passed on fresh databases. Root causes remain unconfirmed. If repeated, capture API timing and the ledger refetch trace before changing tests.

VERIFIED_CI — [Quality on fb99e25](https://github.com/skairipa08/FreightOS/actions/runs/49125724831) passed including frozen install, PostGIS 3.5.2, migration and both browser suites. [PR Quality](https://github.com/skairipa08/FreightOS/actions/runs/49126061920) also passed at the test checkpoint. Check [PR checks](https://github.com/skairipa08/FreightOS/pull/13/checks) for the closing revision. Acceptance requires green checks on the published head.

## Regression and security boundaries

- Matching and consolidation tests exercise single and shared loads, vans, light trailers, rigid and tractor combinations, simultaneous mass, volume, pallet and remaining capacity, joint insertion, fixed stops, onboard custody, partial delivery, shortage and damage. Authenticated scenarios cover reservation races, conflict responses, stale changes, separate shipment proofs, stop confirmation and reload.
- CPIE, matching, consolidation and finance suites exercise direct and shared costs, fixed and variable inputs, daily profit, weighted objectives, utilization, empty distance, reconciliation and duplicate cost prevention. Routing fixtures cover alternatives and missing evidence. Live accuracy, fleet-wide fit and legal compliance remain unverified.
- Account, operations, marketplace, catalog, documents, pilot and finance tests cover API authorization, organization boundaries, VIEWER restrictions, cross-party isolation, quarantine, redaction, link revocation, audit and ledger integrity. Session-scoped demo state stays separate from PostgreSQL. No regression detected by completed checks. These tests do not establish comprehensive privacy assurance.
- Gitleaks reviewed 147 reachable commits through 1d76f35. The 85 generic matches were catalog identifiers, tariff test keys and a repository reference. No credentials or operational records identified in the outgoing changes. The local ZIP, generated Next types and local configuration stay out of Git.
- The source validator verified 206 records, 21 sources and 30 curve points. Counts agree with prior reporting. There are 129 U candidates, 35 A variants, 29 observations (6 A, 7 B, 16 U), 5 C curves and 8 C ranges. Import quarantine rejects U measurements. Candidate names do not establish technical specifications. Missing evidence includes loaded light-vehicle curves, conversions and older generations. The separate CPIE v0.2 PDF is local to the entry checkout. No research data or reports were regenerated.
- BLOCKED_EXTERNAL_PROVIDER remains for live truck routing, tolls, restrictions and environmental data. Unknown road distance stays unavailable. Missing material costs prevent definitive ranking. DEFERRED_LOCAL_BENCHMARK remains in force. No production deployment, field pilot or Sprint 12.

## Native development

1d76f35 fixed branch resolution in START_FREIGHTOS.cmd, STOP_FREIGHTOS.cmd and infrastructure/windows-dev.ps1. The local entry shortcuts were backed up and aligned. The launcher found no pending development migrations. Chromium verified the revision title at http://localhost:3000, direct API and proxied database readiness, CSS hot reload and rollback without navigation, landing, login, registration, private shell and twelve demo sections. Settings maps to overview in the demo. The isolated authenticated suite covers organization settings. Matching, return loads, light and dark themes, CMR, mobile ePOD and multi-load execution were exercised by browser tests on test ports. No real customer login or production verification.

## Main consolidation

Main at 065dfd67712e26fcb4a6407306ac4c1862f4bec3 is an ancestor with 0 unique commits against 138 on the 11.5.2 side. All fetched remote tips are reachable, including Sprint 04 through 08.5, the 35 commits through 09, 09.5, 10, 10.5, 11 and 11.1, then 15a1b0f, 4c43af3 and 51ea103. No missing published branch tip was found. PRs #1–9 end at 08.5. PRs #10–13 stack from 11.1 onward. Merging that stack alone leaves a review gap.

After explicit approval, fetch and recheck ancestry, review the full delta including the gap and historical security findings, validate database backup and restore, and run Quality on a single consolidation PR against main. Fast-forward is possible while ancestry holds and policy permits. Otherwise use a reviewed merge preserving history. If main advances independently, resolve divergence on a separate integration branch and retest. Avoid cherry-picks and squashes. Only after verifying inclusion would #1–13 be redundant. Keep branches intact. Before Sprint 12, agree the baseline, review intermittent failures and external blockers, and obtain explicit scope approval.
