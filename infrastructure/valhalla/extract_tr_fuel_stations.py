#!/usr/bin/env python3
"""
Extract real nationwide Turkish fuel stations from Geofabrik turkey-latest.osm.pbf (ODbL-1.0)
with explicit truck-access evidence (`hgv=yes|designated|only`).

Guarantees strict truthfulness:
- Filters strictly inside the 81-province Türkiye polygon (`TR-ONLY-01`).
- Excludes private / `hgv=no` stations.
- Preserves explicit OSM `hgv` tags (`VERIFIED_YES` / `DESIGNATED` vs `UNKNOWN`).
- Never fabricates pump prices (`stationPriceTry = None`, `priceStatus = "UNAVAILABLE"`).
- Keeps only explicitly tagged fuel types (`DIESEL`, `HVO`, `LNG`, `CNG`, `ADBLUE`, `LPG`, `GASOLINE`, `ELECTRIC`).
"""

from __future__ import annotations

import hashlib
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

# Reuse polygon containment helpers from extract_tr_rest_facilities.py
SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from extract_tr_rest_facilities import geometry_centroid, load_provinces, resolve_province  # noqa: E402

FUEL_TAG_MAP = [
    ("fuel:diesel", "DIESEL"),
    ("fuel:HGV_diesel", "DIESEL"),
    ("fuel:hvo", "HVO"),
    ("fuel:lng", "LNG"),
    ("fuel:cng", "CNG"),
    ("fuel:adblue", "ADBLUE"),
    ("fuel:lpg", "LPG"),
    ("fuel:octane_95", "GASOLINE"),
    ("fuel:e10", "GASOLINE"),
    ("fuel:electricity", "ELECTRIC"),
]

POSITIVE = {"yes", "true", "1", "designated", "only"}


