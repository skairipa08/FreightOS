"""Explicit evaluation requests only. No customer IDs, device fixes or addresses."""
from datetime import datetime, timezone
from http.client import HTTPException
import json
import math
from urllib.parse import urlencode
from urllib.request import build_opener



def assess(route, avoid):
    summary = route['summary']
    if len(route['legs']) != 1:
        raise ValueError('Unexpected legs')
    line = [[p['longitude'], p['latitude']] for p in route['legs'][0]['points']]
    if not 2 <= len(line) <= 100000 or any(not (-180 <= x <= 180 and -90 <= y <= 90) for x, y in line):
        raise ValueError('Invalid geometry')
    sections = route.get('sections', [])
    modes = sorted((s['startPointIndex'], s['endPointIndex'], s.get('travelMode'))
                   for s in sections if s['sectionType'] == 'TRAVEL_MODE')
    blocked = []
    cursor = -1
    complete = bool(modes)
    for start, end, mode in modes:
        if not 0 <= start <= end < len(line):
            raise ValueError('Invalid section')
        if start > max(cursor, 0):
            complete = False
        cursor = max(cursor, end)
        if mode == 'other':
            blocked.append([start, end])
        elif mode != 'truck':
            complete = False
    ferry = any(s['sectionType'] == 'FERRY' for s in sections)
    tolls = sum(s['sectionType'] == 'TOLL_ROAD' for s in sections)
    if blocked or ferry:
        status = 'BLOCKED'
    elif complete and cursor == len(line)-1:
        status = 'TRUCK_MODE'
    else:
        status = 'UNKNOWN'
    if summary['lengthInMeters'] <= 0 or summary['travelTimeInSeconds'] <= 0:
        raise ValueError('Invalid summary')
    return dict(distanceMetres=summary['lengthInMeters'], seconds=summary['travelTimeInSeconds'],
                geometry=line, truckStatus=status, blocked=blocked, ferry=ferry, tollSections=tolls,
                tollAvoidanceIncomplete=bool(avoid and tolls))


def compare(gateway, req):
    flow = gateway.flow
    if not flow.key:
        return dict(error='DISABLED')
    profile = req['profile']
    weight = profile['actualTotalCombinationKg']
    axles = profile['totalAxleCount']
    axle = req.get('maxAxleKg')
    if not weight or not axles or not 2 <= axles <= 20:
        return dict(error='PROFILE')
    if axle is not None and not math.ceil(weight / axles) <= axle <= weight:
        return dict(error='PROFILE')
    locations = []
    for name in ('origin', 'destination'):
        pin = req.get(name + 'Pin') or {}
        loc = gateway.geocode(dict(city=req[name], country='TR', lat=pin.get('lat'), lng=pin.get('lng')))['location']
        if loc['lat'] is None or loc['lng'] is None:
            return dict(error='LOCATION')
        locations.append(f"{loc['lat']},{loc['lng']}")
    if locations[0] == locations[1]:
        return dict(error='LOCATION')
    departure = datetime.fromisoformat(req['departureAt'])
    now = datetime.now(timezone.utc)
    if departure < now:
        return dict(error='PAST')
    avoid = req['avoidTolls']
    params = dict(travelMode='truck', vehicleCommercial='true', vehicleWeight=weight,
                  vehicleNumberOfAxles=axles, vehicleHeight=profile['totalHeightMm']/1000,
                  vehicleWidth=profile['totalWidthMm']/1000, vehicleLength=profile['totalLengthMm']/1000,
                  traffic='true', departAt=departure.isoformat(timespec='seconds'),
                  routeType='shortest' if req['shortest'] else 'fastest',
                  maxAlternatives=0 if req['shortest'] else 2, routeRepresentation='polyline',
                  avoid=['ferries', 'tollRoads'] if avoid else ['ferries'],
                  sectionType=['tollRoad', 'ferry', 'travelMode'], key=flow.key)
    if axle is not None:
        params['vehicleAxleWeight'] = axle
    if not flow.reserve(now.strftime('%Y-%m')):
        return dict(error='QUOTA')
    from flow import NoRedirect
    url = 'https://api.tomtom.com/routing/1/calculateRoute/' + ':'.join(locations) + '/json?'
    try:
        with build_opener(NoRedirect()).open(url + urlencode(params, doseq=True), timeout=6) as response:
            routes = json.loads(response.read(8000000))['routes']
        if not 1 <= len(routes) <= 3:
            return dict(error='UNAVAILABLE')
        return dict(routes=[assess(r, avoid) for r in routes], axleChecked=axle is not None)
    except (ValueError, OSError, KeyError, IndexError, TypeError, HTTPException, OverflowError):
        return dict(error='UNAVAILABLE')
