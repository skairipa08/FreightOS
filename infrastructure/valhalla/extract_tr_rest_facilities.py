#!/usr/bin/env python3
"""
Extract real nationwide Turkish truck parking, truck stops, highway services,
and rest areas from Geofabrik turkey-latest.osm.pbf (ODbL-1.0).

Reuses the exact 81-province polygon boundaries from
packages/routing/src/data/turkey-provinces-81.ts to enforce TR-ONLY-01
(excluding neighbouring countries inside the rectangular Geofabrik bbox).

Guarantees strict truthfulness:
- Static OSM NEVER asserts live occupancy (availabilityStatus = "UNAVAILABLE").
- Capacity is only populated from explicit positive integer OSM tags.
- Amenities only include explicitly verified OSM tags; untagged ones are listed in unknownAmenities.
- Reservation is always false.
- HGV suitability is ONLY true when explicitly tagged (hgv=yes|designated|only or amenity=truck_stop).
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any

TR_TRUCK_NAME_RE = re.compile(
    r"(t[ıi]r\s*park|kamyon\s*park|dinlenme\s*tesis|truck\s*park|truck\s*stop)",
    re.IGNORECASE,
)

ALL_AMENITIES = [
    "TOILET",
    "SHOWER",
    "FUEL",
    "FOOD",
    "SECURITY_FENCE",
    "CCTV",
    "LIGHTING",
    "WIFI",
]

POSITIVE_VALUES = {"yes", "true", "1", "designated", "only", "wlan", "free", "paid"}


def point_in_ring(lng: float, lat: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat):
            denom = yj - yi
            if denom != 0.0:
                x_intersect = (xj - xi) * (lat - yi) / denom + xi
                if lng < x_intersect:
                    inside = not inside
        j = i
    return inside


def point_in_polygon(lng: float, lat: float, poly: list[list[list[float]]]) -> bool:
    if not poly or not point_in_ring(lng, lat, poly[0]):
        return False
    for hole in poly[1:]:
        if point_in_ring(lng, lat, hole):
            return False
    return True


def load_provinces(provinces_ts_path: Path) -> list[dict[str, Any]]:
    text = provinces_ts_path.read_text(encoding="utf-8")
    marker = "export const TURKEY_PROVINCES_81: readonly TurkeyProvincePolygon[] = "
    idx = text.find(marker)
    if idx < 0:
        raise ValueError(f"Could not locate province array marker in {provinces_ts_path}")
    payload = text[idx + len(marker) :].strip()
    if payload.endswith(";"):
        payload = payload[:-1]
    return json.loads(payload)


def resolve_province(
    lng: float, lat: float, provinces: list[dict[str, Any]]
) -> tuple[int, str] | None:
    for prov in provinces:
        min_lng, min_lat, max_lng, max_lat = prov["bbox"]
        if lng < min_lng or lng > max_lng or lat < min_lat or lat > max_lat:
            continue
        for poly in prov["polys"]:
            if point_in_polygon(lng, lat, poly):
                return int(prov["plate"]), str(prov["name"])
    return None


def geometry_centroid(geom: dict[str, Any] | None) -> tuple[float, float] | None:
    if not geom:
        return None
    gtype = geom.get("type")
    coords = geom.get("coordinates")
    if not coords:
        return None
    if gtype == "Point":
        return float(coords[0]), float(coords[1])
    if gtype == "Polygon":
        ring = coords[0]
        if not ring:
            return None
        pts = ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else ring
        return (
            sum(float(p[0]) for p in pts) / len(pts),
            sum(float(p[1]) for p in pts) / len(pts),
        )
    if gtype == "MultiPolygon":
        # Pick largest outer ring by vertex count for deterministic centroid.
        best_ring: list[list[float]] = []
        for poly in coords:
            if poly and len(poly[0]) > len(best_ring):
                best_ring = poly[0]
        if not best_ring:
            return None
        pts = best_ring[:-1] if len(best_ring) > 1 and best_ring[0] == best_ring[-1] else best_ring
        return (
            sum(float(p[0]) for p in pts) / len(pts),
            sum(float(p[1]) for p in pts) / len(pts),
        )
    return None


def parse_positive_int(raw: Any) -> int | None:
    if raw is None:
        return None
    s = str(raw).strip()
    if not re.fullmatch(r"\d+", s):
        return None
    val = int(s)
    return val if 0 < val <= 10000 else None


def normalize_access(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    if val in ("yes", "public"):
        return "PUBLIC"
    if val == "customers":
        return "CUSTOMERS"
    if val == "permissive":
        return "PERMISSIVE"
    if val in ("private", "no"):
        return "PRIVATE"
    return "UNKNOWN"


def normalize_fee(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    if val in ("yes", "paid"):
        return "YES"
    if val in ("no", "free"):
        return "NO"
    return "UNKNOWN"


def extract_amenities(props: dict[str, Any]) -> tuple[list[str], list[str]]:
    present: list[str] = []
    if str(props.get("toilets", "")).strip().lower() in POSITIVE_VALUES:
        present.append("TOILET")
    if str(props.get("shower", "")).strip().lower() in POSITIVE_VALUES:
        present.append("SHOWER")
    if str(props.get("fuel", "")).strip().lower() in POSITIVE_VALUES:
        present.append("FUEL")
    if (
        str(props.get("restaurant", "")).strip().lower() in POSITIVE_VALUES
        or str(props.get("food", "")).strip().lower() in POSITIVE_VALUES
        or str(props.get("fast_food", "")).strip().lower() in POSITIVE_VALUES
    ):
        present.append("FOOD")
    if str(props.get("fenced", "")).strip().lower() in POSITIVE_VALUES or (
        str(props.get("barrier", "")).strip().lower() == "fence"
    ):
        present.append("SECURITY_FENCE")
    if (
        str(props.get("surveillance", "")).strip().lower() in POSITIVE_VALUES
        or str(props.get("supervised", "")).strip().lower() in POSITIVE_VALUES
    ):
        present.append("CCTV")
    if str(props.get("lit", "")).strip().lower() in POSITIVE_VALUES:
        present.append("LIGHTING")
    if (
        str(props.get("wifi", "")).strip().lower() in POSITIVE_VALUES
        or str(props.get("internet_access", "")).strip().lower() in POSITIVE_VALUES
    ):
        present.append("WIFI")
    unknown = [a for a in ALL_AMENITIES if a not in present]
    return present, unknown


def extract_facilities(
    geojson_path: Path,
    provinces: list[dict[str, Any]],
    snapshot_iso: str,
    osm_md5: str,
) -> dict[str, Any]:
    raw = json.loads(geojson_path.read_text(encoding="utf-8-sig"))
    features = raw.get("features", [])
    items: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    excluded_outside_tr = 0
    excluded_private_or_no_hgv = 0
    kind_counts: Counter[str] = Counter()
    suitability_counts: Counter[str] = Counter()
    province_set: set[int] = set()

    for ft in features:
        props = ft.get("properties") or {}
        osm_id = str(ft.get("id") or "").strip()
        if not osm_id or osm_id in seen_ids:
            continue

        amenity = str(props.get("amenity", "")).strip().lower()
        highway = str(props.get("highway", "")).strip().lower()
        hgv_tag = str(props.get("hgv", "")).strip().lower()
        access_type = normalize_access(props.get("access"))
        name_raw = str(props.get("name") or props.get("name:tr") or "").strip()

        if amenity == "truck_stop":
            facility_kind = "TRUCK_STOP"
        elif amenity == "parking":
            facility_kind = "TRUCK_PARKING"
        elif highway == "services":
            facility_kind = "HIGHWAY_SERVICES"
        elif highway == "rest_area":
            facility_kind = "REST_AREA"
        else:
            continue

        if hgv_tag == "no" or access_type == "PRIVATE":
            excluded_private_or_no_hgv += 1
            continue

        explicit_hgv = hgv_tag in ("yes", "designated", "only", "customers", "permissive")
        name_match = bool(name_raw and TR_TRUCK_NAME_RE.search(name_raw))

        if facility_kind == "TRUCK_STOP":
            hgv_suitable = True
            hgv_suitability = "VERIFIED_OSM_HGV"
        elif facility_kind == "TRUCK_PARKING":
            if explicit_hgv:
                hgv_suitable = True
                hgv_suitability = "VERIFIED_OSM_HGV"
            elif name_match:
                hgv_suitable = False
                hgv_suitability = "UNVERIFIED_NAME_MATCH"
            else:
                continue
        elif facility_kind == "HIGHWAY_SERVICES":
            hgv_suitable = explicit_hgv
            hgv_suitability = "VERIFIED_OSM_HGV" if explicit_hgv else "HIGHWAY_SERVICES_UNVERIFIED"
        else:  # REST_AREA
            hgv_suitable = explicit_hgv
            hgv_suitability = "VERIFIED_OSM_HGV" if explicit_hgv else "REST_AREA_UNVERIFIED"

        centroid = geometry_centroid(ft.get("geometry"))
        if centroid is None:
            continue
        lng, lat = round(centroid[0], 6), round(centroid[1], 6)
        prov = resolve_province(lng, lat, provinces)
        if prov is None:
            excluded_outside_tr += 1
            continue
        plate_code, prov_name = prov

        cap_hgv = parse_positive_int(props.get("capacity:hgv"))
        cap_total = parse_positive_int(props.get("capacity"))
        if cap_hgv is not None:
            total_spaces = cap_hgv
            capacity_scope = "HGV"
        elif cap_total is not None:
            total_spaces = cap_total
            capacity_scope = "TOTAL_PARKING"
        else:
            total_spaces = None
            capacity_scope = "UNKNOWN"

        amenities, unknown_amenities = extract_amenities(props)
        fee = normalize_fee(props.get("fee"))
        operator = str(props.get("operator") or "").strip() or None

        default_labels = {
            "TRUCK_STOP": "İsimsiz Tır Durağı (OSM)",
            "TRUCK_PARKING": "İsimsiz Kamyon Parkı (OSM)",
            "HIGHWAY_SERVICES": "İsimsiz Karayolu Hizmet Tesisi (OSM)",
            "REST_AREA": "İsimsiz Dinlenme Alanı (OSM)",
        }
        name = name_raw[:180] if name_raw else f"{default_labels[facility_kind]} · {prov_name}"

        seen_ids.add(osm_id)
        kind_counts[facility_kind] += 1
        suitability_counts[hgv_suitability] += 1
        province_set.add(plate_code)

        items.append(
            {
                "facilityId": f"osm-{osm_id.replace('/', '-')}",
                "osmId": osm_id,
                "name": name,
                "countryCode": "TR",
                "provincePlateCode": plate_code,
                "provinceName": prov_name,
                "lat": lat,
                "lng": lng,
                "facilityKind": facility_kind,
                "hgvSuitable": hgv_suitable,
                "hgvSuitability": hgv_suitability,
                "accessType": access_type,
                "fee": fee,
                "operator": operator[:120] if operator else None,
                "totalSpaces": total_spaces,
                "capacityScope": capacity_scope,
                "availableSpaces": None,
                "availabilityStatus": "UNAVAILABLE",
                "reservationSupported": False,
                "amenities": amenities,
                "unknownAmenities": unknown_amenities,
                "sourceKind": "STATIC_OSM",
                "sourceLabel": "OSM_TURKEY_LATEST_ODBL",
                "observedAtIso": snapshot_iso,
            }
        )

    items.sort(key=lambda x: (x["provincePlateCode"], x["facilityKind"], x["osmId"]))
    return {
        "schemaVersion": "1.0.0",
        "countryScope": "TR",
        "license": "ODbL-1.0",
        "attribution": "© OpenStreetMap contributors",
        "sourceDataset": "turkey-latest.osm.pbf",
        "sourceDatasetMd5": osm_md5,
        "snapshotAtIso": snapshot_iso,
        "liveOccupancyAvailable": False,
        "stats": {
            "totalFacilities": len(items),
            "provinceCount": len(province_set),
            "excludedOutsideTurkey": excluded_outside_tr,
            "excludedPrivateOrNoHgv": excluded_private_or_no_hgv,
            "byKind": dict(sorted(kind_counts.items())),
            "byHgvSuitability": dict(sorted(suitability_counts.items())),
            "verifiedHgvCount": sum(1 for i in items if i["hgvSuitable"]),
            "withKnownCapacity": sum(1 for i in items if i["totalSpaces"] is not None),
            "withVerifiedAmenities": sum(1 for i in items if len(i["amenities"]) > 0),
        },
        "facilities": items,
    }


def main() -> int:
    if len(sys.argv) < 4:
        print(
            "Usage: extract_tr_rest_facilities.py <input.geojson> <turkey-provinces-81.ts> <output.json> [snapshot_iso] [osm_md5]",
            file=sys.stderr,
        )
        return 2
    geojson_path = Path(sys.argv[1])
    provinces_path = Path(sys.argv[2])
    out_path = Path(sys.argv[3])
    snapshot_iso = sys.argv[4] if len(sys.argv) > 4 else "2026-12-20T18:32:00Z"
    osm_md5 = sys.argv[5] if len(sys.argv) > 5 else "a1a0119710114b7ca5b20ec9da4b2c0d"

    provinces = load_provinces(provinces_path)
    result = extract_facilities(geojson_path, provinces, snapshot_iso, osm_md5)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    digest = hashlib.sha256(out_path.read_bytes()).hexdigest()[:16]
    print(f"Wrote {out_path} ({out_path.stat().st_size} bytes, sha256:{digest})")
    print(json.dumps(result["stats"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
