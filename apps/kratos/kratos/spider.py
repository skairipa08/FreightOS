import asyncio
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from time import monotonic
from urllib.parse import urlsplit

from protego import Protego
import scrapy
from scrapy.crawler import CrawlerProcess
from scrapy.exceptions import CloseSpider

from . import db, registry
from .model import valid_siren


AGENT = "KratosLeadEngine/1.0 (public business registry research)"


def retry_seconds(raw: bytes | None) -> int:
    if raw:
        try:
            return max(60, int(raw))
        except ValueError:
            try:
                until = parsedate_to_datetime(raw.decode("ascii"))
                if until.tzinfo is not None:
                    return max(60, int((until - datetime.now(UTC)).total_seconds()) + 1)
            except (ValueError, UnicodeDecodeError, OverflowError):
                pass
    return 300


class SourcePacing:
    def __init__(self, crawler):
        self.crawler = crawler
        self.last_request = 0.0

    @classmethod
    def from_crawler(cls, crawler):
        return cls(crawler)

    async def process_request(self, request):
        interval = self.crawler.spider.delay
        await asyncio.sleep(max(0, interval - (monotonic() - self.last_request)))
        self.last_request = monotonic()


class AuthorizedSpider(scrapy.Spider):
    """İzinli uç noktalar ve robots.txt üzerinden tek istekli aktarım."""
    custom_settings = {
        "USER_AGENT": AGENT,
        "CONCURRENT_REQUESTS": 1,
        "CONCURRENT_REQUESTS_PER_DOMAIN": 1,
        "DOWNLOADER_MIDDLEWARES": {"kratos.spider.SourcePacing": 100},
        "DOWNLOAD_TIMEOUT": 25,
        "DOWNLOAD_MAXSIZE": 2_000_000,
        "DOWNLOAD_WARNSIZE": 0,
        "REDIRECT_ENABLED": False,
        "METAREFRESH_ENABLED": False,
        "RETRY_ENABLED": False,
        "COOKIES_ENABLED": False,
        "HTTPPROXY_ENABLED": False,
        "TELNETCONSOLE_ENABLED": False,
        "HTTPCACHE_ENABLED": False,
        "LOGSTATS_INTERVAL": 0,
        "LOG_LEVEL": "CRITICAL",
    }

    def __init__(self, connection, base: str, delay: int = 1, **kwargs):
        super().__init__(**kwargs)
        self.db = connection
        self.base = base
        self.host = urlsplit(base).netloc
        self.delay = delay
        self.robots = Protego.parse("")
        self.failure = None
        self.completed = False

    def stop(self, reason: str):
        self.failure = reason
        raise CloseSpider(reason)

    async def start(self):
        remaining = db.remaining_cooldown(self.db, self.host)
        if remaining:
            self.failure = f"Kaynak bekleme süresi {remaining} saniye."
            return
        yield scrapy.Request(
            self.base + "/robots.txt", callback=self.read_robots, errback=self.failed,
            meta={"handle_httpstatus_all": True},
        )

    def read_robots(self, response):
        if response.status == 200:
            if not response.headers.get(b"Content-Type", b"").lower().startswith(b"text/plain"):
                self.stop("robots_content_type")
            self.robots = Protego.parse(response.body.decode("utf-8", errors="replace"))
            delay = self.robots.crawl_delay(AGENT) or 0
            rate = self.robots.request_rate(AGENT)
            if rate and rate.requests:
                delay = max(delay, rate.seconds / rate.requests)
            self.delay = max(self.delay, delay)
        elif response.status not in (404, 410):
            self.check_status(response)
        return self.next_request()

    def request(self, url, callback, **kwargs):
        parts = urlsplit(url)
        if f"{parts.scheme}://{parts.netloc}" != self.base or not self.robots.can_fetch(url, AGENT):
            self.stop("source_robots_or_origin_denied")
        return scrapy.Request(
            url, callback=callback, errback=self.failed, cb_kwargs=kwargs,
            meta={"handle_httpstatus_all": True}, dont_filter=True,
        )

    def failed(self, failure):
        self.stop(f"source_transport_{failure.type.__name__}")

    def check_status(self, response):
        if response.status in (429, 503):
            db.cool_down(self.db, self.host, retry_seconds(response.headers.get(b"Retry-After")))
        if response.status != 200:
            self.stop(f"source_http_{response.status}")


