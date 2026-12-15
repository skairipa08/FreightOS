"""Extract a local main-road overlay from an operator-supplied OSM extract."""
import json
import sys
from pathlib import Path
import osmium

out = Path(__file__).resolve().parents[2] / 'apps/web/public/marmara-roads.geojson'


class Roads(osmium.SimpleHandler):
    count = 0

    def way(self, way):
        if way.tags.get('highway') not in ('motorway', 'trunk', 'primary', 'secondary'):
            return
        if any(not n.location.valid() for n in way.nodes):
            return
        if self.count:
            stream.write(',')
        points = [[round(n.lon, 5), round(n.lat, 5)] for n in way.nodes]
        json.dump(points, stream, separators=(',', ':'))
        self.count += 1


if __name__ == '__main__':
    roads = Roads()
    temp = out.with_suffix('.tmp')
    with temp.open('w') as stream:
        stream.write('{"type":"Feature","properties":{},"geometry":{"type":"MultiLineString","coordinates":[')
        roads.apply_file(sys.argv[1], locations=True, idx='sparse_file_array')
        stream.write(']}}')
    temp.replace(out)
    print(roads.count)
