"""Index unambiguous city centres only, never infer street addresses."""
import json
import sys
from pathlib import Path
import osmium

index = {}
for n in osmium.FileProcessor(sys.argv[1], osmium.osm.NODE).with_filter(osmium.filter.TagFilter(('place', 'city'), ('place', 'town'))):
    if not n.location.valid() or not 25.5 < n.lon < 31.5 or not 39 < n.lat < 42.2:
        continue
    name = n.tags.get('name')
    if name:
        index.setdefault(name, []).append([n.lat, n.lon])
Path(sys.argv[2]).write_text(json.dumps(index), encoding='utf8')
