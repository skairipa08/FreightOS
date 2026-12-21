# SEC-00 toolchain · 2026-12-21

Local review checkpoint on codex/sec-00 at D:/fos-sec00. Base 484ba73e5bbc0b28848c4d40538d1649c49a0d54 matched origin/main and git ls-remote origin refs/heads/main. GitHub Quality succeeded on that base. The original tree had a modified handoff and untracked inputs. Both remain untouched. No deployment, application audit, production data, shared database or release gate change. Finding counts at all severities are unassessed. Independent review required.

## Verification and provenance

Windows x64, Python 3.11.9, uv 0.13.15, Node 24.23.0 and npm 11.21.3. Reviewed registered GitHub upstream metadata (gh api repos/OWNER/REPO), release assets, PyPI project links and npm repository and engine fields. All registered projects were unarchived with pushes in September–December 2026. This indicates activity only. Portable packages require local file access and process execution. The lifecycle test uses the local Docker API from the host only.

[SHA256SUMS](SHA256SUMS) records exact upstream URLs and SHA-256. GitHub release asset digests matched before extraction, including Adoptium Temurin JRE 17.0.21.1+2 (GPL-2.0 with Classpath exception). OWASP snapshots use exact commit IDs from upstream default branches. All four use CC-BY-SA-4.0. Snapshot and pgTAP archive hashes were measured locally over HTTPS and ZIP CRC checked, without independent signature verification. All 11 pins rechecked successfully. Python wheel hashes are in requirements.txt and npm integrity hashes in package-lock.json.in. Existing @playwright/test uses the base pnpm-lock.yaml integrity pin. Reused installed version and browser were checked at runtime.

| Upstream | Version | License | Observed smoke result |
|---|---|---|---|
| semgrep/semgrep | 1.190.0 | LGPL-2.1-or-later | Local rule hit synthetic print, expected exit 1 |
| gitleaks/gitleaks | 8.30.1 | MIT | Clean synthetic directory, exit 0 |
| google/osv-scanner | 2.8.0 | Apache-2.0 | Offline synthetic advisory matched, exit 1 |
| aquasecurity/trivy | 0.77.0 | Apache-2.0 | Dockerfile DS-0002 and DS-0026, exit 0 |
| zizmorcore/zizmor | 1.33.1 | MIT | Offline fixture workflow, exit 0 |
| zaproxy/zaproxy | 2.17.1 | Apache-2.0 | Requestor HTTP 204, exit 0 |
| schemathesis/schemathesis | 4.36.4 | MIT | Synthetic OpenAPI GET case created offline, exit 0. apps/api/src/openapi.ts established applicability |
| dubzzz/fast-check | 5.0.1 | MIT | 100 integer cases, seed 42, exit 0 |
| microsoft/playwright | 1.65.2 | Apache-2.0 | Chromium 159.0.8154.6 read SEC00 title in memory, exit 0 |
| Cisco-Talos/clamav | 1.5.5 | GPL-2.0 | Custom fixture signature detected, expected exit 1 |
| testcontainers/testcontainers-node | 12.2.3 | MIT | Isolated start, exec, stop and removal passed |
| theory/pgtap | 1.3.4 | PostgreSQL-style terms in upstream README | CREATE EXTENSION and one assertion passed |

## Reproduce in a fresh dedicated worktree

Run in PowerShell at the worktree root. Use a trusted Playwright installation matching the base lock and set PW_ROOT to its repository root if different from D:/FreightOS. Keep .sec00 private and ignored. Stop on any unexpected error.

~~~powershell
mkdir .sec00
Set-Location .sec00
python ../docs/sec00/prepare.py
uv venv --python 3.11
uv pip install --system-certs --python .venv/Scripts/python.exe --only-binary :all: --require-hashes -r ../docs/sec00/requirements.txt
uv pip check --python .venv/Scripts/python.exe
Copy-Item ../docs/sec00/package.json.in package.json
Copy-Item ../docs/sec00/package-lock.json.in package-lock.json
$env:NODE_USE_SYSTEM_CA='1'
npm ci --ignore-scripts --no-audit --no-fund
npm ls --depth=0
python -u ../docs/sec00/smoke.py
~~~

Initial setup used curl.exe -fsSL --retry 2 -o FILE URL for the listed pins and Python zipfile extraction after verification. Generated the Python lock with the command in its header from one exact requirement per line (semgrep==1.190.0, zizmor==1.33.1, schemathesis==4.36.4). Installed from that lock. Generated npm pins with npm install --ignore-scripts --no-audit --no-fund --save-exact fast-check@5.0.1 testcontainers@12.2.3 --fetch-retries=1. Default package clients initially failed certificate validation. System trust resolved the failures with TLS verification enabled. uv checked 83 compatible packages and npm listed both direct pins. [smoke.py](smoke.py) contains exact commands and expected codes for all ten successful subprocess checks.

## SEC-00-FIX · 2026-12-21

Resumed 32a0a427. No reinstall. Docker Desktop started normally via docker desktop start --timeout 90. Engine 29.10.1. Confirmed the cached PostgreSQL 17 image index against Docker Hub using docker buildx imagetools inspect with the digest in SHA256SUMS. No host DB access, published ports or host mounts. Testcontainers uses network none and explicit cleanup in finally instead of a socket-mounted helper. The per-process setting below applies only to this test.

Run from .sec00 after prepare.py, with GitHub CLI and Docker Desktop available.

~~~powershell
python ../docs/sec00/verify.py
python ../docs/sec00/functional.py
node -e "process.env.TESTCONTAINERS_RYUK_DISABLED='true';require('../docs/sec00/lifecycle.cjs')"
~~~

All three exited 0. The lifecycle passed twice with pgTAP 1.3.4, plan 1..1, ok 1 - sum and confirmed removal. The verified SQL template uses upstream Linux and numeric version substitutions. OSV-Scanner returned the expected exit 1 for SEC00-2099-1 in a synthetic offline PyPI database. Trivy used bundled configuration checks only. ZAP Automation Framework sent GET /sec00 to an ephemeral loopback fixture and received the required 204. No live vulnerability feeds, application targets or baseline work.

All 11 SHA-256 values were recomputed unchanged. GitHub release metadata matched the exact URL and SHA-256 for ClamAV asset 760393115, Gitleaks 378333178, Temurin 771493297, OSV 893654841, Trivy 816999208 and ZAP 772506362. For source ZIPs the upstream manifest is the recursive Git tree at the commit. Verified ZIP commit comments and every included blob against GitHub. No OWASP omissions. The six pgTAP omissions match [export rules](https://github.com/theory/pgtap/blob/968eb53a33114e83042b3bdb0c664b5b80cf8bdf/.gitattributes). These are authenticated upstream metadata comparisons without detached signature validation. License table checked against upstream metadata and package records. pgTAP SQL header also identifies revised FreeBSD terms. Independent review pending.
