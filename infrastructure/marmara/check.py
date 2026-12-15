"""Local acceptance check. No operator data or network calls."""
import sys
from pathlib import Path
from datetime import datetime
from gateway import Gateway, tariff_class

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

assert [tariff_class(n, None) for n in range(2, 7)] == [None, 3, 4, 4, 5]
assert [tariff_class(2, n) for n in (3199, 3200)] == [1, 2]
for code in ('FSM', 'B15', 'AVR'):
    way = next(k for k,v in g.review.items() if code in v)
    try:
        g.restrictions([dict(way_id=way)], req['profile'])
    except ValueError:
        continue
    raise AssertionError(code)
for way, amount in [(223995599, '690.00'), (546540483, '2950.00')]:
    def prices(day):
        return g.tariff([dict(way_id=way)], [], datetime.fromisoformat(day), 60, 5, 'test')
    assert [e['amount'] for e in prices('2026-12-15')] == [amount]
    assert not prices('2099-01-01')
