# Sprint 11.5.4 Windows release candidate

The partner ZIP installs the approved Sprint 11.5.3 application at f87048e. Installer changes remain in [PR 16](https://github.com/skairipa08/FreightOS/pull/16). No merge or further release approval. [Kerem guide](KEREM_KURULUM.txt) · [Operations and recovery](PREVIEW_RELEASE.md).

## Evidence

- Windows development host, isolated profile directories. Installed from GitHub with the developer Git and Node removed from PATH in a second bootstrap exercise. Verified pinned MinGit, Node 24, pnpm 9.1.0 and PostgreSQL 17 downloads. The machine already had caches and Windows runtimes. Docker and WSL were not used.
- Local forced build passed all seven tasks. Lint, typecheck, two launcher tests and 93 API unit tests passed. [Push](https://github.com/skairipa08/FreightOS/actions/runs/49134077255) and [PR](https://github.com/skairipa08/FreightOS/actions/runs/49134085657) passed at checkpoint 5f7cab5. CI covered 44 integration tests, migrations, 25 public browser and 8 real-backend browser tests. Check PR 16 for the final head checks.
- WinForms smoke harness redirected shortcuts to an isolated folder and substituted an HTTP fetch for opening a visible browser. Three shortcuts created. Web, direct readiness and proxied readiness returned success. All five distinct demo credentials returned HTTP 200 through the web proxy. Catalog contained 190 rows.
- Unchanged launch reused processes without rebuild. Unreachable test remote after a full stop reopened the installed version. Busy listener survived the port test. Only preview-owned processes stopped.
- Local-only test remote at checkpoint used the same application with an empty update commit, then a duplicate table migration (Prisma P3018, SQLSTATE 42P07), then broken API TypeScript. These fixture commits bypassed the GitHub origin check only in a disposable test copy. The successful update and both fallbacks retained the edited organization name, five users, a session and 190 catalog records. Old migration history and introspection fingerprint were checked before serving. Final hardening added independent demo passwords and narrower allowed DDL.

## Open acceptance

No pristine Windows VM was available. Desktop interaction by a partner, actual internet disconnection, a second approved GitHub promotion and exhaustive manual verification of every module remain open. CPIE and consolidation have automated coverage. External production integrations are not configured. Package is unsigned. Retained database copies and checkouts require disk space. No real customer data, tokens, local environment or database files belong in the ZIP.

The package verification pass corrected a locale-sensitive INSTALL argument. Three launcher tests now pass locally. The corrected CMD started the redirected UI harness from a directory containing spaces and reached the healthy web page.

An authenticated manifest probe initially returned 403 because the base development seed lacks pilot activities. Added first-install-only synthetic carrier and shipper pilot settings, one rigid vehicle, a driver and two freight records. Applied this fixture transaction on the isolated Windows test cluster and verified HTTP 200 via the web proxy for manifests, vehicles, drivers, organizations, catalog, trips and finance endpoints. The local change guard also preserved an untracked file and deferred the upgrade.
