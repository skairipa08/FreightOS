from dataclasses import dataclass, replace
from datetime import date
from ipaddress import ip_address
import json
from pathlib import Path
import re
import socket
from urllib.parse import urlsplit

from . import db
from .model import Lead, public_https, valid_siren
from .spider import AuthorizedSpider, run_spider


@dataclass(frozen=True)
class HtmlSource:
    identifier: str
    kind: str
    publisher: str
    terms_url: str
    authorized_on: date
    updated_on: date
    urls: tuple[str, ...]
    delay: int
    row_selector: str
    siren_selector: str
    website_selector: str
    browser_dom: bool = False

    @classmethod
    def load(cls, path: Path):
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict) or raw.pop("commercial_automation_allowed", None) is not True:
            raise ValueError("Ticari ve otomatik kullanım izni kaynak manifestinde belgelenmelidir.")
        try:
            for field in ("authorized_on", "updated_on"):
                raw[field] = date.fromisoformat(raw[field])
            raw["urls"] = tuple(raw["urls"])
            source = cls(**raw)
            source.validate()
            return source
        except (TypeError, KeyError, ValueError):
            raise ValueError("Yetkili HTML kaynak manifesti geçersiz.") from None

    def validate(self):
        if (
            not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,59}", self.identifier)
            or self.kind not in ("directory", "association", "company")
            or not isinstance(self.publisher, str) or not 2 <= len(self.publisher.strip()) <= 100
            or not 0 <= (date.today() - self.authorized_on).days <= 90
            or self.updated_on > date.today() or type(self.delay) is not int or not 1 <= self.delay <= 120
            or type(self.browser_dom) is not bool or not 1 <= len(self.urls) <= 10
            or not all(isinstance(value, str) and 0 < len(value) <= 200 for value in (
                self.row_selector, self.siren_selector, self.website_selector,
            ))
        ):
            raise ValueError("Yetkili HTML kaynak manifesti geçersiz.")
        public_https(self.terms_url)
        if any(
            urlsplit(public_https(url)).netloc != self.host or urlsplit(url).query
            for url in self.urls
        ):
            raise ValueError("Manifest yalnız tek kaynak alanında sorgusuz HTTPS sayfaları içerebilir.")

    @property
    def host(self):
        return urlsplit(public_https(self.urls[0])).netloc


class HtmlSpider(AuthorizedSpider):
    name = "kratos_authorized_html"

    def __init__(self, connection, source: HtmlSource):
        super().__init__(connection, "https://" + source.host, delay=source.delay)
        self.urls = iter(dict.fromkeys(source.urls))
        self.pages = {}

    def next_request(self):
        url = next(self.urls, None)
        if url is None:
            self.completed = True
            return None
        return self.request(url, self.parse_html)

    def parse_html(self, response):
        self.check_status(response)
        if not response.headers.get(b"Content-Type", b"").lower().startswith(b"text/html"):
            self.stop("source_html_expected")
        self.pages[response.url] = response.text
        return self.next_request()


def browser_documents(pages):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(offline=True, java_script_enabled=False, service_workers="block")
        context.route("**/*", lambda route: route.abort())
        page = context.new_page()
        try:
            for url, document in pages.items():
                page.set_content(document, wait_until="domcontentloaded", timeout=10_000)
                yield url, page.content()
        finally:
            browser.close()


def extract(source: HtmlSource, pages):
    from crawl4ai import JsonCssExtractionStrategy

    strategy = JsonCssExtractionStrategy({
        "name": "corporate website evidence", "baseSelector": source.row_selector,
        "fields": [
            {"name": "siren", "selector": source.siren_selector, "type": "text"},
            {"name": "website", "selector": source.website_selector, "type": "attribute", "attribute": "href"},
        ],
    })
    documents = browser_documents(pages) if source.browser_dom else pages.items()
    for url, document in documents:
        for item in strategy.run(url, [document]):
            siren = re.sub(r"\s+", "", item.get("siren") or "")
            if not valid_siren(siren):
                continue
            try:
                website = public_https(item.get("website") or "")
                if urlsplit(website).query:
                    continue
                if source.kind == "company" and urlsplit(website).netloc != source.host:
                    continue
            except ValueError:
                continue
            yield url, siren, website


def enrich(connection, path: Path) -> int:
    source = HtmlSource.load(path)
    addresses = socket.getaddrinfo(source.host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ip_address(item[4][0]).is_global for item in addresses):
        raise ValueError("Kaynak yalnız genel ağ adreslerinde çözümlenmelidir.")
    spider = run_spider(HtmlSpider, connection=connection, source=source)
    accepted = set()
    for url, siren, website in extract(source, spider.pages):
        key = f"fr:{siren}"
        row = connection.execute("""
            SELECT name, segment, activity, department FROM kratos.prospect
            WHERE lead_key = %s AND source = 'fr-registry'
        """, (key,)).fetchone()
        if row:
            lead = Lead(
                key=key, name=row["name"], segment=row["segment"], country="FR",
                source="html-" + source.identifier, publisher=source.publisher, source_url=url,
                terms_url=source.terms_url, updated_on=source.updated_on, activity=row["activity"],
                website=website, department=row["department"],
            )
            if db.put(connection, lead):
                accepted.add(key)
    return len(accepted)
