import csv
from datetime import datetime
from pathlib import Path

from .model import Lead


FIELDS = {
    "subject_id", "alias", "country", "status", "purpose",
    "consent_at", "receipt", "notice_version", "notice_url",
    "city", "business_relay_url", "business_relay_verified",
}


def read_consents(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream, strict=True)
        if len(rows.fieldnames or []) != len(FIELDS) or set(rows.fieldnames or []) != FIELDS:
            raise ValueError("Rıza CSV başlıkları beklenen şemayla eşleşmiyor.")
        for row in rows:
            try:
                if set(row) != FIELDS or not all(isinstance(value, str) for value in row.values()):
                    raise ValueError
                if row["purpose"] != "kratos_prospecting" or row["status"] != "granted":
                    raise ValueError
                if row["business_relay_verified"] != "true":
                    raise ValueError
                consent_at = datetime.fromisoformat(row["consent_at"])
                yield Lead(
                    key="driver:" + row["subject_id"], name=row["alias"], segment="driver",
                    country=row["country"], source="first-party-consent",
                    publisher="Birinci taraf rıza kaydı", source_url=row["notice_url"],
                    terms_url=row["notice_url"], city=row["city"], relay=row["business_relay_url"],
                    updated_on=consent_at.date(), consent_ref=row["receipt"],
                    notice_version=row["notice_version"], consent_at=consent_at,
                )
            except ValueError:
                raise ValueError(f"Rıza CSV dosyasında geçersiz satır ({rows.line_num}).") from None
