"""
FreightOS LD-03 — Official 2026 & 2027 KGM / YID (BOT) Toll Tariff Matrix Extractor.

Parses ALL 20 official PDFs published on https://www.kgm.gov.tr/
(4 major bridges, 7 public KGM motorways, and 9 BOT/YID private concessions)
using coordinate-based word extraction (`page.get_text('words')`) to avoid
table-cell glyph reordering issues.

Safety guarantees:
- Strictly positive TRY amounts only (`amountTry > 0`). Never substitutes 0.
- Version-parameterized (`--year 2026|2027`) with `--strict` SHA-256 verification
  and zero silent fallback to `2026-*` dates when `--year 2027` is selected.
- Preserves VAT basis (`INCLUSIVE`), operator code, direction, and bridge-inclusion
  mode (`STANDALONE`, `INCLUDED`, `EXTRA`) to prevent duplicate bridge+motorway billing.
- Separates U-turn / missing-entry / same-interchange diagonal penalty fares.
- Skips footnote-documented 0 TL free-flow rows (`İkitelli Kuzey-Güney`) with explicit
  provenance notes (`excludedZeroFareNotes`) instead of emitting 0.00 TL rows.
- Validates monotonic vehicle classes (1 <= 2 <= 3 <= 4 <= 5 and 6 <= 1).
- Raw PDFs stay outside Git; writes SHA-256 provenance manifest under `kaynaklar/LD-03_04/`.
"""
from __future__ import annotations

import argparse
import hashlib
import html as html_lib
import http.cookiejar
import json
import os
import re
import ssl
import sys
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import pymupdf

SOURCE_INDEX_URL = "https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx"
BASE_URL = (
    "https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/"
    "Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/"
)
CALCULATOR_URL = "https://vatandas.kgm.gov.tr/Toll"
CALCULATOR_GET_TOLLS_URL = "https://vatandas.kgm.gov.tr/Toll/GetTolls"

TURKISH_TARIFF_2027_VERIFIED_AT_UTC = "2026-12-31T20:03:06Z"
TURKISH_TARIFF_2027_CHECKED_UNTIL = "2027-01-01"
TURKISH_TARIFF_2026_CHECKED_UNTIL = "2026-12-31"
VAT_RATE = "0.20"

VEHICLE_CLASS_LABELS = {
    1: "1. Sınıf (Aks aralığı < 3,20 m, 2 akslı)",
    2: "2. Sınıf (Aks aralığı >= 3,20 m, 2 akslı)",
    3: "3. Sınıf (3 akslı araçlar)",
    4: "4. Sınıf (4 ve 5 akslı araçlar)",
    5: "5. Sınıf (6 ve yukarı akslı araçlar)",
    6: "6. Sınıf (Motosikletler)",
}

AMOUNT_RE = re.compile(r"^\d{1,3}(?:\.\d{3})*,\d{2}$|^\d+,\d{2}$")
CLASS_RE = re.compile(r"^[\u200b\xa0]*([1-6])[\u200b\xa0]*$")
DATE_RE = re.compile(r"(\d{2})[./](\d{2})[./](202[5-7])")
ESCALATION_TOKEN_RE = re.compile(r"^\d+,\d{3,4}$")
DISTANCE_TOKEN_RE = re.compile(r"^\d+[.,]\d{3}$")

BANNER_KEYWORDS = {
    "OTOYOLU",
    "OTOYOLLARI",
    "TARİFESİ",
    "TARİFESI",
    "ÜCRETLERİ",
    "ÜCRETLERI",
    "TABLOSU",
    "ARASI",
    "KESİMİ",
    "KESİMİ)",
    "KESİM)",
    "YILI",
    "İTİBARIYLA",
    "İTİBARİYLE",
    "GEÇERLİDİR",
    "SAAT",
    "2025",
    "2026",
    "2027",
}

CANONICAL_PLAZA_ALIASES: dict[str, str] = {
    "MERMECİLER": "MERMERCİLER",
    "MERMECILER": "MERMERCİLER",
    "KÜÇÜKILIÇLI": "KÜÇÜKKILIÇLI",
    "YUMURTALIK SERBEST B.": "YUMURTALIK SERBEST BÖLGE",
    "KARACABEY-MUSTAFAKEMAL-PAŞA-1": "KARACABEY-MUSTAFAKEMALPAŞA-1",
    "KARACABEY-MUSTAFAKEMAL-PAŞA-2": "KARACABEY-MUSTAFAKEMALPAŞA-2",
}

