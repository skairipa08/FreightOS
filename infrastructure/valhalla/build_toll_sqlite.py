"""
FreightOS LD-03 — Compile versioned KGM 2026 + YID/BOT SQLite toll archive & PostGIS seed JSON.

Inputs:
  - %LOCALAPPDATA%/FreightOS/ld03-dev/kgm-2026-tariffs.json (20 official 2026 PDFs, 12,396 rows)
  - D:/FreightOS-valhalla-data/toll-raw/toll_gates.json (728 OSM toll booths)
  - D:/FreightOS-valhalla-data/toll-raw/major_bridges.json (filtered strictly to 5 real toll bridges / 10 OSM ways)
  - D:/FreightOS-valhalla-data/toll-raw/motorway_toll_gaps.json (OSM missing toll=* tag audit)

Outputs:
  - D:/FreightOS-valhalla-data/toll/tolls.sqlite (loaded live by gateway.py)
  - D:/FreightOS-valhalla-data/toll/toll_assets_postgis.json (for PostgreSQL/PostGIS TollAssetLocation)
  - kaynaklar/LD-03_04/osm-toll-gap-audit.json (committed audit evidence)
  - kaynaklar/LD-03_04/verified-bridges.json (committed bridge OSM way provenance)
  - apps/web/public/turkey-toll-assets.json (lightweight UI map overlay)
"""
from __future__ import annotations

import json
import os
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path
from typing import Any

# Strictly verified major toll bridge OSM ways (excludes free municipal/urban bridges with similar names!)
VERIFIED_BRIDGE_SPECS: list[dict[str, Any]] = [
    {
        "bridgeCode": "TR_B_15TEMMUZ_FSM",
        "assetCode": "BRIDGE_15_TEMMUZ_SEHITLER",
        "corridorCode": "TR_B_15TEMMUZ_FSM",
        "corridorName": "15 Temmuz Şehitler ve FSM Köprüleri",
        "plazaName": "15 Temmuz Şehitler Köprüsü",
        "operatorCode": "KGM",
        "entry": "AVRUPA/ANADOLU",
        "exit": "ANADOLU/AVRUPA",
        "osmWayIds": [4476153, 227607788],
        "lat": 41.0454,
        "lng": 29.0345,
    },
    {
        "bridgeCode": "TR_B_15TEMMUZ_FSM",
        "assetCode": "BRIDGE_FSM",
        "corridorCode": "TR_B_15TEMMUZ_FSM",
        "corridorName": "15 Temmuz Şehitler ve FSM Köprüleri",
        "plazaName": "Fatih Sultan Mehmet Köprüsü",
        "operatorCode": "KGM",
        "entry": "AVRUPA/ANADOLU",
        "exit": "ANADOLU/AVRUPA",
        "osmWayIds": [23235398, 124696545],
        "lat": 41.0910,
        "lng": 29.0548,
    },
    {
        "bridgeCode": "TR_B_YSS",
        "assetCode": "BRIDGE_YSS",
        "corridorCode": "TR_B_YSS",
        "corridorName": "Yavuz Sultan Selim Köprüsü",
        "plazaName": "Yavuz Sultan Selim Köprüsü",
        "operatorCode": "ICA_YSS",
        "entry": "AVRUPA/ANADOLU",
        "exit": "ANADOLU/AVRUPA",
        "osmWayIds": [223995599, 331568968],
        "lat": 41.2022,
        "lng": 29.1137,
    },
    {
        "bridgeCode": "TR_B_OSMANGAZI",
        "assetCode": "BRIDGE_OSMANGAZI",
        "corridorCode": "TR_B_OSMANGAZI",
        "corridorName": "Osmangazi Köprüsü",
        "plazaName": "Osmangazi Köprüsü",
        "operatorCode": "OTOYOL_AS",
        "entry": "DİLOVASI",
        "exit": "ALTINOVA",
        "osmWayIds": [546540483, 618599081],
        "lat": 40.7518,
        "lng": 29.5153,
    },
    {
        "bridgeCode": "TR_B_1915CANAKKALE",
        "assetCode": "BRIDGE_1915_CANAKKALE",
        "corridorCode": "TR_B_1915CANAKKALE",
        "corridorName": "1915 Çanakkale Köprüsü",
        "plazaName": "1915 Çanakkale Köprüsü",
        "operatorCode": "CANAKKALE_OTOYOL",
        "entry": "GELİBOLU",
        "exit": "LAPSEKİ",
        "osmWayIds": [609759342, 610009938],
        "lat": 40.3397,
        "lng": 26.6368,
    },
]

