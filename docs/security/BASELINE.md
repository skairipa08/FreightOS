# SEC-0.5 security baseline

- Audit target: `484ba73e5bbc0b28848c4d40538d1649c49a0d54`, fetched from `origin/main` on 2026-12-21. GitHub Quality run [50660367866](https://github.com/skairipa08/FreightOS/actions/runs/50660367866) succeeded for that exact revision.
- Accepted toolchain checkpoint: `510085535c9be9c8c3cf0afb5fd661f3c171c645`. The dedicated evidence branch `codex/sec-0.5` descends from SEC-00. Its product tree matches the audit target. The dirty primary worktree and separate Antigravity branches were left in place.
- Disposition: independent review required. Existing release disposition remains NO-GO. Seven consolidated findings are open: Critical 0, High 4, Medium 3, Low 0. Image advisory counts are reported separately because package presence and deployed exploitability are distinct evidence.
- Scope: 33 API controllers with 249 declared handlers (111 GET, 116 POST, 22 PATCH), 20 Next app pages, conditional OpenAPI/Swagger, Caddy ingress, container definitions, Git history reachable from the target, pnpm lockfile, six available images, CI workflow and repository controls. See [endpoint inventory](ENDPOINTS.md), [threat model](THREAT_MODEL.md) and [coverage](ASVS_MATRIX.md).
- Validation: public advisory and signature retrieval, static scans and synthetic loopback/container fixtures. Application integration, migration, browser E2E and a fresh application build were deferred under the sprint rules. Existing Quality evidence applies to the target and provides historical regression coverage. No application requests, provider calls, production data access or gate changes were made.

## Evidence summary

| Check | Observed result |
|---|---|
| OSV live query | 786 packages inspected, 3 affected package/version pairs; exit 1 |
| Trivy clean target archive | Live DB, 3 pnpm advisories matching OSV by alias; 3 recognized Dockerfiles with 81 total passing checks; Compose and Caddy reviewed as source |
| Trivy images | 6 image/base scans completed; final API/web images were unavailable, so Node base is partial coverage |
| Semgrep | 403 targets, 497 rules executed, 4 candidates; see dispositions below |
| Zizmor | 3 mutable-action annotations consolidated as one finding, plus 1 checkout credential-handling annotation awaiting review |
| Gitleaks | 85 generic-pattern history candidates, 76 snapshot candidates, 0 SEC-00 delta matches; 1 confirmed synthetic github-pat detection |
| ClamAV | Authenticated update channel downloaded and tested main 63, daily 28218 and bytecode 339; engine 1.5.5 loaded daily 28218 |
| ZAP | Loopback GET spider reached child page, passive scan yielded alerts 10020, 10021, 10036, 10038; ZAP and corrected harness exited 0 |
| pgTAP and cleanup | pgTAP 1.3.4 created and asserted on PostgreSQL 17; hard-killed client left owned container running with Ryuk disabled. Supervisor removed the owned container with anonymous volumes requested via `docker rm -fv`. |

## Candidate disposition

- Semgrep's two HTTP annotations occur at fixed loopback destinations with redirect rejection in [routing.ts](../../apps/api/src/routing.ts#L879) and [trips.ts](../../apps/api/src/trips.ts#L71). Gateway caller and local process identity remain untested. The urllib annotation is in an operator-run [benchmark script](../../infrastructure/valhalla/validate_and_benchmark.py#L125), outside the deployed request path. The MFA storage annotation is a hardening candidate. The reader passes a fixed 16-byte tag slice at [trust-security.ts](../../apps/api/src/trust-security.ts#L39). Explicit parameter enforcement and malformed-envelope tests remain unverified.
- Gitleaks candidates concentrate in public catalog records and seed/test values. The generic pattern alone does not establish a valid credential. Candidate-by-candidate adjudication is pending, including the historical progress-note entry. Raw matches and their positions stay local. No credential validity probes were run.
- Trivy's container advisory counts include OS and application artifacts. Reachability, vendor exceptions, platform differences, repository provenance, and fixed digest selection require review before deployment.
- Existing routing/financial findings AUD-01–36 are tracked in [LD-FIX-01](../LD-FIX-01.md) and the [handoff](../../AGENT_HANDOFF.md). Their documented closure is prior evidence. No new runtime validation was performed for them.