EXPECTED_SOURCES_BY_YEAR: dict[int, dict[str, dict[str, Any]]] = {
    2026: {
        "1-15Temmuz-FSM.pdf": {"sourceId": 1, "sha256": "432c81143779b91cb293f5993ab4ca64ec7856fd019b0e94577a266a0528df92", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "2-Osmangazi.pdf": {"sourceId": 2, "sha256": "48a76bc5e4139f6a3586f33a42fb79904b0fbfa3ba8ef8d9222ef2538da12cef", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "3-YSSKoprusu.pdf": {"sourceId": 3, "sha256": "5e894b657a03c81a844c7a277abe3453f7d2d895bf14981eeba0f4b5a718b99a", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "4-1915Canakkale.pdf": {"sourceId": 4, "sha256": "e9f623572c7b794fa121cd1b5f19143292c958ee0f2eb27aadc713abfa2758a0", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "5-AnadoluOtoyoluCamlica-Akinci.pdf": {"sourceId": 5, "sha256": "ebf4e3d7d082fa4f78ec408ac403c9e44bffb75da0cf583f2f043f3f67bce436", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "6-Izmir-Cesme.pdf": {"sourceId": 6, "sha256": "7dbc4c7fd3e0050cc9d449041dc2855936823ca996fdd3fe87f79fa2e0f705a7", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "7-Izmir-Aydin.pdf": {"sourceId": 7, "sha256": "d5de1b42eef443094081e6c66d4d12f643ce2fb3ef4b39646532b0fbcf7404f4", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "8-CukurovaOtoyoluAdana-Gaziantep.pdf": {"sourceId": 8, "sha256": "184330f8137a0bcaefa9520977cb2f0999932b4e00d7fe9ce512b436a83e98b4", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf": {"sourceId": 9, "sha256": "b4cdec4c8b1398c81e7ffa604cd897dbe226cd8b7dea45812d4d85cbeeef08e6", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "10-CukurovaOtoyoluNigde-Mersin-Adana.pdf": {"sourceId": 10, "sha256": "910102a03ca3b2df4bf4317f1a4cf10301c7b5548fc3372d0c1038b934d8d123", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "11-AvrupaOtoyoluMahmutbey-Edirne.pdf": {"sourceId": 11, "sha256": "768a03b042cd8aca5be2669f7d633429c6907bc747421d0867ba5cadf6e631db", "validFrom": "2026-01-01", "checkedUntil": "2026-12-31", "tariffVersion": "KGM_2026_01"},
        "12-Gebze-Orhangazi-Izmir.pdf": {"sourceId": 12, "sha256": "006eb48a97e90856f8545c86601bcf68b4e4d8ba0fec0311d80cc54c391af1ad", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "13-YSSKuzeyCevreYolu.pdf": {"sourceId": 13, "sha256": "6ad8fa01fad3bf77e50f8da59ba6b637b30b1207772127ed3f031654be8f87a9", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "14-KMOAvrupaKinali-Odayeri.pdf": {"sourceId": 14, "sha256": "b77f767a46564c9274b97bc7dc6cc593687fb0b3f5dc23b55f8430e08ee2061e", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "15-KMOAnadoluKurtkoy-Akyazi.pdf": {"sourceId": 15, "sha256": "4c6e5e6d3a69055c1809f3120ae3a4b63d9477f4a074366d739e0889a13a4ba9", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "16-Menemen-Aliaga-Candarli.pdf": {"sourceId": 16, "sha256": "17dd4890bd34c98eb6aadb80bdae5ee962341aba29ee4bff43d45037ba27b8bb", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "17-Ankara-Nigde.pdf": {"sourceId": 17, "sha256": "c734645dca0060073df67f649272cdcda41c73611249a5a7f30c183e7b994725", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "18-Malkara-Canakkale.pdf": {"sourceId": 18, "sha256": "5278bbd8ed2ba3f917dbf48c074495ae77ea751568c6297b3e380e1b9b1e6ab5", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "19-Aydin-Denizli.pdf": {"sourceId": 19, "sha256": "ddd3b41e586af58a7f44be574862d4ed2ee1046ac2236bf2e23287c26a866ad9", "validFrom": "2026-07-01", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_07"},
        "20-Cesmeli-KizkalesiTR.pdf": {"sourceId": 20, "sha256": "e188a67985325a05bd79687ba1624f21c4857cc9012c3719ae44630e191845d4", "validFrom": "2026-10-19", "checkedUntil": "2026-12-31", "tariffVersion": "BOT_2026_10"},
    },
    2027: {
        "1-15Temmuz-FSM.pdf": {"sourceId": 1, "sha256": "f494c51ecf460916c787ea92badc4c9041176710470c0fb3ff0511c85187ce24", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "2-Osmangazi.pdf": {"sourceId": 2, "sha256": "d9819e14586cad6c4bb7a2e33e8878fa5891963c81817266b5a9f36436b91cab", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "3-YSSKoprusu.pdf": {"sourceId": 3, "sha256": "44812bedd8c547eef33079ffd1e0266a709c46e0b00c73a296ed9f1a2a2e11c4", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "4-1915Canakkale.pdf": {"sourceId": 4, "sha256": "2cfdfedd23aa095c686e9b4218722497d762c80a98c41331604956e22bcad919", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "5-AnadoluOtoyoluCamlica-Akinci.pdf": {"sourceId": 5, "sha256": "d5d47c6d8d3b92cb2103644ab6a03b3f342e8fa567fb103a7643b56d5c0b6057", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "6-Izmir-Cesme.pdf": {"sourceId": 6, "sha256": "2145441b82a7058570b21d5304b8c1a683f232d6f3f574014d6852a9dc13afc9", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "7-Izmir-Aydin.pdf": {"sourceId": 7, "sha256": "366a009e91920a9ad498fb84d7f70611523f85ee96993b9bfe0a21cd3dfd6a89", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "8-CukurovaOtoyoluAdana-Gaziantep.pdf": {"sourceId": 8, "sha256": "4185e824a785263dab82d79a1359b82336b6ccde2974070793d545afe86a496d", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf": {"sourceId": 9, "sha256": "bdf8ba565de596d26890d1477595965694e4d8ae5bf91a146e1f5fe2a7180d26", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "10-CukurovaOtoyoluNigde-Mersin-Adana.pdf": {"sourceId": 10, "sha256": "eda60784b871b0e4aa5730372777476710a2ec3f15abda6352b2c629013da957", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "11-AvrupaOtoyoluMahmutbey-Edirne.pdf": {"sourceId": 11, "sha256": "8457eb5728ecb28ed6ec71c78c88fa9568b3fec21101f29e89569598412cff38", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "KGM_2027_01"},
        "12-Gebze-Orhangazi-Izmir.pdf": {"sourceId": 12, "sha256": "e4e9447b8386972f0fed794882e046ff6043c69b5a7cda3a9f7bcc0de382cee0", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "13-YSSKuzeyCevreYolu.pdf": {"sourceId": 13, "sha256": "f61bc2fe1bf6d41e1af1fea2affd16b7686c7a7b94d337c3d870d9a522407615", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "14-KMOAvrupaKinali-Odayeri.pdf": {"sourceId": 14, "sha256": "c55fe4624cc2c1f5d0d466b5a4ad624df1654c8a44824d64f0d2d751963d8756", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "15-KMOAnadoluKurtkoy-Akyazi.pdf": {"sourceId": 15, "sha256": "f4812822c0f697ae76b78ca8eff6da613d1838c65b2453507cd85b5837dcfd84", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "16-Menemen-Aliaga-Candarli.pdf": {"sourceId": 16, "sha256": "200f2eef05dba6eb0b48f14e1e7bb9cc5237ae62d5cdd26ed95b1eeae2654de0", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "17-Ankara-Nigde.pdf": {"sourceId": 17, "sha256": "4a8893b104bccd71e5eb0cd8c9a3bb8cf481abe985bf8d57efbb0c0968e86283", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "18-Malkara-Canakkale.pdf": {"sourceId": 18, "sha256": "a7c617f6bbacb6356072e7de70f73e54867e9e56ddec1cccea5558deaaa0c673", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "19-Aydin-Denizli.pdf": {"sourceId": 19, "sha256": "0981dade5ffb1ba0c55350e90f564e0a3c25fba6cc919cbbbe8a7228f99191e1", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
        "20-Cesmeli-KizkalesiTR.pdf": {"sourceId": 20, "sha256": "511af7ab9fc2ff9a263d900c5e77d6046f63fd0bfe2d536a48c1c2dc7bcd99e8", "validFrom": "2027-01-01", "checkedUntil": "2027-01-01", "tariffVersion": "BOT_2027_01"},
    },
}

SPECS: list[dict[str, Any]] = [
    {"file": "1-15Temmuz-FSM.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_15TEMMUZ_FSM", "corridor": "15 Temmuz Şehitler ve FSM Köprüleri", "operatorCode": "KGM", "entry": "AVRUPA/ANADOLU", "exit": "ANADOLU/AVRUPA", "isBot": False, "direction": "BIDIRECTIONAL"},
    {"file": "2-Osmangazi.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_OSMANGAZI", "corridor": "Osmangazi Köprüsü", "operatorCode": "OTOYOL_AS", "entry": "DİLOVASI", "exit": "ALTINOVA", "isBot": True, "direction": "BIDIRECTIONAL"},
    {"file": "3-YSSKoprusu.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_YSS", "corridor": "Yavuz Sultan Selim Köprüsü", "operatorCode": "ICA_YSS", "entry": "AVRUPA/ANADOLU", "exit": "ANADOLU/AVRUPA", "isBot": True, "direction": "BIDIRECTIONAL"},
    {"file": "4-1915Canakkale.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_1915CANAKKALE", "corridor": "1915 Çanakkale Köprüsü", "operatorCode": "CANAKKALE_OTOYOL", "entry": "GELİBOLU", "exit": "LAPSEKİ", "isBot": True, "direction": "BIDIRECTIONAL"},
    {"file": "5-AnadoluOtoyoluCamlica-Akinci.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O4_ANADOLU", "corridor": "Anadolu Otoyolu (Çamlıca - Akıncı)", "operatorCode": "KGM", "isBot": False, "highwayId": 10},
    {"file": "6-Izmir-Cesme.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O32_IZMIR_CESME", "corridor": "İzmir - Çeşme Otoyolu", "operatorCode": "KGM", "isBot": False, "highwayId": 60},
    {"file": "7-Izmir-Aydin.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O31_IZMIR_AYDIN", "corridor": "İzmir - Aydın Otoyolu", "operatorCode": "KGM", "isBot": False, "highwayId": 50},
    {"file": "8-CukurovaOtoyoluAdana-Gaziantep.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O52_ADANA_GAZIANTEP", "corridor": "Çukurova Otoyolu (Adana Doğu - Gaziantep Batı)", "operatorCode": "KGM", "isBot": False, "highwayId": 31},
    {"file": "9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O52_GAZIANTEP_SANLIURFA", "corridor": "Çukurova Otoyolu (Gaziantep Doğu - Şanlıurfa)", "operatorCode": "KGM", "isBot": False, "highwayId": 36},
    {"file": "10-CukurovaOtoyoluNigde-Mersin-Adana.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O51_NIGDE_MERSIN_ADANA", "corridor": "Çukurova Otoyolu (Niğde - Mersin - Adana Batı)", "operatorCode": "KGM", "isBot": False, "highwayId": 40},
    {"file": "11-AvrupaOtoyoluMahmutbey-Edirne.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O3_AVRUPA", "corridor": "Avrupa Otoyolu (Mahmutbey - Edirne)", "operatorCode": "KGM", "isBot": False, "highwayId": 20},
    {"file": "12-Gebze-Orhangazi-Izmir.pdf", "kind": "SPLIT_BOT_O5", "corridorCode": "TR_O5_GEBZE_IZMIR", "corridor": "Gebze - Orhangazi - İzmir Otoyolu", "operatorCode": "OTOYOL_AS", "isBot": True, "bridgeCode": "TR_B_OSMANGAZI"},
    {"file": "13-YSSKuzeyCevreYolu.pdf", "kind": "YSS_KMO", "corridorCode": "TR_O7_KMO_YSS", "corridor": "Kuzey Çevre Otoyolu (YSS Köprüsü Dahil)", "operatorCode": "ICA_YSS", "isBot": True, "bridgeCode": "TR_B_YSS"},
    {"file": "14-KMOAvrupaKinali-Odayeri.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O7_KMO_AVRUPA", "corridor": "Kuzey Marmara Otoyolu (Avrupa: Kınalı - Odayeri)", "operatorCode": "KMO_AVRUPA", "isBot": True},
    {"file": "15-KMOAnadoluKurtkoy-Akyazi.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O7_KMO_ANADOLU", "corridor": "Kuzey Marmara Otoyolu (Anadolu: Kurtköy - Akyazı)", "operatorCode": "KMO_ANADOLU", "isBot": True},
    {"file": "16-Menemen-Aliaga-Candarli.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O33_MENEMEN_CANDARLI", "corridor": "Menemen - Aliağa - Çandarlı Otoyolu", "operatorCode": "IZMIR_OTOYOL_MAC", "isBot": True},
    {"file": "17-Ankara-Nigde.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O21_ANKARA_NIGDE", "corridor": "Ankara - Niğde Otoyolu", "operatorCode": "ERG_ANKARA_NIGDE", "isBot": True},
    {"file": "18-Malkara-Canakkale.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O6_MALKARA_CANAKKALE", "corridor": "Malkara - Çanakkale Otoyolu (1915 Köprüsü Dahil)", "operatorCode": "CANAKKALE_OTOYOL", "isBot": True, "bridgeCode": "TR_B_1915CANAKKALE"},
    {"file": "19-Aydin-Denizli.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O31_AYDIN_DENIZLI", "corridor": "Aydın - Denizli Otoyolu", "operatorCode": "FERNAS_AYDIN_DENIZLI", "isBot": True},
    {"file": "20-Cesmeli-KizkalesiTR.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O51_CESMELI_KIZKALESI", "corridor": "Çeşmeli - Kızkalesi Otoyolu", "operatorCode": "CESMELI_KIZKALESI", "isBot": True},
]

# Representative 7-highway calculator cross-check pairs (entries verified to exist on vatandas.kgm.gov.tr/Toll)
CALCULATOR_CROSS_CHECK_CANDIDATES: list[dict[str, Any]] = [
    {"highwayId": 10, "sourceDocument": "5-AnadoluOtoyoluCamlica-Akinci.pdf", "corridorCode": "TR_O4_ANADOLU", "entryPlaza": "AKINCI", "exitPlaza": "ANADOLU (ÇAMLICA)"},
    {"highwayId": 10, "sourceDocument": "5-AnadoluOtoyoluCamlica-Akinci.pdf", "corridorCode": "TR_O4_ANADOLU", "entryPlaza": "GEBZE", "exitPlaza": "ORHANLI"},
    {"highwayId": 20, "sourceDocument": "11-AvrupaOtoyoluMahmutbey-Edirne.pdf", "corridorCode": "TR_O3_AVRUPA", "entryPlaza": "EDİRNE", "exitPlaza": "MAHMUTBEY"},
    {"highwayId": 20, "sourceDocument": "11-AvrupaOtoyoluMahmutbey-Edirne.pdf", "corridorCode": "TR_O3_AVRUPA", "entryPlaza": "ÇERKEZKÖY", "exitPlaza": "KÜÇÜKKILIÇLI"},
    {"highwayId": 31, "sourceDocument": "8-CukurovaOtoyoluAdana-Gaziantep.pdf", "corridorCode": "TR_O52_ADANA_GAZIANTEP", "entryPlaza": "GAZİANTEP BATI ALIN", "exitPlaza": "ADANA DOĞU ALIN"},
    {"highwayId": 36, "sourceDocument": "9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf", "corridorCode": "TR_O52_GAZIANTEP_SANLIURFA", "entryPlaza": "ŞANLIURFA", "exitPlaza": "GAZİANTEP DOĞU"},
    {"highwayId": 40, "sourceDocument": "10-CukurovaOtoyoluNigde-Mersin-Adana.pdf", "corridorCode": "TR_O51_NIGDE_MERSIN_ADANA", "entryPlaza": "MERSİN ALIN", "exitPlaza": "NİĞDE GÜNEY"},
    {"highwayId": 40, "sourceDocument": "10-CukurovaOtoyoluNigde-Mersin-Adana.pdf", "corridorCode": "TR_O51_NIGDE_MERSIN_ADANA", "entryPlaza": "TARSUS", "exitPlaza": "NİĞDE GÜNEY"},
    {"highwayId": 50, "sourceDocument": "7-Izmir-Aydin.pdf", "corridorCode": "TR_O31_IZMIR_AYDIN", "entryPlaza": "AYDIN BATI", "exitPlaza": "IŞIKKENT"},
    {"highwayId": 60, "sourceDocument": "6-Izmir-Cesme.pdf", "corridorCode": "TR_O32_IZMIR_CESME", "entryPlaza": "ÇEŞME", "exitPlaza": "SEFERİHİSAR (GÜZELBAHÇE)"},
]


def parse_tr_amount(raw: str) -> float | None:
    cleaned = (
        raw.replace("₺", "")
        .replace("TL", "")
        .replace("\xa0", "")
        .replace("\u200b", "")
        .replace("*", "")
        .strip()
    )
    if not AMOUNT_RE.fullmatch(cleaned):
        return None
    val = float(cleaned.replace(".", "").replace(",", "."))
    return round(val, 2) if val > 0 else None


def clean_text(s: str) -> str:
    return re.sub(r"[\u200b\xa0\s]+", " ", s).strip()


def tr_upper(s: str) -> str:
    return s.replace("i", "İ").replace("ı", "I").upper()


def norm_plaza(s: str) -> str:
    s = clean_text(s).replace("*", "").strip()
    s = re.sub(r"\s+\d+[.,]\d+\s*km\b", "", s, flags=re.IGNORECASE)
    s = re.sub(r"^\([^)]*-\s*[^)]*\s+(?=[A-ZÇĞİÖŞÜ])", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s*-\s*", "-", s)
    upper = tr_upper(s).strip()
    return CANONICAL_PLAZA_ALIASES.get(upper, upper)


def extract_effective_date(text: str, expected_year: int | None = None, strict: bool = True) -> str | None:
    for line in text.splitlines():
        low = line.lower()
        if "geçerli" in low or "itibarıyla" in low or "itibariyla" in low or "itibaren" in low:
            if "2022" in line or "iki yönlü" in low:
                continue
            m = DATE_RE.search(line)
            if m:
                dd, mm, yyyy = m.groups()
                parsed = f"{yyyy}-{mm}-{dd}"
                if expected_year is not None and int(yyyy) != expected_year:
                    raise ValueError(
                        f"PDF effective date {parsed} does not match expected year {expected_year}"
                    )
                return parsed
    return None


def load_or_fetch_pdf(
    filename: str,
    pdf_dir: Path,
    year: int,
    allow_fetch: bool,
    ctx: ssl.SSLContext,
) -> tuple[bytes, str | None, str]:
    expected_map = EXPECTED_SOURCES_BY_YEAR[year]
    if filename not in expected_map:
        raise ValueError(f"Unexpected tariff document: {filename}")
    cache_path = pdf_dir / filename
    meta_path = pdf_dir / f"{filename}.meta.json"
    if cache_path.is_file():
        data = cache_path.read_bytes()
        lm = None
        if meta_path.is_file():
            try:
                lm = json.loads(meta_path.read_text(encoding="utf-8")).get("lastModified")
            except Exception:
                lm = None
        return data, lm, hashlib.sha256(data).hexdigest()

    if not allow_fetch:
        raise FileNotFoundError(
            f"Missing PDF {cache_path} (pass --fetch only when authorized to download from kgm.gov.tr)"
        )

    allowed_urls = {f"{BASE_URL}{k}" for k in expected_map}
    url = f"{BASE_URL}{filename}"
    if url not in allowed_urls:
        raise ValueError(f"Refusing non-allowlisted URL: {url}")

    class RejectRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args: Any, **kwargs: Any) -> None:
            return None

    req = urllib.request.Request(url, headers={"User-Agent": "FreightOS-LD03/2.0"})
    client = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx), RejectRedirect())
    with client.open(req, timeout=25) as resp:
        data = resp.read()
        lm_raw = resp.headers.get("Last-Modified")
    lm_iso = None
    if lm_raw:
        try:
            lm_iso = parsedate_to_datetime(lm_raw).isoformat()
        except Exception:
            lm_iso = None
    pdf_dir.mkdir(parents=True, exist_ok=True)
    cache_path.write_bytes(data)
    meta_path.write_text(json.dumps({"lastModified": lm_iso, "url": url}), encoding="utf-8")
    return data, lm_iso, hashlib.sha256(data).hexdigest()


@dataclass
class PdfWord:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) / 2.0

    @property
    def yc(self) -> float:
        return (self.y0 + self.y1) / 2.0


def page_words(
    page: pymupdf.Page,
    x_min: float = 0.0,
    x_max: float = 1e9,
    y_min: float = 0.0,
    y_max: float = 1e9,
) -> list[PdfWord]:
    out: list[PdfWord] = []
    for w in page.get_text("words"):
        x0, y0, x1, y1, txt = float(w[0]), float(w[1]), float(w[2]), float(w[3]), clean_text(str(w[4]))
        if not txt:
            continue
        xc = (x0 + x1) / 2.0
        yc = (y0 + y1) / 2.0
        if x_min <= xc <= x_max and y_min <= yc <= y_max:
            out.append(PdfWord(x0, y0, x1, y1, txt))
    return out


def cluster_rows(words: list[PdfWord], y_tol: float = 4.0) -> list[list[PdfWord]]:
    if not words:
        return []
    ordered = sorted(words, key=lambda w: (w.yc, w.x0))
    rows: list[list[PdfWord]] = [[ordered[0]]]
    for w in ordered[1:]:
        if abs(w.yc - rows[-1][0].yc) <= y_tol:
            rows[-1].append(w)
        else:
            rows.append([w])
    for r in rows:
        r.sort(key=lambda w: w.x0)
    return rows


def detect_class_column_x(words: list[PdfWord]) -> float | None:
    """Find the x-center of the 'SINIF' / 'ARAÇ SINIFI' column."""
    candidates: list[float] = []
    for w in words:
        up = tr_upper(w.text)
        if up in ("SINIF", "SINIFI"):
            candidates.append(w.xc)
    if candidates:
        best_x = None
        best_cnt = 0
        for cx in candidates:
            cnt = sum(1 for w in words if abs(w.xc - cx) < 18 and CLASS_RE.fullmatch(w.text))
            if cnt > best_cnt:
                best_cnt = cnt
                best_x = cx
        if best_x is not None and best_cnt >= 6:
            return best_x
    buckets: dict[int, int] = {}
    for w in words:
        if CLASS_RE.fullmatch(w.text):
            b = round(w.xc / 6) * 6
            buckets[b] = buckets.get(b, 0) + 1
    if buckets:
        top_b, top_c = max(buckets.items(), key=lambda kv: kv[1])
        if top_c >= 6:
            return float(top_b)
    return None


def detect_data_columns(
    class_rows: list[tuple[float, int, list[PdfWord]]],
    class_x: float,
) -> tuple[list[float], list[float]]:
    """
    Cluster right-aligned x1 positions of money tokens to the right of SINIF,
    and compute empirical x-center (`col_xcs`) for each column from its data tokens.
    Returns (col_x1s, col_xcs).
    """
    tokens: list[PdfWord] = []
    for _y, _cls, row_words in class_rows:
        for w in row_words:
            if w.x0 > class_x + 4 and parse_tr_amount(w.text) is not None:
                tokens.append(w)
    if not tokens:
        return [], []
    tokens.sort(key=lambda w: w.x1)
    xs = [w.x1 for w in tokens]
    gaps = [xs[i + 1] - xs[i] for i in range(len(xs) - 1) if xs[i + 1] - xs[i] > 2.5]
    cluster_tol = 6.0 if (gaps and min(gaps) < 22.0) else 12.0
    clusters: list[list[PdfWord]] = [[tokens[0]]]
    for w in tokens[1:]:
        if w.x1 - clusters[-1][-1].x1 <= cluster_tol:
            clusters[-1].append(w)
        else:
            clusters.append([w])
    col_x1s = [sum(w.x1 for w in c) / len(c) for c in clusters]
    col_xcs = [sum(w.xc for w in c) / len(c) for c in clusters]
    return col_x1s, col_xcs


def _is_banner_or_noise_word(text: str) -> bool:
    up = tr_upper(text)
    if up in ("ÇIKIŞ", "GİŞELERİ", "GİŞELERI", "SINIF", "SINIFI", "İSTASYON", "GİRİŞ", "GIRIŞ", "KM"):
        return True
    if up in BANNER_KEYWORDS:
        return True
    if ESCALATION_TOKEN_RE.fullmatch(text) or DISTANCE_TOKEN_RE.fullmatch(text):
        return True
    if text in ("1,", "2783", "2549"):
        return True
    return False


def _is_banner_row(row_words: list[PdfWord]) -> bool:
    if not row_words:
        return False
    tokens = [tr_upper(w.text) for w in row_words]
    joined = " ".join(tokens)
    if any(k in tokens for k in ("TARİFESİ", "TARİFESI", "TABLOSU", "OTOYOLU", "OTOYOLLARI", "KESİMİ", "KESİMİ)", "KESİM)", "YILI", "İTİBARIYLA", "İTİBARİYLE")):
        return True
    if any(ESCALATION_TOKEN_RE.fullmatch(w.text) for w in row_words):
        return True
    if "1," in tokens and any(t in tokens for t in ("2783", "2549")):
        return True
    if re.search(r"\b202[5-7]\b", joined) and any(k in joined for k in ("YILI", "ÜCRET", "TARİFE", "İTİBAR", "GEÇERLİ", "KULU-KIRIKKALE" if False else "ARASI", "OTOYOL")):
        return True
    # Only a bare year + title words above table
    if re.search(r"\b202[5-7]\b", joined) and "1915" not in joined:
        return True
    return False


def assign_header_labels(
    words: list[PdfWord],
    col_x1s: list[float],
    col_xcs: list[float],
    first_row_y: float,
    y_min: float,
    class_x: float,
) -> tuple[list[str], float]:
    """
    Assign each header phrase above the first class row to its column using
    banner-anchored y bounds, horizontal phrase grouping, and column x-center proximity.
    Returns (labels, header_anchor_y).
    """
    if not col_x1s:
        return [], first_row_y

    # Locate SINIF / İSTASYON anchor just above first_row_y
    anchor_candidates = [
        w for w in words
        if max(y_min, first_row_y - 55.0) <= w.yc < first_row_y - 1.0
        and w.x0 <= class_x + 25.0
        and tr_upper(w.text) in ("SINIF", "SINIFI", "İSTASYON")
    ]
    anchor_y = min(w.yc for w in anchor_candidates) if anchor_candidates else (first_row_y - 24.0)

    # Identify banner rows above the table and clamp header_y_min below them
    candidate_zone = [
        w for w in words
        if max(y_min, first_row_y - 75.0) <= w.yc <= first_row_y - 2.0
    ]
    banner_max_y = y_min - 10.0
    for r in cluster_rows(candidate_zone, y_tol=2.8):
        if r[0].yc <= anchor_y + 1.0 and _is_banner_row(r):
            banner_max_y = max(banner_max_y, max(w.y1 for w in r))

    header_y_min = max(y_min, anchor_y - 7.0, first_row_y - 40.0, banner_max_y + 1.5)
    header_y_max = first_row_y - 2.5

    hdr_words = [
        w for w in words
        if header_y_min <= w.yc <= header_y_max
        and w.x0 > class_x + 4
        and not _is_banner_or_noise_word(w.text)
        and parse_tr_amount(w.text) is None
    ]

    gaps = [col_xcs[i + 1] - col_xcs[i] for i in range(len(col_xcs) - 1)]
    min_gap = min(gaps) if gaps else 40.0
    med_gap = sorted(gaps)[len(gaps) // 2] if gaps else 40.0

    # Group horizontally adjacent words on the same y-line into phrases so multi-word
    # station headers (e.g. "KMO AKYAZI", "İZMİT KUZEY") match their column center cleanly.
    phrase_gap_limit = min(3.5, max(1.8, min_gap * 0.20))
    max_phrase_span = max(24.0, med_gap * 1.15)
    hdr_rows = cluster_rows(hdr_words, y_tol=2.5)
    phrases: list[tuple[float, float, float, str]] = []  # (yc, x0, xc, text)
    for r in hdr_rows:
        cur_group: list[PdfWord] = [r[0]]
        for w in r[1:]:
            gap = w.x0 - cur_group[-1].x1
            span = w.x1 - cur_group[0].x0
            if gap <= phrase_gap_limit and span <= max_phrase_span:
                cur_group.append(w)
            else:
                gx0 = cur_group[0].x0
                gx1 = cur_group[-1].x1
                gyc = sum(p.yc for p in cur_group) / len(cur_group)
                phrases.append((gyc, gx0, (gx0 + gx1) / 2.0, clean_text(" ".join(p.text for p in cur_group))))
                cur_group = [w]
        gx0 = cur_group[0].x0
        gx1 = cur_group[-1].x1
        gyc = sum(p.yc for p in cur_group) / len(cur_group)
        phrases.append((gyc, gx0, (gx0 + gx1) / 2.0, clean_text(" ".join(p.text for p in cur_group))))

    col_buckets: list[list[tuple[float, float, str]]] = [[] for _ in col_xcs]
    for gyc, gx0, gxc, gtxt in phrases:
        best_i = min(range(len(col_xcs)), key=lambda i: abs(col_xcs[i] - gxc))
        if abs(col_xcs[best_i] - gxc) <= med_gap * 0.90:
            col_buckets[best_i].append((gyc, gx0, gtxt))

    labels: list[str] = []
    for i, bucket in enumerate(col_buckets):
        bucket.sort(key=lambda item: (round(item[0] / 3.0), item[1]))
        txt = clean_text(" ".join(item[2] for item in bucket))
        labels.append(txt if txt else f"PLAZA_{i + 1}")
    return labels, anchor_y


def parse_matrix_region(
    page: pymupdf.Page,
    *,
    x_min: float = 0.0,
    x_max: float = 1e9,
    y_min: float = 0.0,
    y_max: float = 1e9,
    is_triangular: bool = False,
    min_y_gap_for_group: float = 1.0,
) -> tuple[list[str], list[tuple[str, dict[int, list[float | None]]]], list[str]]:
    """
    Generic coordinate-based toll matrix parser.
    Returns (column_headers, [(entry_plaza, {cls: [amt_per_col]})], warnings).
    """
    warnings: list[str] = []
    words = page_words(page, x_min, x_max, y_min, y_max)
    class_x = detect_class_column_x(words)
    if class_x is None:
        return [], [], ["NO_CLASS_COLUMN_DETECTED"]

    rows = cluster_rows(words, y_tol=3.2)
    class_rows: list[tuple[float, int, list[PdfWord]]] = []
    for r in rows:
        cls_tokens = [w for w in r if abs(w.xc - class_x) < 18 and CLASS_RE.fullmatch(w.text)]
        if len(cls_tokens) == 1:
            m = CLASS_RE.fullmatch(cls_tokens[0].text)
            assert m is not None
            amt_count = sum(1 for w in r if w.x0 > class_x + 4 and parse_tr_amount(w.text) is not None)
            if amt_count >= 1:
                class_rows.append((cls_tokens[0].yc, int(m.group(1)), r))

    if len(class_rows) < 6:
        return [], [], [f"INSUFFICIENT_CLASS_ROWS:{len(class_rows)}"]

    blocks: list[list[tuple[float, int, list[PdfWord]]]] = []
    cur: list[tuple[float, int, list[PdfWord]]] = []
    for cr in class_rows:
        if cr[1] == 1 and cur:
            blocks.append(cur)
            cur = [cr]
        else:
            cur.append(cr)
    if cur:
        blocks.append(cur)
    valid_blocks = [b for b in blocks if [r[1] for r in b] == [1, 2, 3, 4, 5, 6]]
    if not valid_blocks:
        return [], [], [f"NO_VALID_1_TO_6_BLOCKS:got={[[r[1] for r in b] for b in blocks[:5]]}"]

    all_block_rows = [r for b in valid_blocks for r in b]
    col_x1s, col_xcs = detect_data_columns(all_block_rows, class_x)
    if not col_x1s:
        return [], [], ["NO_AMOUNT_COLUMNS_DETECTED"]

    first_row_y = valid_blocks[0][0][0]
    col_headers, anchor_y = assign_header_labels(
        words, col_x1s, col_xcs, first_row_y, y_min, class_x
    )

    # Locate left-side table header anchor ("İSTASYON" / "Giriş") to protect bi == 0 left labels
    left_header_tokens = [
        w for w in words
        if max(y_min, first_row_y - 55.0) <= w.yc < first_row_y - 1.0
        and w.x1 < class_x + 5.0
        and tr_upper(w.text) in ("İSTASYON", "GİRİŞ", "GIRIŞ", "ÇIKIŞ")
    ]
    left_anchor_y = max(w.yc for w in left_header_tokens) if left_header_tokens else anchor_y

    row_step = abs(valid_blocks[0][1][0] - valid_blocks[0][0][0]) if len(valid_blocks[0]) > 1 else 10.0

    entries: list[tuple[str, dict[int, list[float | None]]]] = []
    for bi, b in enumerate(valid_blocks):
        if bi > 0:
            prev_last_y = valid_blocks[bi - 1][-1][0]
            by_min = prev_last_y + row_step * 0.35
        else:
            by_min = max(y_min, left_anchor_y + 2.0, b[0][0] - row_step * 2.5)
        by_max = b[-1][0] + row_step * 0.55

        label_words = [
            w for w in words
            if w.x1 < class_x - 4
            and by_min <= w.yc <= by_max
            and tr_upper(w.text) not in ("GİRİŞ", "GİŞELERİ", "GİŞELERI", "İSTASYON", "GIRIŞ")
            and not tr_upper(w.text).startswith("ÜCRET")
            and not tr_upper(w.text).startswith("NOT:")
            and not re.fullmatch(r"\d+[.,]\d+", w.text)
            and w.text.lower() != "km"
            and w.x0 > x_min + 2
        ]
        # Exclude vertical rotated "GİRİŞ GİŞELERİ" far-left margin column in #12 if present
        label_words = [
            w for w in label_words
            if not (w.x0 < x_min + 42 and tr_upper(w.text) in ("GİRİŞ", "GİŞELERİ", "GİŞELERI"))
        ]
        label_words.sort(key=lambda w: (round(w.yc / 3), w.x0))
        entry_label = clean_text(" ".join(w.text for w in label_words))
        if not entry_label:
            warnings.append(f"MISSING_LEFT_LABEL:block={bi}")
            entry_label = col_headers[bi] if bi < len(col_headers) else f"ENTRY_{bi + 1}"

        # Bug #1 fix: NEVER overwrite left-side entry_label with col_headers[bi] in triangular matrices!

        matrix_by_cls: dict[int, list[float | None]] = {}
        col_gaps = [col_x1s[i + 1] - col_x1s[i] for i in range(len(col_x1s) - 1)]
        col_tol = min(14.0, (sorted(col_gaps)[0] * 0.48) if col_gaps else 14.0)
        for _y, cls, r_words in b:
            vals: list[float | None] = [None] * len(col_x1s)
            for w in r_words:
                if w.x0 <= class_x + 4:
                    continue
                amt = parse_tr_amount(w.text)
                if amt is None:
                    continue
                best_ci = min(range(len(col_x1s)), key=lambda i: abs(col_x1s[i] - w.x1))
                if abs(col_x1s[best_ci] - w.x1) <= max(6.0, col_tol):
                    vals[best_ci] = amt
            matrix_by_cls[cls] = vals
        entries.append((entry_label, matrix_by_cls))

    return col_headers, entries, warnings


def parse_bridge_pdf(pdf_bytes: bytes, expected_year: int | None = None, strict: bool = True) -> tuple[dict[int, float], str | None]:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    full_text = "\n".join(p.get_text("text") for p in doc)
    eff = extract_effective_date(full_text, expected_year=expected_year, strict=strict)
    words = page_words(doc[0])
    rows = cluster_rows(words, y_tol=4.5)
    result: dict[int, float] = {}
    for r in rows:
        cls_w = next((w for w in r if CLASS_RE.fullmatch(w.text)), None)
        if not cls_w:
            continue
        m = CLASS_RE.fullmatch(cls_w.text)
        assert m is not None
        cls = int(m.group(1))
        if cls in result:
            continue
        amts = [parse_tr_amount(w.text) for w in r if w.x0 > cls_w.x1 and parse_tr_amount(w.text) is not None]
        if amts:
            result[cls] = amts[0]
    return result, eff


def parse_yss_freeflow_table(page: pymupdf.Page) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Parse Table 2 of 13-YSSKuzeyCevreYolu.pdf (Serbest Geçiş Sistemi Alanı Ücretlendirme Tablosu).
    - Merges multi-line left-column station labels (`Başakşehir` + `Güney` -> `Başakşehir Güney`).
    - Skips 0 TL footnote rows (`İkitelli Kuzey - Güney`) with explicit provenance notes instead
      of emitting 0.00 TL rows or dropping `Başakşehir Güney`.
    Returns (valid_rows, excluded_zero_fare_notes).
    """
    words = page_words(page)
    anchor = next((w for w in words if "SERBEST" in tr_upper(w.text) and w.yc > 350), None)
    if not anchor:
        return [], []
    # Stop above footer notes (`* İkitelli...` / `* Ücretlere...`)
    footer_candidates = [w.yc for w in words if w.yc > anchor.yc + 20 and w.text.startswith("*")]
    y_limit = min(footer_candidates) - 2.0 if footer_candidates else 1e9
    sub = [w for w in words if anchor.yc + 10 < w.yc < y_limit]
    rows = cluster_rows(sub, y_tol=3.0)

    # Identify all data rows (either 6 positive amounts OR 6 explicit "0" values for footnote-skipped rows)
    data_rows: list[tuple[float, str, list[float], bool]] = []
    for r in rows:
        pos_amts: list[float] = []
        zero_cnt = 0
        for w in r:
            if w.x0 < 140:
                continue
            amt = parse_tr_amount(w.text)
            if amt is not None:
                pos_amts.append(amt)
            elif w.text.strip() in ("0", "0,00"):
                zero_cnt += 1
        if len(pos_amts) == 6 or zero_cnt == 6:
            dir_words = [w.text for w in r if 95 <= w.x0 < 148]
            dir_str = clean_text(" ".join(dir_words))
            if "Güney - Kuzey" in dir_str:
                direction = "SOUTH_TO_NORTH"
            elif "Kuzey - Güney" in dir_str:
                direction = "NORTH_TO_SOUTH"
            else:
                direction = "BIDIRECTIONAL"
            data_rows.append((r[0].yc, direction, pos_amts, zero_cnt == 6))

    # Left-column station words (`x0 < 95`, below table header "İstasyon Yön 1 2 3 4 5 6")
    header_y = next((r[0].yc for r in rows if any(tr_upper(w.text) == "İSTASYON" for w in r)), anchor.yc + 12)
    station_words = [w for w in sub if w.x0 < 95 and w.yc > header_y + 3.0]
    row_station_buckets: list[list[PdfWord]] = [[] for _ in data_rows]
    for sw in station_words:
        if not data_rows:
            continue
        best_i = min(range(len(data_rows)), key=lambda i: abs(data_rows[i][0] - sw.yc))
        if abs(data_rows[best_i][0] - sw.yc) <= 6.5:
            row_station_buckets[best_i].append(sw)

    # Extract footnote text for provenance if present
    footnote_words = [
        w for w in words
        if w.yc >= y_limit and w.yc <= y_limit + 35
    ]
    footnote_lines: list[str] = []
    for fr in cluster_rows(footnote_words, y_tol=3.0):
        line_txt = clean_text(" ".join(w.text for w in fr))
        if "İKİTELLİ" in tr_upper(line_txt):
            footnote_lines.append(line_txt)
    footnote_reason = footnote_lines[0] if footnote_lines else (
        "* İkitelli Kavşağı'nda (Kuzey - Güney) yönünde çıkış bulunmadığı için, bu kısma ait ücretlendirme, "
        "Başakşehir Güney (Kuzey - Güney) istasyonunda yapılmaktadır."
    )

    out: list[dict[str, Any]] = []
    excluded_notes: list[dict[str, Any]] = []
    for i, (_yc, direction, pos_amts, is_zero_row) in enumerate(data_rows):
        b = row_station_buckets[i]
        b.sort(key=lambda w: (round(w.yc / 2.5), w.x0))
        plaza = clean_text(" ".join(w.text for w in b))
        if not plaza:
            continue
        if is_zero_row:
            excluded_notes.append({
                "sourceDocument": "13-YSSKuzeyCevreYolu.pdf",
                "corridorCode": "TR_O7_KMO_YSS",
                "plaza": norm_plaza(plaza),
                "direction": direction,
                "reasonCode": "zeroFareFootnoteSkipped",
                "footnote": footnote_reason,
            })
            continue
        out.append({
            "plaza": norm_plaza(plaza),
            "direction": direction,
            "amounts": {c + 1: pos_amts[c] for c in range(6)},
        })
    return out, excluded_notes


def make_tariff_row(
    *,
    spec: dict[str, Any],
    url: str,
    lm_iso: str | None,
    sha: str,
    eff_year: int,
    eff_from: str,
    eff_to: str | None,
    checked_until: str,
    tariff_version: str,
    entry_plaza: str,
    exit_plaza: str,
    cls: int,
    amount: float,
    direction: str = "BIDIRECTIONAL",
    bridge_mode: str = "STANDALONE",
    included_bridge_code: str | None = None,
    is_full_corridor: bool = False,
    is_uturn_penalty: bool = False,
    corridor_override: str | None = None,
) -> dict[str, Any]:
    if amount <= 0:
        raise ValueError(f"Non-positive tariff amount {amount} for {spec['file']} {entry_plaza}->{exit_plaza} C{cls}")
    return {
        "sourceDocument": spec["file"],
        "sourceUrl": url,
        "sourceLastModified": lm_iso,
        "sourceSha256": sha,
        "corridorCode": spec["corridorCode"],
        "corridorName": corridor_override or spec["corridor"],
        "operatorCode": spec["operatorCode"],
        "entryPlaza": norm_plaza(entry_plaza),
        "exitPlaza": norm_plaza(exit_plaza),
        "direction": direction,
        "vehicleClass": cls,
        "vehicleClassLabel": VEHICLE_CLASS_LABELS[cls],
        "amountTry": round(float(amount), 2),
        "taxBasis": "INCLUSIVE",
        "vatRate": VAT_RATE,
        "effectiveYear": eff_year,
        "effectiveFrom": eff_from,
        "effectiveTo": eff_to,
        "checkedUntil": checked_until,
        "tariffVersion": tariff_version,
        "isBotConcession": bool(spec["isBot"]),
        "bridgeIncludedMode": bridge_mode,
        "includedBridgeCode": included_bridge_code,
        "isFullCorridor": is_full_corridor,
        "isUTurnPenalty": is_uturn_penalty,
        "verificationLevel": "OFFICIAL_PDF_PARSED",
    }


def check_monotonic(amounts: dict[int, float]) -> bool:
    if len(amounts) < 6:
        return False
    return (
        amounts[1] <= amounts[2] <= amounts[3] <= amounts[4] <= amounts[5]
        and amounts[6] <= amounts[1]
    )


def _page_has_matrix_content(page: pymupdf.Page) -> bool:
    words = page_words(page)
    amt_count = sum(1 for w in words if parse_tr_amount(w.text) is not None)
    return amt_count >= 6 and detect_class_column_x(words) is not None


def run_calculator_cross_check(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Query live vatandas.kgm.gov.tr/Toll for the 7 public KGM highways and compare against parsed PDF rows."""
    row_lookup: dict[tuple[str, str, str, int], float] = {}
    for r in rows:
        if r.get("isUTurnPenalty"):
            continue
        k = (r["corridorCode"], norm_plaza(r["entryPlaza"]), norm_plaza(r["exitPlaza"]), int(r["vehicleClass"]))
        row_lookup[k] = float(r["amountTry"])
        if r["direction"] == "BIDIRECTIONAL":
            rev = (r["corridorCode"], norm_plaza(r["exitPlaza"]), norm_plaza(r["entryPlaza"]), int(r["vehicleClass"]))
            row_lookup.setdefault(rev, float(r["amountTry"]))

    ctx = ssl.create_default_context()
    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx), urllib.request.HTTPCookieProcessor(cj))
    results: list[dict[str, Any]] = []
    checked_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    try:
        req = urllib.request.Request(CALCULATOR_URL, headers={"User-Agent": "FreightOS-Wave1-Verifier/1.0"})
        with opener.open(req, timeout=20) as resp:
            page_html = resp.read().decode("utf-8", errors="replace")
        m_tok = re.search(r'name="__RequestVerificationToken"[^>]*value="([^"]+)"', page_html)
        if not m_tok:
            return [{"status": "UNAVAILABLE", "reason": "CSRF_TOKEN_NOT_FOUND", "checkedAtUtc": checked_at}]
        token = m_tok.group(1)

        tolls_by_hw: dict[int, list[str]] = {}
        for hid in sorted({c["highwayId"] for c in CALCULATOR_CROSS_CHECK_CANDIDATES}):
            post_body = urllib.parse.urlencode({"highwayId": str(hid)}).encode("utf-8")
            r_tolls = urllib.request.Request(
                CALCULATOR_GET_TOLLS_URL,
                data=post_body,
                headers={
                    "User-Agent": "FreightOS-Wave1-Verifier/1.0",
                    "Content-Type": "application/x-www-form-urlencoded",
                    "X-Requested-With": "XMLHttpRequest",
                    "RequestVerificationToken": token,
                },
                method="POST",
            )
            with opener.open(r_tolls, timeout=20) as resp:
                tolls_by_hw[hid] = json.loads(resp.read().decode("utf-8"))

        for cand in CALCULATOR_CROSS_CHECK_CANDIDATES:
            hid = cand["highwayId"]
            hw_tolls = tolls_by_hw.get(hid, [])
            # Match calculator option preserving exact trailing whitespace if any
            ent_opt = next((t for t in hw_tolls if norm_plaza(t) == norm_plaza(cand["entryPlaza"])), cand["entryPlaza"])
            ext_opt = next((t for t in hw_tolls if norm_plaza(t) == norm_plaza(cand["exitPlaza"])), cand["exitPlaza"])
            for cls in (1, 4, 5):
                pdf_amt = row_lookup.get((cand["corridorCode"], norm_plaza(cand["entryPlaza"]), norm_plaza(cand["exitPlaza"]), cls))
                form_body = urllib.parse.urlencode({
                    "HighwayId": str(hid),
                    "EntranceTollId": ent_opt,
                    "ExitTollId": ext_opt,
                    "SinifId": str(cls),
                    "__RequestVerificationToken": token,
                }).encode("utf-8")
                r_calc = urllib.request.Request(
                    CALCULATOR_URL,
                    data=form_body,
                    headers={
                        "User-Agent": "FreightOS-Wave1-Verifier/1.0",
                        "Content-Type": "application/x-www-form-urlencoded",
                        "Referer": CALCULATOR_URL,
                    },
                    method="POST",
                )
                with opener.open(r_calc, timeout=20) as resp:
                    res_html = html_lib.unescape(resp.read().decode("utf-8", errors="replace"))
                m_new_tok = re.search(r'name="__RequestVerificationToken"[^>]*value="([^"]+)"', res_html)
                if m_new_tok:
                    token = m_new_tok.group(1)
                msg_m = re.search(
                    r'([A-ZÇĞİÖŞÜ0-9().\-\s]+?\sile\s+[A-ZÇĞİÖŞÜ0-9().\-\s]+?\s+arasındaki[^<\n]+)',
                    res_html,
                    re.I,
                )
                raw_msg = clean_text(msg_m.group(1)) if msg_m else "UNPARSEABLE_RESPONSE"
                amt_m = re.search(r"(\d+(?:[.,]\d+)?)\s*TL", raw_msg)
                calc_amt = round(float(amt_m.group(1).replace(",", ".")), 2) if amt_m else None
                results.append({
                    "highwayId": hid,
                    "sourceDocument": cand["sourceDocument"],
                    "corridorCode": cand["corridorCode"],
                    "entryPlaza": norm_plaza(cand["entryPlaza"]),
                    "exitPlaza": norm_plaza(cand["exitPlaza"]),
                    "vehicleClass": cls,
                    "pdfAmountTry": pdf_amt,
                    "calculatorAmountTry": calc_amt,
                    "matched": pdf_amt is not None and calc_amt is not None and abs(pdf_amt - calc_amt) < 0.005,
                    "checkedAtUtc": checked_at,
                    "rawMessage": raw_msg,
                })
    except Exception as exc:
        results.append({
            "status": "ERROR",
            "reason": str(exc),
            "checkedAtUtc": checked_at,
        })
    return results


def extract_tariffs(
    *,
    year: int,
    pdf_dir: Path,
    out_json: Path,
    out_manifest: Path,
    verify_sha256: bool = True,
    strict: bool = True,
    allow_fetch: bool = False,
    cross_check_calc: bool = False,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    expected_map = EXPECTED_SOURCES_BY_YEAR[year]
    ctx = ssl.create_default_context()
    all_rows: list[dict[str, Any]] = []
    manifest_docs: list[dict[str, Any]] = []
    all_excluded_zero_notes: list[dict[str, Any]] = []
    all_sample_check_rows: list[dict[str, Any]] = []
    total_mono_warnings = 0
    total_parse_warnings = 0
    sha_verified_count = 0

    for spec in SPECS:
        fname = spec["file"]
        exp = expected_map[fname]
        data, lm_iso, sha = load_or_fetch_pdf(fname, pdf_dir, year, allow_fetch, ctx)
        sha_matched = sha == exp["sha256"]
        if sha_matched:
            sha_verified_count += 1
        elif verify_sha256 or strict:
            raise ValueError(
                f"SHA-256 mismatch for {fname} (year={year}): got {sha}, expected {exp['sha256']}"
            )

        url = BASE_URL + fname
        doc = pymupdf.open(stream=data, filetype="pdf")
        full_text = "\n".join(p.get_text("text") for p in doc)

        eff_parsed = extract_effective_date(full_text, expected_year=year, strict=strict)
        if eff_parsed is None:
            if strict:
                raise ValueError(f"Could not extract effectiveFrom date from {fname} for year {year}")
            eff = exp["validFrom"]
        else:
            eff = eff_parsed

        if strict and eff != exp["validFrom"]:
            raise ValueError(f"Effective date mismatch for {fname}: parsed {eff}, expected {exp['validFrom']}")

        eff_to = "2026-12-31" if year == 2026 else None
        checked_until = exp["checkedUntil"]
        tariff_version = exp["tariffVersion"]
        verified_at_utc = TURKISH_TARIFF_2027_VERIFIED_AT_UTC if year == 2027 else None

        doc_rows: list[dict[str, Any]] = []
        doc_zero_notes: list[dict[str, Any]] = []
        plazas_seen: set[str] = set()
        mono_warnings = 0
        parse_warnings: list[str] = []

        if spec["kind"] == "BRIDGE":
            classes, b_eff = parse_bridge_pdf(data, expected_year=year, strict=strict)
            if b_eff:
                eff = b_eff
            if len(classes) != 6:
                parse_warnings.append(f"BRIDGE_CLASS_COUNT:{len(classes)}")
            if len(classes) == 6 and not check_monotonic(classes):
                mono_warnings += 1
            for cls in sorted(classes):
                doc_rows.append(
                    make_tariff_row(
                        spec=spec,
                        url=url,
                        lm_iso=lm_iso,
                        sha=sha,
                        eff_year=year,
                        eff_from=eff,
                        eff_to=eff_to,
                        checked_until=checked_until,
                        tariff_version=tariff_version,
                        entry_plaza=spec["entry"],
                        exit_plaza=spec["exit"],
                        cls=cls,
                        amount=classes[cls],
                        direction=spec.get("direction", "BIDIRECTIONAL"),
                        bridge_mode="STANDALONE",
                        included_bridge_code=spec["corridorCode"],
                        is_full_corridor=True,
                    )
                )
            plazas_seen.update([norm_plaza(spec["entry"]), norm_plaza(spec["exit"])])

        elif spec["kind"] == "TRI_MATRIX":
            for p_idx, page in enumerate(doc):
                if p_idx > 0 and not _page_has_matrix_content(page):
                    continue
                headers, entries, warns = parse_matrix_region(page, is_triangular=True)
                parse_warnings.extend([f"p{p_idx}:{w}" for w in warns])
                if not entries:
                    continue
                last_ri = len(entries) - 1
                for ri, (entry_label, by_cls) in enumerate(entries):
                    en_n = norm_plaza(entry_label)
                    plazas_seen.add(en_n)
                    # Determine populated columns for this row
                    populated_cis = [
                        ci for ci in range(len(headers))
                        if len({
                            c: by_cls[c][ci]
                            for c in range(1, 7)
                            if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                        }) == 6
                    ]
                    if not populated_cis:
                        parse_warnings.append(f"p{p_idx}:EMPTY_ROW:{en_n}")
                        continue
                    last_pop_ci = populated_cis[-1]
                    for ci in populated_cis:
                        exit_label = headers[ci]
                        ex_n = norm_plaza(exit_label)
                        plazas_seen.add(ex_n)
                        pair_amts = {c: by_cls[c][ci] for c in range(1, 7)}
                        assert all(v is not None for v in pair_amts.values())
                        clean_amts = {c: float(pair_amts[c]) for c in range(1, 7) if pair_amts[c] is not None}
                        if not check_monotonic(clean_amts):
                            mono_warnings += 1
                        # Diagonal U-turn / missing-entry penalty: exact plaza match OR rightmost triangle boundary
                        # (handles unidirectional entry-only ramps in #5 like GEBZE ORG. SAN., BATI HEREKE, BATI İZMİT)
                        is_diag = (en_n == ex_n) or (ci == last_pop_ci)
                        is_full = (ri == last_ri and ci == 0)
                        for cls in range(1, 7):
                            doc_rows.append(
                                make_tariff_row(
                                    spec=spec,
                                    url=url,
                                    lm_iso=lm_iso,
                                    sha=sha,
                                    eff_year=year,
                                    eff_from=eff,
                                    eff_to=eff_to,
                                    checked_until=checked_until,
                                    tariff_version=tariff_version,
                                    entry_plaza=en_n,
                                    exit_plaza=ex_n,
                                    cls=cls,
                                    amount=clean_amts[cls],
                                    direction="BIDIRECTIONAL",
                                    bridge_mode="STANDALONE",
                                    is_full_corridor=is_full,
                                    is_uturn_penalty=is_diag,
                                )
                            )

        elif spec["kind"] == "SQ_MATRIX":
            headers, entries, warns = parse_matrix_region(doc[0], is_triangular=False)
            parse_warnings.extend(warns)
            last_ri = len(entries) - 1
            for ri, (entry_label, by_cls) in enumerate(entries):
                en_n = norm_plaza(entry_label)
                plazas_seen.add(en_n)
                for ci, exit_label in enumerate(headers):
                    ex_n = norm_plaza(exit_label)
                    plazas_seen.add(ex_n)
                    pair_amts = {
                        c: by_cls[c][ci]
                        for c in range(1, 7)
                        if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                    }
                    if len(pair_amts) != 6:
                        continue
                    clean_amts = {c: float(pair_amts[c]) for c in range(1, 7) if pair_amts[c] is not None}
                    if not check_monotonic(clean_amts):
                        mono_warnings += 1
                    is_diag = (ri == ci) or (en_n == ex_n)
                    bridge_code = spec.get("bridgeCode")
                    includes_bridge = bool(
                        bridge_code
                        and ("1915" in en_n or "1915" in ex_n or "KÖPRÜ" in en_n or "KÖPRÜ" in ex_n)
                    )
                    is_full = (ri == 0 and ci == len(headers) - 1) or (ri == last_ri and ci == 0)
                    for cls in range(1, 7):
                        doc_rows.append(
                            make_tariff_row(
                                spec=spec,
                                url=url,
                                lm_iso=lm_iso,
                                sha=sha,
                                eff_year=year,
                                eff_from=eff,
                                eff_to=eff_to,
                                checked_until=checked_until,
                                tariff_version=tariff_version,
                                entry_plaza=en_n,
                                exit_plaza=ex_n,
                                cls=cls,
                                amount=clean_amts[cls],
                                direction="BIDIRECTIONAL",
                                bridge_mode="INCLUDED" if includes_bridge else "STANDALONE",
                                included_bridge_code=bridge_code if includes_bridge else None,
                                is_full_corridor=is_full,
                                is_uturn_penalty=is_diag,
                            )
                        )

        elif spec["kind"] == "SPLIT_BOT_O5":
            for label_sec, xmin, xmax in [
                ("Gebze - Orhangazi - İzmir (Gebze-Bursa Kesimi)", 0.0, 310.0),
                ("Gebze - Orhangazi - İzmir (Bursa-İzmir Kesimi)", 310.0, 900.0),
            ]:
                headers, entries, warns = parse_matrix_region(doc[0], x_min=xmin, x_max=xmax, is_triangular=False)
                parse_warnings.extend([f"{label_sec[:12]}:{w}" for w in warns])
                for ri, (entry_label, by_cls) in enumerate(entries):
                    en_n = norm_plaza(entry_label)
                    plazas_seen.add(en_n)
                    for ci, exit_label in enumerate(headers):
                        ex_n = norm_plaza(exit_label)
                        plazas_seen.add(ex_n)
                        pair_amts = {
                            c: by_cls[c][ci]
                            for c in range(1, 7)
                            if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                        }
                        if len(pair_amts) != 6:
                            continue
                        clean_amts = {c: float(pair_amts[c]) for c in range(1, 7) if pair_amts[c] is not None}
                        if not check_monotonic(clean_amts):
                            mono_warnings += 1
                        is_diag = en_n == ex_n
                        is_izmir_dir = "İZMİR YÖNÜ" in en_n or "İZMİR YÖNÜ" in ex_n
                        is_ist_dir = "İSTANBUL YÖNÜ" in en_n or "İSTANBUL YÖNÜ" in ex_n
                        direction = "NORTH_TO_SOUTH" if is_izmir_dir else ("SOUTH_TO_NORTH" if is_ist_dir else "BIDIRECTIONAL")
                        bridge_mode = "EXTRA" if is_izmir_dir else ("INCLUDED" if is_ist_dir else "STANDALONE")
                        included_code = spec["bridgeCode"] if (is_izmir_dir or is_ist_dir) else None
                        is_full = ri == 0 and ci == len(headers) - 1
                        for cls in range(1, 7):
                            doc_rows.append(
                                make_tariff_row(
                                    spec=spec,
                                    url=url,
                                    lm_iso=lm_iso,
                                    sha=sha,
                                    eff_year=year,
                                    eff_from=eff,
                                    eff_to=eff_to,
                                    checked_until=checked_until,
                                    tariff_version=tariff_version,
                                    entry_plaza=en_n,
                                    exit_plaza=ex_n,
                                    cls=cls,
                                    amount=clean_amts[cls],
                                    direction=direction,
                                    bridge_mode=bridge_mode,
                                    included_bridge_code=included_code,
                                    is_full_corridor=is_full,
                                    is_uturn_penalty=is_diag,
                                    corridor_override=label_sec,
                                )
                            )

        elif spec["kind"] == "YSS_KMO":
            page_words_all = page_words(doc[0])
            footer_anchor = next(
                (w for w in page_words_all if w.yc > 450 and any(k in tr_upper(w.text) for k in ("ACIKLAMALAR", "AÇIKLAMALAR", "SERBEST"))),
                None,
            )
            main_y_max = (footer_anchor.yc - 4.0) if footer_anchor else 552.0
            headers, entries, warns = parse_matrix_region(doc[0], y_max=main_y_max, is_triangular=False)
            parse_warnings.extend(warns)
            europe_plazas = {"FENERTEPE", "IŞIKLAR", "AĞAÇLI", "ODAYERİ", "USKUMRUKÖY"}
            for ri, (entry_label, by_cls) in enumerate(entries):
                en_n = norm_plaza(entry_label)
                plazas_seen.add(en_n)
                for ci, exit_label in enumerate(headers):
                    ex_n = norm_plaza(exit_label)
                    plazas_seen.add(ex_n)
                    pair_amts = {
                        c: by_cls[c][ci]
                        for c in range(1, 7)
                        if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                    }
                    if len(pair_amts) != 6:
                        continue
                    clean_amts = {c: float(pair_amts[c]) for c in range(1, 7) if pair_amts[c] is not None}
                    if not check_monotonic(clean_amts):
                        mono_warnings += 1
                    is_diag = (ri == ci) or (en_n == ex_n)
                    en_eu = any(p in en_n for p in europe_plazas)
                    ex_eu = any(p in ex_n for p in europe_plazas)
                    crosses_bridge = en_eu != ex_eu
                    is_full = ri == 0 and ci == len(headers) - 1
                    for cls in range(1, 7):
                        doc_rows.append(
                            make_tariff_row(
                                spec=spec,
                                url=url,
                                lm_iso=lm_iso,
                                sha=sha,
                                eff_year=year,
                                eff_from=eff,
                                eff_to=eff_to,
                                checked_until=checked_until,
                                tariff_version=tariff_version,
                                entry_plaza=en_n,
                                exit_plaza=ex_n,
                                cls=cls,
                                amount=clean_amts[cls],
                                direction="BIDIRECTIONAL",
                                bridge_mode="INCLUDED" if crosses_bridge else "STANDALONE",
                                included_bridge_code=spec["bridgeCode"] if crosses_bridge else None,
                                is_full_corridor=is_full,
                                is_uturn_penalty=is_diag,
                            )
                        )
            ff_rows, doc_zero_notes = parse_yss_freeflow_table(doc[0])
            all_excluded_zero_notes.extend(doc_zero_notes)
            for ff in ff_rows:
                plazas_seen.add(ff["plaza"])
                if not check_monotonic(ff["amounts"]):
                    mono_warnings += 1
                for cls in range(1, 7):
                    doc_rows.append(
                        make_tariff_row(
                            spec=spec,
                            url=url,
                            lm_iso=lm_iso,
                            sha=sha,
                            eff_year=year,
                            eff_from=eff,
                            eff_to=eff_to,
                            checked_until=checked_until,
                            tariff_version=tariff_version,
                            entry_plaza=f"{ff['plaza']} (SGS)",
                            exit_plaza=f"{ff['plaza']} (SGS)",
                            cls=cls,
                            amount=ff["amounts"][cls],
                            direction=ff["direction"],
                            bridge_mode="STANDALONE",
                            is_full_corridor=False,
                            is_uturn_penalty=False,
                            corridor_override="Kuzey Çevre Otoyolu (Serbest Geçiş Sistemi)",
                        )
                    )

        if strict and parse_warnings:
            raise ValueError(f"Parse warnings in strict mode for {fname}: {parse_warnings}")
        if strict and not doc_rows:
            raise ValueError(f"No tariff rows extracted in strict mode for {fname}")

        total_mono_warnings += mono_warnings
        total_parse_warnings += len(parse_warnings)
        all_rows.extend(doc_rows)

        sample_rows = [r for r in doc_rows if r["isFullCorridor"] and not r["isUTurnPenalty"]]
        sample_rates: dict[str, float] = {}
        sample_pair = None
        doc_sample_check_rows: list[dict[str, Any]] = []
        if sample_rows:
            first_pair = (sample_rows[0]["corridorName"], sample_rows[0]["entryPlaza"], sample_rows[0]["exitPlaza"])
            sample_pair = {"corridorName": first_pair[0], "entryPlaza": first_pair[1], "exitPlaza": first_pair[2]}
            for r in sample_rows:
                if (r["corridorName"], r["entryPlaza"], r["exitPlaza"]) == first_pair:
                    sample_rates[str(r["vehicleClass"])] = r["amountTry"]
                    if r["vehicleClass"] in (1, 4, 5, 6):
                        row_summary = {
                            "sourceDocument": fname,
                            "corridorCode": spec["corridorCode"],
                            "corridorName": first_pair[0],
                            "entryPlaza": first_pair[1],
                            "exitPlaza": first_pair[2],
                            "direction": r["direction"],
                            "vehicleClass": r["vehicleClass"],
                            "amountTry": r["amountTry"],
                            "tariffVersion": tariff_version,
                            "effectiveFrom": eff,
                            "taxBasis": "KDV_INCLUSIVE",
                        }
                        doc_sample_check_rows.append(row_summary)
                        all_sample_check_rows.append(row_summary)

        parse_status = (
            "VERIFIED_INGESTED"
            if sha_matched and len(doc_rows) > 0 and len(parse_warnings) == 0
            else "PARSE_WARNING"
        )
        status = "OK" if parse_status == "VERIFIED_INGESTED" else "WARN"
        print(
            f"[{status:5s}] {fname:42s} rows={len(doc_rows):5d} plazas={len(plazas_seen):2d} "
            f"eff={eff} mono_warn={mono_warnings} warns={parse_warnings[:2]}"
        )
        manifest_docs.append({
            "sourceId": exp["sourceId"],
            "sourceDocument": fname,
            "sourceUrl": url,
            "sourceLastModified": lm_iso,
            "sourceSha256": sha,
            "sha256Verified": sha_matched,
            "byteSize": len(data),
            "pageCount": len(doc),
            "corridorCode": spec["corridorCode"],
            "corridorName": spec["corridor"],
            "operatorCode": spec["operatorCode"],
            "tariffVersion": tariff_version,
            "isBotConcession": bool(spec["isBot"]),
            "effectiveYear": year,
            "validFrom": exp["validFrom"],
            "effectiveFrom": eff,
            "effectiveTo": eff_to,
            "checkedUntil": checked_until,
            "verifiedAtUtc": verified_at_utc,
            "taxBasis": "INCLUSIVE",
            "vatRate": VAT_RATE,
            "plazaCount": len(plazas_seen),
            "rowCount": len(doc_rows),
            "monotonicWarnings": mono_warnings,
            "parseWarnings": parse_warnings,
            "parseStatus": parse_status,
            "sampleFullCorridor": sample_pair,
            "sampleClassRatesTry": sample_rates,
            "sampleCheckRows": doc_sample_check_rows,
            "excludedZeroFareNotes": doc_zero_notes,
        })

    # Deduplicate exact keys (keep deterministic first occurrence)
    deduped: list[dict[str, Any]] = []
    seen_keys: set[tuple[Any, ...]] = set()
    for r in all_rows:
        k = (
            r["corridorCode"],
            r["corridorName"],
            r["tariffVersion"],
            r["entryPlaza"],
            r["exitPlaza"],
            r["direction"],
            r["vehicleClass"],
        )
        if k in seen_keys:
            continue
        seen_keys.add(k)
        deduped.append(r)

    calc_rows: list[dict[str, Any]] = []
    if cross_check_calc and year == 2027:
        calc_rows = run_calculator_cross_check(deduped)

    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(deduped, ensure_ascii=False, indent=2), encoding="utf-8")

    manifest: dict[str, Any] = {
        "schemaVersion": f"ld03-kgm-{year}-v1",
        "effectiveYear": year,
        "sourceIndexUrl": SOURCE_INDEX_URL,
        "verifiedAtUtc": TURKISH_TARIFF_2027_VERIFIED_AT_UTC if year == 2027 else None,
        "checkedUntil": TURKISH_TARIFF_2027_CHECKED_UNTIL if year == 2027 else TURKISH_TARIFF_2026_CHECKED_UNTIL,
        "totalDocuments": len(manifest_docs),
        "parsedDocuments": sum(1 for d in manifest_docs if d["rowCount"] > 0),
        "sha256VerifiedDocuments": sha_verified_count,
        "totalTariffRows": len(deduped),
        "totalNonUTurnRows": sum(1 for r in deduped if not r["isUTurnPenalty"]),
        "totalMonotonicWarnings": total_mono_warnings,
        "totalParseWarnings": total_parse_warnings,
        "notes": [
            "Raw official PDFs are NOT committed to Git per docs/THIRD_PARTY_LICENSES.md; SHA-256 checksums prove provenance.",
            f"All 20 official {year} KGM/YID PDFs declare KDV inclusive (taxBasis: INCLUSIVE, vatRate: 0.20).",
            "Osmangazi (O-5), YSS (O-7), and 1915 Canakkale (O-6) bridge-inclusion rules prevent double billing.",
            "Avrasya Tuneli (AVR) and unverified non-KGM private tunnels are excluded and remain UNAVAILABLE.",
        ],
        "documents": manifest_docs,
        "sampleCheckRows": all_sample_check_rows,
        "calculatorCrossCheckRows": calc_rows,
        "excludedZeroFareNotes": all_excluded_zero_notes,
    }
    out_manifest.parent.mkdir(parents=True, exist_ok=True)
    out_manifest.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"\nDONE ({year}): {manifest['parsedDocuments']}/{manifest['totalDocuments']} PDFs parsed, "
        f"sha256={sha_verified_count}/{manifest['totalDocuments']}, "
        f"{len(deduped)} unique rows ({manifest['totalNonUTurnRows']} non-U-turn), "
        f"mono_warnings={total_mono_warnings}, parse_warnings={total_parse_warnings} -> {out_json}"
    )
    print(f"PROVENANCE MANIFEST -> {out_manifest}")
    return deduped, manifest


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Extract KGM & YID/BOT toll tariff matrices from official PDFs.")
    p.add_argument("--year", type=int, choices=[2026, 2027], default=2027, help="Tariff effective year (2026 or 2027).")
    p.add_argument("--pdf-dir", type=Path, default=None, help="Directory containing the 20 cached KGM PDFs.")
    p.add_argument("--out-json", type=Path, default=None, help="Output JSON path (outside Git).")
    p.add_argument("--out-manifest", type=Path, default=None, help="Output provenance manifest JSON path.")
    p.add_argument("--verify-sha256", action="store_true", help="Verify SHA-256 of every PDF against pinned hashes.")
    p.add_argument("--strict", action=argparse.BooleanOptionalAction, default=True, help="Fail closed on warnings, date mismatch, or SHA-256 mismatch.")
    p.add_argument("--fetch", action="store_true", help="Fetch missing PDFs from allowlisted kgm.gov.tr URLs.")
    p.add_argument("--cross-check-calc", action="store_true", help="Cross-check 7 public KGM highways against live vatandas.kgm.gov.tr/Toll (2027 only).")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    local_app = Path(os.environ.get("LOCALAPPDATA", "."))
    year: int = args.year
    pdf_dir = args.pdf_dir or (
        local_app / "FreightOS" / "ld03-dev" / ("kgm-pdfs" if year == 2026 else "kgm-pdfs-2027")
    )
    out_json = args.out_json or (local_app / "FreightOS" / "ld03-dev" / f"kgm-{year}-tariffs.json")
    out_manifest = args.out_manifest or Path(f"kaynaklar/LD-03_04/kgm-{year}-provenance-manifest.json")

    _rows, manifest = extract_tariffs(
        year=year,
        pdf_dir=pdf_dir,
        out_json=out_json,
        out_manifest=out_manifest,
        verify_sha256=bool(args.verify_sha256 or args.strict),
        strict=bool(args.strict),
        allow_fetch=bool(args.fetch),
        cross_check_calc=bool(args.cross_check_calc),
    )
    return 0 if manifest["parsedDocuments"] == 20 else 1


if __name__ == "__main__":
    raise SystemExit(main())