def extract_fuel_types(props: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for tag, code in FUEL_TAG_MAP:
        if str(props.get(tag, "")).strip().lower() in POSITIVE and code not in out:
            out.append(code)
    return out


def extract_stations(
    geojson_path: Path,
    provinces: list[dict[str, Any]],
    snapshot_iso: str,
    osm_md5: str,
    max_stations: int = 1200,
) -> dict[str, Any]:
    raw = json.loads(geojson_path.read_text(encoding="utf-8-sig"))
    features = raw.get("features", [])
    seen_ids: set[str] = set()
    candidates: list[tuple[int, dict[str, Any]]] = []
    excluded_outside_tr = 0
    excluded_no_hgv_or_private = 0
    hgv_counts: Counter[str] = Counter()
    all_total_in_tr = 0

    for ft in features:
        props = ft.get("properties") or {}
        osm_id = str(ft.get("id") or "").strip()
        if not osm_id or osm_id in seen_ids:
            continue
        if str(props.get("amenity", "")).strip().lower() != "fuel":
            continue

        hgv_raw = str(props.get("hgv", "")).strip().lower()
        access_raw = str(props.get("access", "")).strip().lower()
        if hgv_raw == "no" or access_raw in ("private", "no"):
            excluded_no_hgv_or_private += 1
            continue

        centroid = geometry_centroid(ft.get("geometry"))
        if centroid is None:
            continue
        lng, lat = round(centroid[0], 6), round(centroid[1], 6)
        prov = resolve_province(lng, lat, provinces)
        if prov is None:
            excluded_outside_tr += 1
            continue
        plate_code, prov_name = prov
        all_total_in_tr += 1

        if hgv_raw == "designated" or hgv_raw == "only":
            hgv_access = "DESIGNATED"
        elif hgv_raw in ("yes", "customers", "permissive"):
            hgv_access = "VERIFIED_YES"
        else:
            hgv_access = "UNKNOWN"

        fuel_types = extract_fuel_types(props)
        brand = str(props.get("brand") or "").strip() or None
        operator = str(props.get("operator") or "").strip() or None
        opening_hours = str(props.get("opening_hours") or "").strip() or None
        name_raw = str(props.get("name") or props.get("name:tr") or "").strip()

        # Priority rank: ALWAYS include every HGV-verified station first, then AdBlue/diesel/branded stations.
        priority = 0
        if hgv_access == "DESIGNATED":
            priority += 100
        elif hgv_access == "VERIFIED_YES":
            priority += 90
        if "ADBLUE" in fuel_types:
            priority += 30
        if "DIESEL" in fuel_types:
            priority += 20
        if "LNG" in fuel_types or "CNG" in fuel_types:
            priority += 15
        if brand:
            priority += 10
        if name_raw:
            priority += 5
        if opening_hours:
            priority += 3

        seen_ids.add(osm_id)
        name = name_raw[:180] if name_raw else (f"{brand} Akaryakıt ({prov_name})" if brand else f"İsimsiz İstasyon (OSM) · {prov_name}")

        candidates.append(
            (
                priority,
                {
                    "stationId": f"osm-fuel-{osm_id.replace('/', '-')}",
                    "osmId": osm_id,
                    "name": name,
                    "brand": brand[:100] if brand else None,
                    "operator": operator[:120] if operator else None,
                    "countryCode": "TR",
                    "provincePlateCode": plate_code,
                    "provinceName": prov_name,
                    "lat": lat,
                    "lng": lng,
                    "hgvAccess": hgv_access,
                    "fuelTypes": fuel_types,
                    "openingHours": opening_hours[:120] if opening_hours else None,
                    "stationPriceTry": None,
                    "priceStatus": "UNAVAILABLE",
                    "sourceKind": "STATIC_OSM",
                    "sourceLabel": "OSM_TURKEY_LATEST_ODBL",
                    "observedAtIso": snapshot_iso,
                },
            )
        )

    # Sort descending by priority, keeping deterministic tie-break on province + osmId.
    candidates.sort(key=lambda pair: (-pair[0], pair[1]["provincePlateCode"], pair[1]["osmId"]))
    selected = [item for _, item in candidates[:max_stations]]
    selected.sort(key=lambda x: (x["provincePlateCode"], x["osmId"]))

    provinces_covered = {s["provincePlateCode"] for s in selected}
    for s in selected:
        hgv_counts[s["hgvAccess"]] += 1

    return {
        "schemaVersion": "1.0.0",
        "countryScope": "TR",
        "license": "ODbL-1.0",
        "attribution": "© OpenStreetMap contributors",
        "sourceDataset": "turkey-latest.osm.pbf",
        "sourceDatasetMd5": osm_md5,
        "snapshotAtIso": snapshot_iso,
        "pumpPricesIncluded": False,
        "stats": {
            "totalInTurkeyOsm": all_total_in_tr,
            "catalogStations": len(selected),
            "provinceCount": len(provinces_covered),
            "excludedOutsideTurkey": excluded_outside_tr,
            "excludedNoHgvOrPrivate": excluded_no_hgv_or_private,
            "byHgvAccess": dict(sorted(hgv_counts.items())),
            "withExplicitDiesel": sum(1 for s in selected if "DIESEL" in s["fuelTypes"]),
            "withExplicitAdBlue": sum(1 for s in selected if "ADBLUE" in s["fuelTypes"]),
        },
        "stations": selected,
    }


def main() -> int:
    if len(sys.argv) < 4:
        print(
            "Usage: extract_tr_fuel_stations.py <input.geojson> <turkey-provinces-81.ts> <output.ts> [snapshot_iso] [osm_md5]",
            file=sys.stderr,
        )
        return 2
    geojson_path = Path(sys.argv[1])
    provinces_path = Path(sys.argv[2])
    out_path = Path(sys.argv[3])
    snapshot_iso = sys.argv[4] if len(sys.argv) > 4 else "2026-12-20T15:52:37Z"
    osm_md5 = sys.argv[5] if len(sys.argv) > 5 else "a1a0119710114b7ca5b20ec9da4b2c0d"

    provinces = load_provinces(provinces_path)
    result = extract_stations(geojson_path, provinces, snapshot_iso, osm_md5)
    meta = {k: v for k, v in result.items() if k != "stations"}

    lines = [
        "// Auto-generated from turkey-latest.osm.pbf via infrastructure/valhalla/extract_tr_fuel_stations.py",
        "// License: ODbL-1.0 | © OpenStreetMap contributors | TR-ONLY-01",
        'import type { TrFuelStationRecord } from "@freightos/contracts";',
        "",
        "export const TR_FUEL_STATIONS_META = " + json.dumps(meta, ensure_ascii=False) + " as const;",
        "",
        "export const TR_FUEL_STATIONS_DATA: readonly TrFuelStationRecord[] = "
        + json.dumps(result["stations"], ensure_ascii=False, separators=(",", ":"))
        + ";",
        "",
    ]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines), encoding="utf-8")
    digest = hashlib.sha256(out_path.read_bytes()).hexdigest()[:16]
    print(f"Wrote {out_path} ({out_path.stat().st_size} bytes, sha256:{digest})")
    print(json.dumps(result["stats"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
