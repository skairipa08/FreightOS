"""Validation & benchmark suite for the FreightOS self-hosted Valhalla gateway.

Tests:
  - /health, /ready, /provenance, CSRF Origin block, Host allowlist, optional Bearer auth
  - /geocode across real Turkish/Marmara logistics hubs
  - Strict rejection of out-of-coverage, overweight, and ADR-restricted requests (no straight-line fallback)
  - Real-road geometry (distance > Haversine, valid [lng, lat] order), segments, alternatives,
    vehicle classes (VAN, RIGID_TRUCK, ARTICULATED_TRUCK), and loaded vs empty legs
  - Latency percentiles (p50/p95/p99) and concurrency sweep (1, 5, 10, 20 workers)
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import json
import math
import os
import time
from typing import Any
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler


class RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

PROFILES: dict[str, dict[str, Any]] = {
    'VAN_3_5T': {
        'vehicleCategory': 'VAN',
        'totalHeightMm': 2700,
        'totalWidthMm': 2100,
        'totalLengthMm': 6200,
        'totalAxleCount': 2,
        'wheelbaseMm': 3665,
        'axleLoadsKg': [1500, 2000],
        'actualTotalCombinationKg': 3500,
        'technicalMaxCombinationKg': 3500,
    },
    'RIGID_18T': {
        'vehicleCategory': 'RIGID',
        'totalHeightMm': 3600,
        'totalWidthMm': 2550,
        'totalLengthMm': 10000,
        'totalAxleCount': 3,
        'axleLoadsKg': [6500, 8500, 3000],
        'actualTotalCombinationKg': 18000,
        'technicalMaxCombinationKg': 26000,
    },
    'ARTIC_40T_LOADED': {
        'vehicleCategory': 'TRACTOR',
        'totalHeightMm': 4000,
        'totalWidthMm': 2550,
        'totalLengthMm': 16500,
        'totalAxleCount': 5,
        'axleLoadsKg': [7500, 10500, 7500, 7250, 7250],
        'actualTotalCombinationKg': 40000,
        'technicalMaxCombinationKg': 40000,
    },
    'ARTIC_15T_EMPTY': {
        'vehicleCategory': 'TRACTOR',
        'totalHeightMm': 4000,
        'totalWidthMm': 2550,
        'totalLengthMm': 16500,
        'totalAxleCount': 5,
        'axleLoadsKg': [5000, 4000, 2000, 2000, 2000],
        'actualTotalCombinationKg': 15000,
        'technicalMaxCombinationKg': 40000,
    },
    'OVERHEIGHT_4_8M': {
        'vehicleCategory': 'TRACTOR',
        'totalHeightMm': 4800,
        'totalWidthMm': 2550,
        'totalLengthMm': 16500,
        'totalAxleCount': 5,
        'axleLoadsKg': [7500, 10500, 7500, 7250, 7250],
        'actualTotalCombinationKg': 38000,
        'technicalMaxCombinationKg': 40000,
    },
}

MARMARA_CORRIDORS: list[tuple[str, str]] = [
    ('İstanbul', 'Kocaeli'),
    ('İstanbul', 'Bursa'),
    ('İstanbul', 'Tekirdağ'),
    ('Kocaeli', 'Bursa'),
    ('Tekirdağ', 'Çanakkale'),
    ('Sakarya', 'Balıkesir'),
]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    k = (len(s) - 1) * (p / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return round(s[int(k)], 2)
    return round(s[f] + (s[c] - s[f]) * (k - f), 2)


def http_json(
    base_url: str,
    method: str,
    path: str,
    body: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 20.0,
) -> tuple[int, dict[str, Any], float]:
    target = urlsplit(base_url)
    if (not target.hostname or target.username is not None or target.password is not None
            or target.query or target.fragment or not path.startswith('/')
            or not (target.scheme == 'https' or (target.scheme == 'http' and
                    target.hostname in {'localhost', '127.0.0.1', '::1', 'valhalla-gateway'}))):
        raise ValueError('Expected a trusted HTTPS or local gateway')
    url = f'{base_url.rstrip("/")}{path}'
    hdrs = {'Accept': 'application/json', **(headers or {})}
    data = None
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        hdrs['Content-Type'] = 'application/json'
    req = Request(url, data=data, headers=hdrs, method=method)
    t0 = time.perf_counter()
    try:
        with build_opener(ProxyHandler({}), RejectRedirect()).open(req, timeout=timeout) as resp:
            raw = resp.read().decode('utf-8')
            ms = (time.perf_counter() - t0) * 1000.0
            return resp.status, (json.loads(raw) if raw else {}), ms
    except HTTPError as err:
        raw = err.read().decode('utf-8', errors='replace')
        ms = (time.perf_counter() - t0) * 1000.0
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {'raw': raw}
        return err.code, parsed, ms


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--base-url', default='http://127.0.0.1:8077')
    parser.add_argument('--api-key', default=os.environ.get('CUSTOM_ROUTING_API_KEY'))
    parser.add_argument('--out', default=None)
    parser.add_argument('--bench-iterations', type=int, default=20)
    args = parser.parse_args()

    auth_hdr = {'Authorization': f'Bearer {args.api_key}'} if args.api_key else {}
    report: dict[str, Any] = {
        'testedAt': datetime.now(timezone.utc).isoformat(),
        'baseUrl': args.base_url,
        'checks': {},
        'corridors': [],
        'benchmarks': {},
    }

    # 1. Health / ready / provenance
    code, health, health_ms = http_json(args.base_url, 'GET', '/health')
    assert code == 200 and health.get('localTilesReady') is True, f'health failed: {code} {health}'
    report['health'] = health
    report['checks']['health'] = {'status': code, 'ms': round(health_ms, 2), 'pass': True}

    code, ready, _ = http_json(args.base_url, 'GET', '/ready')
    assert code == 200, f'ready failed: {code}'
    report['checks']['ready'] = {'status': code, 'pass': True}

    code, prov, _ = http_json(args.base_url, 'GET', '/provenance', headers=auth_hdr)
    assert code == 200 and prov.get('manifest', {}).get('license') == 'ODbL-1.0', f'provenance failed: {code} {prov}'
    report['provenance'] = {
        'datasetId': prov['manifest']['datasetId'],
        'region': prov['manifest']['region'],
        'osmMd5': prov['manifest']['osmMd5'],
        'osmMd5Verified': prov['manifest']['osmMd5Verified'],
        'osmSha256': prov['manifest']['osmSha256'],
        'tileCount': prov['manifest']['tileCount'],
        'tileBytes': prov['manifest']['tileBytes'],
        'buildDurationSec': prov['manifest']['totalDurationSec'],
        'rollbackAvailable': prov['rollbackAvailable'],
    }

    # 2. Security negative checks
    code, _, _ = http_json(args.base_url, 'GET', '/health', headers={'Origin': 'https://evil.example'})
    assert code == 403, f'expected 403 CSRF Origin block, got {code}'
    report['checks']['csrfOriginBlocked'] = {'status': code, 'pass': True}
    if args.api_key:
        code, _, _ = http_json(args.base_url, 'GET', '/provenance')
        assert code == 401, f'expected 401 without bearer token, got {code}'
        report['checks']['bearerAuthEnforced'] = {'status': code, 'pass': True}

    # 3. Geocode hubs
    places: dict[str, dict[str, Any]] = {}
    for city in ('İstanbul', 'Kocaeli', 'Bursa', 'Tekirdağ', 'Sakarya', 'Balıkesir', 'Çanakkale', 'Yalova', 'Edirne'):
        code, geo, _ = http_json(args.base_url, 'POST', '/geocode', {'city': city, 'country': 'TR'}, headers=auth_hdr)
        if code == 200 and 'location' in geo:
            places[city] = geo['location']
    assert 'İstanbul' in places and 'Kocaeli' in places and 'Bursa' in places, f'missing key cities: {list(places)}'
    report['checks']['geocodedCities'] = sorted(places.keys())

    # 4. Strict failure checks (NO straight-line fallback!)
    neg_base = {
        'departureAtIso': '2026-12-21T09:00:00+03:00',
        'objectives': ['FASTEST'],
        'avoidTolls': False,
        'avoidFerry': True,
        'avoidCountries': [],
        'currency': 'TRY',
    }
    code, err_out, _ = http_json(args.base_url, 'POST', '/truck-routes', {
        **neg_base,
        'origin': places['İstanbul'],
        'destination': {'lat': 52.52, 'lng': 13.405, 'countryCode': 'DE'},
        'profile': PROFILES['ARTIC_40T_LOADED'],
    }, headers=auth_hdr)
    assert code == 422, f'expected 422 outside coverage, got {code} {err_out}'
    report['checks']['outsideCoverageRejected'] = {'status': code, 'error': err_out.get('error'), 'pass': True}

    overweight = {**PROFILES['ARTIC_40T_LOADED'], 'actualTotalCombinationKg': 48000}
    code, err_ow, _ = http_json(args.base_url, 'POST', '/truck-routes', {
        **neg_base,
        'origin': places['İstanbul'],
        'destination': places['Kocaeli'],
        'profile': overweight,
    }, headers=auth_hdr)
    assert code == 422, f'expected 422 overweight, got {code} {err_ow}'
    report['checks']['overweightRejected'] = {'status': code, 'error': err_ow.get('error'), 'pass': True}

    adr_profile = {**PROFILES['ARTIC_40T_LOADED'], 'adrClass': '3'}
    code, err_adr, _ = http_json(args.base_url, 'POST', '/truck-routes', {
        **neg_base,
        'origin': places['İstanbul'],
        'destination': places['Kocaeli'],
        'profile': adr_profile,
    }, headers=auth_hdr)
    assert code == 422, f'expected 422 ADR unsupported, got {code} {err_adr}'
    report['checks']['adrRejected'] = {'status': code, 'error': err_adr.get('error'), 'pass': True}

    # 5. Corridor & vehicle class validation
    bbox = health['coverageBbox']
    for origin_city, dest_city in MARMARA_CORRIDORS:
        if origin_city not in places or dest_city not in places:
            continue
        orig, dest = places[origin_city], places[dest_city]
        crow_km = haversine_km(orig['lat'], orig['lng'], dest['lat'], dest['lng'])
        for prof_name in ('VAN_3_5T', 'RIGID_18T', 'ARTIC_40T_LOADED', 'ARTIC_15T_EMPTY'):
            req_body = {
                **neg_base,
                'origin': orig,
                'destination': dest,
                'profile': PROFILES[prof_name],
                'objectives': ['FASTEST', 'CHEAPEST'] if prof_name == 'ARTIC_40T_LOADED' else ['FASTEST'],
            }
            code, resp, ms = http_json(args.base_url, 'POST', '/truck-routes', req_body, headers=auth_hdr)
            assert code == 200, f'route failed {origin_city}->{dest_city} {prof_name}: {code} {resp}'
            alts = resp['alternatives']
            assert len(alts) >= 1
            best = alts[0]
            geom = best['geometry']
            assert len(geom) >= 20, f'geometry too sparse: {len(geom)}'
            assert best['distanceKm'] > crow_km, f'not real road: {best["distanceKm"]} <= haversine {crow_km}'
            # Verify [lng, lat] order inside bbox
            for pt in (geom[0], geom[len(geom) // 2], geom[-1]):
                assert bbox[0] - 0.1 <= pt[0] <= bbox[2] + 0.1, f'lng out of bbox: {pt}'
                assert bbox[1] - 0.1 <= pt[1] <= bbox[3] + 0.1, f'lat out of bbox: {pt}'
            cs = best['countryStats'][0]
            has_incomplete_warn = any('TOLL_COVERAGE' in w for w in best['warnings'])
            assert has_incomplete_warn, f'missing toll coverage warning: {best["warnings"]}'
            report['corridors'].append({
                'corridor': f'{origin_city} -> {dest_city}',
                'vehicleClass': prof_name,
                'crowKm': round(crow_km, 2),
                'roadKm': best['distanceKm'],
                'detourRatio': round(best['distanceKm'] / crow_km, 3),
                'drivingMinutes': best['drivingMinutes'],
                'alternatives': len(alts),
                'geometryPoints': len(geom),
                'segments': len(best['segments']),
                'tollRoadKm': cs['tollRoadKm'],
                'freeRoadKm': cs['freeRoadKm'],
                'unknownTollKm': cs['unknownTollKm'],
                'latencyMs': round(ms, 2),
                'providerVersion': resp['providerVersion'],
                'warnings': best['warnings'],
            })

    # Verify overheight test (informational — records whether OSM tags cause detour or rejection)
    code, oh_resp, oh_ms = http_json(args.base_url, 'POST', '/truck-routes', {
        **neg_base,
        'origin': places['İstanbul'],
        'destination': places['Kocaeli'],
        'profile': PROFILES['OVERHEIGHT_4_8M'],
    }, headers=auth_hdr)
    report['checks']['overheight4_8m'] = {
        'status': code,
        'distanceKm': oh_resp['alternatives'][0]['distanceKm'] if code == 200 and oh_resp.get('alternatives') else None,
        'ms': round(oh_ms, 2),
        'note': 'Demonstrates OSM maxheight sensitivity if tagged; Turkey OSM tags remain uncertified.',
    }

    # Verify Istanbul -> Kocaeli avoidTolls difference
    code, toll_resp, _ = http_json(args.base_url, 'POST', '/truck-routes', {
        **neg_base,
        'origin': places['İstanbul'],
        'destination': places['Kocaeli'],
        'profile': PROFILES['ARTIC_40T_LOADED'],
        'avoidTolls': True,
    }, headers=auth_hdr)
    report['checks']['avoidTollsTest'] = {
        'status': code,
        'distanceKm': toll_resp['alternatives'][0]['distanceKm'] if code == 200 else None,
        'tollRoadKm': toll_resp['alternatives'][0]['countryStats'][0]['tollRoadKm'] if code == 200 else None,
        'warnings': toll_resp['alternatives'][0]['warnings'] if code == 200 else [],
    }

    # 6. Sequential latency benchmark (Istanbul -> Bursa, ARTIC_40T_LOADED)
    bench_body = {
        **neg_base,
        'origin': places['İstanbul'],
        'destination': places['Bursa'],
        'profile': PROFILES['ARTIC_40T_LOADED'],
        'objectives': ['FASTEST'],
    }
    seq_ms: list[float] = []
    for _ in range(args.bench_iterations):
        code, _, ms = http_json(args.base_url, 'POST', '/truck-routes', bench_body, headers=auth_hdr)
        assert code == 200
        seq_ms.append(ms)
    report['benchmarks']['sequential'] = {
        'corridor': 'İstanbul -> Bursa (ARTIC_40T_LOADED)',
        'iterations': len(seq_ms),
        'minMs': round(min(seq_ms), 2),
        'p50Ms': percentile(seq_ms, 50),
        'p95Ms': percentile(seq_ms, 95),
        'p99Ms': percentile(seq_ms, 99),
        'maxMs': round(max(seq_ms), 2),
    }

    # 7. Concurrency sweep
    conc_results: list[dict[str, Any]] = []
    for level in (1, 5, 10, 20):
        total_reqs = level * 2
        latencies: list[float] = []
        errors = 0
        t_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=level) as pool:
            futs = [
                pool.submit(http_json, args.base_url, 'POST', '/truck-routes', bench_body, auth_hdr)
                for _ in range(total_reqs)
            ]
            for fut in as_completed(futs):
                code, _, ms = fut.result()
                if code == 200:
                    latencies.append(ms)
                else:
                    errors += 1
        wall_sec = time.perf_counter() - t_start
        conc_results.append({
            'concurrency': level,
            'requests': total_reqs,
            'succeeded': len(latencies),
            'errors': errors,
            'rps': round(len(latencies) / wall_sec, 2) if wall_sec > 0 else 0,
            'p50Ms': percentile(latencies, 50),
            'p95Ms': percentile(latencies, 95),
            'maxMs': round(max(latencies), 2) if latencies else 0,
            'wallSec': round(wall_sec, 3),
        })
    report['benchmarks']['concurrency'] = conc_results

    print(json.dumps(report, indent=2, ensure_ascii=False))
    if args.out:
        with open(args.out, 'w', encoding='utf-8') as f:
            json.dump(report, f, indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main()
