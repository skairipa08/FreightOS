# SEC-08 · GPS, tracking and provider security

## Progress and final report

Base #80 `890d6b13cc6cd232c3a00376f4e56482f68697f2`, branch codex/sec-08. Separate main `9d56a07e2493c8f4a1cb72a89fe92f8f10309f86` left intact. Prior review found no blocking code regression. Image, storage, provenance and owner gates remain open. Code checkpoint `5196727bf2779a191ebbf2e7f5f58059d9b42010`. The PR records the documentation-inclusive SHA, hosted checks and pinned independent review.

[Findings](FINDINGS.md) records three High and two Medium addressed in code. [ASVS matrix](ASVS_MATRIX.md) distinguishes partial controls. Changes cover API, database, routing adapters, tracking client, synthetic tests and evidence. No dependency, paid integration, financial formula or release policy change.

## GPS and customer visibility

- Browser GPS uses the authenticated, origin-checked trip endpoint with assigned pilot driver mapping and IN_TRANSIT scope. No third-party telemetry receiver or device signing protocol was found. PostgreSQL serializes sample acceptance by trip. The session digest binds organization, trip, vehicle, driver, user and sharing session. A process with no corresponding sample returns unknown.
- Exact samples remain in memory until stop, replacement or the 90-second validity limit. Reject clock lead above five seconds, duplicates, accuracy worse than 5 km and abrupt same-process changes within 30 seconds (latitude over 0.1 degrees or wrapped longitude over 0.5 below 80 degrees latitude). These are pilot sensor checks only. No operational distance, fraud decision, payment or trip status is derived. Different replicas cannot compare coordinates. Device authenticity and physical clock discipline remain unverified.
- One metadata row per trip, no coordinates. Retired session digests guard the 95-second replay window. Up to 32 recent stops are retained and stale entries are filtered on subsequent writes. The row follows trip deletion. This is separate from consented ePOD records.
- New customer links use /track#token=… and a same-origin POST to /api/v1/tracking/view. Public response excludes free text and exact GPS. Tokens are random opaque capabilities stored hashed, revocable, reusable within expiry and limited to 30 days. Older links exceeding that lifetime fail closed. Current UI defaults remain one or seven days. Existing path-based reads remain compatible. Disable URL and body logging at downstream proxies, treat browser history and clipboard as sensitive and review legacy link retirement before release.

## Provider boundaries

- HERE, PTV, CUSTOM, weather, local comparison, progress and messaging adapters use bounded decoded JSON. Defaults are 10 MiB, 64 KiB for messaging and 4 KiB for progress. Custom responses are checked for provider, version, geometry and toll shape. No synthetic route or invented toll is substituted. PostgreSQL cache reads require organization, time, schema, provider, version and vehicle profile consistency. Existing route calculation keys include tenant and dynamic inputs.
- Live data permits HTTPS and the named local HTTP gateways. Restrict redirects, discard redirect streams, retain only public headers across origins and reject body redirects. Up to five retries for read requests, no automatic POST retry. Preserve Retry-After and deadline handling. IBB preserves explicit offsets and validates indices. MET rejects future issuance and forecasts older than six hours. Actual vendor quality, DNS controls, tariff source authenticity and commercial permissions are unverified.
- The only webhook found is outbound transactional email. Configure EMAIL_WEBHOOK_SIGNING_KEY as 32 random bytes encoded in hex, separate from optional bearer credentials. The receiver must verify X-FreightOS-Signature (v1= plus hexadecimal HMAC-SHA256 over X-FreightOS-Timestamp in Unix seconds, a dot and the exact UTF-8 body). Compare in constant time, check freshness and atomically deduplicate the authenticated body idempotencyKey before delivery. The Idempotency-Key header mirrors that field. No relay was contacted. Receiver enforcement, clock tolerance, key rotation and owner approval remain release blockers.
- Extraction uses local deterministic processing and manual approval. Fixture extraction is blocked in production and the unavailable OCR engine remains blocked. No generative assistant, prompt interpreter, agent tools or inbound signed event handler was identified. Prompt injection and remote tool authorization tests are inapplicable to this build. Reassess before enabling any such component.

## Validation

Local synthetic tests passed with PostgreSQL 17/PostGIS on an ephemeral loopback port and existing .sec00 tools. Targeted runs included 69 unit and 14 integration tests, zero skips. API and web type checks and targeted lint passed. A staged Gitleaks alert matched a fixed synthetic cache label. The test now uses a random UUID. No exception added.

```text
pnpm --filter @freightos/routing build
pnpm --filter api exec prisma generate
pnpm --filter api exec tsc --pretty false
pnpm --filter web exec tsc --noEmit --pretty false
pnpm --filter api exec node --test dist/test/live-data.unit.test.js dist/test/ld-fix-01.unit.test.js dist/test/ld02-custom-valhalla.unit.test.js dist/test/ld05-06-dynamic-cpie.unit.test.js dist/test/unit.test.js dist/test/rc02.unit.test.js dist/test/routing.unit.test.js
pnpm --filter api exec prisma migrate deploy
# apps/api after synthetic seed and catalog
node --test --test-concurrency=1 dist/test/documents.integration.test.js dist/test/routing.integration.test.js dist/test/consolidation.integration.test.js
```

Preliminary independent review led to stopped-session retention, longitude checks, redirect cancellation and explicit released-plan denial. Hosted Quality and Security provide final revision evidence on the PR. No production access, live provider tests, high-load benchmark, merge or deployment. Production remains NO-GO.

### Authorization inventory correction

The first hosted Quality run at 60729afd64dd953861ed43f37c3aa2297bd15438 passed 41 web tests and stopped on the SEC-03 inventory comparison. Added only POST /api/v1/tracking/view to SEC03_MATRIX.tsv. Like the legacy lookup it uses handler-level authorization by an opaque capability, with strict request schema and a scoped, unexpired, unrevoked link. No guard or assertion changed. The isolated `node --test --test-concurrency=1 dist/test/integration.test.js` run passed 12/12 including exact inventory equality. The PR records the final hosted results.
