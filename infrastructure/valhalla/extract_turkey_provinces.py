"""Extract authoritative 81 Turkish province (admin_level=4) polygons from Geofabrik OSM PBF.

Outputs a compact GeoJSON FeatureCollection with ISO 3166-2:TR plate code (1..81), name,
and simplified outer/inner rings for deterministic point-in-polygon lookup (ODbL-1.0).
NEVER fabricates boundaries or guesses nearest city centroids.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import osmium


def _rdp(pts: list[list[float]], eps: float) -> list[list[float]]:
    if len(pts) <= 4:
        return pts
    # Iterative Ramer-Douglas-Peucker to avoid recursion depth limits on huge coastlines.
    stack = [(0, len(pts) - 1)]
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    eps2 = eps * eps
    while stack:
        lo, hi = stack.pop()
        if hi <= lo + 1:
            continue
        x1, y1 = pts[lo]
        x2, y2 = pts[hi]
        dx = x2 - x1
        dy = y2 - y1
        denom = dx * dx + dy * dy
        max_d2 = -1.0
        idx = -1
        for i in range(lo + 1, hi):
            px, py = pts[i]
            if denom == 0.0:
                d2 = (px - x1) ** 2 + (py - y1) ** 2
            else:
                t = ((px - x1) * dx + (py - y1) * dy) / denom
                if t < 0.0:
                    t = 0.0
                elif t > 1.0:
                    t = 1.0
                proj_x = x1 + t * dx
                proj_y = y1 + t * dy
                d2 = (px - proj_x) ** 2 + (py - proj_y) ** 2
            if d2 > max_d2:
                max_d2 = d2
                idx = i
        if max_d2 > eps2 and idx != -1:
            keep[idx] = True
            stack.append((lo, idx))
            stack.append((idx, hi))
    out = [pts[i] for i in range(len(pts)) if keep[i]]
    if len(out) >= 3 and out[0] != out[-1]:
        out.append(out[0])
    return out


class ProvinceCollector(osmium.SimpleHandler):
    def __init__(self, eps: float = 0.008) -> None:
        super().__init__()
        self.eps = eps
        self.features: dict[int, dict] = {}

    def area(self, a: osmium.osm.Area) -> None:
        if not a.from_way() and a.tags.get("boundary") == "administrative" and a.tags.get("admin_level") == "4":
            iso = a.tags.get("ISO3166-2") or ""
            if not iso.startswith("TR-"):
                return
            try:
                plate = int(iso[3:])
            except ValueError:
                return
            if not (1 <= plate <= 81):
                return
            name = a.tags.get("name:tr") or a.tags.get("name") or f"TR-{plate:02d}"
            polys: list[list[list[list[float]]]] = []
            for outer in a.outer_rings():
                ring = [[round(n.lon, 4), round(n.lat, 4)] for n in outer]
                if len(ring) < 4:
                    continue
                simp = _rdp(ring, self.eps)
                if len(simp) < 4:
                    continue
                # Ensure closed
                if simp[0] != simp[-1]:
                    simp.append(simp[0])
                holes: list[list[list[float]]] = []
                for inner in a.inner_rings(outer):
                    hr = [[round(n.lon, 4), round(n.lat, 4)] for n in inner]
                    if len(hr) >= 4:
                        hs = _rdp(hr, self.eps)
                        if len(hs) >= 4:
                            if hs[0] != hs[-1]:
                                hs.append(hs[0])
                            holes.append(hs)
                polys.append([simp, *holes])
            if not polys:
                return
            min_lon = min(pt[0] for p in polys for ring in p for pt in ring)
            max_lon = max(pt[0] for p in polys for ring in p for pt in ring)
            min_lat = min(pt[1] for p in polys for ring in p for pt in ring)
            max_lat = max(pt[1] for p in polys for ring in p for pt in ring)
            prev = self.features.get(plate)
            if prev is None or len(polys) > len(prev["geometry"]["coordinates"]):
                self.features[plate] = {
                    "type": "Feature",
                    "properties": {
                        "plate": plate,
                        "iso": iso,
                        "name": name,
                        "bbox": [round(min_lon, 4), round(min_lat, 4), round(max_lon, 4), round(max_lat, 4)],
                        "osmRelationId": int(a.orig_id()),
                    },
                    "geometry": {
                        "type": "MultiPolygon",
                        "coordinates": polys,
                    },
                }


def main() -> None:
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    eps = float(sys.argv[3]) if len(sys.argv) > 3 else 0.008
    handler = ProvinceCollector(eps=eps)
    handler.apply_file(str(src), locations=True, idx="flex_mem")
    ordered = [handler.features[k] for k in sorted(handler.features)]
    fc = {
        "type": "FeatureCollection",
        "metadata": {
            "source": "Geofabrik Turkey OSM extract (admin_level=4, ISO3166-2=TR-*)",
            "license": "ODbL-1.0",
            "provinceCount": len(ordered),
            "simplifyEpsDeg": eps,
        },
        "features": ordered,
    }
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Extracted {len(ordered)}/81 Turkish provinces -> {dst} ({dst.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
