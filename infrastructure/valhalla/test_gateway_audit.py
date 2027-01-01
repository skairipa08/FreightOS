"""LD-FIX-01 regression tests for infrastructure/valhalla/gateway.py toll correctness."""

from __future__ import annotations

import json
import os
import sqlite3
import sys
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path

import types

sys.path.insert(0, os.path.dirname(__file__))
if "valhalla" not in sys.modules:
    stub = types.ModuleType("valhalla")
    stub.Actor = object  # type: ignore[attr-defined]
    stub.ValhallaError = RuntimeError  # type: ignore[attr-defined]
    midgard = types.ModuleType("valhalla.midgard")
    utils = types.ModuleType("valhalla.midgard.utils")
    utils.decode_polyline = lambda s, is3d=False: []  # type: ignore[attr-defined]
    sys.modules["valhalla"] = stub
    sys.modules["valhalla.midgard"] = midgard
    sys.modules["valhalla.midgard.utils"] = utils
import build_dataset  # noqa: E402
import build_toll_sqlite  # noqa: E402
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

    def _make_dataset_root(
        self,
        root: Path,
        dataset_id: str,
        manifest_extra: dict,
        *,
        include_artifacts: bool = True,
        tile_bytes: bytes = b"tile",
    ) -> Path:
        ds_dir = root / "datasets" / dataset_id
        (ds_dir / "tiles").mkdir(parents=True, exist_ok=True)
        (ds_dir / "tiles" / "0.gph").write_bytes(tile_bytes)
        (ds_dir / "valhalla.json").write_text('{"mjolnir":{"tile_dir":"tiles"}}', encoding="utf-8")
        (ds_dir / "places.json").write_text("{}", encoding="utf-8")
        artifact_extra: dict = {}
        if include_artifacts:
            artifact_files, artifact_sha256 = build_dataset.compute_artifact_manifest(ds_dir)
            artifact_extra = {"artifactFiles": artifact_files, "artifactSha256": artifact_sha256}
        manifest = {
            "datasetId": dataset_id,
            "region": "marmara",
            "regionLabel": "Marmara Corridor (TR)",
            "coverageBbox": [25.5, 39.0, 31.5, 42.2],
            "engineVersion": "3.9.3",
            "tileCount": 1,
            "osmMd5": "d" * 32,
            "osmMd5Verified": True,
            "osmSha256": "a" * 64,
            "license": "ODbL-1.0",
            "attribution": "© OpenStreetMap contributors",
            **artifact_extra,
            **manifest_extra,
        }
        (ds_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        return ds_dir

    def test_f28_f30_f32_activate_and_artifact_integrity_checks(self) -> None:
        root = Path(self.tmp.name) / "vdata"
        self._make_dataset_root(root, "ds-no-ver", {})
        with self.assertRaises(ValueError):
            build_dataset.activate_dataset(root, "ds-no-ver")

        self._make_dataset_root(root, "ds-bad-osm-sha", {"datasetVersion": "20261226T000000Z-v1", "osmSha256": "d" * 32})
        with self.assertRaises(ValueError):
            build_dataset.activate_dataset(root, "ds-bad-osm-sha")

        # F32: Corrupted manifest (missing artifactFiles / wrong canonical artifactSha256)
        self._make_dataset_root(root, "ds-no-files", {"datasetVersion": "20261226T000000Z-v1"}, include_artifacts=False)
        with self.assertRaises(ValueError):
            build_dataset.activate_dataset(root, "ds-no-files")

        self._make_dataset_root(root, "ds-bad-art-sha", {"datasetVersion": "20261226T000000Z-v1", "artifactSha256": "f" * 64})
        with self.assertRaises(ValueError):
            build_dataset.activate_dataset(root, "ds-bad-art-sha")

        # F32: Valid dataset activates cleanly with canonical artifactSha256 distinct from source osmSha256
        ds_ok = self._make_dataset_root(root, "ds-ok", {"datasetVersion": "20261226T000000Z-v1"}, tile_bytes=b"v1-tile")
        pointer = build_dataset.activate_dataset(root, "ds-ok")
        self.assertEqual(pointer["datasetId"], "ds-ok")
        self.assertEqual(pointer["datasetVersion"], "20261226T000000Z-v1")
        self.assertEqual(pointer["osmSha256"], "a" * 64)
        self.assertEqual(pointer["osmMd5"], "d" * 32)
        self.assertNotEqual(pointer["artifactSha256"], pointer["osmSha256"])

        # F32: Tampering with a tile byte fails verification on activation
        (ds_ok / "tiles" / "0.gph").write_bytes(b"TAMPERED")
        with self.assertRaises(ValueError):
            build_dataset.activate_dataset(root, "ds-ok")
        # Restore good bytes
        (ds_ok / "tiles" / "0.gph").write_bytes(b"v1-tile")

        # F32: Missing artifact file fails verification
        (ds_ok / "places.json").unlink()
        with self.assertRaises(FileNotFoundError):
            build_dataset.activate_dataset(root, "ds-ok")
        (ds_ok / "places.json").write_text("{}", encoding="utf-8")

        # F32: Unlisted extra tile file fails verification
        (ds_ok / "tiles" / "extra.gph").write_bytes(b"sneaky")
        with self.assertRaises(ValueError):
            build_dataset.activate_dataset(root, "ds-ok")
        (ds_ok / "tiles" / "extra.gph").unlink()

        # F32: Activate v2 then rollback cleanly to verified v1
        self._make_dataset_root(root, "ds-v2", {"datasetVersion": "20261226T000000Z-v2"}, tile_bytes=b"v2-tile")
        p2 = build_dataset.activate_dataset(root, "ds-v2")
        self.assertEqual(p2["datasetId"], "ds-v2")
        rb = build_dataset.rollback_dataset(root)
        self.assertEqual(rb["datasetId"], "ds-ok")
        self.assertEqual(rb["datasetVersion"], "20261226T000000Z-v1")
        self.assertEqual(rb["artifactSha256"], pointer["artifactSha256"])

        # F32: Tampered rollback target MUST be rejected
        build_dataset.activate_dataset(root, "ds-v2")
        (ds_ok / "tiles" / "0.gph").write_bytes(b"CORRUPT-RB")
        with self.assertRaises(ValueError):
            build_dataset.rollback_dataset(root)

    def test_f28_f29_f32_f33_gateway_http_contract_and_reload_integrity(self) -> None:
        root = Path(self.tmp.name) / "gwdata"
        source_sha = "c" * 64
        md5 = "e" * 32
        ver = "20261226T010000Z-real1"
        ds_dir = self._make_dataset_root(root, "marmara-v1", {"datasetVersion": ver, "osmSha256": source_sha, "osmMd5": md5})
        pointer = build_dataset.activate_dataset(root, "marmara-v1")
        expected_artifact_sha = pointer["artifactSha256"]
        self.assertNotEqual(expected_artifact_sha, source_sha)

        class _StubActor:
            def __init__(self, _cfg: dict | None = None) -> None:
                pass

            def route(self, req: dict) -> dict:
                return {"trip": {"legs": [{"summary": {"length": 112.4, "time": 4800, "has_toll": False, "has_ferry": False}, "shape": "enc-1"}]}}

            def trace_attributes(self, req: dict) -> dict:
                return {"edges": []}

        old_actor = gateway.valhalla.Actor
        old_decode = gateway.decode_valhalla_shape
        gateway.valhalla.Actor = _StubActor
        gateway.decode_valhalla_shape = lambda s: [[29.0, 41.0], [29.5, 40.8], [29.9, 40.76], [30.4, 40.74]]
        try:
            # Real GatewayState.reload() verifies actual artifact bytes on startup!
            state = gateway.GatewayState(root, max_alternates=1)

            # Tampered tile MUST make reload() fail closed and keep the previously loaded state intact!
            (ds_dir / "tiles" / "0.gph").write_bytes(b"TAMPERED-RELOAD")
            with self.assertRaises(ValueError):
                state.reload(force=True)
            (ds_dir / "tiles" / "0.gph").write_bytes(b"tile")

            server = ThreadingHTTPServer(("127.0.0.1", 0), gateway.make_handler(state, None, {"127.0.0.1"}))
            port = server.server_address[1]
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()

            def request_json(path, body=None):
                connection = HTTPConnection("127.0.0.1", port, timeout=5)
                try:
                    connection.request("POST" if body else "GET", path, body,
                                       {"Content-Type": "application/json"} if body else {})
                    response = connection.getresponse()
                    self.assertEqual(response.status, 200)
                    return json.load(response)
                finally:
                    connection.close()

            try:
                health = request_json("/health")
                self.assertEqual(health["datasetId"], "marmara-v1")
                self.assertEqual(health["datasetVersion"], ver)
                self.assertEqual(health["artifactSha256"], expected_artifact_sha)
                self.assertEqual(health["osmSha256"], source_sha)
                self.assertEqual(health["osmMd5"], md5)

                prov = request_json("/provenance")
                self.assertEqual(prov["manifest"]["datasetVersion"], ver)
                self.assertEqual(prov["activePointer"]["datasetVersion"], ver)
                self.assertEqual(prov["manifest"]["artifactSha256"], expected_artifact_sha)
                self.assertEqual(prov["activePointer"]["artifactSha256"], expected_artifact_sha)
                self.assertIn("tiles/0.gph", prov["manifest"]["artifactFiles"])

                route_body = json.dumps({
                    "origin": {"lat": 41.0, "lng": 29.0},
                    "destination": {"lat": 40.76, "lng": 29.9},
                    "profile": {
                        "actualTotalCombinationKg": 40000,
                        "technicalMaxCombinationKg": 40000,
                        "totalHeightMm": 4000,
                        "totalWidthMm": 2550,
                        "totalLengthMm": 16500,
                        "totalAxleCount": 5,
                    },
                }).encode("utf-8")
                route = request_json("/truck-routes", route_body)
                self.assertEqual(route["datasetId"], "marmara-v1")
                self.assertEqual(route["datasetVersion"], ver)
                self.assertEqual(route["artifactSha256"], expected_artifact_sha)
                self.assertEqual(route["osmSha256"], source_sha)
                self.assertGreaterEqual(len(route["alternatives"]), 1)
            finally:
                server.shutdown()
                server.server_close()
        finally:
            gateway.valhalla.Actor = old_actor
            gateway.decode_valhalla_shape = old_decode

    def test_f35_f36_f37_symlink_special_tile_dir_and_containment(self) -> None:
        root = Path(self.tmp.name) / "data"
        sibling = Path(self.tmp.name) / "data-evil"
        outside_tiles = sibling / "evil-tiles"
        outside_tiles.mkdir(parents=True, exist_ok=True)
        (outside_tiles / "0.gph").write_bytes(b"evil")

        ds_dir = self._make_dataset_root(root, "marmara-sec", {"datasetVersion": "20261226T020000Z-sec1"})
        build_dataset.activate_dataset(root, "marmara-sec")

        # F37: Sibling prefix confusion (/data vs /data-evil) and traversal MUST be rejected
        with self.assertRaises(ValueError):
            build_dataset.resolve_contained_dataset_dir(root, "marmara-sec", "../data-evil/evil-tiles")
        with self.assertRaises(ValueError):
            build_dataset.resolve_contained_dataset_dir(root, "../evil", None)
        with self.assertRaises(ValueError):
            build_dataset.resolve_contained_dataset_dir(root, "marmara-sec", "datasets/other")
        with self.assertRaises(ValueError):
            build_dataset.resolve_contained_dataset_dir(root, "marmara/sec", None)

        # F35: Unexpected file inside tiles MUST be rejected
        extra = ds_dir / "tiles" / "unexpected.bin"
        extra.write_bytes(b"x")
        with self.assertRaises(ValueError):
            build_dataset.verify_dataset_dir(ds_dir)
        extra.unlink()

        # F35: Symlink file (outside), nested symlink directory, and broken symlink
        sym_supported = True
        try:
            probe = ds_dir / "tiles" / "link-probe"
            os.symlink(outside_tiles / "0.gph", probe)
            probe.unlink()
        except (OSError, NotImplementedError):
            sym_supported = False

        if sym_supported:
            ext_link = ds_dir / "tiles" / "ext.gph"
            os.symlink(outside_tiles / "0.gph", ext_link)
            with self.assertRaises(ValueError):
                build_dataset.verify_dataset_dir(ds_dir)
            ext_link.unlink()

            nested_dir = ds_dir / "tiles" / "nested"
            nested_dir.mkdir(exist_ok=True)
            sym_dir = nested_dir / "sub"
            os.symlink(outside_tiles, sym_dir, target_is_directory=True)
            with self.assertRaises(ValueError):
                build_dataset.verify_dataset_dir(ds_dir)
            sym_dir.unlink()
            nested_dir.rmdir()

            broken = ds_dir / "tiles" / "broken.gph"
            os.symlink(root / "does-not-exist", broken)
            with self.assertRaises(ValueError):
                build_dataset.verify_dataset_dir(ds_dir)
            broken.unlink()
        else:
            # Windows without symlink privilege: mock os.lstat mode to verify S_ISLNK rejection directly
            orig_lstat = build_dataset.os.lstat

            class _FakeSymStat:
                st_mode = 0o120777  # S_IFLNK

            def _fake_lstat(p):
                if str(p).endswith("0.gph"):
                    return _FakeSymStat()
                return orig_lstat(p)

            build_dataset.os.lstat = _fake_lstat
            try:
                with self.assertRaises(ValueError):
                    build_dataset.verify_dataset_dir(ds_dir)
            finally:
                build_dataset.os.lstat = orig_lstat

        # F35: Special filesystem entry (FIFO on POSIX; deterministic mocked S_IFIFO on Windows)
        orig_lstat = build_dataset.os.lstat

        class _FakeFifoStat:
            st_mode = 0o010644  # S_IFIFO

        def _fake_fifo_lstat(p):
            if str(p).endswith("0.gph"):
                return _FakeFifoStat()
            return orig_lstat(p)

        build_dataset.os.lstat = _fake_fifo_lstat
        try:
            with self.assertRaises(ValueError):
                build_dataset.verify_dataset_dir(ds_dir)
        finally:
            build_dataset.os.lstat = orig_lstat

        # F36: Absolute path, ../ traversal, and malformed mjolnir config in valhalla.json MUST fail reload
        class _StubActor:
            def __init__(self, _cfg: dict | None = None) -> None:
                pass

        old_actor = gateway.valhalla.Actor
        gateway.valhalla.Actor = _StubActor
        try:
            for bad_cfg in (
                {"mjolnir": {"tile_dir": str(outside_tiles.resolve())}},
                {"mjolnir": {"tile_dir": "../../../data-evil/evil-tiles"}},
                {"mjolnir": {"tile_dir": "places.json"}},
                {"mjolnir": {"tile_dir": ""}},
                {},
            ):
                (ds_dir / "valhalla.json").write_text(json.dumps(bad_cfg), encoding="utf-8")
                af, asha = build_dataset.compute_artifact_manifest(ds_dir)
                m = json.loads((ds_dir / "manifest.json").read_text(encoding="utf-8"))
                m["artifactFiles"] = af
                m["artifactSha256"] = asha
                (ds_dir / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
                p = json.loads((root / "active.json").read_text(encoding="utf-8"))
                p["artifactSha256"] = asha
                (root / "active.json").write_text(json.dumps(p), encoding="utf-8")
                with self.assertRaises(ValueError):
                    gateway.GatewayState(root, max_alternates=1)
        finally:
            gateway.valhalla.Actor = old_actor

    def test_wave1_build_toll_sqlite_2026_and_2027_and_dynamic_gateway_provenance(self) -> None:
        raw_dir = Path(self.tmp.name) / "toll-raw"
        out_dir = Path(self.tmp.name) / "toll-out"
        raw_dir.mkdir(parents=True, exist_ok=True)
        (raw_dir / "toll_gates.json").write_text(
            json.dumps([
                {"osmType": "node", "osmId": 1001, "name": "Gebze Gişeleri", "lon": 29.30, "lat": 40.50},
                {"osmType": "node", "osmId": 1002, "name": "Körfez Gişeleri", "lon": 29.70, "lat": 40.60},
            ]),
            encoding="utf-8",
        )
        (raw_dir / "motorway_toll_gaps.json").write_text(json.dumps({"corridors": []}), encoding="utf-8")

        sha2026 = "1" * 64
        sha2027 = "2" * 64
        rows_2026 = [{
            "sourceDocument": "5-AnadoluOtoyoluCamlica-Akinci.pdf",
            "sourceUrl": "https://www.kgm.gov.tr/2026/5.pdf",
            "sourceSha256": sha2026,
            "corridorCode": "TR_O4_ANADOLU",
            "corridorName": "Anadolu Otoyolu (Çamlıca - Akıncı)",
            "operatorCode": "KGM",
            "entryPlaza": "GEBZE",
            "exitPlaza": "KÖRFEZ",
            "direction": "BIDIRECTIONAL",
            "vehicleClass": 4,
            "amountTry": 500.0,
            "taxBasis": "INCLUSIVE",
            "effectiveYear": 2026,
            "effectiveFrom": "2026-01-01",
            "effectiveTo": "2026-12-31",
            "checkedUntil": "2026-12-31",
            "tariffVersion": "KGM_2026_01",
            "isBotConcession": False,
            "bridgeIncludedMode": "STANDALONE",
            "isUTurnPenalty": False,
        }]
        rows_2027 = [{
            **rows_2026[0],
            "sourceUrl": "https://www.kgm.gov.tr/2027/5.pdf",
            "sourceSha256": sha2027,
            "amountTry": 780.0,
            "effectiveYear": 2027,
            "effectiveFrom": "2027-01-01",
            "effectiveTo": None,
            "checkedUntil": "2027-01-01",
            "tariffVersion": "KGM_2027_01",
        }]
        p2026 = Path(self.tmp.name) / "kgm-2026.json"
        p2027 = Path(self.tmp.name) / "kgm-2027.json"
        p2026.write_text(json.dumps(rows_2026), encoding="utf-8")
        p2027.write_text(json.dumps(rows_2027), encoding="utf-8")

        rc = build_toll_sqlite.main([
            "--tariffs-json", str(p2026), str(p2027),
            "--manifest",
            "--raw-dir", str(raw_dir),
            "--out-dir", str(out_dir),
            "--skip-repo-outputs",
        ])
        self.assertEqual(rc, 0)
        sqlite_path = out_dir / "tolls.sqlite"
        self.assertTrue(sqlite_path.is_file())
        self.assertTrue((out_dir / "toll_assets_postgis.json").is_file())

        conn = sqlite3.connect(sqlite_path)
        try:
            src_rows = conn.execute(
                "SELECT source_document, tariff_version, source_sha256, valid_from, valid_to, checked_until "
                "FROM source ORDER BY valid_from"
            ).fetchall()
            self.assertEqual(
                src_rows,
                [
                    ("5-AnadoluOtoyoluCamlica-Akinci.pdf", "KGM_2026_01", sha2026, "2026-01-01", "2026-12-31", "2026-12-31"),
                    ("5-AnadoluOtoyoluCamlica-Akinci.pdf", "KGM_2027_01", sha2027, "2027-01-01", None, "2027-01-01"),
                ],
            )
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    "INSERT INTO source (source_document, source_url, source_sha256, operator_code, tariff_version, valid_from, valid_to, checked_until, tax_basis, is_bot) "
                    "VALUES ('5-AnadoluOtoyoluCamlica-Akinci.pdf', 'u', 's', 'KGM', 'KGM_2027_01', '2027-01-01', NULL, '2027-01-01', 'INCLUSIVE', 0)"
                )
        finally:
            conn.close()

        state = _make_state(str(sqlite_path))
        edges = [
            {"way_id": 1, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"], "begin_shape_index": 0, "end_shape_index": 0},
            {"way_id": 2, "length": 1.0, "speed": 80.0, "road_class": "motorway", "names": ["O-4"], "begin_shape_index": 1, "end_shape_index": 1},
        ]
        geom = [(29.30, 40.50), (29.70, 40.60)]

        ev_2026, unres_2026 = state._tariff_events(
            edges, geom, datetime(2026, 12, 31, 20, 50, tzinfo=timezone.utc), 4, 4, None, "fp-2026"
        )
        self.assertEqual(unres_2026, [])
        self.assertEqual(len(ev_2026), 1)
        self.assertEqual(ev_2026[0]["amount"], "500.00")
        self.assertEqual(ev_2026[0]["tariffVersion"], "KGM_2026_01")
        self.assertEqual(ev_2026[0]["sourceDocument"], "5-AnadoluOtoyoluCamlica-Akinci.pdf")
        self.assertEqual(ev_2026[0]["sourceSha256"], sha2026)
        self.assertEqual(ev_2026[0]["source"], f"KGM_2026_01_PDF:5-AnadoluOtoyoluCamlica-Akinci.pdf#{sha2026[:12]}")
        self.assertEqual(ev_2026[0]["effectiveTo"], "2026-12-31")

        ev_2027, unres_2027 = state._tariff_events(
            edges, geom, datetime(2026, 12, 31, 21, 5, tzinfo=timezone.utc), 10, 4, None, "fp-2027"
        )
        self.assertEqual(unres_2027, [])
        self.assertEqual(len(ev_2027), 1)
        self.assertEqual(ev_2027[0]["amount"], "780.00")
        self.assertEqual(ev_2027[0]["tariffVersion"], "KGM_2027_01")
        self.assertEqual(ev_2027[0]["sourceDocument"], "5-AnadoluOtoyoluCamlica-Akinci.pdf")
        self.assertEqual(ev_2027[0]["sourceSha256"], sha2027)
        self.assertEqual(ev_2027[0]["source"], f"KGM_2027_01_PDF:5-AnadoluOtoyoluCamlica-Akinci.pdf#{sha2027[:12]}")
        self.assertEqual(ev_2027[0]["validFrom"], "2027-01-01")
        self.assertIsNone(ev_2027[0]["effectiveTo"])
        self.assertEqual(ev_2027[0]["checkedUntil"], "2027-01-01")

    def test_wave1_van_avrasya_tunnel_marks_unsupported_unavailable_never_verified(self) -> None:
        root = Path(self.tmp.name) / "avrdata"
        self._make_dataset_root(root, "marmara-avr", {"datasetVersion": "20270101T000000Z-avr"})
        build_dataset.activate_dataset(root, "marmara-avr")
        (root / "restrictions").mkdir(parents=True, exist_ok=True)
        (root / "restrictions" / "review.csv").write_text("osm_id,rule_id\n777001,AVR\n", encoding="utf-8")

        class _AvrActor:
            def __init__(self, _cfg: dict | None = None) -> None:
                pass

            def route(self, _req: dict) -> dict:
                return {"trip": {"legs": [{"summary": {"length": 14.6, "time": 900, "has_toll": True, "has_ferry": False}, "shape": "avr-enc"}]}}

            def trace_attributes(self, _req: dict) -> dict:
                return {
                    "edges": [
                        {
                            "way_id": 777001,
                            "length": 14.6,
                            "speed": 60.0,
                            "road_class": "motorway",
                            "toll": True,
                            "tunnel": True,
                            "names": ["Avrasya Tüneli"],
                            "begin_shape_index": 0,
                            "end_shape_index": 1,
                        }
                    ]
                }

        old_actor = gateway.valhalla.Actor
        old_decode = gateway.decode_valhalla_shape
        gateway.valhalla.Actor = _AvrActor
        gateway.decode_valhalla_shape = lambda _s: [[28.97, 41.00], [29.04, 41.01]]
        try:
            gw = gateway.GatewayState(root, max_alternates=1)
            van_res = gw.route({
                "origin": {"lat": 41.00, "lng": 28.97},
                "destination": {"lat": 41.01, "lng": 29.04},
                "departureAtIso": "2027-01-01T10:00:00+03:00",
                "profile": {
                    "vehicleCategory": "VAN",
                    "actualTotalCombinationKg": 2800,
                    "technicalMaxCombinationKg": 3500,
                    "totalHeightMm": 2100,
                    "totalWidthMm": 1950,
                    "totalLengthMm": 5200,
                    "totalAxleCount": 2,
                    "wheelbaseMm": 3100,
                },
            })
            alt = van_res["alternatives"][0]
            self.assertIn("TOLL_UNRESOLVED:AVR:UNSUPPORTED_TUNNEL_UNAVAILABLE", alt["warnings"])
            self.assertNotIn("TOLL_ARCHIVE_VERIFIED", alt["warnings"])
            self.assertNotIn("TOLL_ARCHIVE_VERIFIED_PARTIAL_CORRIDOR", alt["warnings"])
            self.assertEqual(alt["tollEvents"], [])

            with self.assertRaises(ValueError) as ctx:
                gw.route({
                    "origin": {"lat": 41.00, "lng": 28.97},
                    "destination": {"lat": 41.01, "lng": 29.04},
                    "departureAtIso": "2027-01-01T10:00:00+03:00",
                    "profile": {
                        "vehicleCategory": "TRACTOR",
                        "actualTotalCombinationKg": 40000,
                        "technicalMaxCombinationKg": 40000,
                        "totalHeightMm": 4000,
                        "totalWidthMm": 2550,
                        "totalLengthMm": 16500,
                        "totalAxleCount": 5,
                    },
                })
            self.assertEqual(str(ctx.exception), "NO_TRUCK_ROUTE")
        finally:
            gateway.valhalla.Actor = old_actor
            gateway.decode_valhalla_shape = old_decode

    def test_naive_departure_at_iso_rejected_fail_closed(self) -> None:
        root = Path(self.tmp.name) / "naivedep"
        self._make_dataset_root(root, "marmara-naive", {"datasetVersion": "20261231T000000Z-naive"})
        build_dataset.activate_dataset(root, "marmara-naive")

        class _StubActor:
            def __init__(self, _cfg: dict | None = None) -> None:
                pass

        old_actor = gateway.valhalla.Actor
        gateway.valhalla.Actor = _StubActor
        try:
            gw = gateway.GatewayState(root, max_alternates=1)
            with self.assertRaises(ValueError) as ctx:
                gw.route({
                    'origin': {'lat': 40.9, 'lng': 29.3},
                    'destination': {'lat': 40.7, 'lng': 29.9},
                    'departureAtIso': '2026-12-31T23:30:00',
                    'profile': {'grossWeightKg': 3400, 'axles': 2, 'vehicleCategory': 'VAN'},
                })
            self.assertIn('INVALID_DEPARTURE_AT_ISO', str(ctx.exception))
        finally:
            gateway.valhalla.Actor = old_actor


if __name__ == "__main__":
    unittest.main()