TR_TRANS = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")

# Verified non-highway toll booths that must NEVER match KGM/BOT motorway matrices
EXCLUDED_NON_HIGHWAY_SUBSTRINGS = (
    "ISPARK", "OTOPARK", "HASTANE", "ORMAN", "KURTKEMERI", "CASH POINT",
    "DOKTORUN YERI", "GURGENDIBI", "TERMESSOS", "PAU ",
)

# Verified OSM-to-Official KGM/BOT plaza name aliases (including documented OSM typos)
PLAZA_ALIASES: dict[str, tuple[str, str]] = {
    "HAVALIMANI": ("TR_O31_IZMIR_AYDIN", "TAHTALIÇAY (HAVALİMANI)"),
    "CAMLIDERE": ("TR_O4_ANADOLU", "ÇAMLIDERE"),
    "KIZILCAHAMAM": ("TR_O4_ANADOLU", "KIZILCAHAMAM"),
    "GOLYAKA": ("TR_O4_ANADOLU", "DÜZCE (GÖLYAKA)"),
    "HEREKE DOGU": ("TR_O4_ANADOLU", "HEREKE DOĞU"),
    "IZMIT BATI": ("TR_O4_ANADOLU", "BATI İZMİT"),
    "IZMIT DOGU": ("TR_O4_ANADOLU", "DOĞU İZMİT"),
    "MERSIN DOGU": ("TR_O51_NIGDE_MERSIN_ADANA", "MERSİN DOĞU"),
    "NURDAGI": ("TR_O52_ADANA_GAZIANTEP", "NURDAĞI"),
    "GAZIANTEP KUZEY": ("TR_O52_ADANA_GAZIANTEP", "GAZİANTEP KUZEY"),
    "SERBEST BOLGE": ("TR_O5_GEBZE_IZMIR", "BURSA SERBEST BÖLGE"),
    "YENI FOCA": ("TR_O33_MENEMEN_CANDARLI", "YENİFOÇA"),
    "ESKI FOCA": ("TR_O33_MENEMEN_CANDARLI", "ESKİFOÇA"),
    "YENIPAZAR YORUK ALI EFE": ("TR_O31_AYDIN_DENIZLI", "YENİ PAZAR"),
    "FAHIH": ("TR_O7_KMO_AVRUPA", "FATİH"),
    "CANKAYA": ("TR_O52_ADANA_GAZIANTEP", "OSMANİYE"),
}

