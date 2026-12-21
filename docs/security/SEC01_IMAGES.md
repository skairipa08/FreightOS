# SEC-01 image scan comparison

Trivy 0.77.0 and advisory DB 2026-12-21T13:07:03.888668872Z. Counts deduplicate advisory, package, installed version and package URL within an image. [Package-level dispositions](SEC01_IMAGE_ADVISORIES.csv) give scanner fixed versions and before/after presence. An absent match reflects this scan of the replacement artifact. Applicability remains open for residual matches.

| Phase | Scope | Critical | High | Medium | Low | Unknown |
|---|---|---:|---:|---:|---:|---:|
| baseline | Caddy | 6 | 90 | 92 | 30 | 1 |
| baseline | PostGIS | 27 | 331 | 635 | 629 | 71 |
| baseline | ClamAV | 0 | 3 | 12 | 9 | 0 |
| baseline | Node build base | 1 | 37 | 22 | 4 | 0 |
| baseline | Valhalla | 2 | 77 | 182 | 120 | 20 |
| baseline | Python base | 2 | 77 | 180 | 119 | 20 |
| selected | Caddy | 0 | 22 | 26 | 13 | 1 |
| selected | PostGIS | 6 | 298 | 480 | 437 | 90 |
| selected | ClamAV | 0 | 3 | 12 | 9 | 0 |
| selected | Node build base | 1 | 37 | 22 | 4 | 0 |
| selected | Python base | 0 | 51 | 77 | 69 | 20 |
| selected | Valhalla | 0 | 56 | 85 | 69 | 20 |
| candidate | PostGIS Alpine | 1 | 77 | 74 | 21 | 1 |
| selected | Final API | 0 | 0 | 0 | 0 | 0 |
| selected | Final web | 0 | 0 | 0 | 0 | 0 |

Caddy is the internet-facing service. The updated pin has zero Critical findings. High matches in its binary or collaborating OS packages still require vendor response and reachability review. PostGIS, backup jobs and clamd are internal or operator-run surfaces. Debian PostgreSQL 17 / PostGIS 3.6 base changes reduce critical matches significantly but leave Critical matches for libmariadb3/mariadb-common (CVE-2026-44172 and CVE-2026-49261), libxml2 (CVE-2026-6653), and Go stdlib detected in gosu (CVE-2025-68121). MariaDB packages are transitive OS components; the primary workload uses PostgreSQL. libxml2 is a library transitively available to spatial or XML processing. gosu is used at startup and whole-stdlib detection does not establish that the affected TLS code is called. Treat all of these as open until vendor disposition and reachability are verified. The Alpine candidate reduces the count further but requires a separately validated migration from the existing glibc/locale baseline. The production Compose template keeps Debian and the existing NO-GO gates.

The Node builder still contains a scanner-reported critical bundled package. Final API and web images copy only the Node executable from that base. The patched final API and web scans had zero reported matches. Their BusyBox runtime packages resolved to 1.38.0-r13, eliminating CVE-2026-124747 from both scan results. The final Valhalla Trixie build and scan completed with zero Critical and 56 High findings. The derived gateway uses a pinned Python base, hash-verified Python wheel lock and local build policy. Publication and signed artifact provenance remain open.

| Application image | Inspected local image ID |
|---|---|
| Final API | `sha256:e7fac4ee8bc49daf65019e8cbd2204bdf7ce68ab9aef5ec16ae16b89c548855a` |
| Final web | `sha256:568a9ad39b51fac75aaa630e2323342920c553e73b2acc86cb2c87658f0da9f5` |
| Valhalla | `sha256:c6d76b4f6de5e4e629f91f7e785dc33ecc3abc855376e8feedd8bf7eea6b1a5c` |
