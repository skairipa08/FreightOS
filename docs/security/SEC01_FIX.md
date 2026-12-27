# SEC-01-FIX independent review corrections

Resumed [draft PR #56](https://github.com/skairipa08/FreightOS/pull/56) at `9bebe14133267ab2eeb0bd1ce1390c04d895cb55`. Fetched `main` remained `484ba73e5bbc0b28848c4d40538d1649c49a0d54`. The existing toolchain, scans and advisory records were reused.

## Image gates

CI builds and scans API, web and Valhalla, plus the three unique digest-pinned Compose images. This covers PR, main, scheduled, manual and `v*` release-tag runs. A manual release scan uses `release_scan=true`. Release scans block on every High/Critical match. Other scans block on any match outside the exact review ledger or once its UTC expiry is reached.

The [review-time ledger](../../scripts/security/image-dispositions.json) expires on 2027-01-15 UTC. It records 22 Caddy, 304 PostGIS, 3 ClamAV and 56 Valhalla High/Critical package matches covered by the existing scans. API and web have no matching dispositions. Each entry identifies the advisory, package, installed version, PURL and severity. External scopes require the exact configured digest reference. The Valhalla scope requires the matching hash of its Dockerfile, Python wheel lock, gateway and data builder inputs. A scope change, version change, or severity escalation blocks if the observed match lacks an exact entry. CI publishes the blocking and still-open reviewed matches alongside the SBOMs. These records are release blockers, with ownership and removal criteria in the [SEC-09 handoff](SEC09_RELEASE_BLOCKERS.md).

## Semgrep and protected paths

The reviewed default rule snapshot is pinned by [SHA-256](../../scripts/security/semgrep-rules.sha256), alongside the existing Semgrep 1.190.0 executable pin. The registry download must match the reviewed bytes before execution. Upstream updates require reviewing and updating the hash. The [SEC01-EX01 record](SEC01_TOOLCHAIN_EXCEPTION.md) and its exact CVE, scope, expiry and compatibility check are unchanged.

| Existing diagnostic | Disposition |
|---|---|
| `apps/web/src/app/(accounts)/pilot-baslangic/page.tsx` | Partial TSX parse. Reviewed span and unchanged bytes only. |
| `apps/web/src/features/demo-workspace/fixtures.ts` | Partial TypeScript parse. Reviewed span and unchanged bytes only. |
| `apps/web/src/features/private-workspace/pilot-workspace.tsx` | Partial TSX parse. Reviewed span and unchanged bytes only. |
| `infrastructure/valhalla/Dockerfile` | Partial Dockerfile parse. Reconfirmed against the current hashed wheel-lock Dockerfile. Reviewed spans and unchanged bytes only. |
| `packages/matching/src/consolidation.ts` | Partial TypeScript parse. Reviewed spans and unchanged bytes only. |
| `packages/routing/src/data/turkey-provinces-81.ts` | Rule timed out on the generated dataset. Every timeout blocks. The per-rule timeout budget is 20 seconds. |

Partial-parse records expire on 2027-01-15 UTC. A new diagnostic, changed span or source hash, internal analysis skip, timeout, bad report, or nonzero scanner exit fails the check. These parser limitations leave coverage gaps in full-source scans. Existing Quality tests and Trivy Dockerfile checks provide separate evidence.

[CODEOWNERS](../../.github/CODEOWNERS) routes workflow, scanner, toolchain, exception and image-input changes to the repository owner. Active ruleset `30139330` enforces independent approval, stale review dismissal, and the Quality and Security checks for every change to `main`, including these paths. The owner retains the approved PR-only emergency bypass. Code-owner-specific enforcement is still off. An eligible alternate reviewer and adoption of the CODEOWNERS file on `main` are prerequisites to adding that requirement without blocking owner-authored work.

No verified signing readiness was established. GitHub reported the resumed Codex checkpoint unsigned, and recent commits in the inspected Antigravity release worktree were unsigned. Neither workspace showed configured automatic commit signing. Existing active PRs and the active ruleset were left untouched. Forward-only signature enforcement remains pending verified identities and a non-disruptive signing trial for both agents.

## Targeted verification

Scanner policy fixtures cover exact matches, release gates, expiry, scope changes, severity escalation, malformed reports, changed Semgrep source and unexpected timeouts/skips. The XLSX fixtures cover exact archive budgets, one-below limits, malformed workbooks and the supported row limit with a sparse worksheet. The integration runs simultaneous preview requests for two synthetic tenants and a malformed workbook. It checks isolation, rejection and that preview does not commit data. Final CI results are recorded on [PR #56](https://github.com/skairipa08/FreightOS/pull/56).