# Coarse regional bounding boxes [min_lon, min_lat, max_lon, max_lat] to prevent wrong-corridor proximity errors
CORRIDOR_BBOXES: dict[str, tuple[float, float, float, float]] = {
    "TR_O3_AVRUPA": (26.3, 40.95, 29.0, 41.8),
    "TR_O4_ANADOLU": (29.0, 40.0, 32.9, 41.05),
    "TR_O5_GEBZE_IZMIR": (27.1, 38.35, 29.7, 40.9),
    "TR_O6_MALKARA_CANAKKALE": (26.3, 40.15, 27.3, 41.05),
    "TR_O7_KMO_YSS": (28.65, 40.85, 29.55, 41.35),
    "TR_O7_KMO_AVRUPA": (28.05, 41.0, 29.0, 41.35),
    "TR_O7_KMO_ANADOLU": (29.2, 40.6, 30.8, 41.05),
    "TR_O21_ANKARA_NIGDE": (32.7, 37.9, 34.85, 39.95),
    "TR_O31_IZMIR_AYDIN": (27.05, 37.75, 27.95, 38.55),
    "TR_O31_AYDIN_DENIZLI": (27.7, 37.7, 29.4, 38.05),
    "TR_O32_IZMIR_CESME": (26.25, 38.18, 27.15, 38.45),
    "TR_O33_MENEMEN_CANDARLI": (26.85, 38.5, 27.25, 39.0),
    "TR_O51_NIGDE_MERSIN_ADANA": (34.3, 36.75, 35.4, 38.1),
    "TR_O51_CESMELI_KIZKALESI": (34.1, 36.4, 34.6, 36.8),
    "TR_O52_ADANA_GAZIANTEP": (35.3, 36.85, 37.5, 37.35),
    "TR_O52_GAZIANTEP_SANLIURFA": (37.35, 36.9, 39.0, 37.35),
}


def in_corridor_bbox(corridor_code: str, lon: float, lat: float) -> bool:
    box = CORRIDOR_BBOXES.get(corridor_code)
    if not box:
        return True
    min_lon, min_lat, max_lon, max_lat = box
    return min_lon <= lon <= max_lon and min_lat <= lat <= max_lat


def norm_key(s: str) -> str:
    s = s.translate(TR_TRANS).upper()
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    # Remove boilerplate toll booth suffixes & codes
    s = re.sub(r"\([^)]*\)", " ", s)
    for tok in (
        "GISELERI", "GISESI", "GISE", "OTOYOL", "ISTASYONU", "ISTASYON",
        "TOLL", "BOOTH", "BOUTHS", "HGS", "OGS", "ALIN", "SGS", "KGS",
    ):
        s = re.sub(rf"\b{tok}\b", " ", s)
    s = re.sub(r"\bG-?\d+\b", " ", s)
    s = re.sub(r"[^A-Z0-9]+", " ", s)
    return " ".join(s.split())


