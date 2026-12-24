# RE-03 · Independent Truck Road Routing Handoff

- **Base:** `feat/re-02-turkish-tolls` (`624ae47`, stacked on PR #60)
- **Scope:** Validate existing Valhalla truck gateway, restriction guards, tariff propagation, and fallback safety (`02_TRUCK_ROUTING.md`).

## Verified

- `infrastructure/valhalla/gateway.py` enforces `costing: 'truck'` exclusively (no car/auto, no straight-line/Haversine fallback).
- `build_truck_options` converts mm→m and kg→metric tons, enforces `avoid_tolls`/`avoid_ferry`, and fails closed on overweight, missing dimensions, invalid axle counts, ADR tunnel codes, ADR classes, and special permits.
- `test_gateway_audit.py`: **10/10 PASS**.
- `test_re03_truck_routing.py`: truck dimensions/units, avoidance flags, overweight/ADR/axle fail-closed guards, and `3199/3200 mm` tariff class boundaries.
- Prebuilt local images detected: `freightos/valhalla-gateway:3.9.3`, `freightos-sec01-valhalla:local` (no rebuild executed).

## Remaining Gaps / Blockers

- **Live corridor benchmark matrix** (`Gemlik–Gebze`, `Düzce–Arifiye`, `Istanbul–Ankara`, longer TR corridor) not executed live in this session because no running Valhalla container with mounted OSM tiles was active.
- **Commercial providers:** `HERE_API_KEY` / `PTV_API_KEY` absent; `LIVE_DATA_PRODUCTION_GATE=false`.
- **Security CI:** `.github/workflows/security.yml` remains on unmerged `codex/sec-01`/`02` (PR #56/#57).
