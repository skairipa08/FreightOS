"""Optional TomTom flow sample. Only a confirmed, dedicated free key is allowed."""
from datetime import datetime, timezone
import json
import os
import sqlite3
import time
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, build_opener

import valhalla


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Flow:
    def __init__(self, root):
        self.key = os.environ.get('TOMTOM_FREE_KEY') if os.environ.get('TOMTOM_FREE_ONLY') == '1' else None
        self.cache = {}
        self.quota = None
        if self.key:
            self.quota = sqlite3.connect(root/'flow-budget.sqlite')
            self.quota.execute('CREATE TABLE IF NOT EXISTS budget(month TEXT PRIMARY KEY, calls INTEGER)')

    def reserve(self, month):
        if self.quota is None:
            return False
        with self.quota as db:
            db.execute('INSERT OR IGNORE INTO budget VALUES (?,0)', (month,))
            return db.execute('UPDATE budget SET calls=calls+1 WHERE month=? AND calls<1000', (month,)).rowcount == 1

    def sample(self, actor, params, line, route_edges):
        if not self.key or len(line) < 3 or not route_edges:
            return None
        # A point on the remaining road geometry, never a device fix.
        x,y = line[min(len(line)//2, 30)]
        key = f'{y:.4f},{x:.4f}'
        now = time.monotonic()
        self.cache = {k:v for k,v in self.cache.items() if v[0] > now}
        try:
            if key not in self.cache:
                if not self.reserve(datetime.now(timezone.utc).strftime('%Y-%m')):
                    return None
                query = urlencode({'point':key,'key':self.key})
                url = 'https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/15/json?'+query
                with build_opener(NoRedirect()).open(url,timeout=1.5) as r:
                    data = json.loads(r.read(250000))['flowSegmentData']
                self.cache[key] = (now+60,data)
            data = self.cache[key][1]
            if data['confidence'] < 0.8 or data['roadClosure']:
                return None
            shape = [dict(lat=c['latitude'],lon=c['longitude']) for c in data['coordinates']['coordinate']]
            trace = actor.trace_attributes(dict(**params, shape=shape, shape_match='map_snap',
                filters={'action':'include','attributes':['edge.id']}))
            ids = [e['id'] for e in trace['edges']]
            route = [e['id'] for e in route_edges]
            if len(ids) < 2 or not any(route[i:i+len(ids)] == ids for i in range(len(route)-len(ids)+1)):
                return None
            return max(0, data['currentTravelTime']-data['freeFlowTravelTime'])/60
        except (OSError, ValueError, KeyError, IndexError, TypeError, sqlite3.Error, valhalla.ValhallaError):
            return None
