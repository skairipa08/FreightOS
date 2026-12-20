"""
FreightOS LD-03 — Single-pass OSM Toll Asset, Bridge, Missing-Tag Gap & Nationwide Road Map Extractor.

Uses pyosmium inside `freightos/valhalla-gateway:3.9.3` (zero extra dependencies)
over the MD5-verified `turkey-latest.osm.pbf` extract.

Outputs:
  - toll_gates.json         : All `barrier=toll_booth` points with OSM provenance
  - major_bridges.json      : 5 major Turkish toll bridge way IDs & centroids
  - motorway_toll_gaps.json : Per-corridor motorway toll=yes vs missing/no length audit
  - turkey-roads.geojson    : Compact simplified motorway/trunk LineStrings for PilotMap (ODbL)
"""
from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import osmium

KNOWN_TOLL_REFS = {
    "O-3": ("TR_O3_AVRUPA", "Avrupa Otoyolu (Mahmutbey - Edirne)"),
    "O-4": ("TR_O4_ANADOLU", "Anadolu Otoyolu (Çamlıca - Akıncı)"),
    "O-5": ("TR_O5_GEBZE_IZMIR", "Gebze - Orhangazi - İzmir Otoyolu"),
    "O-6": ("TR_O6_MALKARA_CANAKKALE", "Malkara - Çanakkale Otoyolu"),
    "O-7": ("TR_O7_KMO", "Kuzey Marmara / Kuzey Çevre Otoyolu"),
    "O-21": ("TR_O21_ANKARA_NIGDE", "Ankara - Niğde Otoyolu"),
    "O-31": ("TR_O31_IZMIR_AYDIN_DENIZLI", "İzmir - Aydın - Denizli Otoyolu"),
    "O-32": ("TR_O32_IZMIR_CESME", "İzmir - Çeşme Otoyolu"),
    "O-33": ("TR_O33_MENEMEN_CANDARLI", "Menemen - Aliağa - Çandarlı Otoyolu"),
    "O-51": ("TR_O51_NIGDE_MERSIN_ADANA", "Çukurova Otoyolu (Niğde - Mersin - Adana)"),
    "O-52": ("TR_O52_ADANA_GAZIANTEP_SANLIURFA", "Çukurova Otoyolu (Adana - Gaziantep - Şanlıurfa)"),
}

