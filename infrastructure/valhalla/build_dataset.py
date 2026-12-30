"""Versioned Valhalla dataset builder with checksum verification, provenance, and rollback.

Builds immutable dataset snapshots under `<data_root>/datasets/<dataset_id>/`:
  - clipped.osm.pbf (when bbox/region subset is requested) or direct source reference
  - tiles/ (Valhalla routing tiles)
  - valhalla.json (engine config relative to dataset directory)
  - places.json (OSM city/town/hub geocoding index derived from real OSM nodes)
  - manifest.json (source URL, MD5, SHA-256, build metrics, ODbL attribution, limitations)

Activation uses an atomic pointer file `<data_root>/active.json` (plus `previous.json`
for instant rollback), avoiding Windows symlink privilege issues.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import md5, sha256
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time
from typing import Any

import valhalla

REGIONS: dict[str, dict[str, Any]] = {
    'marmara': {
        'label': 'Marmara Corridor (TR)',
        'bbox': [25.5, 39.0, 31.5, 42.2],
        'geofabrikSource': 'https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf',
    },
    'turkey': {
        'label': 'Turkey Full (TR)',
        'bbox': [25.5, 35.8, 44.9, 42.2],
        'geofabrikSource': 'https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf',
    },
    'turkey_bulgaria': {
        'label': 'Turkey + Bulgaria Cross-Border Corridor (TR + BG)',
        'bbox': [22.3, 35.8, 44.9, 44.3],
        'geofabrikSource': 'https://download.geofabrik.de/europe/turkey.html + https://download.geofabrik.de/europe/bulgaria.html',
    },
}

DEFAULT_MAX_CACHE_BYTES = 512 * 1024 * 1024  # 512 MiB safe for 3.8 GiB Docker hosts


def compute_hashes(path: Path) -> tuple[str, str]:
    md5_h = md5()
    sha_h = sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            md5_h.update(chunk)
            sha_h.update(chunk)
    return md5_h.hexdigest(), sha_h.hexdigest()


def parse_expected_md5(md5_file: Path) -> str:
    raw = md5_file.read_text(encoding='utf-8').strip()
    match = re.match(r'^([0-9a-fA-F]{32})\b', raw)
    if not match:
        raise ValueError(f'Invalid MD5 file format: {md5_file}')
    return match.group(1).lower()


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    os.replace(tmp, path)


def extract_places(source_pbf: Path, output_json: Path, bbox: list[float]) -> int:
    """Extract real OSM place=city|town nodes inside bbox for local geocoding."""
    import osmium  # imported here so rollback/verify works without pyosmium

    min_lon, min_lat, max_lon, max_lat = bbox
    places: dict[str, list[dict[str, Any]]] = {}
    seen_coords: set[tuple[str, float, float]] = set()
    allowed_types = {'city', 'town', 'province'}
    count = 0

    class PlaceHandler(osmium.SimpleHandler):
        def node(self, n: Any) -> None:
            nonlocal count
            place = n.tags.get('place')
            if place not in allowed_types:
                return
            name = n.tags.get('name:tr') or n.tags.get('name')
            if not name or not n.location.valid():
                return
            lon, lat = n.location.lon, n.location.lat
            if not (min_lon <= lon <= max_lon and min_lat <= lat <= max_lat):
                return
            key = (name, round(lat, 3), round(lon, 3))
            if key in seen_coords:
                return
            seen_coords.add(key)
            entry: dict[str, Any] = {
                'name': name,
                'lat': round(lat, 6),
                'lng': round(lon, 6),
                'place': place,
                'countryCode': 'TR',
                'osmId': int(n.id),
                'source': 'OSM_PLACE_NODE',
            }
            pop = n.tags.get('population')
            if pop and pop.isdigit():
                entry['population'] = int(pop)
            places.setdefault(name, []).append(entry)
            alt_name = n.tags.get('name:en') or n.tags.get('int_name')
            if alt_name and alt_name != name:
                places.setdefault(alt_name, []).append(entry)
            count += 1

    PlaceHandler().apply_file(str(source_pbf), locations=False)
    for key in places:
        places[key].sort(
            key=lambda e: (0 if e['place'] == 'city' else 1, -(e.get('population') or 0))
        )
    output_json.write_text(json.dumps(places, ensure_ascii=False), encoding='utf-8')
    return count


def dir_stats(directory: Path) -> tuple[int, int]:
    file_count = 0
    total_bytes = 0
    for root, dirs, files in os.walk(directory, followlinks=False):
        for dname in dirs:
            dpath = Path(root) / dname
            if stat.S_ISLNK(os.lstat(dpath).st_mode):
                raise ValueError(f'Symlink directory not permitted: {dpath}')
        for fname in files:
            fpath = Path(root) / fname
            st = os.lstat(fpath)
            if stat.S_ISLNK(st.st_mode):
                raise ValueError(f'Symlink entry not permitted: {fpath}')
            if not stat.S_ISREG(st.st_mode):
                raise ValueError(f'Special filesystem entry not permitted: {fpath}')
            file_count += 1
            total_bytes += st.st_size
    return file_count, total_bytes


SHA256_HEX_RE = re.compile(r'^[0-9a-f]{64}$')
SAFE_DATASET_ID_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')


def compute_file_sha256(path: Path) -> str:
    h = sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def _is_safe_rel_posix(rel: str) -> bool:
    if not rel or rel.startswith('/') or '\\' in rel or ':' in rel:
        return False
    parts = rel.split('/')
    return all(p not in ('', '.', '..') for p in parts)


def _assert_no_symlink_components(base: Path, rel_parts: tuple[str, ...]) -> None:
    cur = base
    for part in rel_parts:
        cur = cur / part
        if cur.is_symlink():
            raise ValueError(f'Symlink component is forbidden: {cur.relative_to(base).as_posix()}')


def resolve_contained_dataset_dir(
    data_root: Path,
    dataset_id: Any,
    dataset_rel_path: Any = None,
) -> Path:
    """F37: Strictly resolve and contain a dataset directory inside `<data_root>/datasets/<dataset_id>`."""
    if not isinstance(dataset_id, str) or not SAFE_DATASET_ID_RE.fullmatch(dataset_id) or '..' in dataset_id:
        raise ValueError(f'Invalid datasetId: {dataset_id!r}')

    expected_rel = f'datasets/{dataset_id}'
    if dataset_rel_path is not None:
        if not isinstance(dataset_rel_path, str) or not _is_safe_rel_posix(dataset_rel_path):
            raise ValueError(f'Invalid datasetRelPath: {dataset_rel_path!r}')
        if dataset_rel_path != expected_rel:
            raise ValueError(f'datasetRelPath must match canonical {expected_rel}')

    canonical_root = data_root.resolve(strict=True)
    _assert_no_symlink_components(canonical_root, ('datasets', dataset_id))
    datasets_dir = (canonical_root / 'datasets').resolve(strict=True)
    if not datasets_dir.is_relative_to(canonical_root) or datasets_dir == canonical_root:
        raise ValueError('Datasets root escapes data_root')
    candidate = (canonical_root / expected_rel).resolve(strict=True)
    if not candidate.is_relative_to(datasets_dir) or candidate == datasets_dir or candidate.name != dataset_id:
        raise ValueError(f'Dataset directory escapes datasets root: {expected_rel}')
    st = os.lstat(candidate)
    if not stat.S_ISDIR(st.st_mode):
        raise ValueError(f'Dataset path is not a regular directory: {expected_rel}')
    return candidate


def _scan_dir_safe(root: Path, current: Path, rels: list[str]) -> None:
    """F35: Safe non-following traversal rejecting symlinks and special filesystem entries."""
    with os.scandir(current) as it:
        entries = sorted(it, key=lambda e: e.name)
    for entry in entries:
        entry_path = Path(entry.path)
        rel = entry_path.relative_to(root).as_posix()
        st = os.lstat(entry_path)
        if stat.S_ISLNK(st.st_mode):
            raise ValueError(f'Symlink entry not permitted inside dataset artifacts: {rel}')
        if stat.S_ISDIR(st.st_mode):
            _scan_dir_safe(root, entry_path, rels)
        elif stat.S_ISREG(st.st_mode):
            rels.append(rel)
        else:
            raise ValueError(f'Special filesystem entry not permitted inside dataset artifacts: {rel}')


def _list_actual_artifact_rel_paths(dataset_dir: Path) -> list[str]:
    rels: list[str] = []
    # Check required top-level files without following symlinks
    for fixed in ('manifest.json', 'places.json', 'valhalla.json'):
        fpath = dataset_dir / fixed
        if os.path.lexists(fpath):
            st = os.lstat(fpath)
            if stat.S_ISLNK(st.st_mode):
                raise ValueError(f'Symlink entry not permitted inside dataset artifacts: {fixed}')
            if not stat.S_ISREG(st.st_mode):
                raise ValueError(f'Special filesystem entry not permitted inside dataset artifacts: {fixed}')
            if fixed != 'manifest.json':
                rels.append(fixed)
    tiles_dir = dataset_dir / 'tiles'
    if os.path.lexists(tiles_dir):
        tst = os.lstat(tiles_dir)
        if stat.S_ISLNK(tst.st_mode):
            raise ValueError('Symlink entry not permitted inside dataset artifacts: tiles')
        if not stat.S_ISDIR(tst.st_mode):
            raise ValueError('tiles must be a regular directory')
        _scan_dir_safe(dataset_dir, tiles_dir, rels)
    return sorted(rels)


def compute_artifact_manifest(dataset_dir: Path) -> tuple[dict[str, str], str]:
    """Compute canonical SHA-256 integrity manifest over generated routing artifacts."""
    root = dataset_dir.resolve()
    rels = _list_actual_artifact_rel_paths(root)
    for req_file in ('places.json', 'valhalla.json'):
        if req_file not in rels:
            raise FileNotFoundError(f'Missing required routing artifact {req_file} in {root}')
    if not any(r.startswith('tiles/') for r in rels):
        raise RuntimeError(f'Dataset tiles directory contains no artifact files: {root / "tiles"}')

    artifact_files: dict[str, str] = {}
    for rel in rels:
        fpath = (root / rel).resolve()
        if not fpath.is_relative_to(root):
            raise ValueError(f'Artifact path escapes dataset directory: {rel}')
        artifact_files[rel] = compute_file_sha256(fpath)

    canonical = json.dumps(artifact_files, sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode('utf-8')
    return artifact_files, sha256(canonical).hexdigest()


def verify_dataset_artifacts(dataset_dir: Path, manifest: dict[str, Any]) -> str:
    """Verify actual routing artifact bytes against manifest artifactFiles and canonical artifactSha256."""
    if not isinstance(manifest, dict):
        raise ValueError('Malformed manifest.json: expected JSON object')
    expected_digest = manifest.get('artifactSha256')
    if not isinstance(expected_digest, str) or not SHA256_HEX_RE.fullmatch(expected_digest.strip().lower()):
        raise ValueError('Missing or malformed SHA-256 artifactSha256 in manifest.json')
    expected_digest = expected_digest.strip().lower()

    artifact_files = manifest.get('artifactFiles')
    if not isinstance(artifact_files, dict) or not artifact_files:
        raise ValueError('Missing or malformed artifactFiles map in manifest.json')

    normalized_expected: dict[str, str] = {}
    for rel, digest in artifact_files.items():
        if not isinstance(rel, str) or not _is_safe_rel_posix(rel):
            raise ValueError(f'Invalid artifact path in manifest.json: {rel!r}')
        if not isinstance(digest, str) or not SHA256_HEX_RE.fullmatch(digest.strip().lower()):
            raise ValueError(f'Invalid SHA-256 digest for artifact {rel}')
        normalized_expected[rel] = digest.strip().lower()

    for req_file in ('places.json', 'valhalla.json'):
        if req_file not in normalized_expected:
            raise ValueError(f'Manifest artifactFiles missing required file: {req_file}')
    if not any(r.startswith('tiles/') for r in normalized_expected):
        raise ValueError('Manifest artifactFiles must include tiles/* artifacts')

    canonical = json.dumps(normalized_expected, sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode('utf-8')
    recomputed_manifest_digest = sha256(canonical).hexdigest()
    if recomputed_manifest_digest != expected_digest:
        raise ValueError('Manifest artifactSha256 does not match canonical hash of artifactFiles')

    root = dataset_dir.resolve()
    actual_rels = set(_list_actual_artifact_rel_paths(root))
    expected_rels = set(normalized_expected.keys())
    missing = sorted(expected_rels - actual_rels)
    if missing:
        raise FileNotFoundError(f'Missing routing artifact file(s): {", ".join(missing)}')
    unexpected = sorted(actual_rels - expected_rels)
    if unexpected:
        raise ValueError(f'Unexpected unlisted routing artifact file(s): {", ".join(unexpected)}')

    for rel, want_sha in sorted(normalized_expected.items()):
        fpath = (root / rel).resolve()
        if not fpath.is_relative_to(root):
            raise ValueError(f'Artifact path escapes dataset directory: {rel}')
        got_sha = compute_file_sha256(fpath)
        if got_sha != want_sha:
            raise ValueError(f'Artifact integrity mismatch for {rel}: expected={want_sha} actual={got_sha}')

    return expected_digest


def verify_dataset_dir(dataset_dir: Path) -> dict[str, Any]:
    manifest_path = dataset_dir / 'manifest.json'
    if not manifest_path.is_file():
        raise FileNotFoundError(f'Missing manifest.json in {dataset_dir}')
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    config_path = dataset_dir / 'valhalla.json'
    if not config_path.is_file():
        raise FileNotFoundError(f'Missing valhalla.json in {dataset_dir}')
    tiles_dir = dataset_dir / 'tiles'
    if not tiles_dir.is_dir():
        raise FileNotFoundError(f'Missing tiles directory in {dataset_dir}')
    if not (dataset_dir / 'places.json').is_file() or (dataset_dir / 'places.json').is_symlink():
        raise FileNotFoundError(f'Missing places.json in {dataset_dir}')
    verify_dataset_artifacts(dataset_dir, manifest)
    tile_count, _ = dir_stats(tiles_dir)
    if tile_count == 0:
        raise RuntimeError(f'Dataset tiles directory is empty: {tiles_dir}')
    return manifest


def activate_dataset(data_root: Path, dataset_id: str) -> dict[str, Any]:
    dataset_dir = resolve_contained_dataset_dir(data_root, dataset_id)
    manifest = verify_dataset_dir(dataset_dir)
    manifest_id = str(manifest.get('datasetId') or '').strip()
    if manifest_id != dataset_id:
        raise ValueError(f'Manifest datasetId {manifest_id!r} does not match requested {dataset_id!r}')
    manifest_version = str(manifest.get('datasetVersion') or '').strip()
    if not manifest_version:
        raise ValueError(f'Missing non-empty datasetVersion in manifest.json for {dataset_id}')
    manifest_artifact_sha256 = str(manifest.get('artifactSha256') or '').strip().lower()
    if not SHA256_HEX_RE.fullmatch(manifest_artifact_sha256):
        raise ValueError(f'Missing or malformed SHA-256 artifactSha256 in manifest.json for {dataset_id}')
    manifest_sha256 = str(manifest.get('osmSha256') or '').strip().lower()
    if manifest_sha256 and not SHA256_HEX_RE.fullmatch(manifest_sha256):
        raise ValueError(f'Malformed SHA-256 osmSha256 in manifest.json for {dataset_id}')
    active_path = data_root / 'active.json'
    previous_path = data_root / 'previous.json'

    if active_path.is_file():
        current = json.loads(active_path.read_text(encoding='utf-8'))
        if current.get('datasetId') != dataset_id:
            atomic_write_json(previous_path, current)

    pointer = {
        'datasetId': dataset_id,
        'datasetVersion': manifest_version,
        'artifactSha256': manifest_artifact_sha256,
        'region': manifest['region'],
        'engineVersion': manifest['engineVersion'],
        'activatedAt': datetime.now(timezone.utc).isoformat(),
        'datasetRelPath': f'datasets/{dataset_id}',
        'osmMd5': manifest.get('osmMd5'),
        'osmSha256': manifest_sha256 or None,
    }
    atomic_write_json(active_path, pointer)
    return pointer


def rollback_dataset(data_root: Path) -> dict[str, Any]:
    active_path = data_root / 'active.json'
    previous_path = data_root / 'previous.json'
    if not previous_path.is_file():
        raise RuntimeError('No previous.json pointer available for rollback.')
    target = json.loads(previous_path.read_text(encoding='utf-8'))
    target_id = target.get('datasetId')
    target_dir = resolve_contained_dataset_dir(data_root, target_id, target.get('datasetRelPath'))
    manifest = verify_dataset_dir(target_dir)
    if str(manifest.get('datasetId') or '').strip() != target_id:
        raise ValueError(f'Rollback manifest datasetId mismatch for {target_id!r}')

    target_version = str(target.get('datasetVersion') or '').strip()
    manifest_version = str(manifest.get('datasetVersion') or '').strip()
    if not target_version or target_version != manifest_version:
        raise ValueError(f'Rollback target datasetVersion mismatch for {target_id}')
    target_artifact_sha = str(target.get('artifactSha256') or '').strip().lower()
    manifest_artifact_sha = str(manifest.get('artifactSha256') or '').strip().lower()
    if not target_artifact_sha or target_artifact_sha != manifest_artifact_sha:
        raise ValueError(f'Rollback target artifactSha256 mismatch for {target_id}')

    current = json.loads(active_path.read_text(encoding='utf-8')) if active_path.is_file() else None
    pointer = {
        **target,
        'datasetVersion': manifest_version,
        'artifactSha256': manifest_artifact_sha,
        'activatedAt': datetime.now(timezone.utc).isoformat(),
        'rolledBackFrom': current.get('datasetId') if current else None,
    }
    atomic_write_json(active_path, pointer)
    if current and current.get('datasetId') != target_id:
        atomic_write_json(previous_path, current)
    return pointer


def cmd_build(args: argparse.Namespace) -> None:
    started = time.monotonic()
    data_root = Path(args.data_root).resolve()
    source_pbf = Path(args.source_pbf).resolve(strict=True)
    region_meta = REGIONS.get(args.region)
    if args.bbox:
        bbox = [float(x) for x in args.bbox.split(',')]
        if len(bbox) != 4 or bbox[0] >= bbox[2] or bbox[1] >= bbox[3]:
            raise ValueError('Invalid --bbox; expected min_lon,min_lat,max_lon,max_lat')
        region_label = f'Custom BBox ({args.bbox})'
    elif region_meta:
        bbox = list(region_meta['bbox'])
        region_label = region_meta['label']
    else:
        raise ValueError(f'Unknown region: {args.region}')

    print(f'[1/5] Hashing source PBF: {source_pbf}')
    osm_md5, osm_sha256 = compute_hashes(source_pbf)
    osm_size = source_pbf.stat().st_size
    md5_verified = False
    expected_md5 = None
    if args.md5_file:
        expected_md5 = parse_expected_md5(Path(args.md5_file).resolve(strict=True))
        if osm_md5 != expected_md5:
            raise RuntimeError(f'MD5 mismatch! expected={expected_md5} actual={osm_md5}')
        md5_verified = True
        print(f'      MD5 verified: {osm_md5}')
    else:
        print(f'      MD5={osm_md5} SHA256={osm_sha256} (no --md5-file supplied)')

    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    dataset_id = args.dataset_id or f'{args.region}-{stamp}-{osm_md5[:8]}'
    dataset_version = (args.dataset_version or '').strip() or f'{stamp}-{osm_sha256[:12]}'
    dataset_dir = data_root / 'datasets' / dataset_id
    if dataset_dir.exists():
        raise FileExistsError(f'Dataset directory already exists (immutable): {dataset_dir}')
    dataset_dir.mkdir(parents=True, exist_ok=False)

    build_pbf = source_pbf
    clip_duration = 0.0
    if args.region not in ('turkey', 'turkey_bulgaria') or args.bbox:
        clipped_pbf = dataset_dir / f'{args.region}.osm.pbf'
        bbox_str = ','.join(str(x) for x in bbox)
        print(f'[2/5] Clipping region {args.region} bbox={bbox_str} with osmium extract...')
        t_clip = time.monotonic()
        subprocess.run(
            [
                'osmium',
                'extract',
                '--strategy',
                'simple',
                '--bbox',
                bbox_str,
                '--overwrite',
                '-o',
                str(clipped_pbf),
                str(source_pbf),
            ],
            check=True,
        )
        clip_duration = round(time.monotonic() - t_clip, 2)
        build_pbf = clipped_pbf
        print(f'      Clipped size={clipped_pbf.stat().st_size:,} bytes ({clip_duration}s)')
    else:
        print('[2/5] Using full Turkey PBF without clipping.')

    print(f'[3/5] Extracting OSM place index (places.json)...')
    t_places = time.monotonic()
    place_count = extract_places(build_pbf, dataset_dir / 'places.json', bbox)
    print(f'      Extracted {place_count} place nodes ({round(time.monotonic() - t_places, 2)}s)')

    tiles_dir = dataset_dir / 'tiles'
    tiles_dir.mkdir(parents=True, exist_ok=False)
    print(f'[4/5] Building Valhalla routing tiles (concurrency={args.concurrency})...')
    config = valhalla.get_config(tile_extract='', tile_dir=str(tiles_dir), verbose=False)
    config['mjolnir'].update(
        concurrency=int(args.concurrency),
        use_admin_db=False,
        use_timezone_db=False,
        use_elevation=False,
        max_cache_size=int(args.max_cache_mb) * 1024 * 1024,
        logging={'type': 'std_out', 'color': False},
    )
    config['logging'] = {'type': 'std_out', 'color': False}
    # Store relative tile_dir in saved config so container & host paths both resolve cleanly.
    config_path = dataset_dir / 'valhalla.json'
    config_path.write_text(json.dumps(config, indent=2), encoding='utf-8')

    valhalla_base = Path(valhalla.__file__).parent
    if os.name == 'nt':
        os.environ['PATH'] = str(valhalla_base.parent / 'pyvalhalla.libs') + os.pathsep + os.environ.get('PATH', '')
    builder_bin = valhalla_base / 'bin' / ('valhalla_build_tiles.exe' if os.name == 'nt' else 'valhalla_build_tiles')

    t_build = time.monotonic()
    subprocess.run(
        [str(builder_bin), '-c', str(config_path), str(build_pbf)],
        cwd=str(dataset_dir),
        check=True,
    )
    build_tiles_sec = round(time.monotonic() - t_build, 2)

    # Rewrite tile_dir to relative "tiles" so dataset directory is relocatable across host/container.
    config['mjolnir']['tile_dir'] = 'tiles'
    config['logging'] = {'type': ''}
    config_path.write_text(json.dumps(config, indent=2), encoding='utf-8')

    # Optionally delete clipped intermediate PBF to save disk when requested
    clipped_size_bytes = build_pbf.stat().st_size if build_pbf != source_pbf else osm_size
    if args.drop_clipped_pbf and build_pbf != source_pbf and build_pbf.exists():
        build_pbf.unlink()

    tile_count, tile_bytes = dir_stats(tiles_dir)
    if tile_count == 0:
        raise RuntimeError('Tile build produced 0 files.')

    artifact_files, artifact_sha256 = compute_artifact_manifest(dataset_dir)

    engine_version = getattr(valhalla, '__version__', None) or '3.9.3'
    manifest = {
        'datasetId': dataset_id,
        'datasetVersion': dataset_version,
        'artifactSha256': artifact_sha256,
        'artifactFiles': artifact_files,
        'region': args.region,
        'regionLabel': region_label,
        'coverageBbox': bbox,
        'engineVersion': str(engine_version),
        'engineLicense': 'MIT',
        'osmSourceUrl': (region_meta or {}).get('geofabrikSource'),
        'osmFileName': source_pbf.name,
        'osmSizeBytes': osm_size,
        'clippedSizeBytes': clipped_size_bytes,
        'osmMd5': osm_md5,
        'osmMd5Expected': expected_md5,
        'osmMd5Verified': md5_verified,
        'osmSha256': osm_sha256,
        'placeNodeCount': place_count,
        'tileCount': tile_count,
        'tileBytes': tile_bytes,
        'concurrency': int(args.concurrency),
        'clipDurationSec': clip_duration,
        'tileBuildDurationSec': build_tiles_sec,
        'totalDurationSec': round(time.monotonic() - started, 2),
        'builtAt': datetime.now(timezone.utc).isoformat(),
        'license': 'ODbL-1.0',
        'attribution': '© OpenStreetMap contributors',
        'knownLimitations': [
            'HGS/bridge toll tariffs are NOT built into Valhalla tiles; unknown tolls remain incomplete (never zero).',
            'Turkey OSM truck restriction tags (maxheight, maxweight, maxwidth, maxaxles, hazmat) are not field-certified.',
            'Real-time live traffic is not included; ETA uses static OSM road speeds/hierarchy.',
            'ADR tunnel categories, ferry schedules, and special permits require manual verification.',
            'ODbL 1.0 legal review and attribution display are required prior to production distribution.',
        ],
    }
    atomic_write_json(dataset_dir / 'manifest.json', manifest)
    print(f'[5/5] Dataset {dataset_id} built: tiles={tile_count} size={tile_bytes / (1024*1024):.1f} MiB total={manifest["totalDurationSec"]}s')

    if args.activate:
        pointer = activate_dataset(data_root, dataset_id)
        print(f'      Activated dataset: {pointer["datasetId"]}')


def main() -> None:
    parser = argparse.ArgumentParser(description='FreightOS versioned Valhalla dataset builder')
    sub = parser.add_subparsers(dest='cmd', required=True)

    b = sub.add_parser('build', help='Build a new immutable Valhalla dataset snapshot')
    b.add_argument('--data-root', required=True)
    b.add_argument('--source-pbf', required=True)
    b.add_argument('--md5-file', default=None)
    b.add_argument('--region', default='marmara', choices=sorted(REGIONS.keys()))
    b.add_argument('--bbox', default=None, help='min_lon,min_lat,max_lon,max_lat')
    b.add_argument('--dataset-id', default=None)
    b.add_argument('--dataset-version', default=None)
    b.add_argument('--concurrency', type=int, default=2)
    b.add_argument('--max-cache-mb', type=int, default=512)
    b.add_argument('--drop-clipped-pbf', action='store_true')
    b.add_argument('--activate', action='store_true')

    a = sub.add_parser('activate', help='Atomically activate an existing verified dataset')
    a.add_argument('--data-root', required=True)
    a.add_argument('--dataset-id', required=True)

    r = sub.add_parser('rollback', help='Rollback active.json to previous.json')
    r.add_argument('--data-root', required=True)

    args = parser.parse_args()
    if args.cmd == 'build':
        cmd_build(args)
    elif args.cmd == 'activate':
        pointer = activate_dataset(Path(args.data_root).resolve(), args.dataset_id)
        print(json.dumps(pointer, indent=2))
    elif args.cmd == 'rollback':
        pointer = rollback_dataset(Path(args.data_root).resolve())
        print(json.dumps(pointer, indent=2))


if __name__ == '__main__':
    main()
