# Skydive external dependencies and release limits

2026-12-31 · HOLD · [Consolidation PR 91](https://github.com/skairipa08/FreightOS/pull/91)

## Core inventory

| ID | Dependency | Evidence required before closure |
| --- | --- | --- |
| 64 | Approved OCR processor and representative scanned documents | Confirm extracted fields, review low confidence and reject unsupported scans. Document classification alone does not read a scan. |
| 80 | Invoice OCR and authorized line-item samples | Reconcile line items, tax, currency and totals against reviewed invoices. Retain explicit financial review. |
| 110 | Target ERP, approved sandbox access and field mapping | Demonstrate an isolated exchange, retries, duplicate prevention and reconciliation. No live ERP was contacted. |

## Merge and release

- Per founder authorization (2026-12-31), mandatory human approval is permanently removed (`required_approving_review_count: 0` on `main` ruleset `30139330`). Required `pull_request`, `non_fast_forward`, `deletion`, and green `quality`/`security` status checks remain enforced. Auto-merge is disabled. No bypass or direct `main` push. Production remains **NO-GO**.
- The seven original Semgrep matches were cleared in the pinned targeted rescan at 4bf0b0f and 9eb3946. Retain the full release scan gate. The historical Caddy scan reported 22 High matches across 13 CVEs. A clean pinned image or a reviewed replacement with equivalent TLS, header, proxy and isolation controls is still required. See the [edge proxy assessment](MASTER_COMPLETION_TRACKER.md#review-update--2026-12-29).
- Licensed truck, toll, traffic and weather inputs, field validation and physical device checks remain open. The nearby-load search is a local pilot. It uses a fresh device fix rounded to three decimals and only routes with matching truck approach evidence. It cannot guarantee that all nearby loads were evaluated.
- Production import requires an authorized clean scanner verdict. The Excel test used an isolated scanner fixture. Regulated signing, external payment collection and production integrations remain gated.
- P2 expansion remains separate. Seven partial rows outside the core are 131, 143, 147–149, 161 and 170. Recovery exercises, alert validation, the extended Skydive rehearsal and final regression are separate release tasks.

## Pilot integration contract

A permitted client can request GET `/api/v1/trips/fleet-report` using the existing authenticated session and `X-Organization-Id` for one current owner or admin membership. Use the normal application sign-in and approved origins. Do not copy session cookies or embed credentials. The route uses the same session and organization guards as the rest of the API. The response contains the organization ID, UTC interval, up to 100 driver history groups and 50 directional lane and currency groups. Unknown estimates are null. Reauthorize separately for each branch. No unattended access or cross-tenant grants are issued.

Each branch uses its own organization and membership. Fleet comparison is available for the first 20 organizations in the operations selector. Rates use confirmed marketplace loads in the prior 28 days. Dispatchers still verify vehicle combinations, payload, equipment and times before assignment. Functional batch tests do not establish production throughput.
