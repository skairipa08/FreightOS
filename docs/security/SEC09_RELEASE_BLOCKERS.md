# SEC-09 release blockers carried from SEC-01-FIX

Release state **NO-GO**. Verify closure before enabling deployment or attaching a release attestation.

| Blocker | Evidence and closure requirement |
|---|---|
| SEC05-06 unresolved image advisories | [Package-level advisory evidence](SEC01_IMAGE_ADVISORIES.csv) and [expiring review dispositions](../../scripts/security/image-dispositions.json). The selected Debian PostGIS scan has six Critical matches. Caddy, ClamAV, PostGIS and Valhalla also have open High matches. Upgrade or establish documented vendor and runtime applicability for each residual, verify chosen digests, rerun clean release scans, and repeat the isolated migration, backup/restore and health checks. |
| SEC05-07 artifact provenance | Upstream image inputs are digest-pinned and local final builds produced SBOMs. Published image identities, signatures or attestations, deployment-time verification and rollback evidence remain pending. Bind the reviewed source SHA, SBOM and image digest to signed provenance in SEC-09 and verify against the expected signer. |

Review-time CI dispositions preserve visibility of existing findings. The release image gate fails on the same findings.

## SEC-02 additions

For Valhalla, retain the security run's valhalla.json with build_revision, recipe scope, final Docker image_id, inventory and advisory disposition beside the CycloneDX SBOM. CI compares the actual build ID with Trivy metadata. This local configuration digest does not establish a registry manifest digest or signed provenance. Obtain and independently verify both before release. SEC05-06 and SEC05-07 remain blocking.

Keep NO-GO pending a trusted ingress and multi-replica exercise, owner-controlled MFA key injection and recovery drill, lost-factor revocation, review of password lists and time windows, and resolution of the [identity matrix](ASVS_MATRIX.md) gaps. Private immutable rules storage for hosted runners requires an approved internal distribution path.

## SEC-02-FIX release prerequisites

The local tests supersede the earlier untested status for factor replacement, proxy handling and time boundaries. Production remains NO-GO.

1. Security owner must provision a unique random 256-bit MFA key per environment from an approved secret manager. Separate reader and rotation permissions. Limit plaintext material to the runtime and keep logs, configuration dumps, CI and backups free of unprotected keys. Environment-variable injection alone is insufficient evidence of lifecycle control.
2. Before first release, implement versioned key identification and authenticated re-encryption, verify old and new reads during a controlled transition, check row counts and decryptability, test restore and rollback, and remove old-key access only after retention and recovery obligations are met. Never replace the current single key in place while enrolled seeds exist. Require incident revocation and verified re-enrollment if a key is compromised. Exercise lost-device and no-backup-code escalation with independent identity checks. There is no password-only recovery override.
3. Verify actual ingress routing, source address preservation, reserved subnet availability, isolation and proxy header replacement. Validate clock synchronization and alert on drift across all replicas and PostgreSQL. Test high availability, shard saturation and alerting before rollout. Confirm enrollment readiness and coverage of sensitive routes added by concurrent main work.
4. Assign a maintainer to review and refresh both offline datasets, their licenses, provenance and integrity pins. Verify the two replacement forms in supported browsers and accessible assistive technology. Preserve SEC05-05 through SEC05-07, image release gates, immutable rule distribution and signing prerequisites.

## 2026-12-31 · SEC-IMAGE-CLOSURE-01 status update

Remediated all image vulnerability blockers at source without suppressing findings or extending `expires_utc` (`2027-01-15`):

- **Caddy:** Replaced prebuilt `caddy:2.11-alpine` (22 HIGH CVEs) with `infrastructure/deploy/Dockerfile.caddy` built from pinned Caddy `v2.11.9` (`0d98caea58f794f88e709b1bef2880996a471bca`, SHA-256 verified tarball), `golang:1.27.5-alpine3.25`, `alpine:3.25.1`, `smallstep/certificates@v0.31.0` (removes `go-jose/v3` / `CVE-2026-116587`), `klauspost/compress@v1.21.0` (`CVE-2026-116591`), and `golang.org/x/net@v0.65.0` (`CVE-2026-78661`, `CVE-2026-97044`). Local Trivy `0.77.0` `--release` scan: **0 HIGH/CRITICAL** (`v2.11.9+fos-sec1`).
- **PostGIS / gosu:** `Dockerfile.postgis` already rebuilds `gosu` with Go `1.27.5` (eliminating all 30 `stdlib v1.24.6` matches including `CVE-2025-68121`). Local scan against fresh DB caught `sqlite-libs 3.54.1-r1` (`CVE-2026-154739`, `CVE-2026-154740`); added `'sqlite-libs>=3.54.1-r2'` floor alongside `'krb5-libs>=1.22.5-r0'`. Updated stale Debian PostGIS digest in `scripts/security/testcontainers-interrupt.cjs`. Local Trivy `0.77.0` `--release` scan: **0 HIGH/CRITICAL**.
- **ClamAV:** `Dockerfile.clamav` upgrades `busybox`, `busybox-binsh`, and `ssl_client` to `1.38.0-r13` (eliminating `CVE-2026-124747`). Local Trivy `0.77.0` `--release` scan: **0 HIGH/CRITICAL**.
- **Dispositions:** Removed all stale matches from `scripts/security/image-dispositions.json` (`matches: []` across all scopes). `expires_utc` remains `2027-01-15`; `image-gate.py` blocks any HIGH/CRITICAL match on any date when `matches` is empty and still fails closed on expiry whenever any exception exists.
- **Valhalla & CI provenance (`SEC05-07`):** Added `scripts/security/write-provenance-manifest.py` and a least-privilege `attest-provenance` job in `.github/workflows/security.yml` using SHA-pinned `actions/attest-build-provenance@4d101475d8b20a2381f78447822ac1eab6504dd8` (`v4.2.2`, `push-to-registry: false`) to sign `provenance/release-provenance.json` and `sbom/valhalla.cdx.json`. Genuine remaining external blocker: no authorized OCI container registry push/manifest-digest signing exists yet; `registry_manifest_signed` stays `false` and production remains **NO-GO**.

## 2026-12-26 · Carry-forward from accepted SEC-02-FIX-3

[CI artifact 17886573895](https://github.com/skairipa08/FreightOS/actions/runs/51884591521/artifacts/17886573895) on PR #57 head 3a0d56a34fef28cc061b7add78ce80a9826279e7 and merge revision 8a591bdde5001e3b4c70e67c519d04afe8506532 contains seven populated SBOMs and six matched image identities. The 20 new High matches across seven CVEs are gone. Outstanding review-time matches are PostGIS 29 High and one Critical, Caddy 22 High and ClamAV three High. The 2027-01-15 expiry and release rejection remain active.

- PostGIS sha256:58e488bc4cd181b88ae0828c711472c0127d48c66ec4f43b2b1229cf88c2a435
- Valhalla sha256:43910d3d7d0d7f80073696ca92626e891493d39bf36ad50531837e9b8677cab3

These CI identities have no signed release provenance. Preserve NO-GO pending reproducible distribution updates, signed final artifacts, full map build and [database cutover and backup-volume verification](SEC02_FIX_3.md). No production cutover was performed.
