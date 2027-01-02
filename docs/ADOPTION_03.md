# ADOPTION-03 · Implementation and verification

Base [main](https://github.com/skairipa08/FreightOS/commit/e8ac5096fc9641ea187ee819f3ed93da3c8cfd99). Review required. NO-GO, TR-ONLY-01. No deployment or new customer data. The following are separate acceptance boundaries.

| WP | Implemented scope | Limit |
| --- | --- | --- |
| 1 | Routing package exports a replaceable string transport and a conservative replay validator. A networkless test CLI runs pinned VROOM, validates assigned and unassigned pairs, skills, load, shifts, service windows and breaks. | Common truck profile per problem. Jobs are service visits. Cargo is modeled as shipments. No dispatch writes, legal driving-time certification or automatic acceptance. |
| 2 | Directed matrix of 2–8 stops via existing CUSTOM truck legs. Missing roads and inconsistent or unverified provenance reject the plan. Durations round up per leg, then replay uses fractional seconds. | O(n²) calls, one departure context, caller controls abort and provider budget. No interpolated distances. Unknown toll stays null. No change to CPIE, traffic or commercial gates. |
| 3 | Existing serviceLog stores order and completion entries through fleet-manage, audited vehicle updates and serializable transactions. Due when Istanbul date or recorded odometer threshold reached. Existing posted maintenance or tyre expense may be referenced by ID for a related trip. | On-screen reminder only. No auto-posting, new finance authority, currency conversion or scheduled notifications. Ledger remains authoritative after reversals. |
| 4 | Browser AES-GCM, non-exportable key, IndexedDB, Web Locks. One pending command per account, organization and trip. Reuses stop version and canonical replay, or the original POD request key. Retries on mount, online and 30 s timer while mounted. Holds permanent errors for reconciliation and confirmed discard. | Previously uploaded photo references only. Queue expires on access after 24 h. Browser data clearing, XSS, stale sessions, unmounted screens and physical background retry remain risks. No native changes. |
| 5 | Test-only Ed25519 enrollment challenge and scoped private signed-fix receiver with replay lock, revocation, positive sequence and freshness, per-instance attempt budget and per-device commit interval. | No HTTP listener. Existing Traccar/OsmAnd cannot authenticate this protocol. Test host supplies trusted org, operator authorization and trip binding. No production enrollment, durable device attestation or external forwarding. |
| 6 | Verified history projects rectangular depot entry, arrival, dwell, exit and departure with two samples, time and noise checks. | Advisory keys only. Bounded history and observation gaps can lose continuity. No automatic delivery, billing or persistence of derived events. |
| 7 | Retains hashed random tokens, trip and booking checks, expiry, revocation, accepted events and redaction. Adds tracking-specific rate limit and no-referrer/no-store headers. | Rate limit is process-local. Legacy GET compatibility remains. Keep tokens out of proxy logs. |
| 8 | Reuse freight preview and financial exports. Defer exception engine, fuel import, ERP, dock, address index and WMS until customer evidence. | No Fleetbase API runtime, webhook, commercial GPS package or parallel TMS. |

## Evidence and runtime boundary

- Node 24, pnpm 10.34.10, pinned lock. With NODE_ENV=test run node --test scripts/truck-plan.test.mjs. Use a preloaded [VROOM 1.15.0](https://github.com/VROOM-Project/vroom/tree/43dd7d0b8b560431eb555bf335cf4797eb7343c4) image matching the digest in scripts/vroom-private.mjs. No Docker access in application services. Fixture is the four-stop synthetic road sample from FEASIBILITY-02. Start 1387 + 413.468 violates 1800. Start 1386 gives 1799.468.
- With NODE_ENV=test and TEST_DATABASE_URL pointing only to disposable 127.0.0.1/freightos_test, run node --test scripts/private-telemetry.test.mjs. The test creates and drops its random schema. No production migration. Run node --test scripts/driver-outbox.test.cjs with Playwright Chromium for encrypted queue reload and 409 recovery.
- [Scoped CycloneDX inventory](ADOPTION_03.sbom.json) covers selected reused runtime packages and excluded solver components. Inspected installed license files for React, React Query, Zod, express-rate-limit and Prisma Client. Retain MIT copyright and license texts and Apache-2.0 notices. No new registry dependency. VROOM source is BSD-2-Clause, but the lab binary links GPL-3+ GLPK. No redistribution clearance. A separately reviewed build and matching notices are required before adoption. Traccar/Liquibase, Navigator/Transistorsoft and Fleetbase remain outside the runtime.
- No new recurring purchase. Solver test limit 1 CPU and 240 MiB. Earlier planning range USD 20–90/month for an isolated solver and USD 30–130/month for a future telemetry service excludes labor, devices, traffic, toll data and license fees. No production cost measurement.

## Rollback

Stop new commands, reconcile waiting receipts and preserve user records. Back up vehicle service logs. Older strict parsers do not accept the new keys. Retain the compatible reader during rollback or migrate new entries to a separate audited archive before reverting the writer. Never delete service history or reverse a ledger entry automatically. Keep the private receiver disconnected. Restore the previous application release only after data compatibility checks. No production rollback performed.

## Progress and final code review handoff

- 837266c / f0fd4a9 · two directed matrix and solver tests passed on the pinned binary, including missing source trust, insufficient capacity, missing skill and late pickup. Routing typecheck passed.
- a1bf865 / 849e578 / 4895881 · one isolated PostgreSQL test passed with concurrent duplicate delivery, unknown key, invalid enrollment, supporting late/revoked/wrong-tenant denial and geofence assertions. No external Traccar integration.
- 4010c1a · operations integration passed including order deduplication, date and mileage reminders, invalid ledger reference and service closure. Positive financial reconciliation is unverified.
- 683de15 · Chromium reload, wrong account, duplicate resume, 503 and 409 test passed. Automatic recovery in a real driver session, background execution and physical devices are unverified.
- ebeacd2 · tracking redaction and revocation passed after restoring the exact no-store contract. The initial integration run stopped on a header mismatch. Resumed at the documents suite.
- One full local cycle on a disposable PostgreSQL/PostGIS database. pnpm 10.34.10 via Corepack. Build initially caught a misplaced JSX reference, corrected web build passed. Lint passed with three existing image warnings. Workspace typecheck passed. Unit tests 3 + 298 passed. All 61 migrations passed. Initial seed setup lacked a disposable password, supplied in process only. UI E2E 76 passed, three self-hosted checks skipped and one failed before the readiness fix. No reference update. No performance benchmarks.
- Check the PR and ZRV-17 for final CI and remaining local suite outcomes. Independent audit required. No merge authority.

Targeted map retest after e9d79a020 passed all three available tests. Two live self-hosted cases skipped. The readiness probe now checks coverage through the same engine factory as POST.
