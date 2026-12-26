# Image advisory evidence

Trivy 0.77.0, vulnerability database updated 2026-12-21T13:07:03.888668872Z. One scan was run per image/baseline. The Valhalla gateway and PostGIS were from the local engine cache. The remaining images resolved through Trivy's image sources. These digests describe inspected artifacts only. Valhalla is a local image with a repo digest matching its image ID and has no independent registry provenance evidence.

Counts are deduplicated within each artifact and again across the six artifacts using advisory ID, package name, installed version and package URL when available. When classifications disagree the highest rating is retained. Cross-image totals count package/advisory matches, with runtime reachability and vendor backports still to be adjudicated. Final FreightOS API/web layers are absent.

| Inspected image | Observed digest | Critical | High | Medium | Low | Unknown |
|---|---|---:|---:|---:|---:|---:|
| caddy:2.9-alpine | `caddy@sha256:b4e3952384eb9524a887633ce65c752dd7c71314d2c2acf98cd5c715aaa534f0` | 6 | 90 | 92 | 30 | 1 |
| clamav/clamav:1.4 | `clamav/clamav@sha256:e52e6f2993b54546561fc1f574e5ceba98c05f1b09fc74471f54297cabb3f89b` | 0 | 3 | 12 | 9 | 0 |
| freightos/valhalla-gateway:3.9.3 | `freightos/valhalla-gateway@sha256:e16e2bdce06d2429fc61ff43702b5cde4dd2334b538ea1576ff940a9b46aa731` | 2 | 77 | 182 | 120 | 20 |
| node:22-alpine | `node@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400` | 1 | 37 | 22 | 4 | 0 |
| postgis/postgis:17-3.5 | `postgis/postgis@sha256:01a6a70e41e6c4467c8f55f6063555ed72db2d6662cd0d571040d42eadaeb6f6` | 27 | 331 | 635 | 629 | 71 |
| python:3.12-slim-bookworm | `python@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2` | 2 | 77 | 180 | 119 | 20 |
| Cross-image unique | | 36 | 538 | 943 | 792 | 92 |

## 2026-12-26 · [SEC-02-FIX-3](SEC02_FIX_3.md)

Rebuilt PostGIS and Valhalla. Local Trivy confirmed 20 new High matches reduced to zero. Independent review and CI required. Release remains blocked.
