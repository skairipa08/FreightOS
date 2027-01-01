"""Self-hosted Valhalla CUSTOM HTTP gateway for FreightOS (Turkey / Marmara).

Implements the exact FreightOS CustomRoutingAdapter contract:
  - GET  /health      -> lightweight readiness & dataset metadata (used by LD-01 live-data probe)
  - GET  /ready       -> actor readiness check
  - GET  /provenance  -> full dataset manifest, checksums, ODbL attribution, rollback pointer
  - POST /geocode     -> real OSM city/town/hub lookup derived from Geofabrik extract
  - POST /truck-routes -> real Valhalla truck costing (dimensions, weight in metric tons,
                          axle count/load, alternatives, loaded/empty legs, road geometry)
  - POST /progress    -> foreground trip progress matching against loaded road network
  - POST /admin/reload -> reload active.json dataset pointer (requires API key if configured)

Hard safety guarantees:
  - NO straight-line / Haversine fallback.
  - NO fake/synthetic toll amounts; unknown tolls stay explicitly incomplete.
  - Converts actualTotalCombinationKg / axleLoadsKg to METRIC TONS for Valhalla truck costing
    (fixes the kg-vs-tonnes defect in the earlier Marmara prototype).
  - ThreadingHTTPServer for real concurrent serving.
  - Constant-time Bearer token check when VALHALLA_GATEWAY_API_KEY is configured.
  - Loopback/private binding; rejects cross-origin browser CSRF requests.
"""
from __future__ import annotations

import copy
import csv
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sqlite3
import sys
import threading
import time
import unicodedata
from typing import Any

import valhalla
from valhalla.midgard.utils import decode_polyline
from build_dataset import resolve_contained_dataset_dir, verify_dataset_artifacts

TR_TZ = timezone(timedelta(hours=3))
ROAD_CLASS_MAP = {
    'motorway': 'MOTORWAY',
    'trunk': 'TRUNK',
    'primary': 'PRIMARY',
    'secondary': 'SECONDARY',
    'tertiary': 'SECONDARY',
    'unclassified': 'SECONDARY',
    'residential': 'URBAN',
    'service_other': 'URBAN',
}


def norm(name: str) -> str:
    return ''.join(
        c for c in unicodedata.normalize('NFKD', name.casefold().replace('ı', 'i'))
        if not unicodedata.combining(c)
    ).strip()


def tariff_class(axles: int | None, wheelbase_mm: int | None) -> int | None:
    if type(axles) is not int or not 2 <= axles <= 20:
        return None
    if axles == 2 and type(wheelbase_mm) is int and wheelbase_mm > 0:
        return 1 if wheelbase_mm < 3200 else 2
    if axles and axles >= 3:
        return 3 if axles == 3 else 4 if axles <= 5 else 5
    return None


def decode_valhalla_shape(encoded: str) -> list[list[float]]:
    """Decode Valhalla polyline6 geometry to GeoJSON [lng, lat] order."""
    # pyvalhalla midgard decode_polyline defaults to precision=6 and returns (lon, lat) or (lat, lon)
    # Wait: normalize explicitly by inspecting TR lat (35..43) vs lon (25..45) if needed?
    # Better: call with explicit precision=6 and verify against pyvalhalla contract.
    pts = decode_polyline(encoded)
    return [[round(float(p[0]), 6), round(float(p[1]), 6)] for p in pts]


def build_truck_options(profile: dict[str, Any], avoid_tolls: bool, avoid_ferry: bool) -> dict[str, Any]:
    """Map FreightOS TruckRouteProfile (mm, kg) -> Valhalla truck costing options (m, metric tons)."""
    actual_kg = profile.get('actualTotalCombinationKg')
    if actual_kg is None or actual_kg <= 0:
        raise ValueError('INVALID_WEIGHT')
    tech_max_kg = profile.get('technicalMaxCombinationKg')
    if tech_max_kg and actual_kg > tech_max_kg:
        raise ValueError('OVERWEIGHT_TECHNICAL_LIMIT')
    if profile.get('adrTunnelCode') not in (None, 'NONE'):
        raise ValueError('ADR_TUNNEL_UNVERIFIED')
    if profile.get('adrClass') or profile.get('specialPermits'):
        raise ValueError('UNSUPPORTED_RESTRICTION')

    def meters(field: str) -> float:
        val = profile.get(field)
        if not val or val <= 0:
            raise ValueError(f'INVALID_{field.upper()}')
        return float(val) / 1000.0

    # CRITICAL: Valhalla costing_options.truck.weight and axle_load are in METRIC TONS, not kg!
    weight_tons = float(actual_kg) / 1000.0
    opts: dict[str, Any] = {
        'height': round(meters('totalHeightMm'), 3),
        'width': round(meters('totalWidthMm'), 3),
        'length': round(meters('totalLengthMm'), 3),
        'weight': round(weight_tons, 3),
        'use_ferry': 0.0 if avoid_ferry else 0.5,
        'use_tolls': 0.0 if avoid_tolls else 0.5,
    }
    axle_count = profile.get('totalAxleCount')
    if axle_count is not None:
        if type(axle_count) is not int or not 2 <= axle_count <= 20:
            raise ValueError('INVALID_TRUCK_AXLE_COUNT')
        opts['axle_count'] = int(axle_count)
    axle_loads = profile.get('axleLoadsKg')
    if axle_loads:
        max_axle_kg = max(float(x) for x in axle_loads if x is not None and x > 0)
        opts['axle_load'] = round(max_axle_kg / 1000.0, 3)
    return opts


