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
