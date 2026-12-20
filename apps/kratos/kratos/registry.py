"""Türkiye kaynaklarından kurumsal iletişim kaydı aktarımı."""

from datetime import date, timedelta
import json
from pathlib import Path
import re

from .model import Lead, PRIORITY_CITIES, company_key, folded, host_of, turkish_source


REQUIRED = {"name", "city", "country", "activity", "segment", "source_url"}
OPTIONAL = {"website", "phone", "email", "social", "reference_url"}


def company(row: dict, *, source: str, publisher: str, checked: date, terms_url: str = "") -> Lead:
    if not isinstance(row, dict) or not REQUIRED <= row.keys() or row.keys() - REQUIRED - OPTIONAL:
        raise ValueError("Kurumsal kayıt alanları geçersiz.")
    if not all(isinstance(value, str) for value in row.values()):
        raise ValueError("Kurumsal kayıt alanları metin olmalıdır.")
    if not date.today() - timedelta(days=90) <= checked <= date.today():
        raise ValueError("Doğrulama tarihi son 90 gün içinde olmalıdır.")
    return Lead(key=company_key(row["name"]), source=source, publisher=publisher,
                updated_on=checked, terms_url=terms_url, **row)


def read_reviewed(path: Path) -> list[Lead]:
    rows = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(rows, list) or not rows:
        raise ValueError("Doğrulanmış kayıt dosyası boş veya geçersiz.")
    leads = []
    for index, row in enumerate(rows, start=1):
        try:
            fields = dict(row)
            checked = date.fromisoformat(fields.pop("verified_on"))
            leads.append(company(fields, source="tr-reviewed", publisher=fields["name"], checked=checked))
        except (TypeError, ValueError, KeyError) as exc:
            raise ValueError(f"İlk doğrulama durduruldu. Geçersiz kayıt satırı: {index}.") from exc
    return leads


def read_published(path: Path) -> tuple[list[Lead], int]:
    batches = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(batches, list) or not batches:
        raise ValueError("Yayıncı aktarımı boş veya geçersiz.")
    leads = []
    rejected = 0
    for batch in batches:
        if not isinstance(batch, dict) or set(batch) != {
            "identifier", "publisher", "download_page", "verified_on", "rows",
        }:
            raise ValueError("Yayıncı aktarımının kapsamı geçersiz.")
        identifier = batch["identifier"]
        publisher = batch["publisher"]
        if (not isinstance(identifier, str) or not re.fullmatch(r"[a-z0-9-]{3,60}", identifier)
                or not isinstance(publisher, str) or not publisher.strip()
                or not isinstance(batch["rows"], list) or not batch["rows"]):
            raise ValueError("Yayıncı bilgisi veya satırlar eksik.")
        download_page = turkish_source(batch["download_page"])
        checked = date.fromisoformat(batch["verified_on"])
        for row in batch["rows"]:
            try:
                if not isinstance(row, dict) or host_of(row.get("source_url", "")) != host_of(download_page):
                    raise ValueError("Kaynak, yayıncının indirme sayfası ile aynı alanda olmalıdır.")
                leads.append(company(row, source="tr-bulk-" + identifier, publisher=publisher,
                                     checked=checked, terms_url=download_page))
            except (TypeError, ValueError):
                rejected += 1
    if not leads:
        raise ValueError("Yayıncı aktarımında doğrulanan Türkiye kaydı yok.")
    return leads, rejected


def priority(city: str) -> int:
    return PRIORITY_CITIES.index(city) if city in PRIORITY_CITIES else len(PRIORITY_CITIES)


def unique(offers):
    seen = set()
    for lead in sorted(offers, key=lambda item: (priority(item.city), folded(item.name))):
        identities = {("name", lead.key)}
        identities.update(
            (kind, value) for kind, value in (
                ("phone", lead.phone), ("email", lead.email), ("social", lead.social),
                ("website", host_of(lead.website)),
            ) if value
        )
        duplicate = not seen.isdisjoint(identities)
        seen.update(identities)
        if not duplicate:
            yield lead