BRIDGE_MATCHERS = {
    "TR_B_15TEMMUZ": ("15 temmuz", "boğaziçi"),
    "TR_B_FSM": ("fatih sultan mehmet", "fsm köprü"),
    "TR_B_YSS": ("yavuz sultan selim",),
    "TR_B_OSMANGAZI": ("osmangazi", "osman gazi"),
    "TR_B_1915CANAKKALE": ("1915 çanakkale", "1915 canakkale"),
}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def way_length_km(coords: list[tuple[float, float]]) -> float:
    total = 0.0
    for i in range(1, len(coords)):
        total += haversine_km(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
    return total


def normalize_ref(raw: str | None) -> str | None:
    if not raw:
        return None
    for part in raw.replace(";", ",").split(","):
        tok = part.strip().upper().replace(" ", "")
        if tok in KNOWN_TOLL_REFS:
            return tok
    return None


def simplify_line(coords: list[list[float]], min_deg: float = 0.015) -> list[list[float]]:
    if len(coords) <= 2:
        return coords
    kept = [coords[0]]
    for pt in coords[1:-1]:
        prev = kept[-1]
        if abs(pt[0] - prev[0]) >= min_deg or abs(pt[1] - prev[1]) >= min_deg:
            kept.append(pt)
    kept.append(coords[-1])
    return kept


class TurkeyTollExtractor(osmium.SimpleHandler):
    def __init__(self) -> None:
        super().__init__()
        self.gates: list[dict[str, Any]] = []
        self.bridges: list[dict[str, Any]] = []
        self.motorway_stats: dict[str, dict[str, Any]] = defaultdict(
            lambda: {
                "tollYesKm": 0.0,
                "tollNoKm": 0.0,
                "tollMissingKm": 0.0,
                "tollYesWays": 0,
                "tollNoWays": 0,
                "tollMissingWays": 0,
                "sampleMissingWayIds": [],
                "sampleTollWayIds": [],
            }
        )
        self.map_features: list[dict[str, Any]] = []
        self.total_motorway_km = 0.0
        self.total_motorway_missing_toll_km = 0.0

    def node(self, n: Any) -> None:
        tags = n.tags
        if tags.get("barrier") == "toll_booth":
            if not n.location.valid():
                return
            self.gates.append({
                "osmType": "node",
                "osmId": int(n.id),
                "lon": round(float(n.location.lon), 6),
                "lat": round(float(n.location.lat), 6),
                "name": tags.get("name") or tags.get("name:tr") or None,
                "operator": tags.get("operator") or None,
                "ref": tags.get("ref") or None,
                "paymentHgs": tags.get("payment:hgs") or tags.get("payment:electronic_purses") or None,
                "toll": tags.get("toll") or "yes",
            })

    def way(self, w: Any) -> None:
        tags = w.tags
        hw = tags.get("highway")
        barrier = tags.get("barrier")
        bridge = tags.get("bridge")

        # Only materialize coordinates for relevant ways
        is_gate_way = barrier == "toll_booth"
        is_major_bridge = bool(bridge and bridge != "no" and hw in ("motorway", "trunk", "primary"))
        is_motorway = hw == "motorway"
        is_trunk = hw == "trunk"

        if not (is_gate_way or is_major_bridge or is_motorway or is_trunk):
            return

        coords: list[tuple[float, float]] = []
        for nd in w.nodes:
            if nd.location.valid():
                coords.append((float(nd.location.lon), float(nd.location.lat)))
        if not coords:
            return

        if is_gate_way:
            mid = coords[len(coords) // 2]
            self.gates.append({
                "osmType": "way",
                "osmId": int(w.id),
                "lon": round(mid[0], 6),
                "lat": round(mid[1], 6),
                "name": tags.get("name") or tags.get("name:tr") or None,
                "operator": tags.get("operator") or None,
                "ref": tags.get("ref") or None,
                "paymentHgs": tags.get("payment:hgs") or None,
                "toll": tags.get("toll") or "yes",
            })

        if is_major_bridge and len(coords) >= 2:
            name_low = (tags.get("name") or "").lower()
            for bcode, needles in BRIDGE_MATCHERS.items():
                if any(nd in name_low for nd in needles):
                    mid = coords[len(coords) // 2]
                    length_m = round(way_length_km(coords) * 1000.0, 1)
                    if length_m >= 150.0:  # ignore tiny approach ramps/slips
                        self.bridges.append({
                            "bridgeCode": bcode,
                            "osmWayId": int(w.id),
                            "name": tags.get("name"),
                            "ref": tags.get("ref"),
                            "toll": tags.get("toll"),
                            "oneway": tags.get("oneway"),
                            "operator": tags.get("operator"),
                            "lengthM": length_m,
                            "lon": round(mid[0], 6),
                            "lat": round(mid[1], 6),
                        })

        if is_motorway and len(coords) >= 2:
            dist = way_length_km(coords)
            ref = normalize_ref(tags.get("ref"))
            toll_tag = (tags.get("toll") or "").strip().lower()
            self.total_motorway_km += dist
            if toll_tag not in ("yes", "no"):
                self.total_motorway_missing_toll_km += dist

            if ref:
                st = self.motorway_stats[ref]
                if toll_tag == "yes":
                    st["tollYesKm"] += dist
                    st["tollYesWays"] += 1
                    if len(st["sampleTollWayIds"]) < 10:
                        st["sampleTollWayIds"].append(int(w.id))
                elif toll_tag == "no":
                    st["tollNoKm"] += dist
                    st["tollNoWays"] += 1
                else:
                    st["tollMissingKm"] += dist
                    st["tollMissingWays"] += 1
                    if len(st["sampleMissingWayIds"]) < 15:
                        st["sampleMissingWayIds"].append(int(w.id))

        # Simplified nationwide road map (motorway + trunk >= 1.5 km or key bridges)
        if (is_motorway or is_trunk) and len(coords) >= 2:
            dist = way_length_km(coords)
            if dist >= (0.8 if is_motorway else 2.5):
                # Keep inside Turkey bbox to exclude accidental cross-border tails
                lon0, lat0 = coords[0]
                if 25.5 <= lon0 <= 45.0 and 35.7 <= lat0 <= 42.3:
                    simp = simplify_line(
                        [[round(c[0], 3), round(c[1], 3)] for c in coords],
                        min_deg=0.012 if is_motorway else 0.025,
                    )
                    if len(simp) >= 2:
                        self.map_features.append({
                            "type": "Feature",
                            "properties": {
                                "c": "m" if is_motorway else "t",
                                "r": tags.get("ref") if is_motorway else None,
                            },
                            "geometry": {
                                "type": "LineString",
                                "coordinates": simp,
                            },
                        })


def main() -> int:
    if len(sys.argv) < 3:
        print("Usage: extract_toll_assets.py <turkey-latest.osm.pbf> <out-dir>", file=sys.stderr)
        return 2
    pbf = Path(sys.argv[1])
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)

    handler = TurkeyTollExtractor()
    handler.apply_file(str(pbf), locations=True)

    gates_out = out / "toll_gates.json"
    gates_out.write_text(json.dumps(handler.gates, ensure_ascii=False, indent=2), encoding="utf-8")

    bridges_out = out / "major_bridges.json"
    bridges_out.write_text(json.dumps(handler.bridges, ensure_ascii=False, indent=2), encoding="utf-8")

    gaps: list[dict[str, Any]] = []
    for ref, (code, name) in sorted(KNOWN_TOLL_REFS.items()):
        st = handler.motorway_stats.get(ref)
        if not st:
            continue
        total_km = st["tollYesKm"] + st["tollNoKm"] + st["tollMissingKm"]
        if total_km <= 0:
            continue
        missing_pct = round((st["tollMissingKm"] / total_km) * 100.0, 1)
        gaps.append({
            "ref": ref,
            "corridorCode": code,
            "corridorName": name,
            "totalKm": round(total_km, 2),
            "tollYesKm": round(st["tollYesKm"], 2),
            "tollNoKm": round(st["tollNoKm"], 2),
            "tollMissingKm": round(st["tollMissingKm"], 2),
            "missingTagPct": missing_pct,
            "tollYesWays": st["tollYesWays"],
            "tollNoWays": st["tollNoWays"],
            "tollMissingWays": st["tollMissingWays"],
            "severity": "HIGH" if missing_pct >= 25.0 else ("MEDIUM" if missing_pct >= 5.0 else "LOW"),
            "sampleMissingWayIds": st["sampleMissingWayIds"],
            "sampleTollWayIds": st["sampleTollWayIds"],
        })

    gaps_payload = {
        "sourcePbf": pbf.name,
        "totalMotorwayKm": round(handler.total_motorway_km, 2),
        "totalMotorwayMissingTollKm": round(handler.total_motorway_missing_toll_km, 2),
        "corridors": gaps,
    }
    gaps_out = out / "motorway_toll_gaps.json"
    gaps_out.write_text(json.dumps(gaps_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    geojson_out = out / "turkey-roads.geojson"
    geojson_out.write_text(
        json.dumps(
            {"type": "FeatureCollection", "features": handler.map_features},
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    print(
        f"DONE: gates={len(handler.gates)} bridges={len(handler.bridges)} "
        f"gaps={len(gaps)} map_features={len(handler.map_features)} "
        f"geojson_bytes={geojson_out.stat().st_size}"
    )
    print(f"MOTORWAY TOTAL={gaps_payload['totalMotorwayKm']} km | MISSING_TOLL_TAG={gaps_payload['totalMotorwayMissingTollKm']} km")
    for g in gaps:
        print(
            f"  {g['ref']:5s} total={g['totalKm']:7.1f}km yes={g['tollYesKm']:7.1f}km "
            f"no={g['tollNoKm']:6.1f}km missing={g['tollMissingKm']:7.1f}km ({g['missingTagPct']:5.1f}%) [{g['severity']}]"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
