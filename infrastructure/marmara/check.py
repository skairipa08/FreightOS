"""Local acceptance check. No operator data or network calls."""
import sys
from pathlib import Path
from gateway import Gateway

g = Gateway(Path(sys.argv[1]).resolve())
for city in ('Bursa','Kocaeli','Tekirdağ'):
    def place(s):
        return g.geocode(dict(city=s,country='TR'))['location']
    req = dict(origin=place('İstanbul'), destination=place(city),
        departureAtIso='2026-12-15T09:00:00+03:00', profile=dict(totalHeightMm=4000,
        totalWidthMm=2500,totalLengthMm=16500,totalAxleCount=5,axleLoadsKg=[7500,10500,7000,6500,6500],
        actualTotalCombinationKg=38000))
    route = g.route(req)
    for alt in route['alternatives']:
        assert len(alt['geometry'])>2 and alt['distanceKm']>0
        assert 'MARMARA_OSM_UNVERIFIED' in alt['warnings']
        point = alt['geometry'][len(alt['geometry'])//2]
        progress = g.progress(dict(profile=req['profile'],geometry=alt['geometry'],
                                   fix=dict(lng=point[0],lat=point[1],accuracy=10)))
        assert progress.get('onRoute') and progress['remainingMinutes'] > 0, progress
        print(city,alt['distanceKm'],alt['drivingMinutes'],alt['warnings'],
              [(e['operator'],e['amount']) for e in alt['tollEvents']])
assert g.geocode(dict(city='Berlin',country='DE'))['status']=='UNAVAILABLE'
