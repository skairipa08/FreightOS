import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gateway  # noqa: E402


def base_profile(**overrides):
    profile = {
        'actualTotalCombinationKg': 40000,
        'technicalMaxCombinationKg': 40000,
        'totalHeightMm': 3950,
        'totalWidthMm': 2550,
        'totalLengthMm': 16500,
        'totalAxleCount': 5,
        'axleLoadsKg': [7500, 11500, 7000, 7000, 7000],
        'adrTunnelCode': None,
        'adrClass': None,
        'specialPermits': [],
    }
    profile.update(overrides)
    return profile


class Re03TruckRoutingTest(unittest.TestCase):
    def test_build_truck_options_units_and_avoidance(self):
        opts = gateway.build_truck_options(base_profile(), avoid_tolls=True, avoid_ferry=True)
        self.assertEqual(opts['height'], 3.95)
        self.assertEqual(opts['width'], 2.55)
        self.assertEqual(opts['length'], 16.5)
        self.assertEqual(opts['weight'], 40.0)
        self.assertEqual(opts['axle_count'], 5)
        self.assertEqual(opts['axle_load'], 11.5)
        self.assertEqual(opts['use_tolls'], 0.0)
        self.assertEqual(opts['use_ferry'], 0.0)

    def test_overweight_adr_and_invalid_dimensions_fail_closed(self):
        with self.assertRaisesRegex(ValueError, 'OVERWEIGHT_TECHNICAL_LIMIT'):
            gateway.build_truck_options(base_profile(actualTotalCombinationKg=42000), False, False)
        with self.assertRaisesRegex(ValueError, 'ADR_TUNNEL_UNVERIFIED'):
            gateway.build_truck_options(base_profile(adrTunnelCode='E'), False, False)
        with self.assertRaisesRegex(ValueError, 'UNSUPPORTED_RESTRICTION'):
            gateway.build_truck_options(base_profile(adrClass='3'), False, False)
        with self.assertRaisesRegex(ValueError, 'INVALID_TOTALHEIGHTMM'):
            gateway.build_truck_options(base_profile(totalHeightMm=0), False, False)
        for bad_axles in (1, 21, 2.5, True):
            with self.assertRaisesRegex(ValueError, 'INVALID_TRUCK_AXLE_COUNT'):
                gateway.build_truck_options(base_profile(totalAxleCount=bad_axles), False, False)

    def test_tariff_class_boundaries_and_missing_geometry(self):
        self.assertEqual(gateway.tariff_class(2, 3199), 1)
        self.assertEqual(gateway.tariff_class(2, 3200), 2)
        self.assertIsNone(gateway.tariff_class(2, None))
        self.assertIsNone(gateway.tariff_class(1, 2500))
        self.assertEqual(gateway.tariff_class(3, None), 3)
        self.assertEqual(gateway.tariff_class(5, None), 4)
        self.assertEqual(gateway.tariff_class(6, None), 5)


if __name__ == '__main__':
    unittest.main()
