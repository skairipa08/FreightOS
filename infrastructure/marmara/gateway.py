"""Loopback CUSTOM adapter for an operator-supplied Marmara dataset."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, HTTPServer
import csv
import json
from pathlib import Path
import sqlite3
import sys
import unicodedata

from flow import Flow
from tomtom_routes import compare
import duckdb
import valhalla
from valhalla.midgard.utils import decode_polyline

TR = timezone(timedelta(hours=3))
WARNING = 'MARMARA_OSM_UNVERIFIED'


def norm(name):
    return ''.join(c for c in unicodedata.normalize('NFKD', name.casefold().replace('ı', 'i'))
                   if not unicodedata.combining(c)).strip()


def coords(loc):
    lat, lon = loc.get('gateLat'), loc.get('gateLng')
    if lat is None and lon is None:
        lat, lon = loc.get('lat'), loc.get('lng')
    if lat is None or lon is None or not (39 < lat < 42.2 and 25.5 < lon < 31.5):
        raise ValueError('Outside coverage')
    return dict(lat=lat, lon=lon)


def tariff_class(axles, wheelbase):
    if axles == 2 and wheelbase and wheelbase > 0:
        return 1 if wheelbase < 3200 else 2
    if axles and axles >= 3:
        return 3 if axles == 3 else 4 if axles <= 5 else 5
    return None


def truck(profile, avoid):
    if profile.get('technicalMaxCombinationKg') and (profile.get('actualTotalCombinationKg') or 0) > profile['technicalMaxCombinationKg']:
        raise ValueError('Overweight')
    if profile.get('adrTunnelCode') not in (None, 'NONE'):
        raise ValueError('Tunnel permission not verified')
    def metric(name):
        x = profile.get(name)
        if not x or x <= 0:
            raise ValueError(name)
        return x / 1000
    if profile.get('adrClass') or profile.get('specialPermits'):
        raise ValueError('Unsupported restrictions')
    result = dict(height=metric('totalHeightMm'), width=metric('totalWidthMm'),
                  length=metric('totalLengthMm'), weight=metric('actualTotalCombinationKg'),
                  use_ferry=0, use_tolls=0 if avoid else 0.5)
    if profile.get('totalAxleCount'):
        result['axle_count'] = profile['totalAxleCount']
    if profile.get('axleLoadsKg'):
        result['axle_load'] = max(profile['axleLoadsKg']) / 1000
    return result


class Gateway:
    def __init__(self, root):
        config = json.loads((root/'graph12/valhalla.json').read_text())
        config['logging']['type'] = ''
        self.actor = valhalla.Actor(config)
        self.flow = Flow(root)
        self.places = {}
        for name, values in json.loads((root/'graph12/places.json').read_text()).items():
            self.places.setdefault(norm(name), []).extend(values)
        self.db = sqlite3.connect((root/'toll/tolls.sqlite').as_uri()+'?mode=ro', uri=True)
        self.bridges = {way: (road, start, end) for way, road, start, end in
                        self.db.execute('SELECT * FROM bridge_way')}
        self.review = {}
        with (root/'restrictions/review.csv').open(encoding='utf-8-sig', newline='') as stream:
            for row in csv.DictReader(stream):
                self.review.setdefault(int(row['osm_id']),set()).add(row['rule_id'])
        self.gates = {}
        for lon, lat, road, station in self.db.execute('SELECT lon,lat,road,station FROM candidate'):
            self.gates.setdefault((round(lon, 6), round(lat, 6)), set()).add((road, station))
        traffic = root/'traffic/traffic.duckdb'
        self.history = duckdb.connect(str(traffic), read_only=True) if traffic.exists() else None

    def restrictions(self, edges, profile):
        if not edges:
            raise ValueError('Unmatched road geometry')
        rules = set().union(*(self.review.get(e['way_id'],set()) for e in edges))
        # Conservative pilot exclusions, not a legal determination of an exemption.
        heavy = profile.get('vehicleCategory') != 'VAN' or (profile.get('actualTotalCombinationKg') or 0) > 3500
        if heavy and rules.intersection({'B15','FSM','AVR'}):
            raise ValueError('Pilot excludes restricted crossings')
        return ['MARMARA_REVIEW_' + rule for rule in sorted(rules)]

    def geocode(self, req):
        city = req.get('city') or ''
        is_pin = any(req.get(k) is not None for k in ('lat','lng','gateLat','gateLng'))
        point = None
        if req.get('country', 'TR') == 'TR':
            if is_pin:
                point = coords(req)
            elif not req.get('addressLine') and not req.get('postalCode'):
                matches = self.places.get(norm(city), [])
                if len(matches) == 1:
                    point = dict(lat=matches[0][0], lon=matches[0][1])
        status = 'APPROXIMATE' if point else 'UNAVAILABLE'
        loc = dict(id=req.get('id'), kind=req.get('kind','CITY_COUNTRY'), source='LOCAL_OSM',
                   precision='CITY_APPROXIMATE' if point and not is_pin else 'UNVERIFIED',
                   geocodingProvider='CUSTOM', verificationStatus='APPROXIMATE' if point else 'UNVERIFIED',
                   updatedAt=None, countryCode='TR' if point else None, city=city or None, postalCode=None,
                   timeZone='Europe/Istanbul', confidence=None, originalAddress=None, normalizedAddress=None,
                   lat=point and point['lat'], lng=point and point['lon'], gateLat=None, gateLng=None,
                   gateOperationalOffsetM=None, doorToDoorVerified=False, approximateWarning=not is_pin,
                   alternatives=[])
        return dict(status=status, location=loc, alternatives=[], warnings=[WARNING])

    def tariff(self, edges, geometry, departure, minutes, axles, fingerprint, wheelbase=None):
        cls = tariff_class(axles, wheelbase)
        if cls is None:
            return []
        crossings = {}
        stops = {}
        for edge in edges:
            way = edge['way_id']
            if way in self.bridges:
                crossings[self.bridges[way]] = 'BRIDGE'
        for x,y in geometry:
            gate = self.gates.get((round(x,6),round(y,6)))
            if gate and len(gate) == 1:
                road, label = next(iter(gate))
                labels = stops.setdefault(road, [])
                if not labels or labels[-1] != label:
                    labels.append(label)
        for road, labels in stops.items():
            if len(labels) == 2:
                crossings[(road,*labels)] = 'DISTANCE_TOLL'
        rows = []
        for (road,start,end), kind in crossings.items():
            row = self.db.execute("""SELECT kurus,bridge,mode FROM price JOIN source ON source_id=id
                WHERE road=? AND entry=? AND exit=? AND class=? AND valid_from<=? AND checked_until>=?""",
                (road,start,end,cls,departure.date().isoformat(),
                 (departure+timedelta(minutes=minutes)).date().isoformat())).fetchone()
            if row:
                # Never infer the direction of a bundled bridge from a gate name.
                if row[2] in ('EXTRA', 'INCLUDED') and not any(k[0] == row[1] for k in crossings):
                    continue
                rows.append((road,start,end,kind,*row))
        included = {r[5] for r in rows if r[6]=='INCLUDED'}
        events = []
        for road,start,end,kind,kurus,bridge,mode in rows:
            if mode=='STANDALONE' and road in included:
                continue
            key = '|'.join((fingerprint, road, start, end, str(cls)))
            events.append(dict(chargeEventId=key, chargeKey=key, country='TR', operator=road,
                chargeType=kind, segmentId=None, crossingAt=None, vehicleClass=str(cls),
                amount=f'{kurus//100}.{kurus%100:02d}', currency='TRY', normalizedAmount=None,
                normalizedCurrency='TRY', taxBasis='UNKNOWN', tariffVersion=departure.date().isoformat(),
                source='KGM_OSM_CANDIDATE', calculatedAt=datetime.now(timezone.utc).isoformat(),
                coverageStatus='PARTIAL', vignetteOwnership='NOT_APPLICABLE', vignetteValidityWindow=None,
                additionalCashOutflow=None, accountingAllocatedAmount=None, isParentSummary=False, manualOverride=None))
        return events

    def delays(self, edges, departure):
        if not self.history or not edges:
            return None
        # Use the historical slowdown relative to the same cell, never its speed as a truck speed.
        ids = [edge['way_id'] for edge in edges]
        rows = self.history.execute("""SELECT osm_id, median(p90_speed/median_speed)
            FROM road_cell JOIN profile USING(cell)
            WHERE iso_day=? AND local_hour=? AND osm_id IN (SELECT unnest(?))
            AND sample_hours>=10 AND median_speed>0 AND p90_speed>=median_speed
            GROUP BY osm_id""", [departure.isoweekday(), departure.hour, ids]).fetchall()
        if not rows:
            return None
        factors = dict(rows)
        return sum(e['length']*60/e['speed']*(factors[e['way_id']]-1)
                   for e in edges if e['way_id'] in factors and e.get('speed',0)>0)

    def progress(self, req):
        fix = req['fix']
        if fix['accuracy'] > 50:
            return {}
        options = truck(req['profile'], False)
        params = dict(costing='truck', costing_options={'truck':options})
        start = coords(fix)
        located = self.actor.locate(dict(**params, locations=[start], verbose=True))[0]
        ways = {e['edge_info']['way_id'] for e in located.get('edges') or [] if e['distance'] <= 50}
        if not ways:
            return {}
        line = req['geometry']
        trace = self.actor.trace_attributes(dict(**params, shape_match='edge_walk',
            shape=[dict(lon=x,lat=y) for x,y in line],
            filters={'action':'include','attributes':['edge.way_id']}))
        if not trace.get('edges'):
            return {}
        result = dict(onRoute=any(e['way_id'] in ways for e in trace['edges']))
        finish = dict(lon=line[-1][0], lat=line[-1][1])
        remaining = self.actor.route(dict(**params, locations=[start,finish]))['trip']
        summary = remaining['summary']
        if not summary.get('has_ferry'):
            shape = remaining['legs'][0]['shape']
            matched = self.actor.trace_attributes(dict(**params, shape_match='edge_walk', encoded_polyline=shape,
                filters={'action':'include','attributes':['edge.way_id','edge.id']}))['edges']
            try:
                self.restrictions(matched,req['profile'])
            except ValueError:
                return result
            result['remainingMinutes'] = round(summary['time']/60)
            if self.flow.key:
                extra = self.flow.sample(self.actor, params, decode_polyline(shape), matched)
                if extra is not None:
                    result['trafficDelay'] = round(extra)
                    result['remainingMinutes'] += round(extra)
        return result

    def tomtom(self, req):
        try:
            truck(req['profile'], req['avoidTolls'])
            return compare(self, req)
        except (TypeError, ValueError, KeyError, OverflowError):
            return dict(error='PROFILE')
        except sqlite3.Error:
            return dict(error='UNAVAILABLE')

    def route(self, req):
        profile = req['profile']
        if 'TR' in req.get('avoidCountries', []):
            raise ValueError('Excluded region')
        dt = datetime.fromisoformat(req['departureAtIso']).astimezone(TR)
        options = truck(profile, req.get('avoidTolls'))
        locations = [coords(req[k]) for k in ('origin','destination')]
        paths = {}
        for change in ({}, {'shortest':True}, {'use_tolls':0}):
            params = dict(costing='truck', costing_options={'truck':options | change})
            try:
                result = self.actor.route(dict(**params, locations=locations, alternates=0 if change else 2,
                    date_time={'type':1,'value':dt.strftime('%Y-%m-%dT%H:%M')}))
            except valhalla.ValhallaError:
                continue
            for item in [result,*result.get('alternates',[])]:
                leg = item['trip']['legs'][0]
                summary = leg['summary']
                if summary.get('has_ferry') or summary['length'] <= 0:
                    continue
                encoded = leg['shape']
                uid = sha256(encoded.encode()).hexdigest()[:20]
                if uid in paths:
                    continue
                geometry = decode_polyline(encoded)
                try:
                    edges = self.actor.trace_attributes(dict(**params, shape_match='edge_walk',
                        encoded_polyline=encoded, filters={'action':'include','attributes':[
                            'edge.way_id','edge.toll','edge.length','edge.speed']}))['edges']
                except valhalla.ValhallaError:
                    edges = []
                try:
                    reviews = self.restrictions(edges,profile)
                except ValueError:
                    continue
                km = summary['length']
                delay = self.delays(edges,dt) if req.get('includeTraffic', True) else None
                minutes = max(1, round(summary['time']/60+(delay or 0)))
                events = self.tariff(edges,geometry,dt,minutes,profile.get('totalAxleCount'),uid,profile.get('wheelbaseMm'))
                warnings = [WARNING,'TOLL_COVERAGE_PARTIAL',*reviews]
                if delay is not None:
                    warnings.append('IBB_HISTORICAL_CELL_ESTIMATE')
                if req.get('avoidTolls') and summary.get('has_toll'):
                    warnings.append('TOLL_AVOIDANCE_INCOMPLETE')
                segment = dict(segmentId=uid,sequence=0,countryCode='TR',roadName=None,roadClass='UNKNOWN',
                    isTollRoad=True if summary.get('has_toll') else None,distanceKm=km,drivingMinutes=minutes,
                    trafficDelayIncludedInEta=delay is not None,trafficDelayMinutesIncluded=round(delay or 0),
                    elevationGainM=None,averageGradePct=None,borderWaitMinutes=None)
                paths[uid] = dict(providerRouteId=uid,label=f'Marmara · {len(paths)+1}',distanceKm=km,
                    drivingMinutes=minutes,geometry=geometry,segments=[segment],warnings=warnings,
                    tollEvents=events,restrictionSignals=[],checkedDimensions=[],
                    countryStats=[dict(countryCode='TR',distanceKm=km,tollRoadKm=0,freeRoadKm=0,unknownTollKm=km)])
        if not paths:
            raise ValueError('No truck route')
        return dict(providerId='CUSTOM',providerVersion='marmara-valhalla-3.9.3',
                    dataSourceKind='LIVE_PROVIDER',alternatives=list(paths.values()))


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.headers.get('Host') not in ('127.0.0.1:8077','localhost:8077') or self.headers.get('Origin'):
            return self.send_error(403)
        if self.headers.get_content_type() != 'application/json':
            return self.send_error(415)
        if self.path not in ('/geocode','/truck-routes','/progress','/tomtom'):
            return self.send_error(404)
        try:
            length = int(self.headers.get('Content-Length','0'))
            if not 0 < length <= 1000000:
                raise ValueError()
            req = json.loads(self.rfile.read(length))
            fn = {'/tomtom':gateway.tomtom,'/progress':gateway.progress,'/geocode':gateway.geocode,'/truck-routes':gateway.route}[self.path]
            data = json.dumps(fn(req),allow_nan=False).encode()
        except (ValueError, KeyError, IndexError, TypeError, valhalla.ValhallaError):
            return self.send_error(422)
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == '__main__':
    gateway = Gateway(Path(sys.argv[1]).resolve())
    HTTPServer(('127.0.0.1',8077), Handler).serve_forever()
