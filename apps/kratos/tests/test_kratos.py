import csv
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
import io
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import openpyxl
import psycopg

from kratos import db, registry
from kratos.consent import read_consents
from kratos.export import as_csv, as_xlsx, safe_cell
from kratos.html_source import HtmlSource, extract
from kratos.model import public_https, score_lead, valid_siren
from kratos.spider import RegistrySpider, retry_seconds
from scrapy.exceptions import CloseSpider
from scrapy.http import TextResponse


def sample():
    return {
        "siren": "999999907",
        "nature_juridique": "5499",
        "nom_raison_sociale": "Exemple Industrie",
        "activite_principale": "22.22Z",
        "etat_administratif": "A",
        "statut_diffusion": "O",
        "opposition_diffusion_commerciale": False,
        "date_mise_a_jour_insee": "2026-01-01T10:00:22",
        "siege": {"statut_diffusion_etablissement": "O", "departement": "75"},
    }


class KratosRulesTest(unittest.TestCase):
    def test_registry_validation_and_opt_out(self):
        row = sample()
        self.assertEqual(registry.parse_company(row).segment, "manufacturer")
        for change in (
            {"opposition_diffusion_commerciale": True},
            {"opposition_diffusion_commerciale": None},
            {"statut_diffusion": "P"},
            {"etat_administratif": "C"},
            {"nature_juridique": "1000"},
            {"siege": {"statut_diffusion_etablissement": "P", "departement": "75"}},
            {"siren": "999999906"},
        ):
            with self.subTest(change=change):
                self.assertIsNone(registry.parse_company(row | change))
        self.assertTrue(valid_siren(row["siren"]))
        request = registry.search_url("manufacturer", 5)
        self.assertIn("minimal=true", request)
        self.assertIn("include=siege", request)
        self.assertNotIn("dirigeants", request)

    def test_robots_rules_and_retry_after(self):
        spider = RegistrySpider(None, target=50)
        spider.base = "https://example.org"
        with patch.object(spider, "next_request", return_value=None):
            spider.read_robots(TextResponse(
                "https://example.org/robots.txt", headers={"Content-Type": "text/plain"},
                body=b"User-agent: *\nDisallow: /private\nCrawl-delay: 4\n",
            ))
        self.assertEqual(spider.delay, 4)
        self.assertEqual(spider.request("https://example.org/list", None).url, "https://example.org/list")
        for url in ("https://example.org/private/list", "https://other.example.org/list"):
            with self.assertRaises(CloseSpider):
                spider.request(url, None)
        self.assertEqual(retry_seconds(b"120"), 120)
        self.assertEqual(retry_seconds(None), 300)

    def test_non_public_or_authenticated_addresses(self):
        for url in ("http://example.org", "https://user@example.org", "https://internal.local",
                    "https://127.0.0.1", "https://example.org:443", "https://example.org/#hidden"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                public_https(url)
        self.assertEqual(public_https("https://example.org/index"), "https://example.org/index")

    def test_bounded_score_and_export_cells(self):
        score, reasons = score_lead("fleet", "fr-registry", "https://example.org", "49.41A")
        self.assertEqual(score, 100)
        self.assertEqual(len(reasons), 5)
        self.assertEqual(safe_cell(" ＋cell"), "' ＋cell")
        record = {
            "lead_key": "fr:999999907", "name": "=Exemple", "segment": "fleet",
            "country": "FR", "department": "75", "activity": "49.41A", "score": score,
            "score_version": "1", "reasons": reasons, "verified_website": "", "publisher": "Insee",
            "source_url": "https://example.org", "terms_url": "https://example.org/terms",
            "updated_on": date.today(), "last_seen": datetime.now(UTC), "sources": [],
        }
        csv_rows = list(csv.reader(io.StringIO(as_csv([record]).decode("utf-8-sig"))))
        self.assertEqual(csv_rows[1][1], "'=Exemple")
        workbook = openpyxl.load_workbook(io.BytesIO(as_xlsx([record])))
        self.assertEqual(workbook.active["B2"].data_type, "s")
        self.assertEqual(workbook.active["G2"].value, 100)

    def test_requires_scope_and_evidence_for_driver(self):
        fields = "subject_id,alias,country,status,purpose,consent_at,receipt,notice_version,notice_url"
        timestamp = (datetime.now(UTC) - timedelta(days=1)).isoformat()
        line = f"test_sujet,Alias Synthétique,FR,granted,kratos_prospecting,{timestamp},receipt_test,v1,https://example.org"
        with TemporaryDirectory() as folder:
            path = Path(folder) / "consent.csv"
            path.write_text(fields + "\n" + line, encoding="utf-8")
            self.assertEqual(next(read_consents(path)).segment, "driver")
            path.write_text(fields + "\n" + line.replace("granted", "withdrawn"), encoding="utf-8")
            with self.assertRaises(ValueError):
                list(read_consents(path))

    def test_html_manifest_rejects_unapproved_source(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "source.json"
            path.write_text("{}", encoding="utf-8")
            with self.assertRaises(ValueError):
                HtmlSource.load(path)

    @unittest.skipUnless(os.environ.get("KRATOS_TEST_BROWSER"), "İsteğe bağlı tarayıcı bağımlılıkları")
    def test_local_html_extraction_and_browser_normalization(self):
        page = "https://example.org/directory"
        source = HtmlSource(
            "sample-dir", "association", "Sentetik yayıncı", "https://example.org/license",
            date.today(), date.today(), (page,), 1, "article", ".siren", "a", True,
        )
        markup = (
            '<article><span class="siren">999 999 907</span>'
            '<a href="https://example.org/business">Firma</a></article>'
            '<script>document.body.textContent = "disabled";</script>'
        )
        source.validate()
        self.assertEqual(list(extract(source, {page: markup})), [(page, "999999907", "https://example.org/business")])

    @unittest.skipUnless(os.environ.get("KRATOS_TEST_DSN"), "Yalıtılmış PostgreSQL test bağlantısı gerekli")
    def test_upsert_suppression_cursor_and_purge(self):
        dsn = os.environ["KRATOS_TEST_DSN"]
        with patch.dict(os.environ, {"KRATOS_DSN": dsn}), db.writer() as connection:
            with connection.transaction(force_rollback=True):
                self.assertEqual(connection.execute("SELECT current_database() AS db").fetchone()["db"], "kratos_test")
                lead = registry.parse_company(sample())
                self.assertTrue(db.put(connection, lead))
                self.assertTrue(db.put(connection, lead))
                self.assertEqual(db.registry_counts(connection), {"manufacturer": 1})
                self.assertFalse(db.put(connection, replace(lead, updated_on=date(2025, 1, 1))))
                html = replace(lead, source="html-test", website="https://example.org")
                self.assertTrue(db.put(connection, html))
                view = connection.execute("SELECT source_count, verified_website FROM kratos.dashboard").fetchone()
                self.assertEqual(view, {"source_count": 2, "verified_website": "https://example.org"})
                db.save_page(connection, "test", 2)
                self.assertEqual(db.next_page(connection, "test"), 2)
                db.exclude(connection, lead.key, permanent=True)
                self.assertFalse(db.put(connection, lead))
                self.assertEqual(db.registry_counts(connection), {})
                other = replace(lead, key="fr:999999915")
                self.assertTrue(db.put(connection, other))
                connection.execute("UPDATE kratos.observation SET last_seen = now() - interval '91 days'")
                self.assertEqual(db.purge(connection), 1)


if __name__ == "__main__":
    unittest.main()
