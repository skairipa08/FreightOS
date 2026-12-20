from dataclasses import dataclass
from datetime import UTC, date, datetime
import re
import unicodedata
from urllib.parse import urlsplit


SEGMENTS = {
    "manufacturer": "Üretici",
    "shipper": "Potansiyel gönderici",
    "logistics": "Lojistik şirketi",
    "fleet": "Potansiyel filo işletmecisi",
    "cooperative": "Kooperatif",
    "creator": "Profesyonel içerik stüdyosu",
    "driver": "Açık rızalı sürücü",
}
FIT = {"manufacturer": 30, "shipper": 27, "logistics": 35, "fleet": 35,
       "cooperative": 25, "creator": 10, "driver": 15}
SCORE_VERSION = "1"
SUPPRESSION_KEY = re.compile(r"(?:fr:[0-9]{9}|driver:[a-zA-Z0-9_-]{8,80})")


def public_https(value: str) -> str:
    parts = urlsplit(value)
    host = parts.hostname or ""
    if (
        parts.scheme != "https" or not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,63}", host)
        or host.endswith((".local", ".internal", ".test", ".localhost"))
        or parts.username is not None or parts.port is not None or parts.fragment
        or "\\" in value or any(char.isspace() for char in value)
    ):
        raise ValueError("Geçerli bir genel HTTPS adresi gerekli.")
    return value


def valid_siren(value: str) -> bool:
    if not re.fullmatch(r"[0-9]{9}", value) or value == "000000000":
        return False
    digits = [int(char) for char in value]
    total = sum(sum(divmod(digit * 2, 10)) if i % 2 else digit for i, digit in enumerate(digits))
    return total % 10 == 0


def normalized_name(value: str) -> str:
    display = " ".join(unicodedata.normalize("NFKC", value).split())
    if (
        not 2 <= len(display) <= 200 or not any(char.isalpha() for char in display)
        or "@" in display or "[PROTÉGÉ]" in display.upper()
        or any(unicodedata.category(char).startswith("C") for char in display)
    ):
        raise ValueError("Geçersiz kayıt adı.")
    return display


@dataclass(frozen=True)
class Lead:
    key: str
    name: str
    segment: str
    country: str
    source: str
    publisher: str
    source_url: str
    terms_url: str
    updated_on: date
    activity: str = ""
    website: str = ""
    department: str = ""
    consent_ref: str = ""
    notice_version: str = ""
    consent_at: datetime | None = None

    def __post_init__(self):
        if self.segment not in SEGMENTS or not SUPPRESSION_KEY.fullmatch(self.key):
            raise ValueError("Geçersiz kayıt türü veya kimlik.")
        if not re.fullmatch(r"[A-Z]{2}", self.country) or self.updated_on > date.today():
            raise ValueError("Geçersiz ülke veya tarih.")
        object.__setattr__(self, "name", normalized_name(self.name))
        if self.key.startswith("fr:"):
            if self.segment == "driver" or self.country != "FR" or not valid_siren(self.key[3:]):
                raise ValueError("Geçersiz SIREN.")
            if self.consent_ref or self.notice_version or self.consent_at:
                raise ValueError("Kurumsal kayıt rıza alanı içeremez.")
            public_https(self.source_url)
        elif (
            self.segment != "driver" or self.source != "first-party-consent" or self.source_url
            or self.website or self.activity or self.department
            or self.consent_at is None or self.consent_at.tzinfo is None
            or self.consent_at > datetime.now(UTC)
            or not re.fullmatch(r"[a-zA-Z0-9_-]{8,80}", self.consent_ref)
            or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,40}", self.notice_version)
        ):
            raise ValueError("Sürücü için geçerli bir birinci taraf rıza kaydı gerekli.")
        public_https(self.terms_url)
        if self.website:
            public_https(self.website)

def score_lead(segment: str, source: str, website: str, activity: str) -> tuple[int, list[str]]:
    score = FIT[segment] + 25
    reasons = [f"Segment uyumu +{FIT[segment]}", "Doğrulanabilir kayıt +25"]
    if source == "fr-registry":
        score += 20
        reasons.append("Aktif resmî kayıt +20")
    if source == "first-party-consent":
        score += 20
        reasons.append("Belgelenmiş açık rıza +20")
    if website:
        score += 10
        reasons.append("Kurumsal web adresi +10")
    if activity:
        score += 10
        reasons.append("Kayıtlı faaliyet +10")
    return score, reasons
