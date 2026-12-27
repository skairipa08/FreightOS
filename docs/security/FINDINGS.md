# Confirmed findings

Seven open consolidated findings. Severity grades the control or exposure documented here. Package evidence records presence in a lockfile or inspected image. Raw scanner output and candidate secrets are excluded.

| ID | Severity | CWE / ASVS 5.0 | Location and sanitized evidence | Impact | Remediation and regression |
|---|---|---|---|---|---|
| SEC05-01 | High | CWE-1395 / V15.2, V5.2 | [ExcelJS dependency](../../pnpm-lock.yaml#L5678), [import parser](../../apps/api/src/data-portability-helpers.ts#L356). OSV and Trivy agree on unzipper 0.10.14, GHSA-2756-j7rr-9464 / CVE-2026-59972. | Affected parser dependency sits on a user-file processing path. Impact beyond package presence remains unverified. | Upgrade or replace the parent with a compatible fixed dependency. Verify valid import/preview/commit behavior, enforce XLSX resource limits and run a clean lockfile scan. |
| SEC05-02 | Medium | CWE-1395 / V15.2 | [glob lock entry](../../pnpm-lock.yaml#L5953). glob 7.2.3 matched GHSA-c6wh-w8c3-cv3g / CVE-2026-144291. | Affected locked component. Runtime reachability remains unverified. | Replace the transitive dependency through compatible parent upgrades. Re-scan lockfile and regress file enumeration/build behavior. |
| SEC05-03 | Medium | CWE-1395 / V15.2 | [uuid lock entry](../../pnpm-lock.yaml#L7404). uuid 8.3.2 matched GHSA-w5hq-g745-h8pq / CVE-2026-41907. | Affected locked component. Use of affected API remains unverified. | Move to a compatible fixed parent or dependency. Re-scan lockfile and verify identifier round trips and existing import/export behavior. |
| SEC05-04 | High | CWE-494 / V15.2, V13 | [Quality workflow](../../.github/workflows/quality.yml#L11). Zizmor marked checkout, pnpm setup and Node setup as mutable tag references. | A changed upstream tag can alter code executing in CI. | Pin reviewed full commit SHAs and document the release version next to each. Assert immutable `uses` references in CI and verify Quality jobs. |
| SEC05-05 | High | CWE-284 / V15.1, V15.2 | GitHub reported `protected:false`, no effective branch rules, and “Branch not protected” from the classic protection endpoint. Local history has 226 unsigned commits and one signed commit whose signature could not be checked locally (`E`). [Workflow trigger](../../.github/workflows/quality.yml#L1). | Server-side review/check enforcement and commit trust are missing or unverified for the release branch. | Repository owner should enable protected changes, required review and required checks, and decide a forward-only verified signature policy. Verify effective rules via API and observe enforcement on a non-production test branch. |
| SEC05-06 | High | CWE-1395 / V15.2 | [Production images](../../infrastructure/deploy/compose.production.yaml#L5), [image evidence](IMAGES.md). Current advisory DB matched high and critical advisories in multiple runtime/base images. | Affected packages are candidates for deployed exposure. Confirm runtime applicability and ownership, beginning at internet-facing ingress and critical packages. | Choose supported patched image digests, verify build provenance, and scan final runtime artifacts. Require tests for startup, health, database backup/restore and malware scanning. |
| SEC05-07 | Medium | CWE-494 / V15.2, V13 | [Compose references](../../infrastructure/deploy/compose.production.yaml#L5), [API base](../../infrastructure/deploy/Dockerfile.api#L1), [web base](../../infrastructure/deploy/Dockerfile.web#L1), [gateway base](../../infrastructure/valhalla/Dockerfile#L1). Image tags lack immutable digests. | Pulls and builds may resolve to different content without source review. | Pin reviewed digests and verify signing or attestation where available. Test that deployment resolves the approved digest and schedule reviewed digest updates. |

The Zizmor checkout-hygiene annotation, Semgrep candidates, Gitleaks history candidates, and Testcontainers interruptions are tracked in the [baseline](BASELINE.md). They are outside the seven consolidated product and release findings.

## SEC-01 disposition

The table above preserves the accepted SEC-0.5 observations. The current dispositions are below.

| Finding | Current disposition |
|---|---|
| SEC05-01 to SEC05-04 | Fixed on PR #56. Added XLSX budget, sparse-sheet and concurrent request verification. |
| SEC05-05 | Main ruleset 30139330 is active with independent approval, stale approval dismissal, required Quality and Security checks, force-push and deletion blocks, and the owner PR-only bypass. Forward-only signatures are pending verified Codex and Antigravity signing compatibility. |
| SEC05-06 | Open. Image gates block new High/Critical matches and block all open High/Critical matches for release. Reviewed existing findings remain visible and expire. Residual advisories carry into SEC-09. |
| SEC05-07 | Upstream inputs pinned. Final artifact identity, signed provenance and verification remain open for SEC-09. |

See [SEC-01-FIX evidence](SEC01_FIX.md), [SEC-09 release blockers](SEC09_RELEASE_BLOCKERS.md) and the unchanged [SEC01-EX01](SEC01_TOOLCHAIN_EXCEPTION.md).

## SEC-02 identity review

The seven SEC-0.5 findings above are historical. Their SEC-01 dispositions still apply. [SEC-02 evidence](SEC02.md) and [ASVS rows](ASVS_MATRIX.md) distinguish confirmed defects from untested controls.

| ID | Risk and mapping | Evidence, impact and disposition | Regression |
| --- | --- | --- | --- |
| SEC02-01 | High · CWE-287 · V6.3.4 | Password alone issued sessions to enrolled users. auth.ts:58 now consumes the factor under the user lock. Enrollment and migration revoke prior password-only sessions. Fixed. | security.integration covers missing, replay, successful TOTP, concurrent recovery and separate elevation |
| SEC02-02 | High · CWE-384 · V7.2.4 | Previous cookies survived elevation and password changes. trust-security.ts challenge and accounts.ts:108 replace the digest and preserve absolute expiry. Fixed. | security and accounts reject previous cookies including login fixation |
| SEC02-03 | Medium · CWE-362 · V7.2.1 | Concurrent exchanges could exceed the driver grant. driver-portal.ts:556 conditionally increments only the live observed grant. Fixed. | pr05.integration allows one winner and rejects reuse |
| SEC02-04 | Medium · CWE-613 · V7.3.1 | Idle sessions previously lasted eight hours. auth.ts:90 enforces 30 minutes since server activity, excluding identity polling. Fixed for API inactivity. | security.integration ages active session and checks 401 |
| SEC02-05 | Medium · CWE-307 · V6.3.1 | Per-process counters allowed independent replica budgets. identity-limit.ts:5 adds atomic production limits. Fixed at database layer. | concurrent 8 attempts admit 3. Ingress test pending |
| SEC02-06 | Medium · CWE-20 · V6.5 | Permissive envelope decoding allowed malformed representations. mfa.ts:17 checks canonical encoding, length and tag size. Fixed. | unit tests reject corrupt, truncated and wrong-user envelopes |
| SEC02-07 | Medium · CWE-754 · V15 | Empty Trivy Results previously permitted a clean disposition. image-gate.py:17 requires image ID, OS and relevant package inventory. Fixed. | test-gates.py rejects empty and incomplete reports |
| SEC02-08 | Medium · CWE-521 · V6.2.4/11/12 | Fixed. accounts.ts screens every new password against both offline snapshots and user context before hashing. Existing valid login credentials are unchanged. | unit and accounts.integration cover blocked, contextual, repeated and accepted inputs |
| SEC02-09 | Medium · CWE-287 · V6.5.6 | Fixed. auth.ts replace requires current password, existing MFA or recovery and new TOTP. Atomic replacement invalidates prior codes, sessions, elevations and approvals. | security.integration concurrent replacement, stale ticket, old proofs and restored login |
| SEC02-10 | Medium · CWE-287 · V6.5.5 | Fixed. mfa.ts clockStep and validTotp enforce one server step and reject excessive clock disagreement. | unit boundaries, invalid clock and malformed Unicode, integration replay |
| SEC02-11 | Medium · CWE-20 · V6.5.1 | Fixed. Non-ASCII inputs could reach unequal-length timing comparison. mfa.ts validates ASCII alphabet and byte length. | unit malformed byte lengths plus HTTP 400 |
| SEC02-12 | Medium · CWE-770 · V6.3.1 | Fixed in the isolated stack. Shared proxy budgets could deny service and expiry cleanup was unbounded. identity-limit.ts verifies the direct ingress peer, serializes shard admission and limits cleanup. | Caddy overwrite, spoofing, concurrent cross-replica and batch-size tests |
| SEC02-13 | High · CWE-287 · V7.5 | Fixed for scoped flows. A recent session was sufficient for enrolled password change and sensitive non-platform roles lacked an elevation gate. accounts.ts consumes proof. authorization.ts requires production step-up and keeps platform permissions separate. | security.integration denial before and after proof, non-admin enrollment, sensitive export denial and billing denial |
| SEC02-14 | Medium · CWE-613 · V7.3.1 | Fixed. Passive polling could keep a session alive. auth.ts only refreshes activity on explicit interaction or credential rotation. | polling preserves timestamps and expired activity returns 401 |

See [SEC-02-FIX](SEC02_FIX.md) for limits and [SEC-09](SEC09_RELEASE_BLOCKERS.md) for outstanding release work. No change to SEC-01 exceptions.

## SEC-02-FIX-2 review corrections

| ID | Review priority and control | Correction | Regression |
| --- | --- | --- | --- |
| SEC02-15 | P1 · CWE-20 · V6.3.1 | app.ts:202 now uses the account email schema before selecting the shared throttle key. Whitespace, including padding over 254 raw characters, previously fragmented or skipped the account budget. | security.integration alternates endpoints, replicas and client addresses, expects 429 after ten and permits an independent address |
| SEC02-16 | P2 · CWE-284 · V7.5.1–2 | accounts.ts:37 permits an enrolled user without remaining memberships to submit password and factor directly for a single account mutation. No organization elevation is issued. | security.integration covers concurrent recovery reuse, password change, old cookies, revocation and continued organization denial |
| SEC02-17 | P2 · CWE-1284 · V6.2.1/9 | contracts/src/accounts.ts:12 counts Unicode code points and rejects lone surrogates. New password fields no longer truncate supplementary characters. | unit.test and backend accounts.spec exercise lower and upper bounds |

[Validation record](SEC02_FIX_2.md). Review priorities are retained from the independent report.

## 2026-12-26 · [SEC-02-FIX-3](SEC02_FIX_3.md)

SEC02-18 · High · CWE-1104. All 20 new runtime matches cleared locally. Release still blocks the 30 inherited gosu matches.

## 2026-12-26 · [SEC-03](SEC03.md)

| ID | Severity | Evidence and risk | Remediation and regression |
|---|---|---|---|
| SEC03-01 | High · CWE-862 · ASVS V8 | packages/routing/src/engine.ts:1576. Reusing route economics across organizations can misattribute costs. | Include tenant in engine cache identity and skip restricted reads. routing.unit.test.ts requires a cold second tenant and independent warm hits. |
| SEC03-02 | High · CWE-863 · ASVS V8 | apps/api/src/data-portability.ts:712. Queued private exports must not retain removed requester privileges. | Check active team permission before work, storage and publication, qualify mutations by tenant and reauthorize downloads. pr05.integration.test.ts covers a nonmember requester, unrelated tenant and valid owner. |
| SEC03-03 | Medium · CWE-367 · ASVS V8 | apps/api/src/authorization.ts:107. Membership changes during asynchronous guard work can leave a stale decision. | Immutable scope and a final live role comparison. integration.test.ts covers downgrade and removal in the same session. Later changes still require transactional checks. |

All three changes are implemented with local synthetic regression evidence. No production exploitation or customer impact inferred.

SEC03-04 · Medium · CWE-459 · ASVS V8/V14. Independent review of 4121c54 noted a staged private ZIP could remain after a rejected publication. The exclusive job claim and revocation cleanup in apps/api/src/data-portability.ts:703–930 now prevent that residue. The PR05 test checks one write, failed publication, no stored key and ENOENT after downgrade. Cleanup failures require operator attention.

## 2026-12-26 · [SEC-04](SEC04.md)

| ID | Severity | Control and evidence | Regression |
|---|---|---|---|
| SEC04-01 | Medium · CWE-400/1321 · V2/V4 | apps/api/src/http.ts and app.ts bound structural complexity and reserved keys before domain processing. Byte limits alone did not cover these cases. | unit.test.ts shape boundaries and integration.test.ts request-target tests |
| SEC04-02 | Medium · CWE-693 · V3 | apps/web/src/proxy.ts adds an enforced per-document script policy and framing restrictions. | private-workspace.spec.ts nonce rotation, anonymous authorization and text rendering |
| SEC04-03 | Medium · CWE-918 · V4 | packages/routing/src/adapters and apps/api/src/messaging prevent following redirects with provider payloads. config.ts limits endpoint formats. | Mock-only routing and messaging checks in routing.unit.test.ts and unit.test.ts |
| SEC04-04 | Medium · CWE-209 · V16 | apps/api/src/data-portability.ts prevents storage exception messages from reaching job responses and new failure records. | pr05.integration.test.ts historic, failed write and rejected cleanup cases |

All four defense gaps addressed. Severity reflects potential impact. No compromise or production exposure inferred.

SEC04-05 · Medium · CWE-601 · V3. Independent review found incomplete browser redirect coverage in the driver, status and export paths. The shared API transport now confines all ten calls to the same origin and rejects redirects. The SEC-04 browser regression checks that a local redirected request stops before the second endpoint.

## 2026-12-26 · [SEC-05](SEC05.md)

All entries below are fixed in the proposed branch. Paths are relative to apps/api unless qualified. Independent review corrections are included with the underlying finding.

| ID | Severity / CWE / ASVS 5 | Evidence and impact | Change and regression |
|---|---|---|---|
| SEC05-01 | High / 841 / V2.3.1 | src/data-portability.ts:612 and src/finance-ledger.ts:116. Direct inserts bypassed trip state and created details the ledger could not parse. Old pending jobs retained default currency. | Version previews, verify completion twice and call postLedgerEntryInTx. pr05.integration rejects legacy previews and stale trips and reads canonical details. |
| SEC05-02 | High / 682 / V2.2.1 | src/data-portability.ts:69,409. Binary rounding and implicit TRY could misstate values. Ambiguous dot grouping could multiply amounts by 1000. | Decimal rounding, explicit currency and unambiguous formats. cpie.test and pr05.integration cover ties, malformed values, currency and revenue. |
| SEC05-03 | Medium / 20 / V2.2.3 | src/receivables.ts:216 and apps/web/src/features/private-workspace/receivables-workspace.tsx:124. Missing provenance could be labeled TCMB and future rates accepted. | Remove defaults, check dates and positive sourced rates at write time, reject nonfinite CPIE inputs. pr06.integration and cpie.test. |
| SEC05-04 | Medium / 639 / V8 | src/receivables.ts:147. Foreign customer identifiers could be stored on invoices. | Check the organization before linking. pr06.integration expects 404. |
| SEC05-05 | Medium / 362 / V2.3.3 | src/receivables.ts:155,241. Check then insert could surface uniqueness errors under contention. | Conflict-aware inserts within serializable retries, preserve unique indexes. pr06.integration exercises retries, competing settlement and audit rollback. |
| SEC05-06 | Medium / 682 / V2.2.3 | src/receivables.ts:433. Maintenance totals missed canonical MAINT and TYRE entries. | Accept both vocabularies. pr06.integration verifies canonical maintenance and historical tire totals. |

## 2026-12-26 · [SEC-06](SEC06.md)

Fixed on the proposed branch. Locations refer to apps/api/src unless otherwise identified.

| ID | Severity / CWE / ASVS | Evidence and impact | Correction and regression |
|---|---|---|---|
| SEC06-01 | High / 434 / V5.4.3 | documents.ts:806 and document-reconciliation.ts:179. Manual release outside production permitted use of unscanned content. | Require a clean rescan of identical bytes and a live role before release. Require CLEAN for sharing, OCR and download. documents.integration tests outage, recovery, revoked shares and expiry. |
| SEC06-02 | High / 367 / V5.4.3 | documents.ts:827. Independent review found a positive rescan could leave an unavailable state and permit a later retry. | Persist infection against the same content and condition release on unchanged status. documents.integration verifies the positive result survives another release request. |
| SEC06-03 | High / 345 / V5.4.3 | data-portability.ts:270,547,881,998. Import parsing lacked scan evidence and unchecked stored bytes could enter or replace an export. | Scan before parsing, reject legacy previews, filter by tenant, clean state and digest. Verify ZIP on read. pr05.integration exercises outage, missing evidence, altered files and a changed digest. |
| SEC06-04 | Medium / 863 / V8 | data-portability.ts:723,760. Retrying an export could add documents the requester excluded. | Persist the original scope and default historical retries to false. pr05.integration checks a successful retry against an eligible clean document. |
| SEC06-05 | Medium / 400 / V5.2.3 | storage-provider.ts:327,377,402. Unbounded responses and idle timeouts allowed excess resource use. A reply suffix could be misclassified. | Limit parallel scans, bytes, time and response grammar. rc03.unit covers slow, mixed, unavailable and oversized replies. |
| SEC06-06 | Medium / 20 / V5.2.2 | packages/documents/src/magic-bytes.ts:59 and storage-provider.ts:53,110. Truncated headers, oversized rasters and misleading names passed shallow validation. | Structural and pixel checks, private path checks, server-derived suffixes. documents.unit covers malformed files, path aliases and links. |
| SEC06-07 | Medium / 1236 / V5.2.3 | data-portability-helpers.ts:19,130. Hidden formula prefixes and ambiguous spreadsheet structure could alter interpretation. | Reject unsafe parts and headers, cap XML objects and neutralize hidden prefixes. pr05.unit covers CSV, formula and archive budgets. |

## 2026-12-27 · [SEC-07](SEC07.md)

- SEC07-01 High, CWE-863. Pilot status alone did not establish business verification and final confirmation trusted an earlier selector. Publication, counterparty and live authority checks added. Includes the reviewed dual-role level correction.
- SEC07-02 High, CWE-345. Commercial history relied on application convention. PostgreSQL protects revisions, decisions and booking terms. Selection checks canonical evidence and replay scope.
- SEC07-03 High, CWE-287. Sensitive profile changes could retain a verification claim. Require current elevation for verified or pilot identities, clear verification and queue human review.
- SEC07-04 Medium, CWE-799. Add revision budgets and review signals. Prevent repeat direct notices and release cancelled freight links while preserving unique active jobs.

Regression locations, reviewer corrections and outstanding operational risks are recorded in SEC07.md. Existing NO-GO decisions remain in force.

## 2026-12-27 · [SEC-08](SEC08.md)

| ID | Severity and evidence | Disposition and regression |
| --- | --- | --- |
| SEC08-01 | High · CWE-294 · V2.2.1, V8.2.2. apps/api/src/trip-location.ts:25. Stopping or switching replicas dropped replay protection and could republish coordinates. | Addressed by locked per-trip watermarks, stopped-session digests and sample checks. documents.integration.test.ts:644 races duplicate samples, stops on another replica and attempts delayed delivery. |
| SEC08-02 | High · CWE-200 · V14.2.1, V14.2.6. apps/api/src/documents.ts:1372,1437,1508. Free-text reservations and URL exposure could disclose private information. | Addressed for new links by redaction, bounded expiry, fragment and POST lookup. documents.integration.test.ts:742 and backend documents.spec.ts:596 cover cancellation, body lookup and minimized output. Legacy path compatibility remains a release risk. |
| SEC08-03 | Medium · CWE-400 · V1.3.6. packages/routing/src/provider-json.ts:2 and apps/api/src/live-data/http-client.ts:153,279. Unbounded decoded JSON and discarded redirect streams could exhaust resources. | Bounded reads, explicit retry policy, destination checks and redirect cancellation. live-data.unit.test.ts:319–347,361 onward. |
| SEC08-04 | Medium · CWE-20 · V2.2.1, V8.2.2. packages/routing/src/adapters/custom.ts:175, apps/api/src/routing-cache.ts:51. Unchecked origin metadata, stale forecasts and invalid indices could affect operational estimates. | Validate provenance, geometry, toll shape, cache, issue times and traffic range. live-data.unit.test.ts:336–359 and routing.integration.test.ts:355. |
| SEC08-05 | High · CWE-345 · V4.1.5. apps/api/src/messaging/email-provider.ts:121,144. Optional bearer authentication provided no mandatory per-delivery integrity or stable replay identity. | Outbound sender requires a dedicated signing key, timestamp and deterministic delivery ID. unit.test.ts:273 covers missing key, altered bytes and repeat identity. Receiver acceptance remains blocked. |

## 2026-12-27 · [SEC-09](SEC09.md)

Paths below are relative to infrastructure/deploy. Regressions use scripts/security/recovery-drill.py plus the isolated proxy and scanner checks documented in SEC09.md.

| ID | Severity and evidence | Remediation and regression |
| --- | --- | --- |
| SEC09-01 | High · CWE-250 · V13.3.2. compose.production.yaml:51,107,122 and roles.sh:28. Shared bootstrap authority risked unauthorized schema changes. | Split DDL, DML and backup roles with file secrets. Runtime schema creation, migration-table access and reader writes denied. Existing installations require migration. |
| SEC09-02 | High · CWE-284 · V13.2.1. compose.production.yaml:39,183,243 and Caddyfile:30. Shared backend network allowed unnecessary DB and scanner reachability. | Separate internal bridges, non-root services, bounded resources, private health probes. Rendered topology, TLS denial, UID and health tests. Host enforcement unverified. |
| SEC09-03 | High · CWE-312 · V14.2.4. backup-postgres.sh:8 and recovery.mjs:35. Plaintext durable snapshots could expose documents or record incomplete backups. | Encrypt before publication. Reject running API, absent storage marker, tampered archive and wrong key. External storage and escrow still blocked. |
| SEC09-04 | High · CWE-73 · V14.2.4. restore-drill.sh:5. Old cleanup could drop an existing operator-selected database on failure. | No database drop. Fixed networkless target, transactional restore, fresh document directory, repeated restore refusal and source preservation checks. |

Code dispositions do not close release blockers SEC05-06/07, existing image exceptions, external provider, MFA rotation or independent owner gates.

## SEC-10

- SEC10-01 High CWE-732 V16.4.2. roles.sh:38 inherited table writes permitted audit alteration. start-service.sh:15 and restore-drill.sh:17 now restrict the API. recovery-drill.py verifies denial on both clusters. Fixed for scripted deployment. Existing environments require verification.
- SEC10-02 Medium CWE-778 V16.3.3. audit-logs.ts:13 recorded actions without actionable alerts. security-monitor.ts emits allowlisted observations and bounded warnings. security-monitor.unit.test.ts verifies test channel. Local fix only. Operations must assign recipients and verify central delivery before pilot. See [runbook](SEC10.md).

## SEC-11 release review

[Final audit](FINAL_SECURITY_AUDIT.md) records the independent NO-GO and open evidence gaps. Use sprint-qualified IDs to distinguish baseline SEC05-01 through 06 from the later finance rows. Expanded Semgrep returned 17 candidates and one blocking diagnostic. No suppression or new exception. Retest each disposition against the pinned snapshot before release.

## SEC-09.5 integration

See [integration dispositions](SEC095.md). SEC05-06 remains open on Caddy. SEC05-07 and signing remain open. SEC10 audit privileges remain restricted. IND-31 through IND-39 await source evidence. No invented mapping or severity. Recurring price equality (CWE-682), FX replay origin (CWE-841), aggregate audit reads (CWE-732) and gateway enforcement (CWE-918) are covered by focused regressions and the recovery drill.
