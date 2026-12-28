from dataclasses import dataclass
from datetime import date
from ipaddress import ip_address
import json
from pathlib import Path
import re
import socket
from urllib.parse import urlsplit

from .model import SEGMENTS, city_name, public_https, public_website, turkish_source
from .registry import company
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
    fields: dict[str, str]
    country: str
    city: str = ""
    segment: str = ""
    activity: str = ""
    format: str = "html"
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
            or self.kind not in ("directory", "association", "company", "api")
            or self.country != "TR"
            or self.format not in ("html", "json")
            or self.format == "json" and (self.kind != "api" or self.browser_dom)
            or not isinstance(self.publisher, str) or not 2 <= len(self.publisher.strip()) <= 100
            or not 0 <= (date.today() - self.authorized_on).days <= 90
            or self.updated_on > date.today() or type(self.delay) is not int or not 1 <= self.delay <= 120
            or type(self.browser_dom) is not bool or not 1 <= len(self.urls) <= 10
            or not isinstance(self.row_selector, str) or not 0 < len(self.row_selector) <= 200
            or not isinstance(self.fields, dict)
            or not {"name"} <= self.fields.keys()
            or not self.fields.keys() <= {"name", "country", "city", "segment", "activity",
                                         "phone", "email", "website", "social"}
            or not {"phone", "email"} & self.fields.keys()
            or not (self.city and city_name(self.city) or "city" in self.fields)
            or not (self.segment in SEGMENTS and self.segment != "driver" or "segment" in self.fields)
            or not (self.activity or "activity" in self.fields)
            or not all(isinstance(value, str) and 0 < len(value) <= 200 for value in self.fields.values())
        ):
            raise ValueError("Yetkili HTML kaynak manifesti geçersiz.")
        public_https(self.terms_url)
        if any(
            urlsplit(turkish_source(url)).netloc != self.host or urlsplit(url).query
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
        self.format = source.format

    def next_request(self):
        url = next(self.urls, None)
        if url is None:
            self.completed = True
            return None
        return self.request(url, self.parse_html)

    def parse_html(self, response):
        self.check_status(response)
        content_type = response.headers.get(b"Content-Type", b"").lower()
        if self.format == "json" and content_type.startswith(b"application/json"):
            self.pages[response.url] = response.json()
        elif self.format == "html" and content_type.startswith(b"text/html"):
            self.pages[response.url] = response.text
        else:
            self.stop("source_content_type")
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


def documents(source: HtmlSource, pages):
    if source.format == "json":
        for url, document in pages.items():
            rows = document if source.row_selector == "." else (
                document.get(source.row_selector) if isinstance(document, dict) else None
            )
            if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
                raise ValueError("Yetkili API veri şeması değişti.")
            yield url, [{field: row.get(key) for field, key in source.fields.items()} for row in rows]
        return
    from crawl4ai import JsonCssExtractionStrategy

    strategy = JsonCssExtractionStrategy({
        "name": "Türkiye kurumsal adayları", "baseSelector": source.row_selector,
        "fields": [
            ({"name": field, "selector": selector, "type": "attribute", "attribute": "href"}
             if field in {"website", "social"} else {"name": field, "selector": selector, "type": "text"})
            for field, selector in source.fields.items()
        ],
    })
    pages = browser_documents(pages) if source.browser_dom else pages.items()
    for url, document in pages:
        yield url, strategy.run(url, [document])


def extract(source: HtmlSource, pages):
    for url, items in documents(source, pages):
        if not items:
            raise ValueError("Yetkili kaynak sayfası boş veya seçim kuralları değişmiş.")
        for item in items:
            row = {"country": source.country, "city": source.city, "segment": source.segment,
                   "activity": source.activity, "source_url": url}
            for field in source.fields:
                value = item.get(field)
                row[field] = value.strip() if isinstance(value, str) else ""
            try:
                if row.get("website"):
                    try:
                        public_website(row["website"])
                    except ValueError:
                        row["website"] = ""
                yield company(row, source="tr-" + source.identifier, publisher=source.publisher,
                              checked=source.updated_on, terms_url=source.terms_url)
            except ValueError:
                continue


def collect(connection, path: Path):
    source = HtmlSource.load(path)
    addresses = socket.getaddrinfo(source.host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ip_address(item[4][0]).is_global for item in addresses):
        raise ValueError("Kaynak yalnız genel ağ adreslerinde çözümlenmelidir.")
    spider = run_spider(HtmlSpider, connection=connection, source=source)
    leads = list(extract(source, spider.pages))
    if not leads:
        raise ValueError("Kaynakta doğrulanan Türkiye kaydı yok.")
    return leads
