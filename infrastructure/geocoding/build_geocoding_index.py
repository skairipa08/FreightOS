"""Build a real, self-hosted OSM SQLite FTS5 geocoding index (settlements, streets, addresses, POIs).

Reads verified Geofabrik `.osm.pbf` extracts via `pyosmium` (no public Nominatim traffic)
and produces a compact, read-only-friendly SQLite database with:
  - `entries`: id, name, norm_name, display_label, street, house_number, city, district,
               country_code, kind, lat, lng, priority, source, osm_id, grid_lat, grid_lng
  - `entries_fts`: FTS5 virtual table over (norm_name, norm_label, norm_city, norm_street)
  - Spatial bucket index `(country_code, grid_lat, grid_lng)` for fast reverse geocoding
  - `meta`: provenance (source files, MD5/SHA-256, build timestamp, entry counts, ODbL license)

Keep generated `.sqlite` archives outside Git (e.g. `D:/FreightOS-valhalla-data/geocoding/`).
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import md5, sha256
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
import unicodedata
from typing import Any

import osmium


def norm_tr(text: str) -> str:
    lowered = text.replace('İ', 'i').replace('I', 'i').replace('ı', 'i').lower()
    decomposed = unicodedata.normalize('NFKD', lowered)
    return ''.join(c for c in decomposed if not unicodedata.combining(c)).strip()


def file_hashes(path: Path) -> tuple[str, str]:
    m = md5()
    s = sha256()
    with path.open('rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            m.update(chunk)
            s.update(chunk)
    return m.hexdigest(), s.hexdigest()


SETTLEMENT_PRIORITY = {
    'city': 100,
    'town': 80,
    'suburb': 60,
    'village': 50,
    'neighbourhood': 35,
    'hamlet': 30,
    'locality': 25,
}

IMPORTANT_HIGHWAYS = {
    'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
    'residential', 'living_street', 'unclassified', 'service', 'pedestrian',
}

POI_TAGS_OF_INTEREST = {
    'amenity': {'fuel', 'parking', 'truck_stop', 'bus_station', 'ferry_terminal', 'customs', 'weighbridge'},
    'industrial': {'logistics', 'warehouse', 'port', 'depot', 'factory', 'distribution', 'freight'},
    'landuse': {'industrial', 'port', 'commercial'},
    'office': {'logistics', 'transport', 'freight'},
    'aeroway': {'aerodrome', 'terminal'},
    'building': {'warehouse', 'industrial'},
}

LOGISTICS_NAME_KEYWORDS = (
    'osb', 'organize sanayi', 'sanayi sitesi', 'lojistik', 'liman', 'gümrük', 'gumruk',
    'terminal', 'depo', 'antrepo', 'otogar', 'havaliman', 'port', 'logistics', 'cargo', 'freight',
)


class OsmGeocodingCollector(osmium.SimpleHandler):
    def __init__(self, country_code: str, max_streets: int, max_addresses: int, max_pois: int) -> None:
        super().__init__()
        self.country_code = country_code.upper()
        self.max_streets = max_streets
        self.max_addresses = max_addresses
        self.max_pois = max_pois
        self.rows: list[tuple[Any, ...]] = []
        self.counts: dict[str, int] = {'settlement': 0, 'street': 0, 'address': 0, 'poi': 0}
        self._seen_streets: set[tuple[str, int, int]] = set()
        self._seen_pois: set[tuple[str, int, int]] = set()
        self._seen_addrs: set[tuple[str, str, int, int]] = set()

    def _add(
        self,
        *,
        osm_id: int,
        name: str,
        label: str,
        street: str,
        house_number: str,
        city: str,
        district: str,
        kind: str,
        lat: float,
        lng: float,
        priority: int,
    ) -> None:
        if not name or not (-90.0 <= lat <= 90.0) or not (-180.0 <= lng <= 180.0):
            return
        grid_lat = int(round(lat * 20))   # 0.05 deg (~5.5 km) spatial bucket
        grid_lng = int(round(lng * 20))
        self.rows.append((
            f'{self.country_code}-{kind[0]}-{osm_id}',
            name,
            norm_tr(name),
            label,
            norm_tr(label),
            street,
            norm_tr(street),
            house_number,
            city,
            norm_tr(city),
            district,
            self.country_code,
            kind,
            round(lat, 6),
            round(lng, 6),
            priority,
            'LOCAL_OSM_INDEX',
            osm_id,
            grid_lat,
            grid_lng,
        ))
        self.counts[kind] += 1

    def node(self, n: Any) -> None:
        if not n.tags or not n.location.valid():
            return
        lat = n.location.lat
        lng = n.location.lon
        name = (n.tags.get('name:tr') or n.tags.get('name') or '').strip()
        place = n.tags.get('place')

        # 1. Settlements
        if place in SETTLEMENT_PRIORITY and name:
            district = (n.tags.get('addr:district') or n.tags.get('is_in:district') or '').strip()
            city = (n.tags.get('addr:city') or n.tags.get('is_in:province') or '').strip()
            extra = f', {city}' if city and norm_tr(city) != norm_tr(name) else ''
            self._add(
                osm_id=int(n.id),
                name=name,
                label=f'{name}{extra}, {self.country_code}',
                street='',
                house_number='',
                city=city or name,
                district=district,
                kind='settlement',
                lat=lat,
                lng=lng,
                priority=SETTLEMENT_PRIORITY[place],
            )
            return

        # 2. Addresses (node with addr:street)
        addr_street = (n.tags.get('addr:street') or '').strip()
        if addr_street and self.counts['address'] < self.max_addresses:
            hn = (n.tags.get('addr:housenumber') or '').strip()
            city = (n.tags.get('addr:city') or n.tags.get('addr:province') or '').strip()
            district = (n.tags.get('addr:district') or n.tags.get('addr:suburb') or '').strip()
            dedupe = (norm_tr(addr_street), norm_tr(hn), int(lat * 200), int(lng * 200))
            if dedupe not in self._seen_addrs:
                self._seen_addrs.add(dedupe)
                short_name = f'{addr_street} No:{hn}' if hn else addr_street
                loc_part = ', '.join(x for x in (district, city) if x)
                label = f'{short_name}, {loc_part}, {self.country_code}' if loc_part else f'{short_name}, {self.country_code}'
                self._add(
                    osm_id=int(n.id),
                    name=short_name,
                    label=label,
                    street=addr_street,
                    house_number=hn,
                    city=city,
                    district=district,
                    kind='address',
                    lat=lat,
                    lng=lng,
                    priority=55,
                )
            return

        # 3. POIs (fuel, truck stops, logistics, ports, airports, OSB, warehouses)
        if name and self.counts['poi'] < self.max_pois:
            matched_poi = False
            for k, vals in POI_TAGS_OF_INTEREST.items():
                if n.tags.get(k) in vals:
                    matched_poi = True
                    break
            if not matched_poi:
                lname = norm_tr(name)
                if any(kw in lname for kw in LOGISTICS_NAME_KEYWORDS):
                    matched_poi = True
            if matched_poi:
                key = (norm_tr(name), int(lat * 100), int(lng * 100))
                if key not in self._seen_pois:
                    self._seen_pois.add(key)
                    city = (n.tags.get('addr:city') or '').strip()
                    label = f'{name}, {city}, {self.country_code}' if city else f'{name}, {self.country_code}'
                    self._add(
                        osm_id=int(n.id),
                        name=name,
                        label=label,
                        street=(n.tags.get('addr:street') or '').strip(),
                        house_number='',
                        city=city,
                        district=(n.tags.get('addr:district') or '').strip(),
                        kind='poi',
                        lat=lat,
                        lng=lng,
                        priority=65,
                    )

    def way(self, w: Any) -> None:
        if not w.tags or not w.nodes:
            return
        name = (w.tags.get('name:tr') or w.tags.get('name') or '').strip()
        if not name:
            return
        hw = w.tags.get('highway')
        is_street = hw in IMPORTANT_HIGHWAYS and self.counts['street'] < self.max_streets
        is_poi = False
        if not is_street and self.counts['poi'] < self.max_pois:
            for k, vals in POI_TAGS_OF_INTEREST.items():
                if w.tags.get(k) in vals:
                    is_poi = True
                    break
            if not is_poi:
                lname = norm_tr(name)
                if any(kw in lname for kw in LOGISTICS_NAME_KEYWORDS):
                    is_poi = True
        if not is_street and not is_poi:
            return

        # Compute centroid from valid way nodes (populated by locations=True)
        lats = []
        lngs = []
        for nd in w.nodes:
            if nd.location.valid():
                lats.append(nd.location.lat)
                lngs.append(nd.location.lon)
        if not lats:
            return
        lat = sum(lats) / len(lats)
        lng = sum(lngs) / len(lngs)

        if is_street:
            # Deduplicate identical street name within ~2 km cell so results stay clean
            key = (norm_tr(name), int(lat * 40), int(lng * 40))
            if key in self._seen_streets:
                return
            self._seen_streets.add(key)
            ref = (w.tags.get('ref') or '').strip()
            city = (w.tags.get('addr:city') or '').strip()
            label_parts = [f'{name} ({ref})' if ref else name]
            if city:
                label_parts.append(city)
            label_parts.append(self.country_code)
            prio = 70 if hw in ('motorway', 'trunk', 'primary') else 48 if hw in ('secondary', 'tertiary') else 40
            self._add(
                osm_id=int(w.id),
                name=name,
                label=', '.join(label_parts),
                street=name,
                house_number='',
                city=city,
                district='',
                kind='street',
                lat=lat,
                lng=lng,
                priority=prio,
            )
        elif is_poi:
            key = (norm_tr(name), int(lat * 100), int(lng * 100))
            if key in self._seen_pois:
                return
            self._seen_pois.add(key)
            city = (w.tags.get('addr:city') or '').strip()
            label = f'{name}, {city}, {self.country_code}' if city else f'{name}, {self.country_code}'
            self._add(
                osm_id=int(w.id),
                name=name,
                label=label,
                street=(w.tags.get('addr:street') or '').strip(),
                house_number='',
                city=city,
                district='',
                kind='poi',
                lat=lat,
                lng=lng,
                priority=68,
            )


def build_index(args: argparse.Namespace) -> None:
    out_db = Path(args.output).resolve()
    out_db.parent.mkdir(parents=True, exist_ok=True)
    tmp_db = out_db.with_suffix('.sqlite.tmp')
    if tmp_db.exists():
        tmp_db.unlink()

    start = time.monotonic()
    conn = sqlite3.connect(str(tmp_db))
    conn.execute('PRAGMA journal_mode=OFF')
    conn.execute('PRAGMA synchronous=OFF')
    conn.execute('''
        CREATE TABLE entries (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            norm_name TEXT NOT NULL,
            display_label TEXT NOT NULL,
            norm_label TEXT NOT NULL,
            street TEXT NOT NULL,
            norm_street TEXT NOT NULL,
            house_number TEXT NOT NULL,
            city TEXT NOT NULL,
            norm_city TEXT NOT NULL,
            district TEXT NOT NULL,
            country_code TEXT NOT NULL,
            kind TEXT NOT NULL,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            priority INTEGER NOT NULL,
            source TEXT NOT NULL,
            osm_id INTEGER NOT NULL,
            grid_lat INTEGER NOT NULL,
            grid_lng INTEGER NOT NULL
        )
    ''')
    conn.execute('''
        CREATE VIRTUAL TABLE entries_fts USING fts5(
            norm_name, norm_label, norm_street, norm_city,
            content='entries', content_rowid='rowid', tokenize='unicode61'
        )
    ''')
    conn.execute('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')

    sources_meta: list[dict[str, Any]] = []
    totals = {'settlement': 0, 'street': 0, 'address': 0, 'poi': 0}

    for spec in args.input:
        cc, pbf_str = spec.split(':', 1)
        pbf_path = Path(pbf_str).resolve()
        if not pbf_path.is_file():
            raise FileNotFoundError(f'Missing PBF: {pbf_path}')
        print(f'[extract] {cc}: {pbf_path.name} ...', flush=True)
        src_md5, src_sha = file_hashes(pbf_path)
        handler = OsmGeocodingCollector(cc, args.max_streets, args.max_addresses, args.max_pois)
        handler.apply_file(str(pbf_path), locations=True, idx='flex_mem')
        conn.executemany(
            'INSERT OR IGNORE INTO entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            handler.rows,
        )
        conn.commit()
        for k, v in handler.counts.items():
            totals[k] += v
        sources_meta.append({
            'countryCode': cc.upper(),
            'file': pbf_path.name,
            'sizeBytes': pbf_path.stat().st_size,
            'md5': src_md5,
            'sha256': src_sha,
            'counts': handler.counts,
        })
        print(f'[extract] {cc} done: {handler.counts}', flush=True)

    print('[index] Rebuilding FTS5 and spatial indexes...', flush=True)
    conn.execute("INSERT INTO entries_fts(entries_fts) VALUES('rebuild')")
    conn.execute('CREATE INDEX idx_entries_grid ON entries(grid_lat, grid_lng, priority DESC)')
    conn.execute('CREATE INDEX idx_entries_norm_name ON entries(norm_name)')
    conn.execute('CREATE INDEX idx_entries_kind ON entries(kind, country_code)')

    elapsed = round(time.monotonic() - start, 2)
    meta = {
        'schemaVersion': '1.0',
        'builtAt': datetime.now(timezone.utc).isoformat(),
        'buildDurationSec': elapsed,
        'license': 'ODbL-1.0',
        'attribution': '© OpenStreetMap contributors',
        'totals': totals,
        'totalEntries': sum(totals.values()),
        'sources': sources_meta,
    }
    conn.execute('INSERT INTO meta(key, value) VALUES (?, ?)', ('manifest', json.dumps(meta, ensure_ascii=False)))
    conn.commit()
    conn.execute('VACUUM')
    conn.close()

    os.replace(tmp_db, out_db)
    meta_path = out_db.with_suffix('.manifest.json')
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'[done] Built {out_db} ({out_db.stat().st_size / (1024*1024):.1f} MiB, {sum(totals.values()):,} entries) in {elapsed}s', flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description='FreightOS OSM -> SQLite FTS5 geocoding index builder')
    parser.add_argument('--input', action='append', required=True, help='CC:/path/to/extract.osm.pbf (repeatable)')
    parser.add_argument('--output', required=True, help='Output .sqlite path')
    parser.add_argument('--max-streets', type=int, default=250_000)
    parser.add_argument('--max-addresses', type=int, default=200_000)
    parser.add_argument('--max-pois', type=int, default=120_000)
    args = parser.parse_args()
    build_index(args)
    return 0


if __name__ == '__main__':
    sys.exit(main())
