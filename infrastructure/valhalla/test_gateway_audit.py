"""LD-FIX-01 regression tests for infrastructure/valhalla/gateway.py toll correctness."""

from __future__ import annotations

import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timezone

import types

sys.path.insert(0, os.path.dirname(__file__))
if "valhalla" not in sys.modules:
    stub = types.ModuleType("valhalla")
    stub.Actor = object  # type: ignore[attr-defined]
    midgard = types.ModuleType("valhalla.midgard")
    utils = types.ModuleType("valhalla.midgard.utils")
    utils.decode_polyline = lambda s, is3d=False: []  # type: ignore[attr-defined]
    sys.modules["valhalla"] = stub
    sys.modules["valhalla.midgard"] = midgard
    sys.modules["valhalla.midgard.utils"] = utils
import gateway  # noqa: E402


def _make_state(db_path: str) -> gateway.GatewayState:
    state = object.__new__(gateway.GatewayState)
    state.db_path = gateway.Path(db_path)
    state.toll_schema = "ld03"
    state.bridges = {
        4476153: ("TR_B_OSMANGAZI", "O-5", "DİLOVASI", "ALTINOVA", "OTOYOL_AS"),
    }
    state.gates_list = [
        (29.52, 40.76, "TR_O5_GEBZE_IZMIR", "O-5", "BURSA KUZEY", "OTOYOL_AS"),
        (29.55, 40.68, "TR_O5_GEBZE_IZMIR", "O-5", "ORHANGAZİ", "OTOYOL_AS"),
        (29.30, 40.50, "TR_O4_ANADOLU", "O-4", "GEBZE", "KGM"),
        (29.70, 40.60, "TR_O4_ANADOLU", "O-4", "KÖRFEZ", "KGM"),
    ]
    return state


def _init_ld03_db(db_path: str) -> None:
    conn = sqlite3.connect(db_path)
    conn.execute("CREATE TABLE source (id INTEGER PRIMARY KEY, tax_basis TEXT)")
    conn.execute("INSERT INTO source (id, tax_basis) VALUES (1, 'INCLUSIVE')")
    conn.execute(
        """
        CREATE TABLE price (
            source_id INTEGER,
            corridor_code TEXT,
            entry TEXT,
            exit TEXT,
            direction TEXT,
            class INTEGER,
            kurus INTEGER,
            valid_from TEXT,
            valid_to TEXT,
            mode TEXT,
            bridge TEXT,
            tariff_version TEXT,
            is_uturn INTEGER
        )
        """
    )
    rows = [
        # Directional O-5 row (ONLY NORTH_TO_SOUTH, NOT bidirectional!)
        (1, "TR_O5_GEBZE_IZMIR", "BURSA KUZEY", "ORHANGAZİ", "NORTH_TO_SOUTH", 4, 97500, "2026-07-01", None, "EXTRA", "TR_B_OSMANGAZI", "BOT_2026_07", 0),
        # Bidirectional O-4 row (old tariff ending 2026-06-30 and new starting 2026-07-01)
        (1, "TR_O4_ANADOLU", "GEBZE", "KÖRFEZ", "BIDIRECTIONAL", 4, 50000, "2026-01-01", "2026-06-30", "STANDALONE", None, "KGM_2026_01", 0),
        (1, "TR_O4_ANADOLU", "GEBZE", "KÖRFEZ", "BIDIRECTIONAL", 4, 75000, "2026-07-01", None, "STANDALONE", None, "KGM_2026_07", 0),
        # Bridge standalone
        (1, "TR_B_OSMANGAZI", "DİLOVASI", "ALTINOVA", "BIDIRECTIONAL", 4, 295000, "2026-07-01", None, "STANDALONE", "TR_B_OSMANGAZI", "BOT_2026_07", 0),
    ]
    conn.executemany(
        "INSERT INTO price VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        rows,
    )
    conn.commit()
    conn.close()