def main() -> int:
    local_app = Path(os.environ.get("LOCALAPPDATA", "."))
    tariffs_path = Path(sys.argv[1]) if len(sys.argv) > 1 else local_app / "FreightOS" / "ld03-dev" / "kgm-2026-tariffs.json"
    raw_dir = Path("D:/FreightOS-valhalla-data/toll-raw")
    out_dir = Path("D:/FreightOS-valhalla-data/toll")
    out_dir.mkdir(parents=True, exist_ok=True)
    db_path = out_dir / "tolls.sqlite"
    if db_path.exists():
        db_path.unlink()

    tariffs: list[dict[str, Any]] = json.loads(tariffs_path.read_text(encoding="utf-8"))
    osm_gates: list[dict[str, Any]] = json.loads((raw_dir / "toll_gates.json").read_text(encoding="utf-8"))
    gaps_payload: dict[str, Any] = json.loads((raw_dir / "motorway_toll_gaps.json").read_text(encoding="utf-8"))

    # Build plaza lookup index from official 2026 KGM tariff matrix
    plaza_by_norm: dict[str, list[tuple[str, str, str, str]]] = {}
    for row in tariffs:
        if row["corridorCode"].startswith("TR_B_"):
            continue
        for plaza in (row["entryPlaza"], row["exitPlaza"]):
            nk = norm_key(plaza)
            if len(nk) < 3:
                continue
            item = (row["corridorCode"], row["corridorName"], row["operatorCode"], plaza)
            lst = plaza_by_norm.setdefault(nk, [])
            if item not in lst:
                lst.append(item)

    # Match OSM toll booths to official KGM plazas with non-highway exclusion, alias map & corridor bbox guard
    matched_gates: list[dict[str, Any]] = []
    excluded_gates = 0
    seen_gate_keys: set[tuple[str, str, int]] = set()
    for g in osm_gates:
        gname = g.get("name") or ""
        if not gname:
            continue
        raw_upper = gname.translate(TR_TRANS).upper()
        if any(ex in raw_upper for ex in EXCLUDED_NON_HIGHWAY_SUBSTRINGS) or raw_upper.strip() == "EXIT":
            excluded_gates += 1
            continue
        gnk = norm_key(gname)
        if len(gnk) < 3:
            continue
        glon = float(g["lon"])
        glat = float(g["lat"])

        candidates: list[tuple[str, str, str, str]] | None = None
        confidence = 0.95

        # 1) Exact alias match (handles documented OSM spellings/typos & parenthesized PDF labels)
        if gnk in PLAZA_ALIASES:
            acode, aplaza = PLAZA_ALIASES[gnk]
            if in_corridor_bbox(acode, glon, glat):
                cname = next((r["corridorName"] for r in tariffs if r["corridorCode"] == acode), acode)
                op = next((r["operatorCode"] for r in tariffs if r["corridorCode"] == acode), "KGM")
                candidates = [(acode, cname, op, aplaza)]
                confidence = 0.92

        # 2) Direct normalized exact match filtered by regional corridor bounding box
        if not candidates:
            exact = plaza_by_norm.get(gnk)
            if exact:
                in_box = [c for c in exact if in_corridor_bbox(c[0], glon, glat)]
                if in_box:
                    candidates = in_box
                    confidence = 0.95 if len(in_box) == 1 else 0.78

        # 3) Soft token containment match ONLY when unambiguous AND inside corridor bbox
        if not candidates:
            hits: list[tuple[str, str, str, str]] = []
            for pnk, items in plaza_by_norm.items():
                if len(pnk) >= 4 and (pnk == gnk or f" {pnk} " in f" {gnk} " or f" {gnk} " in f" {pnk} "):
                    hits.extend([it for it in items if in_corridor_bbox(it[0], glon, glat)])
            if hits:
                uniq_corrs = {h[0] for h in hits}
                if len(uniq_corrs) == 1:
                    candidates = [hits[0]]
                    confidence = 0.80

        if not candidates:
            continue
        if len(candidates) > 1:
            confidence = min(confidence, 0.72)
        corridor_code, corridor_name, operator_code, plaza_official = candidates[0]
        dedup_k = (corridor_code, plaza_official, int(g["osmId"]))
        if dedup_k in seen_gate_keys:
            continue
        seen_gate_keys.add(dedup_k)
        matched_gates.append({
            "assetCode": f"PLAZA_{corridor_code}_{g['osmId']}",
            "assetType": "PLAZA",
            "operatorCode": operator_code,
            "corridorCode": corridor_code,
            "corridorName": corridor_name,
            "plazaName": plaza_official,
            "direction": "BIDIRECTIONAL",
            "osmType": g["osmType"],
            "osmId": int(g["osmId"]),
            "osmWayIds": [int(g["osmId"])] if g["osmType"] == "way" else [],
            "lat": glat,
            "lng": glon,
            "matchedDatasetId": "turkey-probe-a1a01197",
            "matchConfidence": confidence,
            "sourceProvenance": f"OSM:{g['osmType']}/{g['osmId']}->{corridor_code}",
        })

    # Write SQLite toll archive used by gateway.py
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE source (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_document TEXT UNIQUE NOT NULL,
          source_url TEXT NOT NULL,
          source_sha256 TEXT NOT NULL,
          operator_code TEXT NOT NULL,
          tariff_version TEXT NOT NULL,
          valid_from TEXT NOT NULL,
          checked_until TEXT NOT NULL,
          tax_basis TEXT NOT NULL,
          is_bot INTEGER NOT NULL
        );

        CREATE TABLE price (
          source_id INTEGER NOT NULL REFERENCES source(id),
          corridor_code TEXT NOT NULL,
          road TEXT NOT NULL,
          operator_code TEXT NOT NULL,
          entry TEXT NOT NULL,
          exit TEXT NOT NULL,
          direction TEXT NOT NULL,
          class INTEGER NOT NULL,
          kurus INTEGER NOT NULL,
          valid_from TEXT NOT NULL,
          valid_to TEXT,
          tariff_version TEXT NOT NULL,
          bridge TEXT,
          mode TEXT NOT NULL,
          is_uturn INTEGER NOT NULL
        );
        CREATE INDEX idx_price_lookup ON price(corridor_code, entry, exit, class, valid_from);
        CREATE INDEX idx_price_bridge ON price(bridge, class, valid_from);

        CREATE TABLE bridge_way (
          way_id INTEGER PRIMARY KEY,
          bridge_code TEXT NOT NULL,
          road TEXT NOT NULL,
          entry TEXT NOT NULL,
          exit TEXT NOT NULL,
          operator_code TEXT NOT NULL
        );

        CREATE TABLE candidate (
          lon REAL NOT NULL,
          lat REAL NOT NULL,
          osm_id INTEGER NOT NULL,
          corridor_code TEXT NOT NULL,
          road TEXT NOT NULL,
          station TEXT NOT NULL,
          operator_code TEXT NOT NULL,
          confidence REAL NOT NULL
        );
        CREATE INDEX idx_candidate_corridor ON candidate(corridor_code, station);

        CREATE TABLE corridor_osm_gap (
          ref TEXT PRIMARY KEY,
          corridor_code TEXT NOT NULL,
          corridor_name TEXT NOT NULL,
          total_km REAL NOT NULL,
          toll_yes_km REAL NOT NULL,
          toll_no_km REAL NOT NULL,
          toll_missing_km REAL NOT NULL,
          missing_pct REAL NOT NULL,
          severity TEXT NOT NULL
        );
        """
    )

    source_ids: dict[str, int] = {}
    for row in tariffs:
        sdoc = row["sourceDocument"]
        if sdoc not in source_ids:
            cur.execute(
                """INSERT INTO source (source_document, source_url, source_sha256, operator_code, tariff_version, valid_from, checked_until, tax_basis, is_bot)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    sdoc,
                    row["sourceUrl"],
                    row["sourceSha256"],
                    row["operatorCode"],
                    row["tariffVersion"],
                    row["effectiveFrom"],
                    "2026-12-31",
                    row["taxBasis"],
                    1 if row["isBotConcession"] else 0,
                ),
            )
            source_ids[sdoc] = int(cur.lastrowid)

    price_batch = [
        (
            source_ids[r["sourceDocument"]],
            r["corridorCode"],
            r["corridorName"],
            r["operatorCode"],
            r["entryPlaza"],
            r["exitPlaza"],
            r["direction"],
            int(r["vehicleClass"]),
            int(round(float(r["amountTry"]) * 100)),
            r["effectiveFrom"],
            r.get("effectiveTo"),
            r["tariffVersion"],
            r.get("includedBridgeCode"),
            r.get("bridgeIncludedMode", "STANDALONE"),
            1 if r.get("isUTurnPenalty") else 0,
        )
        for r in tariffs
    ]
    cur.executemany(
        """INSERT INTO price (source_id, corridor_code, road, operator_code, entry, exit, direction, class, kurus, valid_from, valid_to, tariff_version, bridge, mode, is_uturn)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        price_batch,
    )

    for b in VERIFIED_BRIDGE_SPECS:
        for wid in b["osmWayIds"]:
            cur.execute(
                """INSERT OR REPLACE INTO bridge_way (way_id, bridge_code, road, entry, exit, operator_code)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (wid, b["bridgeCode"], b["corridorName"], b["entry"], b["exit"], b["operatorCode"]),
            )

    gate_batch = [
        (
            g["lng"],
            g["lat"],
            g["osmId"],
            g["corridorCode"],
            g["corridorName"],
            g["plazaName"],
            g["operatorCode"],
            g["matchConfidence"],
        )
        for g in matched_gates
    ]
    cur.executemany(
        """INSERT INTO candidate (lon, lat, osm_id, corridor_code, road, station, operator_code, confidence)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        gate_batch,
    )

    for gap in gaps_payload.get("corridors", []):
        cur.execute(
            """INSERT OR REPLACE INTO corridor_osm_gap (ref, corridor_code, corridor_name, total_km, toll_yes_km, toll_no_km, toll_missing_km, missing_pct, severity)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                gap["ref"],
                gap["corridorCode"],
                gap["corridorName"],
                gap["totalKm"],
                gap["tollYesKm"],
                gap["tollNoKm"],
                gap["tollMissingKm"],
                gap["missingTagPct"],
                gap["severity"],
            ),
        )

    conn.commit()
    conn.close()

    # Build combined PostGIS asset seed JSON (5 bridges + matched plazas)
    bridge_assets = [
        {
            "assetCode": b["assetCode"],
            "assetType": "BRIDGE",
            "operatorCode": b["operatorCode"],
            "corridorCode": b["corridorCode"],
            "corridorName": b["corridorName"],
            "plazaName": b["plazaName"],
            "direction": "BIDIRECTIONAL",
            "osmType": "way",
            "osmId": b["osmWayIds"][0],
            "osmWayIds": b["osmWayIds"],
            "lat": b["lat"],
            "lng": b["lng"],
            "matchedDatasetId": "turkey-probe-a1a01197",
            "matchConfidence": 1.0,
            "sourceProvenance": f"OSM_VERIFIED_BRIDGE:{','.join(str(x) for x in b['osmWayIds'])}",
        }
        for b in VERIFIED_BRIDGE_SPECS
    ]
    all_assets = bridge_assets + matched_gates
    (out_dir / "toll_assets_postgis.json").write_text(
        json.dumps(all_assets, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    # Save committed evidence artifacts under kaynaklar/LD-03_04/
    ev_dir = Path("kaynaklar/LD-03_04")
    ev_dir.mkdir(parents=True, exist_ok=True)
    (ev_dir / "osm-toll-gap-audit.json").write_text(
        json.dumps(gaps_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (ev_dir / "verified-bridges.json").write_text(
        json.dumps(VERIFIED_BRIDGE_SPECS, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    # Lightweight UI overlay JSON for nationwide PilotMap (bridges + deduplicated plazas by name)
    seen_ui_plazas: set[tuple[str, str]] = set()
    ui_plazas: list[dict[str, Any]] = []
    for g in matched_gates:
        k = (g["corridorCode"], g["plazaName"])
        if k in seen_ui_plazas:
            continue
        seen_ui_plazas.add(k)
        ui_plazas.append({
            "t": "plaza",
            "name": g["plazaName"],
            "corridor": g["corridorCode"],
            "op": g["operatorCode"],
            "lng": round(g["lng"], 4),
            "lat": round(g["lat"], 4),
        })
    ui_bridges = [
        {
            "t": "bridge",
            "name": b["plazaName"],
            "corridor": b["corridorCode"],
            "op": b["operatorCode"],
            "lng": round(b["lng"], 4),
            "lat": round(b["lat"], 4),
        }
        for b in VERIFIED_BRIDGE_SPECS
    ]
    ui_out = Path("apps/web/public/turkey-toll-assets.json")
    ui_out.parent.mkdir(parents=True, exist_ok=True)
    ui_out.write_text(
        json.dumps(
            {
                "datasetId": "turkey-probe-a1a01197",
                "attribution": "© OpenStreetMap contributors · ODbL / KGM 2026",
                "bridges": ui_bridges,
                "plazas": ui_plazas,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    print(
        f"BUILT tolls.sqlite ({db_path.stat().st_size} B): "
        f"sources={len(source_ids)} prices={len(price_batch)} "
        f"bridge_ways={sum(len(b['osmWayIds']) for b in VERIFIED_BRIDGE_SPECS)} "
        f"matched_gates={len(matched_gates)} excluded_non_highway={excluded_gates} "
        f"ui_plazas={len(ui_plazas)} ui_bytes={ui_out.stat().st_size}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
