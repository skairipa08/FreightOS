# SEC-02-FIX-3 · image remediation and validation

PR #57 resumes 76c5bee4384bc680793f66e6321e8040c6c09079 on codex/sec-02. [Security 51882439376](https://github.com/skairipa08/FreightOS/actions/runs/51882439376) identified 18 new High matches on PostGIS and two on Valhalla. Trivy 0.77.0 with database updated 2026-12-25 19:14 UTC found no Debian 13 fixed versions for the seven IDs.

| Advisory | Previous matches | Final runtime |
|---|---:|---|
| CVE-2026-111124, CVE-2026-111125 | 2 | No CFITSIO package on Alpine |
| CVE-2026-144713, CVE-2026-144715 | 8 | Alpine krb5-libs 1.22.5-r0 |
| CVE-2026-146838 | 6 | PostGIS uses musl. Valhalla requires [Ubuntu Noble libc6 2.39-0ubuntu8.14](https://ubuntu.com/security/CVE-2026-146838) or later |
| CVE-2026-149235 | 1 | No Mozilla NSS runtime package |
| CVE-2026-155199 | 3 | Alpine GDAL 3.13.3-r0 without HDF4 dependency or driver. No upstream all-builds fix claimed |

Local final image IDs and inventory from Trivy with all packages enabled

- PostGIS sha256:e815f73eeb937e892114867ea0b8f18b089cf4921539203c15377e4aa348b2a3, 116 OS and four Go packages. The only matches are 29 High and one Critical on gosu. SHA-256 52c8749d0142edd234e9d6bd5237dff2d81e71f43537e2f4f66f75dd4b243dd0 equals the prior binary. Only those exact previously reviewed tuples carry over to the hashed recipe. Build verifies the binary. Release mode rejected all 30 locally.
- Valhalla sha256:6b54f9e432da926b115fa5230ca847a96828a2a43b397e16f6a6719f12215104, 110 OS and seven Python packages, zero High/Critical. The digest-pinned Python builder supplies only hash-locked wheels. Native bindings and tile builder reported 3.9.3. Dataset CLI help passed. No live data or large map build.
- Six gate tests passed. Local isolated smoke with existing SEC-01 API/web fixtures covered 32 migrations, geography, exact Decimal dump/restore, readiness, Caddy and ClamAV. CI builds fresh application images. Check the PR head for final CI and independent review.

## Additional checks after a0b91b2

Trivy DS-0002 flagged the inherited entrypoint running initially as root. PostgreSQL now starts as UID 70 and backup as UID 1000, matching the API document owner. All four Dockerfiles passed the local High/Critical configuration check. The synthetic Debian 17.11 / PostGIS 3.6.4 dump restored into the same versions on Alpine. Numeric(24,6), geography and Unicode text matched after restart. The backup profile script verified both database and private document archive checksums in isolation. ST_GDALDrivers reported zero HDF drivers with all available drivers enabled in a disposable database.

## Operator handoff

Existing glibc PGDATA must stay offline during cutover. A synthetic unmarked cluster was rejected before startup. Keep the original volume and verified logical backup. Use a separate fresh PostgreSQL 17 Alpine volume and restore into an empty database created from template0. The default initialized database already contains the tiger schema and failed the strict restore test. Provision a fresh backups volume writable by UID 1000 and retain historical backups separately. Then validate extensions, locale-dependent ordering, indexes, row counts, financial totals and backup recovery before switching traffic. Roll back to the intact original stack before accepting writes if any check fails. No production migration authorized. Rebuild both Compose database and backup services together.

SEC-09 NO-GO remains for unresolved image matches, signed final image provenance, reproducibility of distribution updates and actual cutover validation. Review expiry stays 2027-01-15. SEC01-EX01 unchanged. No release, merge or repository policy change.