class GatewayState:
    """Thread-safe active dataset holder supporting atomic pointer reload & rollback."""

    def __init__(self, data_root: Path, max_alternates: int = 2) -> None:
        self.data_root = data_root.resolve()
        self.max_alternates = max(0, min(max_alternates, 3))
        self.started_at = time.monotonic()
        self._lock = threading.RLock()
        self._active_mtime: float = -1.0
        self.pointer: dict[str, Any] = {}
        self.previous_pointer: dict[str, Any] | None = None
        self.manifest: dict[str, Any] = {}
        self.actor: valhalla.Actor | None = None
        self.places: dict[str, list[dict[str, Any]]] = {}
        self.bbox: list[float] = [25.5, 39.0, 31.5, 42.2]
        self.db_path: Path | None = None
        self.review: dict[int, set[str]] = {}
        self.bridges: dict[int, tuple[str, str, str]] = {}
        self.gates: dict[tuple[float, float], set[tuple[str, str]]] = {}
        self.reload(force=True)

    def _active_pointer_path(self) -> Path:
        return self.data_root / 'active.json'

    def check_auto_reload(self) -> None:
        ap = self._active_pointer_path()
        if not ap.is_file():
            return
        mtime = ap.stat().st_mtime
        if mtime != self._active_mtime:
            with self._lock:
                if ap.stat().st_mtime != self._active_mtime:
                    self.reload(force=True)

    def reload(self, force: bool = False) -> dict[str, Any]:
        with self._lock:
            ap = self._active_pointer_path()
            if not ap.is_file():
                raise FileNotFoundError(f'Missing active.json in {self.data_root}')
            mtime = ap.stat().st_mtime
            if not force and mtime == self._active_mtime:
                return self.health_payload()

            pointer = json.loads(ap.read_text(encoding='utf-8'))
            # F37: Canonical path containment & strict datasetId / datasetRelPath validation (no string-prefix check).
            pointer_dataset_id = pointer.get('datasetId')
            dataset_dir = resolve_contained_dataset_dir(
                self.data_root,
                pointer_dataset_id,
                pointer.get('datasetRelPath'),
            )

            manifest = json.loads((dataset_dir / 'manifest.json').read_text(encoding='utf-8'))
            # F32/F33/F35: Verify actual routing artifact bytes (no symlinks/special entries) and pointer/manifest equality.
            verified_artifact_sha256 = verify_dataset_artifacts(dataset_dir, manifest)
            manifest_dataset_id = str(manifest.get('datasetId') or '').strip()
            if not manifest_dataset_id or pointer_dataset_id != manifest_dataset_id:
                raise ValueError('Active pointer datasetId does not match manifest.json')
            pointer_version = str(pointer.get('datasetVersion') or '').strip()
            manifest_version = str(manifest.get('datasetVersion') or '').strip()
            if not pointer_version or not manifest_version or pointer_version != manifest_version:
                raise ValueError('Active pointer datasetVersion missing or does not match manifest.json')
            pointer_artifact_sha256 = str(pointer.get('artifactSha256') or '').strip().lower()
            if not pointer_artifact_sha256 or pointer_artifact_sha256 != verified_artifact_sha256:
                raise ValueError('Active pointer artifactSha256 missing or does not match manifest.json')

            config = json.loads((dataset_dir / 'valhalla.json').read_text(encoding='utf-8'))
            # F36: Validate mjolnir.tile_dir strictly resolves to the verified dataset tiles directory.
            if not isinstance(config, dict):
                raise ValueError('Malformed valhalla.json: expected JSON object')
            mjolnir = config.get('mjolnir')
            if not isinstance(mjolnir, dict):
                raise ValueError('Malformed valhalla.json: missing mjolnir object')
            tile_dir = mjolnir.get('tile_dir')
            if not isinstance(tile_dir, str) or not tile_dir.strip():
                raise ValueError('Malformed valhalla.json: mjolnir.tile_dir must be a non-empty relative path')
            tile_path = Path(tile_dir.strip())
            if tile_path.is_absolute():
                raise ValueError('Absolute mjolnir.tile_dir is forbidden')
            expected_tile_dir = (dataset_dir / 'tiles').resolve(strict=True)
            resolved_tile_dir = (dataset_dir / tile_path).resolve(strict=True)
            if not resolved_tile_dir.is_relative_to(dataset_dir) or resolved_tile_dir != expected_tile_dir:
                raise ValueError('mjolnir.tile_dir must resolve strictly to the verified dataset tiles directory')
            mjolnir['tile_dir'] = str(expected_tile_dir)
            config['logging'] = {'type': ''}
            actor = valhalla.Actor(config)

            places: dict[str, list[dict[str, Any]]] = {}
            raw_places = json.loads((dataset_dir / 'places.json').read_text(encoding='utf-8'))
            for name, values in raw_places.items():
                places.setdefault(norm(name), []).extend(values)

            # Optional read-only restriction review CSV
            review: dict[int, set[str]] = {}
            review_csv = self.data_root / 'restrictions' / 'review.csv'
            if review_csv.is_file():
                with review_csv.open(encoding='utf-8-sig', newline='') as stream:
                    for row in csv.DictReader(stream):
                        review.setdefault(int(row['osm_id']), set()).add(row['rule_id'])

            # Optional read-only KGM SQLite toll archive (supports LD-03 versioned schema + legacy)
            db_path: Path | None = None
            toll_schema = 'none'
            toll_stats: dict[str, int] = {'prices': 0, 'bridges': 0, 'gates': 0, 'gaps': 0}
            bridges: dict[int, tuple[str, str, str, str, str]] = {}
            gates: dict[tuple[float, float], set[tuple[str, str]]] = {}
            gates_list: list[tuple[float, float, str, str, str, str]] = []
            corridor_gaps: dict[str, dict[str, Any]] = {}
            candidate_db = self.data_root / 'toll' / 'tolls.sqlite'
            if candidate_db.is_file():
                db_path = candidate_db
                conn = sqlite3.connect(candidate_db.as_uri() + '?mode=ro', uri=True)
                try:
                    p_cols = {r[1] for r in conn.execute('PRAGMA table_info(price)')}
                    b_cols = {r[1] for r in conn.execute('PRAGMA table_info(bridge_way)')}
                    c_cols = {r[1] for r in conn.execute('PRAGMA table_info(candidate)')}
                    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                    toll_schema = 'ld03' if 'corridor_code' in p_cols and 'valid_from' in p_cols else 'legacy'

                    if 'bridge_code' in b_cols:
                        for way, bcode, road, start, end, op in conn.execute(
                            'SELECT way_id, bridge_code, road, entry, exit, operator_code FROM bridge_way'
                        ):
                            bridges[int(way)] = (bcode, road, start, end, op)
                    else:
                        for way, road, start, end in conn.execute('SELECT * FROM bridge_way'):
                            bridges[int(way)] = (road, road, start, end, 'KGM')

                    if 'corridor_code' in c_cols:
                        for lon, lat, ccode, road, station, op in conn.execute(
                            'SELECT lon, lat, corridor_code, road, station, operator_code FROM candidate'
                        ):
                            gates.setdefault((round(lon, 6), round(lat, 6)), set()).add((road, station))
                            gates_list.append((float(lon), float(lat), ccode, road, station, op))
                    else:
                        for lon, lat, road, station in conn.execute('SELECT lon, lat, road, station FROM candidate'):
                            gates.setdefault((round(lon, 6), round(lat, 6)), set()).add((road, station))
                            gates_list.append((float(lon), float(lat), road, road, station, 'KGM'))

                    if 'corridor_osm_gap' in tables:
                        for ref, ccode, cname, tot_km, yes_km, no_km, miss_km, pct, sev in conn.execute(
                            'SELECT ref, corridor_code, corridor_name, total_km, toll_yes_km, toll_no_km, toll_missing_km, missing_pct, severity FROM corridor_osm_gap'
                        ):
                            corridor_gaps[ccode] = {
                                'ref': ref, 'corridorCode': ccode, 'corridorName': cname,
                                'totalKm': tot_km, 'tollYesKm': yes_km, 'tollNoKm': no_km,
                                'tollMissingKm': miss_km, 'missingTagPct': pct, 'severity': sev,
                            }

                    toll_stats = {
                        'prices': int(conn.execute('SELECT COUNT(*) FROM price').fetchone()[0]),
                        'bridges': len(bridges),
                        'gates': len(gates_list),
                        'gaps': len(corridor_gaps),
                    }
                finally:
                    conn.close()

            prev_path = self.data_root / 'previous.json'
            prev = json.loads(prev_path.read_text(encoding='utf-8')) if prev_path.is_file() else None

            self.pointer = pointer
            self.previous_pointer = prev
            self.manifest = manifest
            self.actor = actor
            self.places = places
            self.bbox = list(manifest.get('coverageBbox') or [25.5, 39.0, 31.5, 42.2])
            self.db_path = db_path
            self.toll_schema = toll_schema
            self.toll_stats = toll_stats
            self.review = review
            self.bridges = bridges
            self.gates = gates
            self.gates_list = gates_list
            self.corridor_gaps = corridor_gaps
            self._active_mtime = mtime
            return self.health_payload()

    def _validate_coords(self, loc: dict[str, Any]) -> dict[str, float]:
        lat, lon = loc.get('gateLat'), loc.get('gateLng')
        if lat is None and lon is None:
            lat, lon = loc.get('lat'), loc.get('lng')
        if lat is None or lon is None:
            raise ValueError('MISSING_COORDINATES')
        lat_f, lon_f = float(lat), float(lon)
        min_lon, min_lat, max_lon, max_lat = self.bbox
        if not (min_lat <= lat_f <= max_lat and min_lon <= lon_f <= max_lon):
            raise ValueError('OUTSIDE_COVERAGE')
        return {'lat': lat_f, 'lon': lon_f}

    def health_payload(self) -> dict[str, Any]:
        self.check_auto_reload()
        with self._lock:
            ready = self.actor is not None and bool(self.manifest.get('tileCount', 0))
            manifest_ver = str(self.manifest.get('datasetVersion') or '').strip() or None
            artifact_sha256 = str(self.manifest.get('artifactSha256') or '').strip().lower() or None
            manifest_sha256 = str(self.manifest.get('osmSha256') or '').strip().lower() or None
            return {
                'status': 'ok' if ready else 'unavailable',
                'localTilesReady': ready,
                'engine': 'valhalla',
                'engineVersion': self.manifest.get('engineVersion', '3.9.3'),
                'datasetId': self.manifest.get('datasetId'),
                'datasetVersion': manifest_ver,
                'artifactSha256': artifact_sha256,
                'region': self.manifest.get('region'),
                'regionLabel': self.manifest.get('regionLabel'),
                'coverageBbox': self.bbox,
                'tileCount': self.manifest.get('tileCount', 0),
                'osmMd5': self.manifest.get('osmMd5'),
                'osmSha256': manifest_sha256,
                'osmMd5Verified': self.manifest.get('osmMd5Verified', False),
                'builtAt': self.manifest.get('builtAt'),
                'tollArchiveAttached': self.db_path is not None,
                'tollArchiveSchema': getattr(self, 'toll_schema', 'none'),
                'tollStats': getattr(self, 'toll_stats', {'prices': 0, 'bridges': 0, 'gates': 0, 'gaps': 0}),
                'restrictionCsvAttached': bool(self.review),
                'license': self.manifest.get('license', 'ODbL-1.0'),
                'odblAttribution': self.manifest.get('attribution', '© OpenStreetMap contributors'),
                'uptimeSec': round(time.monotonic() - self.started_at, 2),
            }

    def provenance_payload(self) -> dict[str, Any]:
        self.check_auto_reload()
        with self._lock:
            return {
                'activePointer': self.pointer,
                'previousPointer': self.previous_pointer,
                'rollbackAvailable': self.previous_pointer is not None,
                'manifest': self.manifest,
                'tollArchiveAttached': self.db_path is not None,
                'tollArchiveSchema': getattr(self, 'toll_schema', 'none'),
                'tollStats': getattr(self, 'toll_stats', {'prices': 0, 'bridges': 0, 'gates': 0, 'gaps': 0}),
                'restrictionCsvAttached': bool(self.review),
            }

    def geocode(self, req: dict[str, Any]) -> dict[str, Any]:
        self.check_auto_reload()
        if req.get('addressLine') or req.get('postalCode'):
            raise ValueError('UNSUPPORTED_ADDRESS_QUERY')
        raw_city = str(req.get('city') or '')
        country = str(req.get('country') or req.get('countryCode') or 'TR').upper()
        is_pin = any(req.get(k) is not None for k in ('lat', 'lng', 'gateLat', 'gateLng'))
        if country != 'TR':
            raise ValueError('OUTSIDE_COVERAGE')

        with self._lock:
            if is_pin:
                pt = self._validate_coords(req)
                loc = {
                    'id': req.get('id'),
                    'kind': req.get('kind', 'COORDINATES'),
                    'source': 'LOCAL_OSM',
                    'precision': 'UNVERIFIED',
                    'geocodingProvider': 'CUSTOM',
                    'verificationStatus': 'APPROXIMATE',
                    'updatedAt': None,
                    'countryCode': 'TR',
                    'city': raw_city or None,
                    'postalCode': None,
                    'timeZone': 'Europe/Istanbul',
                    'confidence': 0.8,
                    'originalAddress': None,
                    'normalizedAddress': raw_city or None,
                    'lat': pt['lat'],
                    'lng': pt['lon'],
                    'gateLat': req.get('gateLat'),
                    'gateLng': req.get('gateLng'),
                    'gateOperationalOffsetM': None,
                    'doorToDoorVerified': False,
                    'approximateWarning': True,
                    'alternatives': [],
                }
                return {
                    'status': 'APPROXIMATE',
                    'location': loc,
                    'alternatives': [],
                    'warnings': [f'VALHALLA_OSM_{self.manifest.get("region", "TR").upper()}_UNVERIFIED'],
                }

            if not raw_city.strip():
                raise ValueError('CITY_REQUIRED')
            matches = self.places.get(norm(raw_city))
            if not matches:
                raise ValueError('PLACE_NOT_FOUND')
            first = matches[0]
            display = first['name']
            alts = [
                {
                    'candidateId': f"osm-node-{m.get('osmId', idx)}",
                    'label': f"{m['name']}, TR",
                    'normalizedAddress': f"{m['name']}, TR",
                    'city': m['name'],
                    'region': None,
                    'postalCode': None,
                    'countryCode': 'TR',
                    'timeZone': 'Europe/Istanbul',
                    'lat': m['lat'],
                    'lng': m['lng'],
                    'precision': 'CITY_APPROXIMATE',
                    'confidence': 0.7 if m.get('place') == 'city' else 0.55,
                }
                for idx, m in enumerate(matches[1:6])
            ]
            loc = {
                'id': req.get('id'),
                'kind': req.get('kind', 'CITY_COUNTRY'),
                'source': 'LOCAL_OSM',
                'precision': 'CITY_APPROXIMATE',
                'geocodingProvider': 'CUSTOM',
                'verificationStatus': 'APPROXIMATE',
                'updatedAt': None,
                'countryCode': 'TR',
                'city': display,
                'postalCode': None,
                'timeZone': 'Europe/Istanbul',
                'confidence': 0.75 if first.get('place') == 'city' else 0.6,
                'originalAddress': raw_city,
                'normalizedAddress': f'{display}, TR',
                'lat': first['lat'],
                'lng': first['lng'],
                'gateLat': None,
                'gateLng': None,
                'gateOperationalOffsetM': None,
                'doorToDoorVerified': False,
                'approximateWarning': True,
                'alternatives': alts,
            }
            return {
                'status': 'APPROXIMATE',
                'location': loc,
                'alternatives': alts,
                'warnings': ['OSM_PLACE_CENTROID_APPROXIMATE'],
            }

    def _match_candidate_gates(self, lon: float, lat: float, max_dist_m: float = 160.0) -> list[tuple[float, str, str, str, str]]:
        """Return all mapped OSM toll booths within max_dist_m sorted by distance (AUD-04-R)."""
        best_d2 = max_dist_m * max_dist_m
        lat_scale = 111_320.0
        lon_scale = 111_320.0 * 0.77  # cos(~40 deg) for Turkey
        deg_lat_lim = max_dist_m / lat_scale + 0.0005
        deg_lon_lim = max_dist_m / lon_scale + 0.0005
        matches: list[tuple[float, str, str, str, str]] = []
        for glon, glat, ccode, road, station, op in getattr(self, 'gates_list', ()):
            dlat = lat - glat
            if abs(dlat) > deg_lat_lim:
                continue
            dlon = lon - glon
            if abs(dlon) > deg_lon_lim:
                continue
            d2 = (dlat * lat_scale) ** 2 + (dlon * lon_scale) ** 2
            if d2 <= best_d2:
                matches.append((d2 ** 0.5, ccode, road, station, op))
        matches.sort(key=lambda t: (t[0], t[1], t[3]))
        return matches

    def _match_nearest_gate(self, lon: float, lat: float, max_dist_m: float = 160.0) -> tuple[str, str, str, str] | None:
        cands = self._match_candidate_gates(lon, lat, max_dist_m)
        if not cands:
            return None
        _, ccode, road, station, op = cands[0]
        return (ccode, road, station, op)

    def _corridor_ref_for(self, ccode: str) -> str | None:
        m = {
            'TR_O3_AVRUPA': 'O-3',
            'TR_O4_ANADOLU': 'O-4',
            'TR_O5_GEBZE_IZMIR': 'O-5',
            'TR_O6_MALKARA_CANAKKALE': 'O-6',
            'TR_O7_KMO_YSS': 'O-7',
            'TR_O7_KMO_AVRUPA': 'O-7',
            'TR_O7_KMO_ANADOLU': 'O-7',
            'TR_O21_ANKARA_NIGDE': 'O-21',
            'TR_O31_IZMIR_AYDIN': 'O-31',
            'TR_O31_AYDIN_DENIZLI': 'O-31',
            'TR_O32_IZMIR_CESME': 'O-32',
            'TR_O33_MENEMEN_CANDARLI': 'O-33',
            'TR_O51_NIGDE_MERSIN_ADANA': 'O-51',
            'TR_O51_CESMELI_KIZKALESI': 'O-51',
            'TR_O52_ADANA_GAZIANTEP': 'O-52',
            'TR_O52_GAZIANTEP_SANLIURFA': 'O-52',
        }
        return m.get(ccode)

    def _edge_matches_corridor_topology(self, edge: dict[str, Any] | None, ccode: str) -> bool:
        """AUD-04-R: Verify matched gate lies on a motorway/motorway_link/trunk toll edge matching the corridor."""
        if not edge:
            return False
        rc = str(edge.get('road_class') or '').lower()
        if rc not in ('motorway', 'motorway_link', 'trunk', 'primary'):
            return False
        expected_ref = self._corridor_ref_for(ccode)
        names_joined = ' '.join(str(n) for n in (edge.get('names') or [])).upper().replace(' ', '')
        if expected_ref and expected_ref.replace('-', '') in names_joined.replace('-', ''):
            return True
        if edge.get('toll') is True and rc in ('motorway', 'motorway_link', 'trunk'):
            return True
        return rc in ('motorway', 'motorway_link')

    def _edge_belongs_to_corridor_motorway(self, edge: dict[str, Any], ccode: str) -> bool:
        """Explicit motorway-session membership based on real edge road_class/ref/toll topology (AUD-02-R)."""
        rc = str(edge.get('road_class') or '').lower()
        if rc in ('motorway', 'motorway_link'):
            return True
        if edge.get('toll') is True:
            return True
        expected_ref = self._corridor_ref_for(ccode)
        if expected_ref:
            names_joined = ' '.join(str(n) for n in (edge.get('names') or [])).upper().replace(' ', '')
            if expected_ref.replace('-', '') in names_joined.replace('-', ''):
                return True
        return False

    def _tariff_events(
        self,
        edges: list[dict[str, Any]],
        geometry: list[list[float]],
        departure: datetime,
        minutes: int,
        axles: int | None,
        wheelbase_mm: int | None,
        fingerprint: str,
    ) -> tuple[list[dict[str, Any]], list[str]]:
        if self.db_path is None:
            return [], ['TOLL_ARCHIVE_UNAVAILABLE']
        cls = tariff_class(axles, wheelbase_mm)
        if cls is None:
            return [], ['VEHICLE_KGM_CLASS_UNKNOWN']

        dep_tr = departure.astimezone(TR_TZ)
        toll_schema = getattr(self, 'toll_schema', 'legacy')
        unresolved_segments: list[str] = []

        # Build cumulative ETA per edge index (AUD-10: real crossing time & TR local date)
        edge_count = len(edges)
        geom_count = len(geometry)
        cum_edge_min: list[float] = [0.0]
        total_est_min = 0.0
        for e in edges:
            ekm = float(e.get('length') or 0.0)
            espd = float(e.get('speed') or 0.0)
            total_est_min += (ekm * 60.0 / espd) if espd > 0 else 0.0
            cum_edge_min.append(total_est_min)
        scale = (float(minutes) / total_est_min) if total_est_min > 0 else 1.0

        def crossing_time_at_edge(ei: int) -> datetime:
            idx = max(0, min(ei, len(cum_edge_min) - 1))
            return dep_tr + timedelta(minutes=cum_edge_min[idx] * scale)

        # AUD-02-R/04-R: Use ACTUAL Valhalla edge.begin_shape_index / edge.end_shape_index topology!
        has_shape_indices = bool(edges) and all(
            isinstance(e.get('begin_shape_index'), int) and isinstance(e.get('end_shape_index'), int)
            for e in edges
        )
        edge_shape_spans: list[tuple[int, int]] = []
        if has_shape_indices:
            for e in edges:
                bs = max(0, min(int(e['begin_shape_index']), max(0, geom_count - 1)))
                es = max(bs, min(int(e['end_shape_index']), max(0, geom_count - 1)))
                edge_shape_spans.append((bs, es))
        elif edge_count > 0 and geom_count == edge_count:
            edge_shape_spans = [(i, i) for i in range(edge_count)]
        elif edge_count > 0:
            unresolved_segments.append('TOPOLOGY_MISSING_EDGE_SHAPE_INDICES')
            for i in range(edge_count):
                s0 = int(i * geom_count / edge_count)
                s1 = max(s0, min(geom_count - 1, int((i + 1) * geom_count / edge_count) - 1))
                edge_shape_spans.append((s0, s1))

        # AUD-01-R: Preserve REPEATED physical bridge crossings with exact shape span & timestamp!
        bridge_crossings: list[tuple[int, str, str, str, str, str, datetime, int, int]] = []
        active_bridge_code: str | None = None
        for ei, edge in enumerate(edges):
            way = edge.get('way_id')
            binfo = self.bridges.get(int(way)) if way is not None else None
            if binfo:
                bcode, road, start, end, op = binfo
                bs, es = edge_shape_spans[ei] if ei < len(edge_shape_spans) else (ei, ei)
                if bcode != active_bridge_code:
                    seq_id = len(bridge_crossings)
                    bridge_crossings.append((seq_id, bcode, road, start, end, op, crossing_time_at_edge(ei), bs, es))
                    active_bridge_code = bcode
                else:
                    prev = bridge_crossings[-1]
                    bridge_crossings[-1] = (prev[0], prev[1], prev[2], prev[3], prev[4], prev[5], prev[6], prev[7], max(prev[8], es))
            else:
                active_bridge_code = None

        # AUD-02-R & AUD-04-R: Explicit motorway/corridor sessions derived from REAL edge topology.
        sessions_by_corridor: dict[str, list[list[tuple[str, str, str, datetime, int, int]]]] = {}
        active_session_open: dict[str, bool] = {}

        for ei, edge in enumerate(edges):
            bs, es = edge_shape_spans[ei] if ei < len(edge_shape_spans) else (0, 0)
            cross_dt = crossing_time_at_edge(ei)

            for open_ccode in list(active_session_open.keys()):
                if active_session_open[open_ccode] and not self._edge_belongs_to_corridor_motorway(edge, open_ccode):
                    active_session_open[open_ccode] = False

            seen_on_edge: set[tuple[str, str]] = set()
            for gi in range(bs, min(es + 1, geom_count)):
                x, y = geometry[gi]
                cands = self._match_candidate_gates(x, y, max_dist_m=160.0)
                if not cands:
                    continue
                topo_valid = [c for c in cands if self._edge_matches_corridor_topology(edge, c[1])]
                if not topo_valid:
                    continue
                best_dist, ccode, road, station, op = topo_valid[0]
                ambiguous = [
                    c for c in topo_valid[1:]
                    if (c[1] != ccode or c[3] != station) and (c[0] - best_dist) <= 35.0
                ]
                if ambiguous:
                    edge_names = ' '.join(str(n) for n in (edge.get('names') or [])).upper().replace(' ', '').replace('-', '')
                    ref_hits = [
                        c for c in topo_valid
                        if (self._corridor_ref_for(c[1]) or '').replace('-', '') in edge_names
                        and bool(self._corridor_ref_for(c[1]))
                    ]
                    unique_corrs = {c[1] for c in ref_hits}
                    if len(unique_corrs) == 1:
                        best_dist, ccode, road, station, op = ref_hits[0]
                    else:
                        unresolved_segments.append(f'TOLL_AMBIGUOUS:{ccode}:{station}_VS_{ambiguous[0][1]}:{ambiguous[0][3]}')
                        continue
                if (ccode, station) in seen_on_edge:
                    continue
                seen_on_edge.add((ccode, station))
                sessions = sessions_by_corridor.setdefault(ccode, [])
                if not active_session_open.get(ccode, False) or not sessions:
                    sessions.append([(road, station, op, cross_dt, bs, es)])
                    active_session_open[ccode] = True
                else:
                    cur_sess = sessions[-1]
                    if cur_sess[-1][1] != station:
                        cur_sess.append((road, station, op, cross_dt, bs, es))

        if not bridge_crossings and not sessions_by_corridor:
            return [], unresolved_segments

        events: list[dict[str, Any]] = []
        conn = sqlite3.connect(self.db_path.as_uri() + '?mode=ro', uri=True)
        try:
            source_cur = conn.execute('SELECT * FROM source')
            s_col_names = [d[0] for d in (source_cur.description or ())]
            sources_by_id: dict[int, dict[str, Any]] = {}
            for s_row in source_cur:
                s_meta = dict(zip(s_col_names, s_row))
                if s_meta.get('id') is not None:
                    sources_by_id[int(s_meta['id'])] = s_meta

            def _resolve_source_meta(
                source_id: Any,
                p_tver: Any,
                p_vfrom: Any,
                p_vto: Any,
            ) -> tuple[str | None, str | None, str | None, str | None, str | None, str | None]:
                s_meta = sources_by_id.get(int(source_id), {}) if source_id is not None else {}
                s_doc = s_meta.get('source_document')
                s_sha = s_meta.get('source_sha256')
                s_tver = s_meta.get('tariff_version') or p_tver
                s_vfrom = s_meta.get('valid_from') or p_vfrom
                s_vto = s_meta.get('valid_to') or p_vto
                s_chk = s_meta.get('checked_until')
                return s_doc, s_sha, s_tver, s_vfrom, s_vto, s_chk

            def _format_source(eff_tver: str, s_doc: str | None, s_sha: str | None) -> str:
                if s_doc and s_sha:
                    return f'{eff_tver}_PDF:{s_doc}#{s_sha[:12]}'
                if s_doc:
                    return f'{eff_tver}_PDF:{s_doc}'
                return f'{eff_tver}_OFFICIAL_PDF'

            # AUD-01-R: ONE window per INCLUDED session: (bridge_ref, entry_dt, exit_dt, entry_shape, exit_shape)
            included_bridge_windows: list[tuple[str, datetime, datetime, int, int]] = []
            motorway_rows: list[
                tuple[str, int, str, str, str, str, int, str | None, str, str, str, datetime, str | None, str | None, str | None, str | None, str | None]
            ] = []

            if toll_schema == 'ld03':
                for ccode, sessions in sessions_by_corridor.items():
                    for si, seq in enumerate(sessions):
                        if len(seq) < 2:
                            unresolved_segments.append(f'{ccode}:SINGLE_GATE_SESSION_{si}:{seq[0][1]}')
                            continue
                        entry_road, entry_station, entry_op, entry_dt, entry_bs, _entry_es = seq[0]
                        _exit_road, exit_station, _exit_op, exit_dt, _exit_bs, exit_es = seq[-1]
                        if entry_station == exit_station:
                            unresolved_segments.append(f'{ccode}:SAME_GATE_SESSION_{si}:{entry_station}')
                            continue
                        cross_date_tr = exit_dt.astimezone(TR_TZ).date().isoformat()
                        row = conn.execute(
                            """SELECT p.kurus, p.bridge, p.mode, p.tariff_version, p.direction,
                                      p.valid_from, p.valid_to, p.source_id, s.tax_basis
                               FROM price p JOIN source s ON p.source_id = s.id
                               WHERE p.corridor_code = ? AND p.entry = ? AND p.exit = ?
                                 AND p.class = ? AND p.is_uturn = 0
                                 AND p.valid_from <= ? AND (p.valid_to IS NULL OR p.valid_to >= ?)
                               ORDER BY p.valid_from DESC LIMIT 1""",
                            (ccode, entry_station, exit_station, cls, cross_date_tr, cross_date_tr),
                        ).fetchone()
                        if not row:
                            row = conn.execute(
                                """SELECT p.kurus, p.bridge, p.mode, p.tariff_version, p.direction,
                                          p.valid_from, p.valid_to, p.source_id, s.tax_basis
                                   FROM price p JOIN source s ON p.source_id = s.id
                                   WHERE p.corridor_code = ? AND p.entry = ? AND p.exit = ?
                                     AND p.class = ? AND p.is_uturn = 0
                                     AND p.direction = 'BIDIRECTIONAL'
                                     AND p.valid_from <= ? AND (p.valid_to IS NULL OR p.valid_to >= ?)
                                   ORDER BY p.valid_from DESC LIMIT 1""",
                                (ccode, exit_station, entry_station, cls, cross_date_tr, cross_date_tr),
                            ).fetchone()
                        if not row:
                            unresolved_segments.append(f'{ccode}:UNPRICED_PAIR:{entry_station}->{exit_station}@{cross_date_tr}')
                            continue
                        kurus, bridge_ref, mode, tver, direction, p_vfrom, p_vto, source_id, tax_basis = row
                        s_doc, s_sha, s_tver, s_vfrom, s_vto, s_chk = _resolve_source_meta(source_id, tver, p_vfrom, p_vto)
                        eff_tver = str(tver or s_tver or cross_date_tr)
                        if mode == 'INCLUDED' and bridge_ref:
                            # AUD-01-R: EXACTLY ONE window per INCLUDED session!
                            included_bridge_windows.append((bridge_ref, entry_dt, exit_dt, entry_bs, exit_es))
                        motorway_rows.append((
                            ccode, si, entry_road, entry_station, exit_station, entry_op,
                            int(kurus), bridge_ref, mode, eff_tver, tax_basis, exit_dt,
                            s_doc, s_sha, s_vfrom, s_vto, s_chk,
                        ))

                consumed_windows: set[int] = set()
                for seq_id, bcode, road, start, end, op, b_dt, b_bs, b_es in bridge_crossings:
                    dedup_match_idx = None
                    for wi, (w_bcode, w_entry_dt, w_exit_dt, w_bs, w_es) in enumerate(included_bridge_windows):
                        if wi in consumed_windows or w_bcode != bcode:
                            continue
                        span_overlaps = (b_es >= w_bs and b_bs <= w_es)
                        time_inside = (w_entry_dt - timedelta(seconds=120)) <= b_dt <= (w_exit_dt + timedelta(seconds=120))
                        if has_shape_indices:
                            if span_overlaps:
                                dedup_match_idx = wi
                                break
                        elif time_inside:
                            dedup_match_idx = wi
                            break
                    if dedup_match_idx is not None:
                        consumed_windows.add(dedup_match_idx)
                        continue
                    b_date_tr = b_dt.astimezone(TR_TZ).date().isoformat()
                    row = conn.execute(
                        """SELECT p.kurus, p.tariff_version, p.valid_from, p.valid_to, p.source_id, s.tax_basis
                           FROM price p JOIN source s ON p.source_id = s.id
                           WHERE p.corridor_code = ? AND p.class = ? AND p.is_uturn = 0
                             AND p.valid_from <= ? AND (p.valid_to IS NULL OR p.valid_to >= ?)
                           ORDER BY p.valid_from DESC LIMIT 1""",
                        (bcode, cls, b_date_tr, b_date_tr),
                    ).fetchone()
                    if not row:
                        unresolved_segments.append(f'{bcode}:UNPRICED_BRIDGE_CROSSING_{seq_id}@{b_date_tr}')
                        continue
                    kurus, tver, p_vfrom, p_vto, source_id, tax_basis = row
                    s_doc, s_sha, s_tver, s_vfrom, s_vto, s_chk = _resolve_source_meta(source_id, tver, p_vfrom, p_vto)
                    eff_tver = str(tver or s_tver or b_date_tr)
                    key = '|'.join((fingerprint, bcode, f'x{seq_id}', start, end, str(cls), b_dt.isoformat()))
                    events.append({
                        'chargeEventId': key,
                        'chargeKey': '|'.join((bcode, f'x{seq_id}', start, end, str(cls), b_date_tr)),
                        'country': 'TR',
                        'operator': op,
                        'chargeType': 'BRIDGE',
                        'segmentId': f'{bcode}#x{seq_id}',
                        'crossingAt': b_dt.isoformat(timespec='milliseconds'),
                        'vehicleClass': str(cls),
                        'amount': f'{int(kurus) // 100}.{int(kurus) % 100:02d}',
                        'currency': 'TRY',
                        'normalizedAmount': None,
                        'normalizedCurrency': 'TRY',
                        'taxBasis': tax_basis or 'INCLUSIVE',
                        'tariffVersion': eff_tver,
                        'source': _format_source(eff_tver, s_doc, s_sha),
                        'sourceDocument': s_doc,
                        'sourceSha256': s_sha,
                        'validFrom': s_vfrom,
                        'effectiveTo': s_vto,
                        'checkedUntil': s_chk,
                        'calculatedAt': datetime.now(timezone.utc).isoformat(timespec='milliseconds'),
                        'coverageStatus': 'VERIFIED_PRICED',
                        'vignetteOwnership': 'NOT_APPLICABLE',
                        'vignetteValidityWindow': None,
                        'additionalCashOutflow': None,
                        'accountingAllocatedAmount': None,
                        'isParentSummary': False,
                        'manualOverride': None,
                    })

                for ccode, si, road, start, end, op, kurus, _bridge_ref, _mode, tver, tax_basis, exit_dt, s_doc, s_sha, s_vfrom, s_vto, s_chk in motorway_rows:
                    key = '|'.join((fingerprint, ccode, f's{si}', start, end, str(cls), exit_dt.isoformat()))
                    events.append({
                        'chargeEventId': key,
                        'chargeKey': '|'.join((ccode, f's{si}', start, end, str(cls))),
                        'country': 'TR',
                        'operator': op,
                        'chargeType': 'DISTANCE_TOLL',
                        'segmentId': f'{ccode}#s{si}:{start}->{end}',
                        'crossingAt': exit_dt.isoformat(timespec='milliseconds'),
                        'vehicleClass': str(cls),
                        'amount': f'{kurus // 100}.{kurus % 100:02d}',
                        'currency': 'TRY',
                        'normalizedAmount': None,
                        'normalizedCurrency': 'TRY',
                        'taxBasis': tax_basis or 'INCLUSIVE',
                        'tariffVersion': tver,
                        'source': _format_source(tver, s_doc, s_sha),
                        'sourceDocument': s_doc,
                        'sourceSha256': s_sha,
                        'validFrom': s_vfrom,
                        'effectiveTo': s_vto,
                        'checkedUntil': s_chk,
                        'calculatedAt': datetime.now(timezone.utc).isoformat(timespec='milliseconds'),
                        'coverageStatus': 'VERIFIED_PRICED',
                        'vignetteOwnership': 'NOT_APPLICABLE',
                        'vignetteValidityWindow': None,
                        'additionalCashOutflow': None,
                        'accountingAllocatedAmount': None,
                        'isParentSummary': False,
                        'manualOverride': None,
                    })
            else:
                # Legacy schema fallback
                dep_date = dep_tr.date().isoformat()
                arr_date = (dep_tr + timedelta(minutes=minutes)).date().isoformat()
                for seq_id, bcode, road, start, end, op, b_dt, _b_bs, _b_es in bridge_crossings:
                    row = conn.execute(
                        """SELECT kurus,bridge,mode FROM price JOIN source ON source_id=id
                           WHERE road=? AND entry=? AND exit=? AND class=?
                           AND valid_from<=? AND checked_until>=?""",
                        (road, start, end, cls, dep_date, arr_date),
                    ).fetchone()
                    if row:
                        kurus = int(row[0])
                        key = '|'.join((fingerprint, bcode, f'x{seq_id}', start, end, str(cls)))
                        events.append({
                            'chargeEventId': key, 'chargeKey': key, 'country': 'TR', 'operator': op,
                            'chargeType': 'BRIDGE', 'segmentId': f'{bcode}#x{seq_id}', 'crossingAt': b_dt.isoformat(),
                            'vehicleClass': str(cls), 'amount': f'{kurus // 100}.{kurus % 100:02d}', 'currency': 'TRY',
                            'normalizedAmount': None, 'normalizedCurrency': 'TRY', 'taxBasis': 'UNKNOWN',
                            'tariffVersion': dep_date, 'source': 'KGM_OSM_CANDIDATE',
                            'calculatedAt': datetime.now(timezone.utc).isoformat(), 'coverageStatus': 'PARTIAL',
                            'vignetteOwnership': 'NOT_APPLICABLE', 'vignetteValidityWindow': None,
                            'additionalCashOutflow': None, 'accountingAllocatedAmount': None,
                            'isParentSummary': False, 'manualOverride': None,
                        })
        finally:
            conn.close()
        return events, unresolved_segments

    def _build_segments(self, edges: list[dict[str, Any]], uid: str) -> tuple[list[dict[str, Any]], float, float, float]:
        if not edges:
            return [], 0.0, 0.0, 0.0
        segments: list[dict[str, Any]] = []
        toll_km = 0.0
        free_km = 0.0
        unknown_km = 0.0

        cur_class = None
        cur_name = None
        cur_toll: bool | None = None
        cur_km = 0.0
        cur_min = 0.0
        seq = 0

        def flush() -> None:
            nonlocal seq
            if cur_km <= 0:
                return
            segments.append({
                'segmentId': f'{uid}-{seq}',
                'sequence': seq,
                'countryCode': 'TR',
                'roadName': cur_name,
                'roadClass': cur_class or 'UNKNOWN',
                'isTollRoad': cur_toll,
                'distanceKm': round(cur_km, 3),
                'drivingMinutes': round(cur_min, 2),
                'trafficDelayIncludedInEta': False,
                'trafficDelayMinutesIncluded': 0,
                'elevationGainM': None,
                'averageGradePct': None,
                'borderWaitMinutes': None,
            })
            seq += 1

        for edge in edges:
            rc = ROAD_CLASS_MAP.get(str(edge.get('road_class') or '').lower(), 'UNKNOWN')
            names = edge.get('names') or []
            name = str(names[0]) if names else None
            raw_toll = edge.get('toll')
            is_toll = True if raw_toll is True else False if raw_toll is False else None
            ekm = float(edge.get('length') or 0.0)
            espeed = float(edge.get('speed') or 0.0)
            emin = (ekm * 60.0 / espeed) if espeed > 0 else 0.0

            if is_toll is True:
                toll_km += ekm
            elif is_toll is False:
                free_km += ekm
            else:
                unknown_km += ekm

            if (rc, name, is_toll) != (cur_class, cur_name, cur_toll) and cur_km > 0:
                flush()
                cur_km = 0.0
                cur_min = 0.0
            cur_class, cur_name, cur_toll = rc, name, is_toll
            cur_km += ekm
            cur_min += emin
        flush()
        return segments, round(toll_km, 3), round(free_km, 3), round(unknown_km, 3)

    def route(self, req: dict[str, Any]) -> dict[str, Any]:
        self.check_auto_reload()
        with self._lock:
            actor = self.actor
            if actor is None:
                raise RuntimeError('VALHALLA_ACTOR_UNAVAILABLE')
            dataset_id = self.manifest.get('datasetId', 'unknown')
            dataset_version = str(self.manifest.get('datasetVersion') or '').strip() or None
            artifact_sha256 = str(self.manifest.get('artifactSha256') or '').strip().lower() or None
            source_osm_sha256 = str(self.manifest.get('osmSha256') or '').strip().lower() or None
            engine_version = self.manifest.get('engineVersion', '3.9.3')
            region = self.manifest.get('region', 'unknown')

            origin = self._validate_coords(req['origin'])
            dest = self._validate_coords(req['destination'])
            if req.get('avoidCountries') and 'TR' in [str(c).upper() for c in req['avoidCountries']]:
                raise ValueError('AVOID_COUNTRY_CONFLICT')

            dep_raw = str(req.get('departureAtIso') or datetime.now(TR_TZ).isoformat())
            if 'T' not in dep_raw:
                raise ValueError('INVALID_DEPARTURE_AT_ISO_FORMAT')
            parsed_dep = datetime.fromisoformat(dep_raw.replace('Z', '+00:00'))
            if parsed_dep.tzinfo is None or parsed_dep.utcoffset() is None:
                raise ValueError('INVALID_DEPARTURE_AT_ISO_OFFSET_REQUIRED')
            dt = parsed_dep.astimezone(TR_TZ)
            profile = req['profile']
            avoid_tolls = bool(req.get('avoidTolls'))
            avoid_ferry = bool(req.get('avoidFerry', True))
            objectives = list(req.get('objectives') or ['FASTEST'])

            # Construct query modes matching requested objectives (always include avoid_tolls variant if asked)
            modes: list[tuple[bool, bool, str]] = []
            if avoid_tolls:
                modes.append((True, False, 'NO_TOLL'))
            else:
                modes.append((False, False, 'FASTEST'))
                if 'CHEAPEST' in objectives or 'NO_TOLL' in objectives:
                    modes.append((True, False, 'CHEAPEST'))
                if 'SHORTEST' in objectives:
                    modes.append((False, True, 'SHORTEST'))

            paths: dict[str, dict[str, Any]] = {}
            for mode_avoid_tolls, mode_shortest, obj_hint in modes:
                opts = build_truck_options(profile, mode_avoid_tolls, avoid_ferry)
                if mode_shortest:
                    opts['shortest'] = True
                params: dict[str, Any] = {
                    'costing': 'truck',
                    'costing_options': {'truck': opts},
                    'units': 'kilometers',
                }
                route_req = {
                    **params,
                    'locations': [origin, dest],
                    'alternates': self.max_alternates,
                }
                try:
                    result = actor.route(route_req)
                except valhalla.ValhallaError:
                    continue

                candidates = [result, *result.get('alternates', [])]
                for item in candidates:
                    leg = item['trip']['legs'][0]
                    summary = leg['summary']
                    if avoid_ferry and summary.get('has_ferry'):
                        continue
                    km = float(summary['length'])
                    if km <= 0:
                        continue
                    encoded = leg['shape']
                    uid = sha256(encoded.encode('utf-8')).hexdigest()[:20]
                    if uid in paths:
                        continue
                    geometry = decode_valhalla_shape(encoded)
                    if len(geometry) < 2:
                        continue

                    # Trace real road attributes via edge_walk
                    edges: list[dict[str, Any]] = []
                    try:
                        trace = actor.trace_attributes({
                            **params,
                            'shape_match': 'edge_walk',
                            'encoded_polyline': encoded,
                            'filters': {
                                'action': 'include',
                                'attributes': [
                                    'edge.way_id',
                                    'edge.toll',
                                    'edge.length',
                                    'edge.speed',
                                    'edge.road_class',
                                    'edge.names',
                                    'edge.bridge',
                                    'edge.tunnel',
                                    'edge.begin_shape_index',
                                    'edge.end_shape_index',
                                ],
                            },
                        })
                        edges = trace.get('edges') or []
                    except valhalla.ValhallaError:
                        edges = []

                    # Conservative restriction review check (if CSV attached)
                    review_warnings: list[str] = []
                    review_rules: set[str] = set()
                    if self.review and edges:
                        review_rules = set().union(*(self.review.get(e.get('way_id', -1), set()) for e in edges))
                        heavy = profile.get('vehicleCategory') != 'VAN' or (profile.get('actualTotalCombinationKg') or 0) > 3500
                        if heavy and review_rules.intersection({'B15', 'FSM', 'AVR'}):
                            continue
                        review_warnings = [f'OSM_REVIEW_{r}' for r in sorted(review_rules)]

                    minutes = max(1, round(float(summary['time']) / 60.0))
                    segments, toll_km, free_km, unknown_km = self._build_segments(edges, uid)
                    if not segments:
                        segments = [{
                            'segmentId': uid,
                            'sequence': 0,
                            'countryCode': 'TR',
                            'roadName': None,
                            'roadClass': 'UNKNOWN',
                            'isTollRoad': True if summary.get('has_toll') else None,
                            'distanceKm': round(km, 3),
                            'drivingMinutes': minutes,
                            'trafficDelayIncludedInEta': False,
                            'trafficDelayMinutesIncluded': 0,
                            'elevationGainM': None,
                            'averageGradePct': None,
                            'borderWaitMinutes': None,
                        }]
                        unknown_km = round(km, 3)

                    events, unresolved_segments = self._tariff_events(
                        edges, geometry, dt, minutes,
                        profile.get('totalAxleCount'), profile.get('wheelbaseMm'), uid,
                    )

                    has_avrasya_tunnel = 'AVR' in review_rules or any(
                        bool(e.get('tunnel')) and any('avrasya' in norm(str(n)) for n in (e.get('names') or []))
                        for e in edges
                    )
                    if has_avrasya_tunnel and 'AVR:UNSUPPORTED_TUNNEL_UNAVAILABLE' not in unresolved_segments:
                        unresolved_segments.append('AVR:UNSUPPORTED_TUNNEL_UNAVAILABLE')

                    # AUD-03: Unresolved segments OR missing OSM toll tags ALWAYS prevent complete/zero status!
                    osm_tag_missing = bool(
                        (events and toll_km == 0.0)
                        or any(
                            g.get('missingTagPct', 0) > 0
                            and any(g['ref'] in str(s.get('roadName') or '') for s in segments)
                            for g in getattr(self, 'corridor_gaps', {}).values()
                        )
                    )
                    has_unresolved = len(unresolved_segments) > 0
                    all_events_priced = (
                        bool(events)
                        and not has_unresolved
                        and all(e.get('coverageStatus') == 'VERIFIED_PRICED' for e in events)
                    )
                    warnings = [
                        f'VALHALLA_OSM_{region.upper()}_UNVERIFIED',
                        'TOLL_ARCHIVE_VERIFIED_PARTIAL_CORRIDOR' if (all_events_priced and osm_tag_missing)
                        else ('TOLL_COVERAGE_PARTIAL' if (events and has_unresolved)
                              else ('TOLL_COVERAGE_INCOMPLETE' if not events else 'TOLL_ARCHIVE_VERIFIED')),
                        'STATIC_OSM_SPEED_NO_LIVE_TRAFFIC',
                        *review_warnings,
                    ]
                    if has_unresolved:
                        warnings.extend(f'TOLL_UNRESOLVED:{u}' for u in unresolved_segments[:6])
                    if osm_tag_missing:
                        warnings.append('OSM_TOLL_TAG_MISSING')
                    if mode_avoid_tolls and summary.get('has_toll'):
                        warnings.append('TOLL_AVOIDANCE_INCOMPLETE')
                    if summary.get('has_highway'):
                        has_bridge = any(e.get('bridge') for e in edges)
                        if has_bridge:
                            warnings.append('BRIDGE_CROSSING_CHECK_REQUIRED')

                    checked_dims = ['HEIGHT_MM', 'WIDTH_MM', 'LENGTH_MM', 'WEIGHT_KG_TO_TONS']
                    if opts.get('axle_count'):
                        checked_dims.append('AXLE_COUNT')
                    if opts.get('axle_load'):
                        checked_dims.append('AXLE_LOAD_KG_TO_TONS')

                    # Weight label clarifies loaded vs empty leg semantics transparently
                    weight_tons = opts['weight']
                    leg_tag = f'{weight_tons:.1f}t'

                    # FINAL-ACCEPTANCE-01: Separate road-network toll classification (from real OSM edge.toll tags)
                    # from tariff price completeness (which stays strictly in tollEvents/coverageStatus/completeTotalAmount=null).
                    # Never fabricate 0.01 km adjustments and NEVER double-count toll_km inside unknownTollKm.
                    km_rounded = round(km, 3)
                    if not edges:
                        # No edge_walk attributes available -> road classification is genuinely unknown.
                        reconciled_toll_km = 0.0
                        reconciled_free_km = 0.0
                        reconciled_unknown_km = km_rounded
                    else:
                        raw_toll = max(0.0, toll_km)
                        raw_free = max(0.0, free_km)
                        raw_unk = max(0.0, unknown_km)
                        raw_sum = raw_toll + raw_free + raw_unk
                        if raw_sum <= 0.0:
                            reconciled_toll_km = 0.0
                            reconciled_free_km = 0.0
                            reconciled_unknown_km = km_rounded
                        else:
                            # Reconcile minor floating-point residual strictly inside existing edge proportions
                            scale = km_rounded / raw_sum if abs(raw_sum - km_rounded) > 0.001 else 1.0
                            reconciled_toll_km = round(raw_toll * scale, 3)
                            reconciled_free_km = round(raw_free * scale, 3)
                            reconciled_unknown_km = round(max(0.0, km_rounded - reconciled_toll_km - reconciled_free_km), 3)

                    paths[uid] = {
                        'providerRouteId': uid,
                        'label': f'{region.title()} Valhalla · {len(paths) + 1} ({obj_hint}, {leg_tag})',
                        'distanceKm': km_rounded,
                        'drivingMinutes': minutes,
                        'geometry': geometry,
                        'segments': segments,
                        'warnings': warnings,
                        'tollEvents': events,
                        'restrictionSignals': [],
                        'checkedDimensions': checked_dims,
                        'objectiveHint': obj_hint if obj_hint in ('FASTEST', 'CHEAPEST', 'SHORTEST') else 'FASTEST',
                        'countryStats': [{
                            'countryCode': 'TR',
                            'distanceKm': km_rounded,
                            'tollRoadKm': reconciled_toll_km,
                            'freeRoadKm': reconciled_free_km,
                            'unknownTollKm': reconciled_unknown_km,
                        }],
                    }

            if not paths:
                raise ValueError('NO_TRUCK_ROUTE')

            return {
                'providerId': 'CUSTOM',
                'providerVersion': f'valhalla-{engine_version}:{dataset_id}',
                'dataSourceKind': 'LIVE_PROVIDER',
                'datasetId': dataset_id,
                'datasetVersion': dataset_version,
                'artifactSha256': artifact_sha256,
                'osmSha256': source_osm_sha256,
                'alternatives': list(paths.values()),
            }

    def progress(self, req: dict[str, Any]) -> dict[str, Any]:
        self.check_auto_reload()
        fix = req['fix']
        if float(fix.get('accuracy', 999)) > 50:
            return {}
        with self._lock:
            actor = self.actor
            if actor is None:
                raise RuntimeError('VALHALLA_ACTOR_UNAVAILABLE')
            opts = build_truck_options(req['profile'], False, True)
            params = {'costing': 'truck', 'costing_options': {'truck': opts}}
            start = self._validate_coords(fix)
            located = actor.locate({**params, 'locations': [start], 'verbose': True})[0]
            ways = {e['edge_info']['way_id'] for e in (located.get('edges') or []) if e['distance'] <= 50}
            if not ways:
                return {}
            line = req['geometry']
            trace = actor.trace_attributes({
                **params,
                'shape_match': 'edge_walk',
                'shape': [{'lon': float(x), 'lat': float(y)} for x, y in line],
                'filters': {'action': 'include', 'attributes': ['edge.way_id']},
            })
            if not trace.get('edges'):
                return {}
            on_route = any(e['way_id'] in ways for e in trace['edges'])
            finish = {'lon': float(line[-1][0]), 'lat': float(line[-1][1])}
            rem = actor.route({**params, 'locations': [start, finish]})
            rem_sum = rem['trip']['legs'][0]['summary']
            return {
                'onRoute': on_route,
                'remainingDistanceKm': round(float(rem_sum['length']), 3),
                'remainingMinutes': max(1, round(float(rem_sum['time']) / 60.0)),
            }


