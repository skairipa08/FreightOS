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
| V6.1.1 | Review — production peer and email buckets documented in SEC02, live ingress untested |
| V6.1.2 | Open — no maintained context password list |
| V6.1.3 | Review — password, step-up, driver and tracking purposes documented separately |
| V6.2.1 | Test — account contract enforces 15 characters for new passwords |
| V6.2.2 | Test — accounts changes a password |
| V6.2.3 | Test — wrong current password fails, correct pair succeeds |
| V6.2.4 | Open — no reviewed top 3000 matching password corpus |
| V6.2.5 | Review — no character classes mandated by newPassword |
| V6.2.6 | Review — both login forms mask password and code |
| V6.2.7 | Review — autocomplete enabled, no paste handler. External managers untested |
| V6.2.8 | Review — login and change preserve password strings, Argon2 verifies directly |
| V6.2.9 | Review — newPassword permits 128 characters |
| V6.2.10 | Review — no periodic password expiry found |
| V6.2.11 | Open — no context-word rejection |
| V6.2.12 | Open — no breached-password dataset checked |
| V6.3.1 | Partial — local 429 and parallel database budget tested. Multi-replica ingress untested |
| V6.3.2 | Partial — local seed gated and production rejects .test users. Production inventory unverified |
| V6.3.3 | Partial — enrolled accounts require MFA. Other users lack mandatory MFA and phishing-resistant hardware |
| V6.3.4 | Partial — both web entry points share login. Driver links grant separately scoped bearer access |
| V6.3.5 | Partial — new-device events available in account status. Delivery untested |
| V6.3.6 | Review — email verification and reset never grant a session |
| V6.3.7 | Partial — audit events persist. Out-of-band change notification unverified |
| V6.3.8 | Partial — generic password errors, dummy hash and equal reset responses. Delivery timing untested |
| V6.4.1 | Review — random verification tokens, no generated initial login passwords |
| V6.4.2 | Review — no knowledge-based recovery |
| V6.4.3 | Test — single-use reset revokes sessions. Login still checks enrolled factor by user ID |
| V6.4.4 | Partial — password plus recovery code. No assisted identity proofing |
| V6.4.5 | N/A — no expiring user authentication devices |
| V6.4.6 | N/A — no administrator password issuance endpoint |
| V6.5.1 | Test — consumed TOTP and parallel recovery reuse denied |
| V6.5.2 | Review — recovery codes use 128 random bits and SHA-256 digests |
| V6.5.3 | Review — Node randomBytes generates enrollment secrets and backup codes |
| V6.5.4 | Review — 128-bit recovery and 256-bit mail tokens |
| V6.5.5 | Partial — 30-second steps with adjacent-step tolerance exceed strict 30-second acceptance |
| V6.5.6 | Open — no self-service enrolled factor replacement or revocation |
| V6.5.7 | N/A — no biometric login |
| V6.5.8 | Review — server clock determines steps. Clock synchronization untested |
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
| V7.1.1 | Review — eight hours absolute, thirty minutes idle. Polling caveat in SEC02 |
| V7.1.2 | Review — concurrent sessions permitted without fixed count, user can revoke others |
| V7.1.3 | N/A — no federation |
| V7.2.1 | Test — server checks opaque cookie against live user and session |
| V7.2.2 | Review — dynamic random server sessions |
| V7.2.3 | Review — unique hash index over 256 random bits |
| V7.2.4 | Test — login, factor elevation and password changes replace cookie, old cookie rejected |
| V7.3.1 | Partial — stale timestamp rejected. Non-identity background traffic may refresh activity |
| V7.3.2 | Test — expired session rejected |
| V7.4.1 | Test — logout and revoked cookies rejected |
| V7.4.2 | Test — disabled account rejected. Closure transaction revokes all sessions |
| V7.4.3 | Test — revoke others, automatic revocation on change and reset |
| V7.4.4 | Untested — exhaustive logout visibility across pages |
| V7.4.5 | Open — no dedicated support administrator session termination interface |
| V7.5.1 | Partial — current password plus recent session for enrolled changes. MFA challenge requires current password |
| V7.5.2 | Partial — list and revoke others tested. No independent reauthentication for revoke-others |
| V7.5.3 | Partial — privileged billing checks fresh elevation and approvals. Full sensitive-operation inventory pending |
| V7.6.1 | N/A — no RP or IdP session propagation |
| V7.6.2 | Review — explicit login or driver exchange. Browser consent paths untested |
