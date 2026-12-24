# RE-03 · Independent Truck Road Routing Handoff

- **Base:** `feat/re-02-turkish-tolls` (`624ae47`, stacked on PR #60)
- **CI Registration:** `infrastructure/valhalla/test_re03_truck_routing.py` registered in `.github/workflows/quality.yml`.

## Verified Dataset & Provenance (Live Local Gateway)

- **Image:** `freightos/valhalla-gateway:3.9.3` (reused; no rebuild)
- **Dataset:** `turkey-probe-a1a01197` · `1816` tiles · bbox `[25.5, 35.8, 44.9, 42.2]`
- **Checksums:** `osmMd5=a1a0119710114b7ca5b20ec9da4b2c0d` (`osmMd5Verified: true`), `osmSha256=f9aa77eb5af90979a787f93091c6acbc848ac06562219975957430ea0961f2d5`
- **Toll archive:** `tolls.sqlite` (`ld03`: `12396` prices, `10` bridges, `377` gates, `11` gaps)
- **Licence / Attribution:** `ODbL-1.0` (`© OpenStreetMap contributors`) · `rollbackAvailable: true` (`marmara-v1-a1a01197`)

## Live Real-Road Truck Benchmarks (40t, 5-axle, 3.95×2.55×16.5m, `avoidFerry=true`)

| Corridor | Alts | Distance (km) | Time (min) | Geometry pts | Tolls (count) | Known Toll (TRY) | Unknown Toll (km) | Latency (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Gemlik→Gebze | 2 | 69.964 | 47 | 1058 | 2 | 3360.00 | 44.260 | 747.6 |
| Gebze→Gemlik | 2 | 70.757 | 48 | 1116 | 2 | 3360.00 | 44.402 | 127.6 |
| Düzce→Arifiye | 2 | 72.378 | 55 | 622 | 0 | 0.00 | 0.000 | 317.3 |
| Istanbul→Ankara | 3 | 521.284 | 315 | 6268 | 2 | 2368.00 | 304.546 | 2265.7 |
| Istanbul→Adana | 3 | 998.358 | 605 | 9829 | 3 | 2706.00 | 410.892 | 1320.9 |

## Verified Unit / Python Guards

- `test_gateway_audit.py` + `test_re03_truck_routing.py`: **13/13 PASS** (0.076s).
- `gateway.py` uses `costing: 'truck'` exclusively (no car/auto, no straight-line/Haversine fallback); overweight, ADR, special permits, and invalid axle counts fail closed.

## Remaining Gaps / Blockers

- **International corridor:** Not covered by `turkey-probe-a1a01197` (Turkey bbox only; `BLOCKED_NO_EU_OSM_TILES`).
- **Live traffic & commercial providers:** Static OSM speeds only; `HERE_API_KEY` / `PTV_API_KEY` absent; `restrictionCsvAttached: false`; `LIVE_DATA_PRODUCTION_GATE=false`.
- **Security CI:** `.github/workflows/security.yml` remains on unmerged `codex/sec-01`/`02` (PR #56/#57).
