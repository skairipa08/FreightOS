"""Offline eligibility checks, with no API credentials or trip data."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from tomtom_routes import assess, compare


def section(mode='truck', start=0, end=5):
    return dict(sectionType='TRAVEL_MODE', startPointIndex=start, endPointIndex=end, travelMode=mode)


def route(*sections):
    return dict(summary=dict(lengthInMeters=1234, travelTimeInSeconds=119),
                sections=list(sections), legs=[dict(points=[dict(longitude=29+i/100, latitude=41)
                                                         for i in range(6)])])


class TruckCheck(unittest.TestCase):
    def test_sections(self):
        self.assertEqual(assess(route(section()), False)['truckStatus'], 'TRUCK_MODE')
        for sections in ([], [section(start=1)], [section(end=4)],
                         [section(end=1), section(start=4)], [section('unexpected')]):
            self.assertEqual(assess(route(*sections), False)['truckStatus'], 'UNKNOWN')
        for start, end in ((0, 1), (2, 4), (4, 5)):
            result = assess(route(section('other', start, end)), False)
            self.assertEqual(result['truckStatus'], 'BLOCKED')
            self.assertEqual(result['blocked'], [[start, end]])
        with self.assertRaises(ValueError):
            assess(route(section(end=6)), True)

    def test_avoidance(self):
        result = assess(route(section(), dict(sectionType='TOLL_ROAD'), dict(sectionType='FERRY')), True)
        self.assertTrue(result['tollAvoidanceIncomplete'])
        self.assertEqual(result['truckStatus'], 'BLOCKED')
        self.assertNotIn('price', result)

    def test_no_calls_without_valid_input_and_budget(self):
        flow = SimpleNamespace(key=None, reserve=Mock(return_value=False))
        gateway = SimpleNamespace(flow=flow)
        self.assertEqual(compare(gateway, {})['error'], 'DISABLED')
        flow.key = 'test'
        req = dict(profile=dict(actualTotalCombinationKg=38000, totalAxleCount=5, totalWidthMm=2500,
                                totalHeightMm=4000, totalLengthMm=16500), maxAxleKg=2000,
                   origin='A', destination='B', shortest=False, avoidTolls=True,
                   departureAt='2099-01-01T00:00:00Z')
        self.assertEqual(compare(gateway, req)['error'], 'PROFILE')
        req['maxAxleKg'] = 10500
        gateway.geocode = lambda p: dict(location=dict(lat=41, lng=29 if p['city']=='A' else 30))
        flow.reserve.assert_not_called()
        self.assertEqual(compare(gateway, req)['error'], 'QUOTA')
        flow.reserve.assert_called_once()


if __name__ == '__main__':
    unittest.main()
