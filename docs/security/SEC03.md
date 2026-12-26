# SEC-03 · Tenant isolation and authorization

Stacked on codex/sec-02 at 3a0d56a34fef28cc061b7add78ce80a9826279e7. The independent FIX-3 review left no critical or high regression requiring a change here. [SEC-09](SEC09_RELEASE_BLOCKERS.md) retains 54 High and one Critical, release provenance, reproducible updates, the full map build and cutover checks. Production stays NO-GO.

## Reading the [matrix](SEC03_MATRIX.tsv)

The test enumerates 252 HTTP controller actions from the initialized Nest application, including all 249 earlier API inventory entries. A snapshot comparison fails on changes. Each row names the verb, path, action, guards, permission, tenant condition and six membership decisions. The 222 organization actions require a live session and membership in the selected organization. An allow decision is only the entry check. User-controlled organization identifiers never confer membership. Object visibility, state, projection, pilot eligibility and production MFA may narrow access. The 23-permission unit table independently checks 138 decisions.

The 30 custom actions have no generic organization role grant. Thirteen require a session guard. Seventeen use handler-specific or public contracts. Treat unlisted combinations as untested.

| Action group | Required boundary |
|---|---|
| Account and auth | Self session or the applicable login, factor, registration, verification or recovery flow |
| Organizations list/get, create and accept | Session identity, membership for existing private organizations and invitation binding for acceptance |
| Health, readiness and pricing | Public operational or catalog response without private organization data |
| Document token download | Session plus token and document authorization |
| Driver portal | Link exchange followed by the scoped driver session and assigned trip |
| Public tracking | Active tracking capability with limited public projection |

Solo and fleet are business contexts. Shipper and carrier are marketplace parties. None is an additional Prisma membership role. Organization ADMIN does not confer platform administration. A driver requires the corresponding assignment. ACCOUNTANT has finance read/export but no team export permission. Marketplace participants may share a published listing, bid or confirmed booking without access to each other's private freight.

## Evidence and limitations

- API integration covers concurrent views for the same session in two organizations, independent role decisions, mid-guard downgrade, subsequent removal, search, direct object reads and denied edits. The last guard lookup adds one indexed membership read. It does not serialize all downstream work. OperationsStore writes retain their serializable membership validation.
- Marketplace tests exercise shared reservations and private freight separation. Finance tests cover cross-company estimates and denied profile writes. Document and tracking tests exercise download scope, quarantine and link revocation. PR05 covers driver links, import, scoped export queries, denied retries, worker authorization and owner ZIP download.
- Routing fixtures require a second tenant to compute independently while preserving same-tenant cache reuse. No live routing, actual financial data or provider calls.
- All endpoint × role × tenant combinations beyond those tests are **untested at HTTP level**, including exhaustive field projection, platform administration, every solo/fleet variant and concurrent changes after the final authorization decision. No WebSocket or SSE controller was identified in apps/api/src. External realtime infrastructure, other background processors and large load tests remain untested.

## Database decision

[scripts/security/sec03-rls.sql](../../scripts/security/sec03-rls.sql) ran via psql -X in an isolated PostgreSQL 17 database named sec03_rls_fixture with ON_ERROR_STOP. A non-owner role with no bypass privilege read each tenant separately, denied a foreign insert and lost the transaction-local context after both commit and rollback on one reused physical connection. This models connection reuse. It does not qualify a deployed connection pool.

Defer application RLS until the runtime and migration owners are separated, all scoped Prisma queries share transaction-local context and public, shared and worker paths have tested policies. Ordinary Prisma calls currently span pooled connections. Session-level tenant state could carry over between requests. No production role, policy or schema changes.

## Validation record

- pnpm --filter @freightos/routing build and pnpm --filter api exec tsc passed. ESLint passed for changed API sources and tests.
- node --test apps/api/dist/test/routing.unit.test.js apps/api/dist/test/unit.test.js passed 27 tests.
- node --test --test-concurrency=1 with compiled API tests integration, marketplace, finance, documents and security passed 29 tests. A separate isolated run of pr05 and routing integration passed three tests. Both used synthetic fixtures and the SEC-02-FIX-3 PostGIS image. CI is authoritative for the complete final revision. The routing package defines build and typecheck only. Both passed. Standalone ESLint lacked a routing configuration.

## Independent review follow-up

The final targeted PR05 run passed all three tests, including concurrent claims and cleanup after a role downgrade during storage. Review of 4121c54 identified residual private storage after a late revocation. A conditional claim permits a single worker per queued attempt. Only failed jobs can be retried, matching the UI. When final authorization rejects a staged ZIP the worker removes its own file before allowing a retry. A storage failure is recorded as EXPORT_REVOKED_CLEANUP_REQUIRED. Crash recovery and fault injection for storage failures remain untested.

Run from apps/api after compiling, migrating and seeding a disposable freightos_test database with the requested PostGIS extensions, catalog, sandbox mailbox and isolated storage. Use test-only environment variables for DATABASE_URL, TEST_DATABASE_URL and DEV_SEED_PASSWORD.

```sh
node --test --test-concurrency=1 dist/test/integration.test.js dist/test/marketplace.integration.test.js dist/test/finance.integration.test.js dist/test/documents.integration.test.js dist/test/security.integration.test.js
node --test --test-concurrency=1 dist/test/pr05.integration.test.js dist/test/routing.integration.test.js
node --test --test-concurrency=1 dist/test/pr05.integration.test.js
```
