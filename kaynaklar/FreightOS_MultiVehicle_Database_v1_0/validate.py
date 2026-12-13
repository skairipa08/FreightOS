"""Check exported tables against importer input. No network or database needed."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parent


def read(name):
    return json.loads((root / (name + '.json')).read_text(encoding='utf8'))


def check(ok, context):
    if not ok:
        raise ValueError(context)


source = read('sources')
keys = {s['key'] for s in source}
check(len(keys) == len(source), 'duplicate source')
for s in source:
    check(all(s.get(k) for k in ('publisher', 'version', 'license', 'permission',
                                'retrievedOn', 'scope')), s['key'])
db = read('database')
rows = db['records']
check(len({r['key'] for r in rows}) == len(rows), 'duplicate record')
for r in rows:
    check(r['source'] in keys and r.get('sourceRef') and r['evidence'] in ('A', 'B', 'C', 'U'), r['key'])
tables = dict(CANDIDATE='vehicle_families', VARIANT='vehicle_variants', RANGE='class_ranges',
              CURVE='consumption_profiles', OBSERVATION='energy_observations')
check(set(tables) == {r['kind'] for r in rows}, 'kind')
for kind, name in tables.items():
    check(read(name) == [r for r in rows if r['kind'] == kind], name)
variants = read('vehicle_variants')
check(read('body_configurations') == [
    dict(variantKey=r['key'], category=r['category'], spec=r.get('technical'))
    for r in variants], 'body')
points = []
for r in read('consumption_profiles'):
    c = r['configuration']
    check(c['basis'] == 'PAYLOAD_KG' and c['unit'] == 'L_100KM', r['key'])
    prev = -1
    for pt in c['points']:
        kg = int(pt['kg'])
        limit = r['maxGrossKg'] - r['approximateCurbKg']
        check(prev < kg <= limit and float(pt['consumption']) > 0, r['key'])
        prev = kg
        points.append(dict(profile=r['key'], payloadKg=pt['kg'],
                           litresPer100Km=pt['consumption'], fraction=kg / limit))
check(points == read('consumption_points'), 'points')
report = dict(version=db['version'], sources=len(keys), records=len(rows),
              evidence=Counter(r['evidence'] for r in rows),
              families=Counter(r.get('manufacturer') or 'UNKNOWN' for r in read('vehicle_families')),
              variantsByMake=Counter(r['manufacturer'] for r in variants),
              variantsByMarket=Counter(r.get('market') or 'UNKNOWN' for r in variants),
              variantsByClass=Counter(r.get('category') or 'UNKNOWN' for r in variants),
              variantsByYear=Counter(str(r.get('modelYear', 'UNKNOWN')) for r in variants),
              variantsByEnergy=Counter(r.get('engine', {}).get('energy') or ('HYBRID' if 'MHEV' in r.get('powertrainLabel','') else 'UNKNOWN') for r in variants),
              missingTechnicalFields={k: sum(r.get('technical', {}).get(k) is None for r in variants)
                                      for k in ['curbKg', 'maxGrossKg', 'payloadKg', 'wheelbaseMm',
                                                'axleCount', 'volumeM3', 'batteryUsableKwh']},
              sha256={p.name: sha256(json.dumps(read(p.stem), ensure_ascii=False, sort_keys=True,
                                                separators=(',', ':')).encode()).hexdigest()
                      for p in root.glob('*.json') if p.stem != 'coverage'})
if sys.argv[1:] == ['--write']:
    (root / 'coverage.json').write_text(json.dumps(report, ensure_ascii=False, sort_keys=True, indent=2)
                                        + '\n', encoding='utf8')
check(read('coverage') == report, 'coverage or checksum mismatch')
print(len(rows), 'records,', len(points), 'points,', len(keys), 'sources OK')