class RegistrySpider(AuthorizedSpider):
    name = "kratos_fr_registry"

    def __init__(self, connection, target: int, refresh_limit: int = 0):
        super().__init__(connection, registry.BASE)
        self.target = target
        self.refresh_limit = refresh_limit
        self.read_count = 0
        self.rejected = 0
        self.exhausted = set()
        self.refresh_keys = iter(
            row["lead_key"][3:] for row in self.db.execute("""
                SELECT lead_key FROM kratos.observation WHERE source = 'fr-registry'
                ORDER BY last_seen, lead_key LIMIT %s
            """, (refresh_limit,)).fetchall()
        ) if self.refresh_limit else iter(())
        segments = tuple(registry.ACTIVITIES)
        self.quotas = {
            key: target // len(segments) + int(index < target % len(segments))
            for index, key in enumerate(segments)
        }

    def next_request(self):
        if self.refresh_limit:
            siren = next(self.refresh_keys, None)
            if siren:
                return self.request(registry.lookup_url(siren), self.refresh_company, siren=siren)
        else:
            counts = db.registry_counts(self.db)
            for segment, quota in self.quotas.items():
                if (sum(counts.values()) < self.target
                    and counts.get(segment, 0) < quota and segment not in self.exhausted):
                    page = db.next_page(self.db, f"fr-naf08-v1:{segment}")
                    return self.request(registry.search_url(segment, page), self.parse_page, segment=segment, page=page)
        self.completed = True
        return None

    def content(self, response) -> dict:
        self.check_status(response)
        try:
            result = response.json()
        except (ValueError, AttributeError):
            self.stop("source_invalid_json")
        if not isinstance(result, dict) or not isinstance(result.get("results"), list):
            self.stop("source_schema_changed")
        if any(not isinstance(record, dict) for record in result["results"]):
            self.stop("source_schema_changed")
        return result

    def parse_page(self, response, segment, page):
        payload = self.content(response)
        pages = payload.get("total_pages")
        if type(pages) is not int or pages < 0 or payload.get("page") != page:
            self.stop("source_pagination_changed")
        counts = db.registry_counts(self.db)
        for row in payload["results"]:
            if counts.get(segment, 0) >= self.quotas[segment] or sum(counts.values()) >= self.target:
                break
            self.read_count += 1
            siren = row.get("siren")
            if isinstance(siren, str) and valid_siren(siren) and registry.has_objection(row):
                key = f"fr:{siren}"
                if self.db.execute(
                    "SELECT 1 FROM kratos.observation WHERE lead_key = %s LIMIT 1", (key,),
                ).fetchone():
                    db.exclude(self.db, key, permanent=True)
                    counts = db.registry_counts(self.db)
                self.rejected += 1
                continue
            lead = registry.parse_company(row)
            if lead is None or lead.segment != segment:
                self.rejected += 1
                continue
            if db.put(self.db, lead):
                counts = db.registry_counts(self.db)
        else:
            exhausted = page >= pages or page >= 100
            db.save_page(self.db, f"fr-naf08-v1:{segment}", 1 if exhausted else page + 1)
            if exhausted:
                self.exhausted.add(segment)
        self.db.commit()
        return self.next_request()

    def refresh_company(self, response, siren):
        payload = self.content(response)
        row = next((record for record in payload["results"] if record.get("siren") == siren), {})
        lead = registry.parse_company(row)
        if lead is None:
            db.exclude(self.db, f"fr:{siren}", permanent=registry.has_objection(row))
            self.rejected += 1
        else:
            db.put(self.db, lead)
        self.read_count += 1
        self.db.commit()
        return self.next_request()


def run_spider(spider_class, **kwargs):
    process = CrawlerProcess({"LOG_LEVEL": "CRITICAL"})
    crawler = process.create_crawler(spider_class)
    process.crawl(crawler, **kwargs)
    process.start()
    spider = getattr(crawler, "spider", None)
    if spider is None or not spider.completed:
        raise ValueError(getattr(spider, "failure", None) or "Tarama tamamlanamadı.")
    return spider
