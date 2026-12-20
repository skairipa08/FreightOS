import asyncio
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from time import monotonic
from urllib.parse import urlsplit

from protego import Protego
import scrapy
from scrapy.crawler import CrawlerProcess
from scrapy.exceptions import CloseSpider

from . import db


AGENT = "KratosLeadEngine/1.0 (Turkish business data import)"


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


def run_spider(spider_class, **kwargs):
    process = CrawlerProcess({"LOG_LEVEL": "CRITICAL"})
    crawler = process.create_crawler(spider_class)
    process.crawl(crawler, **kwargs)
    process.start()
    spider = getattr(crawler, "spider", None)
    if spider is None or not spider.completed:
        raise ValueError(getattr(spider, "failure", None) or "Tarama tamamlanamadı.")
    return spider
