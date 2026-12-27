# OWASP coverage matrix

Pinned references: [ASVS 5.0 tree](https://github.com/OWASP/ASVS/tree/55c2dab2cbfc9b80c8e838c114febf3b9dea733d/5.0/en), [WSTG](https://github.com/OWASP/wstg/tree/83264b8cae38be12d25e4fc019200a4f9cc3fc5c), [API Security](https://github.com/OWASP/API-Security/tree/33cea37b2ffde3e2e62f6b5d79a029a22a846633), [Cheat Sheet Series](https://github.com/OWASP/CheatSheetSeries/tree/9b44ea2c3c0cda4ae91bfb46874151cdf60c2dd0). See [verified manifest](../sec00/SHA256SUMS). This is a scoping and evidence matrix for Level 2 and selected Level 3 work. Prior test assertions provide design context. Controls without direct sprint evidence remain unverified.

| ASVS area | Related OWASP context | Evidence and untested controls |
|---|---|---|
| V1 and V2 encoding, validation and business logic | WSTG Input Validation and Business Logic; API4/API6; Input Validation and CSV Injection cheat sheets | Source inspection of global body parsers and contract schemas. Untested: injection across every sink, formula safety across consumers, amount/FX boundaries, concurrent and replayed submissions, resource limits. |
| V3 and V4 browser/API | WSTG Client Side; API4/API8/API9; REST Security and CSRF Prevention | Inventory and app middleware review. ZAP passive fixture verified scanner plumbing. Untested: actual origin/cookie and cache behavior through Caddy/Next, per-operation schema behavior, Swagger reachability and generated OpenAPI completeness. |
| V5 files | WSTG Business Logic file tests; API4/API8; File Upload | Source review of parser limits, upload/quarantine/download gates. Local ClamAV definitions verified. Untested: real clamd attachment verdict propagation, storage isolation, archive expansion, token audience and revocation across instances, retention. |
| V6 and V7 identity/session | WSTG Authentication and Session Management; API2; Authentication, MFA and Session Management | Source review of session guard, recovery permissions, rate limits and MFA surfaces. Untested: session invalidation and cookie properties on real ingress, MFA enrollment/recovery replay, login throttling behind a proxy, token fixation. |
| V8 authorization (selected L3 enforcement) | WSTG Authorization; API1/API3/API5; Authorization and Multi-Tenant Security | Source review of membership, roles and role-specific controllers. Untested: the complete anonymous/role/membership/tenant/object state matrix, cross-party field redaction, platform-admin separation and stale authorization during concurrent changes. |
| V9 and V10 tokens/OAuth | WSTG Authentication; API2; OAuth2 and JWT cheat sheets | Inventory includes opaque driver, tracking, invitation and file tokens. OAuth/OIDC and self-contained-token applicability unverified. Test token audience, expiry, single-use and deletion. |
| V11 and V12 crypto/transport (selected L3 key lifecycle) | WSTG Weak Cryptography; API8; Cryptographic Storage, Key Management and TLS | Configuration and API-use review only. Untested: key rotation and storage, TLS termination and service trust, backup encryption and restore, runtime key policy. |
| V13 and V15 config, dependencies and concurrency (selected L3 provenance) | WSTG Configuration and Deployment; API8/API10; Docker Security and Software Supply Chain Security | Scanner, workflow and branch evidence. Untested: actual deployment manifests at runtime, final images, artifact attestations, sidecar hard interruption behavior with reaper enabled and application concurrency regressions. |
| V14 and V16 data protection/audit (selected L3 audit integrity) | WSTG Error Handling; API3; Logging and Error Handling | Source review of no-store behavior and request/audit surfaces. Untested: log privacy and tamper controls, wrong-tenant export contents, retention/deletion, signed proof and backup/restore access. |
| V17 WebRTC | ASVS WebRTC | No WebRTC endpoint surfaced in the inventory. Verify applicability if functionality is introduced. |

## SEC-02 individual review at ASVS 5.0.0

This supersedes the initial V6 and V7 inventory above. Test refers to the synthetic suites listed in [SEC-02](SEC02.md). Review is source inspection only. Partial, open and untested rows carry no assurance of full compliance. N/A is scoped to current application flows.

| ID | Evidence or gap |
| --- | --- |
| V6.1.1 | Review — see SEC02_FIX for ingress, throttle keys, admission and error behavior |
| V6.1.2 | Review — FreightOS, email local part and first and last names, normalized terms of five or more characters |
| V6.1.3 | Review — password, step-up, driver and tracking purposes documented separately |
| V6.2.1 | Test — registration, change and reset reject 14 Unicode code points and accept 15, including supplementary characters |
| V6.2.2 | Test — accounts changes a password |
| V6.2.3 | Test — wrong current password fails, correct pair succeeds |
| V6.2.4 | Review — 3,000 policy-length ranked common digests plus 19,640 Django entries. Corpus limits and provenance in SEC02_FIX |
| V6.2.5 | Review — no character classes mandated by newPassword |
| V6.2.6 | Review — both login forms mask password and code |
| V6.2.7 | Review — autocomplete enabled, no paste handler. External managers untested |
| V6.2.8 | Review — login and change preserve password strings, Argon2 verifies directly |
| V6.2.9 | Test — 128 Unicode code points accepted and 129 rejected. New password inputs defer to shared validation without UTF-16 truncation |
| V6.2.10 | Review — no periodic password expiry found |
| V6.2.11 | Test — brand and account terms rejected after normalization in password-policy.ts |
| V6.2.12 | Test — Django Pwned Passwords v6 subset checked offline on registration, reset and change. No exhaustive breach assurance |
| V6.3.1 | Test — two replicas apply one normalized account email budget across verification and recovery. Request 11 returns 429. Live ingress remains unverified |
| V6.3.2 | Partial — local seed gated and production rejects .test users. Production inventory unverified |
| V6.3.3 | Partial — enrolled login and sensitive production role policy enforced. No mandatory hardware or universal MFA |
| V6.3.4 | Partial — both web entry points share login. Driver links grant separately scoped bearer access |
| V6.3.5 | Partial — new-device events available in account status. Delivery untested |
| V6.3.6 | Review — email verification and reset never grant a session |
| V6.3.7 | Partial — audit events persist. Out-of-band change notification unverified |
| V6.3.8 | Partial — generic password errors, dummy hash and equal reset responses. Delivery timing untested |
| V6.4.1 | Review — random verification tokens, no generated initial login passwords |
| V6.4.2 | Review — no knowledge-based recovery |
| V6.4.3 | Review — enrolled reset requires a fresh factor and a live single-use reset token. Reset race and password screening tested |
| V6.4.4 | Test — replacement requires password, old factor or unused recovery code, plus proof of the new seed. Total loss has no assisted bypass |
| V6.4.5 | N/A — no expiring user authentication devices |
| V6.4.6 | N/A — no administrator password issuance endpoint |
| V6.5.1 | Test — parallel recovery, TOTP reuse and replacement ticket replay rejected |
| V6.5.2 | Review — recovery codes use 128 random bits and SHA-256 digests |
| V6.5.3 | Review — Node randomBytes generates enrollment secrets and backup codes |
| V6.5.4 | Review — 128-bit recovery and 256-bit mail tokens |
| V6.5.5 | Test — one 30-second interval, edges 29999/30000/59999/60000 ms and replay checks |
| V6.5.6 | Test — verified replacement revokes old seed and recovery set with no unprotected interim state |
| V6.5.7 | N/A — no biometric login |
| V6.5.8 | Test — database time compared against API clock within two seconds. Host synchronization and independent external reference unverified |
| V6.6.1 | N/A — no telephone authentication |
| V6.6.2 | N/A — no out-of-band login challenges |
| V6.6.3 | N/A — no out-of-band login codes |
| V6.6.4 | N/A — no push approval login |
| V6.7.1 | N/A — no client certificate login |
| V6.7.2 | N/A — no public key assertion login |
| V6.8.1 | N/A — no federated IdPs |
| V6.8.2 | N/A — no external identity assertions |
| V6.8.3 | N/A — no SAML |
| V6.8.4 | N/A — no separate IdP |
| V7.1.1 | Review — eight hours absolute and 30 minutes idle. Browser sends explicit user activity, ordinary polling never renews |
| V7.1.2 | Review — concurrent sessions permitted without fixed count, user can revoke others |
| V7.1.3 | N/A — no federation |
| V7.2.1 | Test — server checks opaque cookie against live user and session |
| V7.2.2 | Review — dynamic random server sessions |
| V7.2.3 | Review — unique hash index over 256 random bits |
| V7.2.4 | Test — login, factor elevation and password changes replace cookie, old cookie rejected |
| V7.3.1 | Test — polling leaves activity unchanged, explicit activity updates it and expired cookies cannot revive it |
| V7.3.2 | Test — expired session rejected |
| V7.4.1 | Test — logout and revoked cookies rejected |
| V7.4.2 | Test — disabled account rejected. Closure transaction revokes all sessions |
| V7.4.3 | Test — revoke others, automatic revocation on change and reset |
| V7.4.4 | Untested — exhaustive logout visibility across pages |
| V7.4.5 | Open — no dedicated support administrator session termination interface |
| V7.5.1 | Test — current password plus one-use elevation or immediate personal factor verification for enrolled password changes. No organization required |
| V7.5.2 | Partial — enrolled users can revoke others with one-use elevation or current password plus factor even after losing all memberships. Unenrolled ordinary users lack reauthentication for this action |
| V7.5.3 | Partial — production sensitive-role guard and independent platform approvals. Full downstream deployment and newly merged main routes untested |
| V7.6.1 | N/A — no RP or IdP session propagation |
| V7.6.2 | Review — explicit login or driver exchange. Browser consent paths untested |

[SEC-02-FIX evidence and residual risks](SEC02_FIX.md) supersede the earlier identity rows.

[SEC-02-FIX-2](SEC02_FIX_2.md) addresses the independent review of the prior revision.

## 2026-12-26 · [SEC-03](SEC03.md)

ASVS V8 authorization, API1, API3 and API5 · Partial. The registered matrix covers 252 action declarations. Two-tenant, role, revocation, sharing and export regressions passed. See the report for untested object, property and actor combinations.

## 2026-12-26 · [SEC-04](SEC04.md)

Partial coverage of ASVS V1 encoding, V2 validation, V3 browser, V4 API, V8 authorization and V16 error handling. The report records binding, pagination, reserved-key, origin, CSP, provider and storage tests. No exhaustive claim for the remaining contracts or deployment environment.

## SEC-05 selected ASVS 5.0 controls

Partial coverage on synthetic fixtures only. See [SEC-05](SEC05.md).

- V2.2.1. CPIE and spreadsheet tests reject invalid numbers and unsupported currencies.
- V2.2.2. Ledger insertion and receivable services validate on the server. SQL rejects zero amounts and incomplete FX tuples.
- V2.2.3. Payment currency, source and date combinations, category consistency and trip completion are checked. Source authenticity remains external.
- V2.3.1. Preview version, stale trip state and stale offer checks have negative tests.
- V2.3.2. Existing billing caps and payment balance limits have boundary tests.
- V2.3.3. Injected audit failure leaves no payment. A stale import cannot commit.
- V2.3.4. Parallel payment keys and billing quota contention are covered locally. Multi-region failover remains untested.
- V2.3.5. Viewer calibration creation and review are forbidden. Separate human approvers across all high-value flows remain unverified.

## SEC-06 selected ASVS 5.0 controls

See [SEC-06](SEC06.md) for file types, limits, evidence and release conditions. Coverage is scoped to local private storage.

- V5.1.1. The report lists the supported formats and processing limits.
- V5.2.1 and V5.2.2. Size, declared MIME, signature and structural checks have positive and negative fixtures. Full raster decoding and PDF conformance remain unverified.
- V5.2.3. Existing decompression tests plus new entry, XML and CSV complexity controls. No arbitrary ZIP import.
- V5.2.4. Per-account storage quotas remain unverified.
- V5.2.5. XLSX entries are read in memory without filesystem extraction. No link following is required. All archive producer variants remain untested.
- V5.2.6. Image geometry guards and a large PNG dimension regression. Animated WebP and APNG are outside the static upload profile.
- V5.3.1 through V5.3.3. Private server-generated paths, link rejection and no extraction to user-supplied paths. Host ACLs and concurrent privileged filesystem mutations remain unverified.
- V5.4.1 and V5.4.2. Server-derived suffixes and attachment names, scoped tokens, revoked shares and strict headers.
- V5.4.3. Pinned local ClamAV confirmed clean and EICAR outcomes. Mocked daemon failures and transactional rescan recovery have regression tests. Production signature freshness and availability remain release checks.

## SEC-07 selected ASVS 5.0 controls

[Marketplace evidence](SEC07.md) covers synthetic pilot flows only.

- V2.3.1. Stale revisions, revoked selector authority, invalid verification and foreign trip updates fail before confirmation. Review completion cannot verify an organization.
- V2.3.2. A linked load can be reused after cancellation. Other duplicates are rejected and pauses do not reset publication usage or resend the direct request.
- V2.3.3. Booking, freight and audit writes share a serializable transaction. Identity invalidation and review creation commit together. No database fault injection.
- V2.3.4. Competing selections yield one winner. Concurrent confirmations return the same job. PostgreSQL enforces uniqueness for non-cancelled freight links.
- V2.3.5. Separate shipper selection and carrier confirmation, membership conflict checks and independent human case review. No payment approvals implemented.
- V2.4.1. Cross-tenant actor revision windows plus existing quotas. Listing alert and hard cap exercised. Coordinated multi-account abuse and production tuning remain untested.

## SEC-08 selected ASVS 5.0 controls

Scope and residual release gates are in [SEC08](SEC08.md).

- V1.3.6 partial. Configured HTTPS origins, named local gateways, redirect restrictions and no client-supplied fetch URLs in the reviewed flows. DNS and infrastructure egress controls need deployment evidence.
- V2.2.1 partial. GPS time, accuracy and range, provider geometry, traffic indices, weather issue times and route cache metadata have negative fixtures. No hardware authenticity guarantee.
- V3.4.5. Web pages set no-referrer. The same-origin tracking POST sends origin only and omits credentials.
- V4.1.5 partial. Outbound email relay authenticates timestamp and payload with a dedicated MAC. External recipient verification and provider attestations are untested.
- V8.2.2. In-transit assigned driver scope, foreign read denial, booking-specific tracking and separate L1/L2 route cache tests.
- V14.2.1 partial. New tracking links use a fragment and body lookup. Legacy URLs and provider-specific query API keys require protected logs.
- V14.2.2 partial. No-store tracking responses and ephemeral GPS. Production proxy, browser history and backup handling remain unverified.
- V14.2.6. No coordinates, free-text reservations, financials or driver identity in public summaries. Restricted route economics continue to bypass shared cache reads.
- V14.2.7 partial. Sample expiry and tracking validity enforced. Trip replay metadata, consented proof records and operational retention need owner review.

## SEC-09 selected ASVS 5.0 controls

[Deployment and recovery](SEC09.md) distinguishes local evidence from production prerequisites.

- V12.1.1 and V12.2.1 partial. Caddy TLS 1.2/1.3 and isolated HTTPS tested. V12.2.2 public trust and renewal remain unverified.
- V12.3.1 and V12.3.5 open. Private Docker networks isolate transport. They do not encrypt it.
- V13.1.1 and V13.1.4 partial. Service communication, secret inventory and key ownership documented.
- V13.2.1 and V13.2.2 partial. Separate migration, runtime and reader roles tested. External destination enforcement is still blocked.
- V13.3.1 through V13.3.4 partial. File injection, privilege checks and rotation procedure. No production vault, isolated cryptographic module or completed rotation claimed.
- V14.2.4 and V14.2.7 partial. Coordinated encrypted backup, authenticated recovery and retention plan. No offsite durability, lifecycle expiry or legal hold implementation verified.

## SEC-10 · ASVS 5.0

[Evidence and incident procedure](SEC10.md). V16.2.1 and V16.2.4 partial via JSON correlation. V16.2.5 and V16.4.1 tested for the new channel only. V16.3.1–4 sampled login, MFA, denial, selected actions and audit failures. V16.4.2 tested for runtime DML and audit read limits. V16.2.2–3 and V16.4.3 blocked pending operational clock, destination and secure forwarding proof. No exhaustive event coverage claim.

## SEC-11

[Final security audit](FINAL_SECURITY_AUDIT.md). Selected synthetic session, organization, no-store, financial and monitoring checks repeated. The current route matrix has 253 entries. Handler-specific authorization, every role/object combination, production transport, evidence retention and incident delivery are not comprehensively verified.

## SEC-09.5 integration

[Evidence and unresolved gates](SEC095.md). V8 entry snapshot on 359 actions with 106 additions. Sampled V6/V7 elevated admin and account flows, V8 wrong-tenant and accountant checks, V2 monetary equality and idempotency, V4 outbound limits, V16 audit privileges and alerts. No claim of exhaustive role and field permutations or production TLS, retention or key lifecycle assurance.
