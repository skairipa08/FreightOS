"""Offline CI-safe unit & provenance tests for scripts/extract-kgm-tariffs.py."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
import tempfile
import types
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]

# GitHub CI runners do not install pymupdf or store binary PDFs.
# Provide a minimal stub when pymupdf is absent so parser/CLI/manifest checks run 100% offline.
if sys.modules.get("pymupdf") is None:
    try:
        if "pymupdf" in sys.modules:
            del sys.modules["pymupdf"]
        import pymupdf  # type: ignore[import-not-found]  # noqa: F401
    except ModuleNotFoundError:
        stub_pymupdf = types.ModuleType("pymupdf")
        stub_pymupdf.Page = object  # type: ignore[attr-defined]
        stub_pymupdf.open = lambda *args, **kwargs: None  # type: ignore[attr-defined]
        sys.modules["pymupdf"] = stub_pymupdf

_SPEC = importlib.util.spec_from_file_location(
    "extract_kgm_tariffs",
    REPO_ROOT / "scripts" / "extract-kgm-tariffs.py",
)
assert _SPEC is not None and _SPEC.loader is not None
extractor = importlib.util.module_from_spec(_SPEC)
sys.modules["extract_kgm_tariffs"] = extractor
_SPEC.loader.exec_module(extractor)


class _FakePage:
    """Minimal synthetic PyMuPDF Page stand-in returning word tuples."""

    def __init__(
        self,
        words: list[tuple[float, float, float, float, str]],
        text: str = "",
    ) -> None:
        self._words = [(x0, y0, x1, y1, txt, 0, 0, idx) for idx, (x0, y0, x1, y1, txt) in enumerate(words)]
        self._text = text

    def get_text(self, mode: str = "text"):
        if mode == "words":
            return list(self._words)
        return self._text


def _word(x0: float, y0: float, w: float, h: float, text: str) -> tuple[float, float, float, float, str]:
    return (x0, y0, x0 + w, y0 + h, text)


class ExtractKgmTariffsTests(unittest.TestCase):
    def test_amount_and_plaza_normalization(self) -> None:
        self.assertEqual(extractor.parse_tr_amount("1.290,00"), 1290.0)
        self.assertEqual(extractor.parse_tr_amount("75,00 TL*"), 75.0)
        self.assertIsNone(extractor.parse_tr_amount("0,00"))
        self.assertIsNone(extractor.parse_tr_amount("0"))
        self.assertIsNone(extractor.parse_tr_amount("geçersiz"))

        self.assertEqual(extractor.norm_plaza("Mermeciler"), "MERMERCİLER")
        self.assertEqual(extractor.norm_plaza("MERMECILER"), "MERMERCİLER")
        self.assertEqual(extractor.norm_plaza("Küçükılıçlı"), "KÜÇÜKKILIÇLI")
        self.assertEqual(extractor.norm_plaza("Yumurtalık Serbest B."), "YUMURTALIK SERBEST BÖLGE")
        self.assertEqual(
            extractor.norm_plaza("Karacabey - MustafaKemal-Paşa-1"),
            "KARACABEY-MUSTAFAKEMALPAŞA-1",
        )
        self.assertEqual(extractor.norm_plaza("Gebze 12,4 km"), "GEBZE")

    def test_effective_date_and_monotonic_and_positive_amount_guards(self) -> None:
        self.assertEqual(
            extractor.extract_effective_date(
                "01/01/2027 Saat 00:00'dan itibaren geçerlidir.",
                expected_year=2027,
                strict=True,
            ),
            "2027-01-01",
        )
        # Year 2027 strict mode MUST fail closed on 2026 PDF effective date (zero fallback)
        with self.assertRaises(ValueError):
            extractor.extract_effective_date(
                "01/01/2026 Saat 00:00'dan itibaren geçerlidir.",
                expected_year=2027,
                strict=True,
            )

        self.assertTrue(extractor.check_monotonic({1: 75.0, 2: 96.0, 3: 215.0, 4: 426.0, 5: 562.0, 6: 32.0}))
        self.assertFalse(extractor.check_monotonic({1: 100.0, 2: 90.0, 3: 200.0, 4: 300.0, 5: 400.0, 6: 50.0}))
        self.assertFalse(extractor.check_monotonic({1: 75.0, 2: 96.0, 3: 215.0, 4: 426.0, 5: 562.0, 6: 80.0}))
        self.assertFalse(extractor.check_monotonic({1: 75.0, 2: 96.0}))

        with self.assertRaises(ValueError):
            extractor.make_tariff_row(
                spec=extractor.SPECS[0],
                url="https://www.kgm.gov.tr/test.pdf",
                lm_iso=None,
                sha="a" * 64,
                eff_year=2027,
                eff_from="2027-01-01",
                eff_to=None,
                checked_until="2027-01-01",
                tariff_version="KGM_2027_01",
                entry_plaza="A",
                exit_plaza="B",
                cls=1,
                amount=0.0,
            )

    def test_banner_filter_and_triangular_matrix_left_label_preservation(self) -> None:
        self.assertTrue(extractor._is_banner_or_noise_word("1,2783"))
        self.assertTrue(extractor._is_banner_or_noise_word("OTOYOLU"))
        self.assertFalse(extractor._is_banner_or_noise_word("GEBZE"))

        banner_row = [
            extractor.PdfWord(100, 40, 150, 50, "2027"),
            extractor.PdfWord(155, 40, 220, 50, "OTOYOLU"),
            extractor.PdfWord(225, 40, 270, 50, "1,2783"),
        ]
        self.assertTrue(extractor._is_banner_row(banner_row))

        bridge_1915_row = [
            extractor.PdfWord(100, 40, 130, 50, "1915"),
            extractor.PdfWord(135, 40, 200, 50, "ÇANAKKALE"),
        ]
        self.assertFalse(extractor._is_banner_row(bridge_1915_row))

        # Synthetic triangular matrix with banner/escalation leakage above anchor,
        # distinct left entry labels (Bug #1: never overwritten by col_headers[bi]),
        # and MERMECİLER alias normalization.
        words: list[tuple[float, float, float, float, str]] = [
            # Banner + escalation coefficient above table
            _word(160, 40, 50, 10, "2027"),
            _word(220, 40, 70, 10, "OTOYOLU"),
            _word(300, 40, 45, 10, "1,2783"),
            # Table anchor row
            _word(20, 70, 55, 10, "İSTASYON"),
            _word(115, 70, 30, 10, "SINIF"),
            # Exit column headers at xc=190 and xc=270
            _word(170, 70, 40, 10, "ÇIKIŞ-Z"),
            _word(252, 70, 36, 10, "GEBZE"),
        ]

        # Block 0: left label "GİRİŞ-A" (intentionally DIFFERENT from col_headers[0] "ÇIKIŞ-Z")
        words.append(_word(20, 105, 50, 10, "GİRİŞ-A"))
        b0_vals = [("100,00", "200,00"), ("120,00", "240,00"), ("150,00", "300,00"), ("200,00", "400,00"), ("250,00", "500,00"), ("50,00", "90,00")]
        for idx, (v0, v1) in enumerate(b0_vals):
            y = 92 + idx * 11
            words.append(_word(126, y, 8, 9, str(idx + 1)))
            words.append(_word(175, y, 30, 9, v0))
            words.append(_word(255, y, 30, 9, v1))

        # Block 1: left label "MERMECİLER" with single populated column (triangular)
        words.append(_word(20, 185, 65, 10, "MERMECİLER"))
        b1_vals = ["110,00", "130,00", "160,00", "210,00", "260,00", "55,00"]
        for idx, v0 in enumerate(b1_vals):
            y = 172 + idx * 11
            words.append(_word(126, y, 8, 9, str(idx + 1)))
            words.append(_word(175, y, 30, 9, v0))

        page = _FakePage(words)
        headers, entries, warns = extractor.parse_matrix_region(page, is_triangular=True)
        self.assertEqual(warns, [])
        self.assertEqual(headers, ["ÇIKIŞ-Z", "GEBZE"])
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0][0], "GİRİŞ-A")
        self.assertEqual(extractor.norm_plaza(entries[1][0]), "MERMERCİLER")
        self.assertEqual(entries[0][1][4], [200.0, 400.0])
        self.assertEqual(entries[1][1][4], [210.0, None])

    def test_yss_freeflow_multiline_label_and_zero_fare_footnote_skip(self) -> None:
        words: list[tuple[float, float, float, float, str]] = [
            _word(20, 400, 60, 10, "SERBEST"),
            _word(85, 400, 45, 10, "GEÇİŞ"),
            _word(20, 415, 50, 10, "İstasyon"),
            _word(100, 415, 30, 10, "Yön"),
            # Row 1: multi-line "Başakşehir" + "Güney" with 6 valid fares
            _word(20, 430, 55, 9, "Başakşehir"),
            _word(20, 435, 35, 9, "Güney"),
            _word(100, 432, 42, 9, "Kuzey - Güney"),
        ]
        for ci, amt in enumerate(["65,00", "95,00", "125,00", "210,00", "265,00", "45,00"]):
            words.append(_word(160 + ci * 45, 432, 30, 9, amt))

        # Row 2: "İkitelli" with six "0" cells (footnote-skipped 0 TL row)
        words.extend([
            _word(20, 455, 45, 9, "İkitelli"),
            _word(100, 455, 42, 9, "Kuzey - Güney"),
        ])
        for ci in range(6):
            words.append(_word(160 + ci * 45, 455, 10, 9, "0"))

        # Footnote line
        words.extend([
            _word(20, 475, 8, 9, "*"),
            _word(32, 475, 45, 9, "İkitelli"),
            _word(82, 475, 80, 9, "ücretlendirme"),
            _word(166, 475, 70, 9, "Başakşehir"),
        ])

        valid_rows, excluded_notes = extractor.parse_yss_freeflow_table(_FakePage(words))
        self.assertEqual(len(valid_rows), 1)
        self.assertEqual(valid_rows[0]["plaza"], "BAŞAKŞEHİR GÜNEY")
        self.assertEqual(valid_rows[0]["direction"], "NORTH_TO_SOUTH")
        self.assertEqual(valid_rows[0]["amounts"][4], 210.0)

        self.assertEqual(len(excluded_notes), 1)
        self.assertEqual(excluded_notes[0]["plaza"], "İKİTELLİ")
        self.assertEqual(excluded_notes[0]["reasonCode"], "zeroFareFootnoteSkipped")
        self.assertEqual(excluded_notes[0]["direction"], "NORTH_TO_SOUTH")

    def test_strict_2027_fails_closed_on_sha256_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            pdf_dir = tmp_path / "pdfs"
            pdf_dir.mkdir()
            (pdf_dir / "1-15Temmuz-FSM.pdf").write_bytes(b"%PDF-1.4\n%tampered-dummy-bytes\n")
            out_json = tmp_path / "out.json"
            out_manifest = tmp_path / "manifest.json"

            with self.assertRaises(ValueError) as ctx:
                extractor.main([
                    "--year", "2027",
                    "--strict",
                    "--pdf-dir", str(pdf_dir),
                    "--out-json", str(out_json),
                    "--out-manifest", str(out_manifest),
                ])
            self.assertIn("SHA-256 mismatch", str(ctx.exception))
            self.assertFalse(out_json.exists())
            self.assertFalse(out_manifest.exists())

    def test_no_strict_still_rejects_year_mismatch(self) -> None:
        with self.assertRaises(ValueError):
            extractor.extract_effective_date(
                "01/01/2026 Saat 00:00'dan itibaren geçerlidir.",
                expected_year=2027,
                strict=False,
            )

    def test_provenance_manifest_integrity_golden_samples_and_routing_sha_alignment(self) -> None:
        manifest_path = REPO_ROOT / "kaynaklar" / "LD-03_04" / "kgm-2027-provenance-manifest.json"
        routing_ts_path = REPO_ROOT / "packages" / "routing" / "src" / "tr-toll-tariffs.ts"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        routing_ts = routing_ts_path.read_text(encoding="utf-8")

        self.assertEqual(manifest["effectiveYear"], 2027)
        self.assertEqual(manifest["totalDocuments"], 20)
        self.assertEqual(manifest["parsedDocuments"], 20)
        self.assertEqual(manifest["sha256VerifiedDocuments"], 20)
        self.assertEqual(manifest["totalMonotonicWarnings"], 0)
        self.assertEqual(manifest["totalParseWarnings"], 0)
        self.assertGreater(manifest["totalTariffRows"], 12000)

        docs_by_name = {d["sourceDocument"]: d for d in manifest["documents"]}
        self.assertEqual(len(docs_by_name), 20)
        for doc in manifest["documents"]:
            self.assertEqual(doc["parseStatus"], "VERIFIED_INGESTED")
            self.assertTrue(doc["sha256Verified"])
            self.assertEqual(doc["monotonicWarnings"], 0)
            self.assertEqual(doc["parseWarnings"], [])
            self.assertEqual(doc["effectiveYear"], 2027)
            self.assertEqual(doc["validFrom"], "2027-01-01")
            self.assertEqual(doc["effectiveFrom"], "2027-01-01")
            self.assertIsNone(doc["effectiveTo"])
            self.assertEqual(doc["checkedUntil"], "2027-01-01")
            self.assertEqual(doc["taxBasis"], "INCLUSIVE")
            self.assertEqual(doc["vatRate"], "0.20")
            exp_entry = extractor.EXPECTED_SOURCES_BY_YEAR[2027][doc["sourceDocument"]]
            self.assertEqual(doc["sourceSha256"], exp_entry["sha256"])

        # Cross-verify 20/20 SHA-256 + tariffVersion + matrixIngested: true in packages/routing/src/tr-toll-tariffs.ts
        m_block = re.search(
            r"export const TURKISH_AUTHORIZED_TARIFF_SOURCES_2027:[\s\S]*?=\s*\[([\s\S]*?)\];",
            routing_ts,
        )
        self.assertIsNotNone(m_block)
        assert m_block is not None
        ts_entries = re.findall(
            r"sourceDocument:\s*'([^']+)'[\s\S]*?sourceSha256:\s*'([a-f0-9]{64})'[\s\S]*?tariffVersion:\s*'([^']+)'[\s\S]*?matrixIngested:\s*(true|false)",
            m_block.group(1),
        )
        self.assertEqual(len(ts_entries), 20)
        for sdoc, ssha, tver, ingested_flag in ts_entries:
            self.assertEqual(ingested_flag, "true", f"{sdoc} must have matrixIngested: true")
            self.assertIn(sdoc, docs_by_name)
            self.assertEqual(docs_by_name[sdoc]["sourceSha256"], ssha)
            self.assertEqual(docs_by_name[sdoc]["tariffVersion"], tver)

        # G1-G10 sample rate assertions on manifest documents
        expected_samples = {
            "1-15Temmuz-FSM.pdf": {"1": 75.0, "2": 96.0, "3": 215.0, "4": 426.0, "5": 562.0, "6": 32.0},
            "2-Osmangazi.pdf": {"1": 1290.0, "2": 2065.0, "3": 2450.0, "4": 3250.0, "5": 4100.0, "6": 905.0},
            "3-YSSKoprusu.pdf": {"1": 125.0, "2": 165.0, "3": 310.0, "4": 785.0, "5": 975.0, "6": 90.0},
            "4-1915Canakkale.pdf": {"1": 1290.0, "2": 1615.0, "3": 2905.0, "4": 3225.0, "5": 6130.0, "6": 325.0},
            "5-AnadoluOtoyoluCamlica-Akinci.pdf": {"1": 432.0, "2": 499.0, "3": 667.0, "4": 863.0, "5": 1037.0, "6": 174.0},
            "10-CukurovaOtoyoluNigde-Mersin-Adana.pdf": {"1": 235.0, "2": 285.0, "3": 369.0, "4": 464.0, "5": 546.0, "6": 105.0},
            "13-YSSKuzeyCevreYolu.pdf": {"1": 695.0, "2": 1080.0, "3": 1355.0, "4": 2195.0, "5": 2755.0, "6": 490.0},
            "15-KMOAnadoluKurtkoy-Akyazi.pdf": {"1": 660.0, "2": 1030.0, "3": 1205.0, "4": 1560.0, "5": 1970.0, "6": 450.0},
            "18-Malkara-Canakkale.pdf": {"1": 1635.0, "2": 2165.0, "3": 3560.0, "4": 4095.0, "5": 7000.0, "6": 410.0},
            "19-Aydin-Denizli.pdf": {"1": 640.0, "2": 810.0, "3": 970.0, "4": 1160.0, "5": 1285.0, "6": 130.0},
            "20-Cesmeli-KizkalesiTR.pdf": {"1": 240.0, "2": 385.0, "3": 460.0, "4": 605.0, "5": 770.0, "6": 60.0},
        }
        for fname, rates in expected_samples.items():
            self.assertEqual(docs_by_name[fname]["sampleClassRatesTry"], rates, f"Sample mismatch for {fname}")

        # Excluded 0 TL footnote notes include İkitelli
        excluded = manifest["excludedZeroFareNotes"]
        self.assertTrue(
            any(
                n.get("sourceDocument") == "13-YSSKuzeyCevreYolu.pdf"
                and n.get("plaza") == "İKİTELLİ"
                and n.get("reasonCode") == "zeroFareFootnoteSkipped"
                for n in excluded
            )
        )

        # G14: 30/30 calculator cross-check rows across 7 public KGM highways + G6 actual stations
        calc_rows = manifest["calculatorCrossCheckRows"]
        self.assertEqual(len(calc_rows), 30)
        self.assertTrue(all(r["matched"] is True for r in calc_rows))
        self.assertEqual({r["highwayId"] for r in calc_rows}, {10, 20, 31, 36, 40, 50, 60})
        g6_mersin = {
            r["vehicleClass"]: r["calculatorAmountTry"]
            for r in calc_rows
            if r["highwayId"] == 40 and r["entryPlaza"] == "MERSİN ALIN" and r["exitPlaza"] == "NİĞDE GÜNEY"
        }
        self.assertEqual(g6_mersin, {1: 235.0, 4: 464.0, 5: 546.0})
        g6_tarsus = {
            r["vehicleClass"]: r["calculatorAmountTry"]
            for r in calc_rows
            if r["highwayId"] == 40 and r["entryPlaza"] == "TARSUS" and r["exitPlaza"] == "NİĞDE GÜNEY"
        }
        self.assertEqual(g6_tarsus, {1: 226.0, 4: 441.0, 5: 537.0})


if __name__ == "__main__":
    unittest.main()
