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
from psycopg.errors import CheckViolation

from kratos import db, registry
from kratos.consent import read_consents
from kratos.export import as_csv, as_xlsx, safe_cell
from kratos.html_source import HtmlSource, extract
from kratos.model import public_https, score_lead
from kratos.spider import AuthorizedSpider, retry_seconds
from scrapy.exceptions import CloseSpider
from scrapy.http import TextResponse


def sample(**changes):
    row = {"name": "Örnek Makine A.Ş.", "city": "Bursa", "country": "TR",
           "activity": "Makine üretimi", "segment": "manufacturer",
           "source_url": "https://example.org/business", "phone": "+90 224 200 30 40"}
    return registry.company(row | changes, source="tr-test", publisher="Sentetik yayıncı",
                            checked=date.today())


class KratosRulesTest(unittest.TestCase):
    def test_rejects_foreign_and_uncontactable_records(self):
        self.assertEqual(sample().phone, "+902242003040")
        for change in (
            {"country": "FR"}, {"city": "Paris"}, {"phone": "+33 1 20 30 40 50"},
            {"phone": "0532 500 30 40", "email": "ad.soyad@example.org"},
            {"phone": "", "website": "https://example.org/business"},
            {"source_url": "https://registre.gouv.fr/entreprise"},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                sample(**change)
        self.assertEqual(list(registry.unique([sample(), sample(name="Başka Unvan")])), [sample(name="Başka Unvan")])
        self.assertEqual(
            sample().key, sample(name="Örnek Makine Anonim Şirketi Bursa Şubesi").key,
        )

    def test_robots_rules_and_retry_after(self):
        spider = AuthorizedSpider(None, "https://example.org", name="test")
        with patch.object(spider, "next_request", return_value=None, create=True):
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
        score, reasons = score_lead("fleet", "tr-test", "https://example.org", "49.41A")
        self.assertEqual(score, 100)
        self.assertEqual(len(reasons), 5)
        self.assertEqual(safe_cell(" ＋cell"), "' ＋cell")
        record = {
            "lead_key": sample().key, "name": "=Örnek", "segment": "fleet",
            "country": "TR", "city": "Bursa", "activity": "Taşımacılık", "score": score,
            "phone": sample().phone, "email": "", "social": "", "relay": "", "reference_url": "",
            "score_version": "1", "reasons": reasons, "verified_website": "", "publisher": "Sentetik",
            "source_url": "https://example.org", "terms_url": "https://example.org/terms",
            "updated_on": date.today(), "last_seen": datetime.now(UTC), "sources": [],
        }
        csv_rows = list(csv.reader(io.StringIO(as_csv([record]).decode("utf-8-sig"))))
        self.assertEqual(csv_rows[1][1], "'=Örnek")
        workbook = openpyxl.load_workbook(io.BytesIO(as_xlsx([record])))
        sheet = workbook["Filo İşletmecileri"]
        self.assertEqual(sheet["B2"].data_type, "s")
        self.assertEqual(sheet["G2"].value, sample().phone)
        self.assertEqual(sheet["R2"].value, 100)
        self.assertEqual(len(workbook.sheetnames), 9)

    def test_requires_scope_and_evidence_for_driver(self):
        fields = "subject_id,alias,country,status,purpose,consent_at,receipt,notice_version,notice_url,city,business_relay_url,business_relay_verified"
        timestamp = (datetime.now(UTC) - timedelta(days=1)).isoformat()
        line = f"test_subject,Takma Ad,TR,granted,kratos_prospecting,{timestamp},receipt_test,v1,https://example.org/notice,Bursa,https://example.org/business-relay,true"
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

    def test_official_api_extracts_only_eligible_organizations(self):
        url = "https://example.org/companies"
        source = HtmlSource(
            "sample-api", "api", "Sentetik yayıncı", "https://example.org/license",
            date.today(), date.today(), (url,), 1, "companies",
            {"name": "company", "country": "country", "phone": "phone"}, "TR", "Bursa",
            "manufacturer", "Makine", format="json",
        )
        source.validate()
        eligible = {"company": "Sentetik Makine", "country": "TR", "phone": "0224 200 30 40"}
        rows = list(extract(source, {url: {"companies": [
            eligible, eligible | {"country": "FR"}, eligible | {"phone": ""},
        ]}}))
        self.assertEqual([lead.name for lead in rows], ["Sentetik Makine"])

    @unittest.skipUnless(os.environ.get("KRATOS_TEST_BROWSER"), "İsteğe bağlı tarayıcı bağımlılıkları")
    def test_local_html_extraction_and_browser_normalization(self):
        page = "https://example.org/directory"
        source = HtmlSource(
            "sample-dir", "association", "Sentetik yayıncı", "https://example.org/license",
            date.today(), date.today(), (page,), 1, "article",
            {"name": "strong", "phone": ".phone", "website": "a"},
            "TR", "Bursa", "manufacturer", "Makine", browser_dom=True,
        )
        markup = (
            '<article><strong>Örnek Makine</strong><span class="phone">0224 200 30 40</span>'
            '<a href="https://example.org/business">Firma</a></article>'
            '<script>document.body.textContent = "disabled";</script>'
        )
        source.validate()
        self.assertEqual([lead.phone for lead in extract(source, {page: markup})], ["+902242003040"])

    @unittest.skipUnless(os.environ.get("KRATOS_TEST_DSN"), "Yalıtılmış PostgreSQL test bağlantısı gerekli")
    def test_upsert_suppression_and_purge(self):
        dsn = os.environ["KRATOS_TEST_DSN"]
        with patch.dict(os.environ, {"KRATOS_DSN": dsn}), db.writer() as connection:
            with connection.transaction(force_rollback=True):
                self.assertEqual(connection.execute("SELECT current_database() AS db").fetchone()["db"], "kratos_test")
                lead = sample()
                self.assertTrue(db.put(connection, lead))
                self.assertTrue(db.put(connection, lead))
                self.assertEqual(db.counts(connection), {"manufacturer": 1})
                self.assertFalse(db.put(connection, replace(lead, updated_on=date(2025, 1, 1))))
                html = replace(lead, source="tr-html-test", website="https://example.org")
                self.assertTrue(db.put(connection, html))
                view = connection.execute("SELECT source_count, verified_website FROM kratos.dashboard").fetchone()
                self.assertEqual(view, {"source_count": 2, "verified_website": "https://example.org"})
                self.assertFalse(db.put(connection, sample(name="Yinelenen Unvan")))
                with self.assertRaises(CheckViolation):
                    with connection.transaction():
                        connection.execute("UPDATE kratos.observation SET country = 'FR'")
                db.exclude(connection, lead.key, permanent=True)
                self.assertFalse(db.put(connection, lead))
                self.assertEqual(db.counts(connection), {})
                other = sample(name="Diğer Makine")
                self.assertTrue(db.put(connection, other))
                connection.execute("UPDATE kratos.observation SET last_seen = now() - interval '91 days'")
                self.assertEqual(db.purge(connection), 1)


if __name__ == "__main__":
    unittest.main()
