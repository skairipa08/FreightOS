# SEC-04 · API and browser security

Stacked on PR #74, codex/sec-03 at 9066db79f4d0c00b17ed7512066cf425370e909c. Main remained separate. Product scope follows the inventory and tree for API access, role-based access, filtering and document sharing. No change to finance arithmetic, database schema, visual baselines, scanner exceptions, repository permissions or release gates.

## Changes and limits

- Existing Nest middleware enforces an 8192-byte request target, at most 100 query entries, JSON depth 32 and 50000 nodes. Structural checks reject reserved prototype keys and non-finite numbers. Raw uploads no longer inflate compressed content. Existing 16 KiB, 12 MiB and 10 MiB parser limits remain route-specific. HTTP request reception is limited to 120 seconds. This does not time out handler execution.
- Existing exact-origin credentialed CORS and mandatory mutation Origin checks remain. Integration covers positive and negative preflight, missing origin, tenant overposting, response shape and query limits. Strict shared schemas bound page numbers and sizes. The existing Prisma tagged SQL and typed filters remain. A parameter binding check covers apostrophes and Unicode. No dynamic SQL builder added.
- Browser CSP uses a fresh nonce for each rendered document with strict-dynamic. Dynamic rendering reduces shared HTML caching. The existing design needs inline styles. Development HMR needs eval and websocket support, which are absent from the production policy. React text rendering is exercised with literal angle brackets and ampersands. Anonymous browser state and response nonce binding have dedicated tests.
- Browser API calls, email, SMS, HERE and PTV reject redirects. Configured remote routing and mail webhooks require HTTPS hostnames without embedded credentials. The HTTP routing exception is limited to the named local gateways and configured Valhalla port. Local default is 8077. Gateway error details accept bounded uppercase identifiers. DNS pinning, cloud network policy, external redirect services and live providers were not tested. Operators still control configured destinations.
- API validation fields are bounded and structured errors follow existing domain contracts. Export job serialization masks historic raw errors. Failed storage writes persist only stable codes. A failed removal leaves a private, unpublished archive and an operator-visible cleanup code. Investigate that code using the job and organization identifiers before retrying. No automated purge was enabled.

## Targeted evidence

Existing isolated SEC-00 tools, synthetic PostGIS on a random loopback port and temporary document and mailbox directories only. The default local port 3001 was already in use. Local web validation used a separate 45831 API and 3102 frontend. No connection to the running developer service.

| Command | Outcome |
|---|---|
| pnpm --filter @freightos/routing build, pnpm --filter api exec tsc, pnpm --filter web build | Passed |
| node --test apps/api/dist/test/unit.test.js apps/api/dist/test/routing.unit.test.js apps/api/dist/test/ld02-custom-valhalla.unit.test.js apps/api/dist/test/rc02.unit.test.js | 41 passed |
| node --test --test-concurrency=1 dist/test/integration.test.js dist/test/documents.integration.test.js from apps/api | 23 passed |
| node --test --test-concurrency=1 dist/test/pr05.integration.test.js from apps/api | Five passed including storage fault injection |
| pnpm exec playwright test -c playwright.backend.config.ts --grep SEC-04 | Two passed on the follow-up revision |
| .sec00/.venv/Scripts/python.exe scripts/security/sec04-contracts.py | Three Schemathesis 4.36.4 cases and one ZAP 2.17.1 Requestor check passed |
| node scripts/security/sec04-pool.cjs | One physical Prisma connection reused across seven transactions with a non-owner transaction role |

The contract runner starts the built test API on an ephemeral loopback port. Set NODE_ENV=test and matching DATABASE_URL and TEST_DATABASE_URL for a migrated and seeded disposable freightos_test. It loads /docs-json and validates GET health, ready and billing/pricing with a one-second delay between calls. ZAP checks GET ready once and waits for passive processing. No spider, active scanning, fuzzing, authenticated scan, external target or raw report publication. These checks do not establish absence of vulnerabilities. All other contracts are outside this tool run. The follow-up API integration run passed 12 tests including SQL parameter binding. Hosted CI covers the browser text fixture.

For the pool test run scripts/security/sec03-rls.sql with psql -X in a separate disposable sec03_rls_fixture, then set TEST_DATABASE_URL to its loopback URL and NODE_ENV=test. SET LOCAL ROLE sec03_reader with no ownership or bypass privilege isolates synthetic rows through commit, rollback and queued requests. The initial test connection owns the fixture. Production role separation, multi-connection deployment topology, process crashes and orphan recovery remain unverified. No production RLS adoption.

## Independent review follow-up

The a84434c review identified five browser calls outside the initial redirect change. All ten browser API call sites now share apps/web/src/lib/api-fetch.ts. It requires a same-origin API URL and refuses redirects. The non-API map asset is separate. A Playwright fixture returns a local 302 on readiness and checks that the browser shows the unavailable state and never requests the destination.

## Review

[Findings](FINDINGS.md) and [ASVS coverage](ASVS_MATRIX.md) distinguish regressions from untested areas. The stacked PR carries final SHA-specific CI and independent review evidence. SEC-09 remains NO-GO including the 54 High and one Critical carried from SEC-03, final signed provenance, full map and cutover validation. Do not merge automatically.