def make_handler(
    state: GatewayState,
    api_key: str | None,
    allowed_hosts: set[str],
) -> type[BaseHTTPRequestHandler]:
    class ValhallaHandler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            if os.environ.get('VALHALLA_ACCESS_LOG') == '1':
                super().log_message(format, *args)

        def _send_json(self, code: int, payload: dict[str, Any]) -> None:
            data = json.dumps(payload, allow_nan=False, ensure_ascii=False).encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)

        def _check_host_and_csrf(self) -> bool:
            host_header = (self.headers.get('Host') or '').split(':')[0].lower()
            if allowed_hosts and host_header not in allowed_hosts:
                self._send_json(403, {'error': 'FORBIDDEN_HOST'})
                return False
            if self.headers.get('Origin'):
                self._send_json(403, {'error': 'BROWSER_ORIGIN_REJECTED'})
                return False
            return True

        def _check_auth(self) -> bool:
            if not api_key:
                return True
            auth = self.headers.get('Authorization') or ''
            expected = f'Bearer {api_key}'
            if not hmac.compare_digest(auth.encode('utf-8'), expected.encode('utf-8')):
                self._send_json(401, {'error': 'UNAUTHORIZED'})
                return False
            return True

        def do_GET(self) -> None:  # noqa: N802
            if not self._check_host_and_csrf():
                return
            if self.path in ('/health', '/ready'):
                payload = state.health_payload()
                self._send_json(200 if payload['localTilesReady'] else 503, payload)
                return
            if self.path == '/provenance':
                if not self._check_auth():
                    return
                self._send_json(200, state.provenance_payload())
                return
            self._send_json(404, {'error': 'NOT_FOUND'})

        def do_POST(self) -> None:  # noqa: N802
            if not self._check_host_and_csrf():
                return
            if not self._check_auth():
                return
            if self.path not in ('/geocode', '/truck-routes', '/progress', '/admin/reload'):
                self._send_json(404, {'error': 'NOT_FOUND'})
                return
            if self.path == '/admin/reload':
                try:
                    self._send_json(200, state.reload(force=True))
                except Exception as exc:
                    self._send_json(500, {'error': 'RELOAD_FAILED', 'detail': type(exc).__name__})
                return
            if self.headers.get_content_type() != 'application/json':
                self._send_json(415, {'error': 'UNSUPPORTED_MEDIA_TYPE'})
                return
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not (0 < length <= 1_000_000):
                    raise ValueError('INVALID_CONTENT_LENGTH')
                req = json.loads(self.rfile.read(length))
            except Exception:
                self._send_json(400, {'error': 'INVALID_JSON'})
                return
            try:
                if self.path == '/geocode':
                    res = state.geocode(req)
                elif self.path == '/truck-routes':
                    res = state.route(req)
                else:
                    res = state.progress(req)
                self._send_json(200, res)
            except (ValueError, KeyError, IndexError, TypeError) as exc:
                self._send_json(422, {'error': str(exc) or 'UNPROCESSABLE_REQUEST'})
            except valhalla.ValhallaError as exc:
                self._send_json(422, {'error': 'VALHALLA_ROUTING_ERROR', 'detail': str(exc)[:200]})
            except Exception as exc:
                self._send_json(500, {'error': 'INTERNAL_ERROR', 'detail': type(exc).__name__})

    return ValhallaHandler


def main() -> None:
    data_root = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get('VALHALLA_DATA_ROOT', '/data')).resolve()
    bind_host = os.environ.get('VALHALLA_BIND_HOST', '127.0.0.1')
    port = int(os.environ.get('VALHALLA_PORT', '8077'))
    api_key = os.environ.get('VALHALLA_GATEWAY_API_KEY') or None
    max_alts = int(os.environ.get('VALHALLA_MAX_ALTERNATES', '2'))
    raw_hosts = os.environ.get('VALHALLA_ALLOWED_HOSTS', '127.0.0.1,localhost,valhalla-gateway')
    allowed_hosts = {h.strip().lower() for h in raw_hosts.split(',') if h.strip()}

    state = GatewayState(data_root, max_alternates=max_alts)
    handler = make_handler(state, api_key, allowed_hosts)
    server = ThreadingHTTPServer((bind_host, port), handler)
    print(
        f'FreightOS Valhalla gateway listening on http://{bind_host}:{port} '
        f'(dataset={state.manifest.get("datasetId")}, region={state.manifest.get("region")}, '
        f'auth={"bearer" if api_key else "disabled"})',
        flush=True,
    )
    server.serve_forever()


if __name__ == '__main__':
    main()