class GatewayAuditTests(unittest.TestCase):
    def test_truck_hgs_geometry(self):
        for axles in [None, 0, 1, 2.5, 3.5, 21, True, "3"]:
            self.assertIsNone(gateway.tariff_class(axles, 3200))
        for wheelbase in [None, -1, 3199.5, True]:
            self.assertIsNone(gateway.tariff_class(2, wheelbase))
        for axles, wb, expected in [(2, 3199, 1), (2, 3200, 2), (3, None, 3),
                                     (4, None, 4), (5, None, 4), (6, None, 5)]:
            self.assertEqual(gateway.tariff_class(axles, wb), expected)

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp.name, "tolls.sqlite")
        _init_ld03_db(self.db_path)
        self.state = _make_state(self.db_path)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_aud01_repeated_bridge_crossings_preserved(self) -> None:
        edges = [
            {"way_id": 100, "length": 1.0, "speed": 60.0, "road_class": "motorway"},
            {"way_id": 4476153, "length": 2.7, "speed": 80.0, "road_class": "motorway"},
            {"way_id": 200, "length": 5.0, "speed": 80.0, "road_class": "motorway"},
            {"way_id": 4476153, "length": 2.7, "speed": 80.0, "road_class": "motorway"},
            {"way_id": 300, "length": 1.0, "speed": 60.0, "road_class": "motorway"},
        ]
        geom = [(29.0, 40.0), (29.01, 40.01), (29.02, 40.02), (29.01, 40.01), (29.0, 40.0)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 7, 10, 8, 0, tzinfo=timezone.utc), 30.0, 4, None, "fp1"
        )
        self.assertEqual(unresolved, [])
        self.assertEqual(len(events), 2)
        self.assertNotEqual(events[0]["chargeEventId"], events[1]["chargeEventId"])
        self.assertEqual(events[0]["amount"], "2950.00")
        self.assertEqual(events[1]["amount"], "2950.00")

    def test_aud02_separate_motorway_reentry_sessions(self) -> None:
        # Enter O-4 (GEBZE -> KÖRFEZ), leave onto secondary street for >= 5 edges (>12 gap), re-enter O-4 (GEBZE -> KÖRFEZ)
        edges = [
            {"way_id": 1, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"]},
            {"way_id": 2, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"]},
        ] + [
            {"way_id": 100 + i, "length": 0.5, "speed": 40.0, "road_class": "secondary", "names": ["D-100"]}
            for i in range(14)
        ] + [
            {"way_id": 3, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"]},
            {"way_id": 4, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"]},
        ]
        # Geometry maps linearly to edges
        geom = [(29.30, 40.50), (29.70, 40.60)] + [(29.50, 40.80)] * 14 + [(29.30, 40.50), (29.70, 40.60)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 7, 10, 9, 0, tzinfo=timezone.utc), 45.0, 4, None, "fp2"
        )
        self.assertEqual(unresolved, [])
        self.assertEqual(len(events), 2)
        self.assertEqual(events[0]["amount"], "750.00")
        self.assertEqual(events[1]["amount"], "750.00")
        self.assertNotEqual(events[0]["chargeEventId"], events[1]["chargeEventId"])

    def test_aud03_unresolved_single_gate_tracked_alongside_priced_bridge(self) -> None:
        edges = [
            {"way_id": 4476153, "length": 2.7, "speed": 80.0, "road_class": "motorway"},
            {"way_id": 10, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"]},
        ]
        geom = [(29.52, 40.76), (29.30, 40.50)]
        # Make edge[0] not hit O-5 gate by using far bridge geom, edge[1] hits GEBZE alone
        events, unresolved = self.state._tariff_events(
            edges, [(28.0, 41.0), (29.30, 40.50)],
            datetime(2026, 7, 10, 9, 0, tzinfo=timezone.utc), 20.0, 4, None, "fp3"
        )
        self.assertEqual(len(events), 1)  # bridge priced
        self.assertTrue(any("SINGLE_GATE" in u for u in unresolved))

    def test_aud04_topology_rejects_parallel_urban_street(self) -> None:
        edges = [
            {"way_id": 99, "length": 0.5, "speed": 30.0, "road_class": "residential", "names": ["Yan Yol"]},
            {"way_id": 100, "length": 0.5, "speed": 40.0, "road_class": "secondary", "names": ["Cadde"]},
        ]
        geom = [(29.30, 40.50), (29.70, 40.60)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 7, 10, 9, 0, tzinfo=timezone.utc), 10.0, 4, None, "fp4"
        )
        self.assertEqual(events, [])
        self.assertEqual(unresolved, [])

    def test_aud09_reverse_lookup_rejects_directional_row(self) -> None:
        # Reverse of NORTH_TO_SOUTH (ORHANGAZİ -> BURSA KUZEY) MUST NOT match!
        edges = [
            {"way_id": 1, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-5"]},
            {"way_id": 2, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-5"]},
        ]
        geom = [(29.55, 40.68), (29.52, 40.76)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 7, 10, 9, 0, tzinfo=timezone.utc), 15.0, 4, None, "fp5"
        )
        self.assertEqual(events, [])
        self.assertTrue(any("UNPRICED_PAIR" in u for u in unresolved))

    def test_aud10_midnight_turkey_local_date_switch(self) -> None:
        # 2026-06-30T21:05:00Z == 2026-07-01T00:05:00+03:00 (Turkey local tariff date!)
        edges = [
            {"way_id": 1, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"]},
            {"way_id": 2, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"]},
        ]
        geom = [(29.30, 40.50), (29.70, 40.60)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 6, 30, 21, 5, tzinfo=timezone.utc), 15.0, 4, None, "fp6"
        )
        self.assertEqual(unresolved, [])
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["tariffVersion"], "KGM_2026_07")
        self.assertEqual(events[0]["amount"], "750.00")

    def test_aud01r_single_included_session_consumes_only_one_bridge_crossing(self) -> None:
        # Insert an INCLUDED motorway row for O-5 covering Osmangazi bridge
        conn = sqlite3.connect(self.db_path)
        conn.execute(
            "INSERT INTO price VALUES (1, 'TR_O5_GEBZE_IZMIR', 'ORHANGAZİ', 'BURSA KUZEY', 'SOUTH_TO_NORTH', 4, 392500, '2026-07-01', NULL, 'INCLUDED', 'TR_B_OSMANGAZI', 'BOT_2026_07', 0)"
        )
        conn.commit()
        conn.close()
        # 1 INCLUDED session (shape 0..2) containing bridge crossing #1 (shape 1) + a SECOND separate bridge crossing #2 (shape 4, outside session!)
        edges = [
            {"way_id": 1, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-5"], "begin_shape_index": 0, "end_shape_index": 0},
            {"way_id": 4476153, "length": 2.7, "speed": 80.0, "road_class": "motorway", "names": ["O-5"], "begin_shape_index": 1, "end_shape_index": 1},
            {"way_id": 2, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-5"], "begin_shape_index": 2, "end_shape_index": 2},
            {"way_id": 30, "length": 2.0, "speed": 40.0, "road_class": "secondary", "names": ["D-100"], "begin_shape_index": 3, "end_shape_index": 3},
            {"way_id": 4476153, "length": 2.7, "speed": 80.0, "road_class": "motorway", "names": ["O-5"], "begin_shape_index": 4, "end_shape_index": 4},
        ]
        geom = [(29.55, 40.68), (29.53, 40.72), (29.52, 40.76), (29.50, 40.78), (29.53, 40.72)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 7, 10, 9, 0, tzinfo=timezone.utc), 30.0, 4, None, "fp-aud01r"
        )
        self.assertEqual(unresolved, [])
        # MUST bill: 1 INCLUDED motorway (3925.00) + 1 SECOND standalone bridge (2950.00) = 2 events!
        self.assertEqual(len(events), 2)
        amounts = sorted(e["amount"] for e in events)
        self.assertEqual(amounts, ["2950.00", "3925.00"])

    def test_aud02r_immediate_motorway_exit_splits_without_edge_count_heuristic(self) -> None:
        # Only 1 secondary edge between two O-4 motorway sessions — MUST split into 2 sessions!
        edges = [
            {"way_id": 1, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"], "begin_shape_index": 0, "end_shape_index": 0},
            {"way_id": 2, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"], "begin_shape_index": 1, "end_shape_index": 1},
            {"way_id": 99, "length": 0.5, "speed": 40.0, "road_class": "secondary", "names": ["D-100"], "begin_shape_index": 2, "end_shape_index": 2},
            {"way_id": 3, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"], "begin_shape_index": 3, "end_shape_index": 3},
            {"way_id": 4, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"], "begin_shape_index": 4, "end_shape_index": 4},
        ]
        geom = [(29.30, 40.50), (29.70, 40.60), (29.50, 40.70), (29.30, 40.50), (29.70, 40.60)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 7, 10, 9, 0, tzinfo=timezone.utc), 30.0, 4, None, "fp-aud02r"
        )
        self.assertEqual(unresolved, [])
        self.assertEqual(len(events), 2)

    def test_aud04r_ambiguous_gates_without_ref_marked_incomplete(self) -> None:
        # Place two distinct corridor gates 10m apart on an unnamed motorway edge
        self.state.gates_list.append((29.3001, 40.5000, "TR_O7_KMO_ANADOLU", "O-7", "KMO GEBZE", "KMO"))
        edges = [
            {"way_id": 1, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": [], "begin_shape_index": 0, "end_shape_index": 0},
        ]
        geom = [(29.30005, 40.5000)]
        events, unresolved = self.state._tariff_events(
            edges, geom, datetime(2026, 7, 10, 9, 0, tzinfo=timezone.utc), 10.0, 4, None, "fp-aud04r"
        )
        self.assertEqual(events, [])
        self.assertTrue(any("TOLL_AMBIGUOUS:" in u for u in unresolved))


if __name__ == "__main__":
    unittest.main()
