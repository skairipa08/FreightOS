# Independent implementation priorities

INFERRED planning estimates for one engineer on existing infrastructure, EUR/month excluding labor and external licences. UNKNOWN commercial fees. References in TECHNICAL_REPORT.md and DATA_SOURCES.csv. No product scope changes approved.

|Priority|Impact and action|Days|Monthly|Dependency and acceptance test|
|---|---|---:|---:|---|
|P0|High. Resolve KGM discrepancy and reject impossible axle profiles|2–4|0–5|L + HGS, approved dated tariff and crossing inclusion. Replay 3199/3200, invalid one axle, duplicate bridge and changed effective date|
|P0|High. Reuse existing Turkey OSM/Valhalla path for independent truck evidence|5–10|0–100|Geofabrik licence attribution, graph build capacity, truck restriction audit. Test low bridge, ferry exclusion and unroutable leg. Unknown road stays UNAVAILABLE|
|P0|High. Separate route and cost coverage in ranking|2–3|0|M + C. Block definitive winner on PARTIAL Munich fixture even with FULL costs|
|P1|High. Extend L with versioned fuel observations|4–8|0–20|Check EPDK permissions first. Evaluate OpenVan country fallback for Europe. Keep province and country scopes distinct, require unit, currency, effective time, retrieval time, licence and source digest. Reject stale or conflicting rates|
|P1|High. Validate retailer and EEA evidence independently|6–12|0–30|Written redistribution rights and release dictionary. Compare like fuel grades by province. Vehicle group priors require fill validation|
|P2|High. Reprice manual dispatch and feasible insertion plan|12–25|0–100|Validated truck matrix, shifts, units, service events and cold-chain constraints. Reconcile rejected cargo and customer allocations to ledger|
|P2|Medium. Split missed and realized savings and report risk exposure|5–9|0–10|Frozen alternatives, actuals and incident denominators. Suppress sparse rankings|
|P3|Medium. Explain top actions deterministically and evaluate charging coverage|4–8|0–20|Scoped permissions, approved Open Charge Map subset, connector freshness. No generated amounts|

Keep commercial gate closed. A public page alone grants no feed entitlement. Obtain provider terms and approved test tenancy before live comparisons.

## RE-FIX-01 status

VERIFIED code 402996d implements axle validation, local tariff boundary and replay guards, route recommendation gating and immutable child re-ranking. The P0 geometry and partial-route cases are covered by regression tests. UNKNOWN actual December Osmangazi pricing and commercial data authorization remain open.
