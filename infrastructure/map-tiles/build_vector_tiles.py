"""Reproducible OSM -> PMTiles vector tile pipeline for FreightOS.

Reuses an already-verified Geofabrik `.osm.pbf` extract (no duplicate downloads),
verifies MD5/SHA-256 checksums, optionally clips a region bbox using `osmium-tool`
with `--strategy=complete_ways`, builds an OpenMapTiles-schema `.pmtiles` archive
using Planetiler (Apache-2.0), records full provenance in `manifest.json`, and
atomically updates `active.json` (+ `previous.json` for instant rollback).

Supported regions:
  - duzce-sakarya : [30.15, 40.55, 31.50, 41.15] (demo corridor, z0-z15)
  - marmara       : [25.50, 39.00, 31.50, 42.20] (Marmara expansion, z0-z14)
  - turkey        : [25.50, 35.80, 44.90, 42.20] (Full Turkey expansion, z0-z14)

Keep large generated archives outside Git (e.g. `D:/FreightOS-map-data`).
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import md5, sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
from typing import Any

REGIONS: dict[str, dict[str, Any]] = {
    'duzce-sakarya': {
        'label': 'Düzce – Sakarya Corridor (TR)',
        'bbox': [30.15, 40.55, 31.50, 41.15],
        'defaultMaxZoom': 15,
        'minFreeDiskGb': 2.0,
        'recommendedHeapGb': 2.0,
        'geofabrikSource': 'https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf',
    },
    'marmara': {
        'label': 'Marmara Corridor (TR)',
        'bbox': [25.50, 39.00, 31.50, 42.20],
        'defaultMaxZoom': 14,
        'minFreeDiskGb': 8.0,
        'recommendedHeapGb': 3.0,
        'geofabrikSource': 'https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf',
    },
    'turkey': {
        'label': 'Turkey Full (TR)',
        'bbox': [25.50, 35.80, 44.90, 42.20],
        'defaultMaxZoom': 14,
        'minFreeDiskGb': 20.0,
        'recommendedHeapGb': 6.0,
        'geofabrikSource': 'https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf',
    },
    'turkey-bulgaria': {
        'label': 'Turkey + Bulgaria Cross-Border Corridor (TR + BG)',
        'bbox': [22.30, 35.80, 44.90, 44.30],
        'defaultMaxZoom': 14,
        'minFreeDiskGb': 20.0,
        'recommendedHeapGb': 6.0,
        'geofabrikSource': 'https://download.geofabrik.de/europe/turkey.html + https://download.geofabrik.de/europe/bulgaria.html',
    },
}

# Pinned exact image digest (Planetiler 0.12.0 verified 2026-12-25) for reproducible builds.
PLANETILER_VERSION = '0.12.0'
PLANETILER_DIGEST = 'sha256:299c15ae274958c668d5b8fce4c162582becf7c944e7639865dc44006c996e2c'
PLANETILER_IMAGE = f'ghcr.io/onthegomap/planetiler@{PLANETILER_DIGEST}'
OSMIUM_IMAGE = 'freightos/valhalla-gateway:3.9.3'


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


def docker_path(path: Path) -> str:
    return path.resolve().as_posix()


def atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    os.replace(tmp, path)


def check_resources(region: str, data_root: Path, java_heap: str, force_low_resources: bool) -> None:
    cfg = REGIONS[region]
    data_root.mkdir(parents=True, exist_ok=True)
    free_gb = shutil.disk_usage(data_root).free / (1024 ** 3)
    min_gb = float(cfg['minFreeDiskGb'])
    print(f'[preflight] region={region} free_disk={free_gb:.1f} GiB (min={min_gb:.1f} GiB) heap={java_heap}', flush=True)
    if free_gb < min_gb and not force_low_resources:
        raise RuntimeError(
            f'Insufficient free disk on {data_root} ({free_gb:.1f} GiB < {min_gb:.1f} GiB required for {region}). '
            'Free space or pass --force-low-resources to override.'
        )


def run_cmd(cmd: list[str]) -> tuple[float, str]:
    start = time.monotonic()
    print(f'[run] {" ".join(cmd)}', flush=True)
    proc = subprocess.run(cmd, check=False, text=True, capture_output=True)
    elapsed = time.monotonic() - start
    combined = (proc.stdout or '') + (proc.stderr or '')
    if combined:
        print(combined, end='', flush=True)
    if proc.returncode != 0:
        raise RuntimeError(f'Command failed (exit {proc.returncode}): {" ".join(cmd)}')
    return round(elapsed, 2), combined


def build_dataset(args: argparse.Namespace) -> None:
    region_cfg = REGIONS[args.region]
    data_root = Path(args.data_root).resolve()
    source_pbf = Path(args.source_pbf).resolve()
    if not source_pbf.is_file():
        raise FileNotFoundError(f'Source PBF not found: {source_pbf}')

    print('[verify] Computing source PBF checksums...', flush=True)
    src_md5, src_sha256 = compute_hashes(source_pbf)
    expected_md5: str | None = None
    md5_verified = False
    if args.md5_file:
        md5_file = Path(args.md5_file).resolve()
        if not md5_file.is_file():
            raise FileNotFoundError(f'MD5 file not found: {md5_file}')
        expected_md5 = parse_expected_md5(md5_file)
        if src_md5 != expected_md5:
            raise ValueError(f'Source PBF MD5 mismatch: got {src_md5}, expected {expected_md5}')
        md5_verified = True
        print(f'[verify] MD5 verified: {src_md5}', flush=True)
    else:
        print(f'[verify] No .md5 file passed; recorded MD5={src_md5}', flush=True)

    dataset_id = args.dataset_id or f'{args.region}-omt-{src_md5[:8]}'
    datasets_dir = data_root / 'datasets'
    dataset_dir = datasets_dir / dataset_id
    extracts_dir = data_root / 'extracts'
    cache_dir = data_root / 'planetiler-cache'
    for d in (datasets_dir, dataset_dir, extracts_dir, cache_dir):
        d.mkdir(parents=True, exist_ok=True)

    bbox = region_cfg['bbox']
    max_zoom = args.max_zoom if args.max_zoom is not None else region_cfg['defaultMaxZoom']
    pmtiles_filename = f'{args.region}.pmtiles'
    pmtiles_out = dataset_dir / pmtiles_filename

    check_resources(args.region, data_root, args.java_heap, args.force_low_resources)

    clip_sec = 0.0
    input_pbf = source_pbf
    if args.region not in ('turkey', 'turkey-bulgaria'):
        clipped_pbf = extracts_dir / f'{args.region}.osm.pbf'
        if args.reuse_extract and clipped_pbf.is_file() and clipped_pbf.stat().st_size > 0:
            print(f'[extract] Reusing existing extract: {clipped_pbf}', flush=True)
            input_pbf = clipped_pbf
        else:
            bbox_str = ','.join(str(x) for x in bbox)
            clip_sec, _ = run_cmd([
                'docker', 'run', '--rm',
                '--entrypoint', 'osmium',
                '-v', f'{docker_path(source_pbf.parent)}:/src:ro',
                '-v', f'{docker_path(extracts_dir)}:/out',
                OSMIUM_IMAGE,
                'extract',
                '--strategy=complete_ways',
                f'--bbox={bbox_str}',
                '--overwrite',
                '-o', f'/out/{clipped_pbf.name}',
                f'/src/{source_pbf.name}',
            ])
            input_pbf = clipped_pbf

    bbox_arg = ','.join(str(x) for x in bbox)
    # Use `compact` + `ram` (never `array` + `mmap`, which triggers 112 GiB sparse-file expansion
    # on Windows/Docker Desktop bind mounts). For full Turkey on low-RAM Linux hosts, pass `--storage-mode mmap`.
    nodemap_type = 'compact'
    storage_mode = args.storage_mode
    planetiler_cmd = [
        'docker', 'run', '--rm',
        '-e', f'JAVA_TOOL_OPTIONS=-Xmx{args.java_heap}',
        '-v', f'{docker_path(input_pbf.parent)}:/input:ro',
        '-v', f'{docker_path(dataset_dir)}:/out',
        '-v', f'{docker_path(cache_dir)}:/cache',
        PLANETILER_IMAGE,
        '--osm-path', f'/input/{input_pbf.name}',
        '--output', f'/out/{pmtiles_filename}',
        '--tmpdir', '/cache/tmp',
        '--download-dir', '/cache/sources',
        '--bounds', bbox_arg,
        '--maxzoom', str(max_zoom),
        '--languages', 'tr,en,de,bg',
        '--nodemap-type', nodemap_type,
        '--storage', storage_mode,
        '--force',
    ]
    if args.download_sources:
        planetiler_cmd.append('--download')
    else:
        planetiler_cmd.extend(['--download', '--only-fetch-wikidata=false'])

    build_sec, build_output = run_cmd(planetiler_cmd)
    ver_match = re.search(r'Planetiler\s+([0-9]+\.[0-9]+\.[0-9]+)', build_output)
    resolved_version = ver_match.group(1) if ver_match else PLANETILER_VERSION

    if not pmtiles_out.is_file() or pmtiles_out.stat().st_size == 0:
        raise RuntimeError(f'Expected PMTiles archive was not created: {pmtiles_out}')

    pm_md5, pm_sha256 = compute_hashes(pmtiles_out)
    pm_size = pmtiles_out.stat().st_size

    manifest: dict[str, Any] = {
        'datasetId': dataset_id,
        'region': args.region,
        'regionLabel': region_cfg['label'],
        'schema': 'openmaptiles',
        'generator': PLANETILER_IMAGE,
        'generatorDigest': PLANETILER_DIGEST,
        'resolvedGeneratorVersion': resolved_version,
        'generatorLicense': 'Apache-2.0',
        'storageMode': storage_mode,
        'nodemapType': nodemap_type,
        'pmtilesFile': pmtiles_filename,
        'pmtilesRelPath': f'datasets/{dataset_id}/{pmtiles_filename}',
        'pmtilesSizeBytes': pm_size,
        'pmtilesMd5': pm_md5,
        'pmtilesSha256': pm_sha256,
        'coverageBbox': bbox,
        'minzoom': 0,
        'maxzoom': max_zoom,
        'languages': ['tr', 'en', 'de'],
        'osmSourceUrl': region_cfg['geofabrikSource'],
        'osmFileName': source_pbf.name,
        'osmSizeBytes': source_pbf.stat().st_size,
        'clippedFileName': input_pbf.name,
        'clippedSizeBytes': input_pbf.stat().st_size,
        'osmMd5': src_md5,
        'osmMd5Expected': expected_md5,
        'osmMd5Verified': md5_verified,
        'osmSha256': src_sha256,
        'clipDurationSec': clip_sec,
        'tileBuildDurationSec': build_sec,
        'builtAt': datetime.now(timezone.utc).isoformat(),
        'license': 'ODbL-1.0 / CC-BY-4.0 (OpenMapTiles schema)',
        'attribution': '© OpenMapTiles © OpenStreetMap contributors',
        'expectedLayers': [
            'water', 'waterway', 'landcover', 'landuse', 'park',
            'transportation', 'transportation_name', 'building',
            'place', 'poi', 'boundary', 'aeroway', 'mountain_peak',
        ],
        'knownLimitations': [
            'Building heights come from OSM height/building:levels tags where mapped; unmapped buildings use clearly marked default fallback heights for 3D extrusion.',
            'No photorealistic satellite imagery or Street View coverage is included.',
            'DEM terrain elevation is disabled by default until a properly licensed local DEM archive is attached.',
            'ODbL 1.0 legal review and attribution display are required prior to production distribution.',
        ],
    }

    manifest_path = dataset_dir / 'manifest.json'
    atomic_write_json(manifest_path, manifest)
    print(f'[done] Built {pmtiles_out} ({pm_size / (1024 * 1024):.2f} MiB, sha256={pm_sha256[:16]}...)', flush=True)

    if args.activate:
        activate_dataset(data_root, dataset_id)


def activate_dataset(data_root: Path, dataset_id: str) -> None:
    manifest_path = data_root / 'datasets' / dataset_id / 'manifest.json'
    if not manifest_path.is_file():
        raise FileNotFoundError(f'Manifest not found for dataset {dataset_id}: {manifest_path}')
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))

    active_path = data_root / 'active.json'
    previous_path = data_root / 'previous.json'
    if active_path.is_file():
        atomic_write_json(previous_path, json.loads(active_path.read_text(encoding='utf-8')))

    pointer = {
        'datasetId': dataset_id,
        'region': manifest['region'],
        'regionLabel': manifest['regionLabel'],
        'pmtilesFile': manifest['pmtilesFile'],
        'pmtilesRelPath': manifest['pmtilesRelPath'],
        'pmtilesSizeBytes': manifest['pmtilesSizeBytes'],
        'pmtilesSha256': manifest['pmtilesSha256'],
        'coverageBbox': manifest['coverageBbox'],
        'minzoom': manifest['minzoom'],
        'maxzoom': manifest['maxzoom'],
        'osmMd5': manifest['osmMd5'],
        'osmMd5Verified': manifest['osmMd5Verified'],
        'schema': manifest['schema'],
        'attribution': manifest['attribution'],
        'license': manifest['license'],
        'activatedAt': datetime.now(timezone.utc).isoformat(),
    }
    atomic_write_json(active_path, pointer)
    print(f'[activate] Active vector tiles dataset -> {dataset_id}', flush=True)


def rollback_dataset(data_root: Path) -> None:
    previous_path = data_root / 'previous.json'
    if not previous_path.is_file():
        raise FileNotFoundError(f'No previous.json found under {data_root}')
    prev = json.loads(previous_path.read_text(encoding='utf-8'))
    activate_dataset(data_root, prev['datasetId'])


def main() -> int:
    parser = argparse.ArgumentParser(description='FreightOS OSM -> PMTiles vector tile builder')
    sub = parser.add_subparsers(dest='command', required=True)

    p_build = sub.add_parser('build', help='Build a versioned PMTiles vector tile archive')
    p_build.add_argument('--data-root', default='D:/FreightOS-map-data')
    p_build.add_argument('--source-pbf', required=True)
    p_build.add_argument('--md5-file')
    p_build.add_argument('--region', choices=sorted(REGIONS.keys()), default='duzce-sakarya')
    p_build.add_argument('--dataset-id')
    p_build.add_argument('--max-zoom', type=int)
    p_build.add_argument('--java-heap', default='2g')
    p_build.add_argument('--storage-mode', choices=('ram', 'mmap'), default='ram')
    p_build.add_argument('--force-low-resources', action='store_true')
    p_build.add_argument('--reuse-extract', action='store_true')
    p_build.add_argument('--download-sources', action='store_true')
    p_build.add_argument('--activate', action='store_true')

    p_act = sub.add_parser('activate', help='Atomically activate an existing dataset ID')
    p_act.add_argument('--data-root', default='D:/FreightOS-map-data')
    p_act.add_argument('--dataset-id', required=True)

    p_rb = sub.add_parser('rollback', help='Roll back active.json to previous.json')
    p_rb.add_argument('--data-root', default='D:/FreightOS-map-data')

    args = parser.parse_args()
    if args.command == 'build':
        build_dataset(args)
    elif args.command == 'activate':
        activate_dataset(Path(args.data_root).resolve(), args.dataset_id)
    elif args.command == 'rollback':
        rollback_dataset(Path(args.data_root).resolve())
    return 0


if __name__ == '__main__':
    sys.exit(main())
