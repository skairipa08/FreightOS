# Final security audit · SEC-09.5 integration

> **2026-12-31 Mutabakat Notu (`LEGACY-CLOSURE-01`, `main` `e5cfea5`):**
> - **Güvenlik kararı değişmedi: NO-GO.** Mevcut tüm güvenlik kapıları ve son kullanma tarihleri (`2027-01-15`) korunmaktadır.
> - **Kurucu yetkisi:** `main` ruleset (`30139330`) üzerinde `required_approving_review_count: 0`; diğer tüm dal korumaları (`pull_request`, `non_fast_forward`, `deletion`, zorunlu `quality`/`security` CI) aktiftir.
> - **Paket yöneticisi politikası:** `pnpm@10.34.10` ve `pnpm-workspace.yaml` içindeki `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade` ve `blockExoticSubdeps: true` aktif olarak doğrulanmıştır. `GHSA-w4g8-mp59-hhc3` (`glob@15.0.9`, 2026-12-31T00:30Z, PR #96 OSV bulgusu) `glob@15.0.14` + `minimatch@11.0.26` ile kapatılmıştır (`pnpm audit --audit-level=low`: `0` açık); `minimumReleaseAge: 10080` korunarak yalnızca 3 tam sürüm (`glob@15.0.14`, `minimatch@11.0.26`, `@isaacs/nonrecursive-glob-match@1.1.14`) geçici olarak hariç tutulmuştur (`2027-01-01` / `2027-01-04` sonrası kaldırılabilir).
> - **Açık gerçek dış engeller:** Caddy `v2.11.9` (22 High; `github.com/go-jose/go-jose/v3` `v3.0.5` için düzeltilmiş v3 sürümü yayımlanmadı — `CVE-2026-116587`), `IND-31..39` kayıp kaynak raporu, `SEC05-07` imzalı artifact provenance ve harici olay bildirim/saklama/rotasyon kanıtları açık kalır.

**Security NO-GO** at integrated code `300eeceafd280d7eea07d651b6fb90176ba3285f` against main `6ae307900ec6371a5aa80595538d219934168312`. [Integrated report](SEC095.md) supersedes the historical counts below. [PR #85](https://github.com/skairipa08/FreightOS/pull/85) binds the documentation-inclusive SHA and hosted results. Caddy, scanner coverage, unavailable independent findings, release provenance, key custody and operational prerequisites remain open.

## Historical SEC-11 audit

**Security NO-GO** · 2026-12-27. No pilot or release authorization. Commercial, legal and production approvals remain separate and unassessed.

The integrated candidate is [PR #83](https://github.com/skairipa08/FreightOS/pull/83) at `44d73206772a368a15360ac7fa9e757371b4415b`. Main was `9d56a07e2493c8f4a1cb72a89fe92f8f10309f86`, fetched separately. SEC-11 changes verification and reporting only. The stacked PR records the final test revision, run links and review. No production access, merge, new exception or real alert.

## Independent decision

A fresh reviewer checked the candidate, tenant inventory, historical ledger, controls and [Quality](https://github.com/skairipa08/FreightOS/actions/runs/52098323245) and [Security](https://github.com/skairipa08/FreightOS/actions/runs/52098323275) results. Both PR checks passed. The reviewer independently ran 14 monitor, billing and document tests and 12 CPIE tests from apps/api. The root billing invocation had the wrong migration working directory and passed from the package. The reviewer also ran the financial property suite. The decision remains NO-GO even with green CI. No independent claim of exhaustive endpoint or scanner retesting.

## Dispositions

[Finding ledger](FINDINGS.md) contains 62 distinct sprint-scoped entries. The SEC-0.5 and SEC-05 IDs overlap. Count each original row once under its sprint. There are 26 High, 33 Medium and three corrections retained as one P1 and two P2. Package matches below use a different unit. The scope below summarizes prior remediation with sampled rechecks. A code fix does not establish deployment compliance.

| Ledger scope | Evidence and residual status |
|---|---|
| SEC-0.5 01–04 | Dependency and CI fixes recorded. Recheck lock and workflow gates on every PR. |
| SEC-0.5 05–07 | High 05 partial. Ruleset 30139330 active with one approval, last-push approval, stale dismissal, strict quality/security and history protection. No signature rule. High 06 open on images. Medium 07 open on signed provenance. |
| SEC-02 01–18 | Identity, throttling, replay, session and scanner corrections recorded. Verify [identity regressions](SEC02_FIX_2.md) and [image corrections](SEC02_FIX_3.md). Production ingress, key rotation and clock assurance blocked. |
| SEC-03 01–04 | Tenant and revocation fixes recorded. [Matrix](SEC03_MATRIX.tsv) now has 253 routes including POST tracking/view, 222 live-membership and 31 handler-reviewed. Integration snapshot and role checks cover entry rules. Exhaustive object, field, role and tenant permutations remain untested. |
| SEC-04 01–05 | Validation and browser fixes recorded. Scoped HTTP checks below. No general browser or authenticated scanner clearance. |
| SEC-05 01–06 | Financial mutation, rounding, scope and contention corrections recorded. Decimal oracle passed. Integration covers competing settlements and rollback. No live settlement. |
| SEC-06 01–07 | Quarantine and private document fixes recorded. Current signatures, exhaustive codecs and production object storage remain unverified. |
| SEC-07 01–04 and SEC-08 01–05 | Marketplace, verification and provider protections recorded. Commercial provider, map artifact and live integrations remain blocked. |
| SEC-09 01–04 | Restricted topology, secrets and recovery tested in isolation. Current candidate CI restored 37 migrations and documents, denied mutation and verified rollback in 27.8 seconds. Offsite custody and production RPO/RTO unproven. |
| SEC-10 01–02 | Runtime audit restrictions tested on both clusters. Six direct writers consolidated. Emitter delivery, redaction, propagation and deduplication tested. Medium 02 remains partial for operational delivery. |

[ASVS matrix](ASVS_MATRIX.md) records selective evidence. Unmapped controls and untested combinations remain unverified. No ASVS level certification. See [release dependencies](SEC09_RELEASE_BLOCKERS.md) and [incident runbook](SEC10.md).

## Scanner and test evidence

- Candidate Security artifact had seven SBOMs. All six image IDs matched their SBOM metadata. PostGIS 29 High and 1 Critical, Caddy 22 High, ClamAV 3 High. API, web and Valhalla had zero reported High/Critical matches. These 55 unresolved matches block release. Historical [CSV](SEC01_IMAGE_ADVISORIES.csv) observations include superseded bases and must not be added. PR mode permits reviewed entries. No release-mode pass or signed published digest.
- CI bootstrap checks digests for OSV 2.8.0, Trivy 0.77.0, Gitleaks 8.30.1 and Zizmor 1.33.1. Semgrep 1.190.0 uses [pinned rules](../../scripts/security/semgrep-rules.sha256). SEC01-EX01 applies only to the pinned isolated scanner MCP dependency until the earlier removal condition or 2027-01-15. No change to gates.
- Local `.sec00/gitleaks/gitleaks.exe git --redact=100 --no-banner --gitleaks-ignore-path scripts/security/known-history.gitleaksignore --report-path .sec00/sec11-leaks.json .` scanned 391 commits with no undispositioned matches. Existing history fingerprints remain subject to expiry. `python scripts/security/test-gates.py` passed six fixtures.
- Expanded workspace scan **failed**, separate from PR-diff gates. `PYTHONUTF8=1 .sec00/.venv/Scripts/semgrep.exe scan --config .sec00/snapshots/3be23ae776ff19410f26d1da6e3d6b765014238f45897f1e784f5886609738b6/semgrep-rules.yaml --metrics off --disable-version-check --error --timeout 20 --json --output  .sec00/sec11-semg.json --max-target-bytes 5000000 .` ran 500 rules on 951 files, 108 ignored by existing patterns. 17 rule matches. Nine in development-only Impeccable scripts, three pnpm policy recommendations, one Git blob identity comparison in docs/sec00/verify.py:36, two fixed loopback URLs with redirects denied in routing.ts:881 and trips.ts:72, two operator scripts using URL retrieval in infrastructure/valhalla/validate_and_benchmark.py:125 and scripts/extract-kgm-2026-tariffs.py:105. These require disposition and are not 17 confirmed vulnerabilities. `python scripts/security/semgrep-gate.py .sec00/sec11-semg.json` recognized four existing partial parses and rejected a syntax diagnostic on .agents/skills/impeccable/scripts/impeccable. Do not suppress. The expanded scan preceded the SEC-11 test edits.
- `node scripts/security/sec05-properties.cjs` passed 5,000 deterministic decimal products against integer half-up arithmetic, seed 260005. From apps/api run `node --test dist/test/security-monitor.unit.test.js dist/test/billing.unit.test.js dist/test/documents.unit.test.js` and `node --test dist/test/cpie.test.js`.
- In an isolated migrated and seeded loopback PostGIS fixture following [SEC-04](SEC04.md), set SEC11_AUTH_CONTRACTS=true, WEB_ORIGINS=http://127.0.0.1:3102 and the ephemeral DEV_SEED_PASSWORD. Run `.sec00/.venv/Scripts/python.exe scripts/security/sec04-contracts.py`. Three Schemathesis public contracts, synthetic login, authenticated identity and single-organization checks with no-store, logout and ZAP 2.17.1 passive readiness passed. An initial generated authenticated case failed. Explicit session requests preserved cookie handling and passed. No crawling, active scanning, authenticated ZAP assessment or staging traffic.
- Final CI commands in Quality include pnpm build, lint, typecheck, test, test:e2e, test:integration, test:migration and test:e2e:backend. Security rechecks policies, lockfile, changes, workflows, images, SBOM and isolated recovery. See PR for exact final results.

## Required actions

Dates are proposed review deadlines, never automatic approvals. Accountable roles require named owner confirmation.

1. Platform and security, 2026-12-30. Resolve all Critical/High image matches, establish signature readiness for both agents, verify current scanner signatures, perform full release scan and independently verify final image and map provenance.
2. Engineering security, 2027-01-03. Resolve expanded scan coverage and disposition each match, review dependency policies, complete authorized authenticated assessment and close remaining tenant and ASVS evidence gaps. No new Low issue confirmed. Unclassified matches remain open.
3. Operations and privacy, 2027-01-05. Address medium provenance and alert delivery gaps, assign primary and backup recipients, verify secure transport, retention and cross-replica aggregation. Exercise secret rotation, offsite restore and containment with operator acknowledgement. Confirm RPO and RTO before pilot.
4. Release owner, before any cutover. Reconcile current main, obtain independent review and rerun the full gates on the exact integrated release artifacts. Keep all other NO-GO gates intact.
