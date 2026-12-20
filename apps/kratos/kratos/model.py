from dataclasses import dataclass
from datetime import UTC, date, datetime
from hashlib import sha256
import re
import unicodedata
from urllib.parse import urlsplit


SEGMENTS = {
    "manufacturer": "Fabrikalar ve Üreticiler",
    "shipper": "Düzenli Göndericiler",
    "exporter": "İhracatçılar",
    "logistics": "Lojistik Şirketleri",
    "fleet": "Filo İşletmecileri",
    "cooperative": "Kooperatifler",
    "warehouse": "Depolar ve Antrepolar",
    "creator": "İçerik Üreticileri",
    "driver": "Açık Rızalı Sürücüler",
}
FIT = {"manufacturer": 30, "shipper": 27, "exporter": 30, "logistics": 35, "fleet": 35,
       "cooperative": 25, "warehouse": 30, "creator": 10, "driver": 15}
SCORE_VERSION = "2"
SUPPRESSION_KEY = re.compile(r"(?:tr:[0-9a-f]{32}|driver:[a-zA-Z0-9_-]{8,80})")
PRIORITY_CITIES = ("Bursa", "Kocaeli", "İstanbul", "Sakarya", "Düzce")
PROVINCES = (
    "Adana Adıyaman Afyonkarahisar Ağrı Aksaray Amasya Ankara Antalya Ardahan Artvin Aydın "
    "Balıkesir Bartın Batman Bayburt Bilecik Bingöl Bitlis Bolu Burdur Bursa Çanakkale Çankırı "
    "Çorum Denizli Diyarbakır Düzce Edirne Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun "
    "Gümüşhane Hakkâri Hatay Iğdır Isparta İstanbul İzmir Kahramanmaraş Karabük Karaman Kars "
    "Kastamonu Kayseri Kırıkkale Kırklareli Kırşehir Kilis Kocaeli Konya Kütahya Malatya Manisa "
    "Mardin Mersin Muğla Muş Nevşehir Niğde Ordu Osmaniye Rize Sakarya Samsun Siirt Sinop "
    "Sivas Şanlıurfa Şırnak Tekirdağ Tokat Trabzon Tunceli Uşak Van Yalova Yozgat Zonguldak"
).split()
ROLE_EMAIL = re.compile(
    r"(?:info|iletisim|contact|sales|satis|export|ihracat|logistics|lojistik|"
    r"marketing|pazarlama|office|destek|support|reklam|isbirligi|kurumsal|"
    r"muhasebe|teklif|bizeulasin|e-ticaret)(?:[._-][a-z0-9-]+)?"
)
FREE_MAIL = {"gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "icloud.com", "yandex.com",
             "yandex.com.tr", "mail.com", "proton.me", "live.com", "msn.com", "outlook.com.tr",
             "hotmail.com.tr", "yahoo.com.tr"}
LEGAL_SUFFIX = re.compile(
    r" (?:(?:anonim|limited) sirketi|ltd (?:sti|sirketi)|a s)(?= |$)| (?:ltd|as|sti)$"
)
LEGAL_ABBREVIATIONS = {"san": "sanayi", "tic": "ticaret", "ith": "ithalat", "ihr": "ihracat"}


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


def folded(value: str) -> str:
    value = value.casefold().replace("ı", "i")
    return "".join(char for char in unicodedata.normalize("NFKD", value) if not unicodedata.combining(char))


def city_name(value: str) -> str:
    return next((city for city in PROVINCES if folded(city) == folded(value.strip())), "")


def company_key(name: str) -> str:
    words = re.findall(r"[a-z0-9]+", folded(name))
    stem = LEGAL_SUFFIX.split(" ".join(words), maxsplit=1)[0]
    normalized = " ".join(LEGAL_ABBREVIATIONS.get(word, word) for word in stem.split() if word != "ve")
    return "tr:" + sha256((normalized or stem).encode()).hexdigest()[:32]


def business_phone(value: str) -> str:
    if not re.fullmatch(r"[0-9+().\s-]+", value):
        return ""
    digits = re.sub(r"[^0-9]", "", value)
    if digits.startswith("0090"):
        digits = digits[4:]
    elif digits.startswith("90") and len(digits) in (9, 12):
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    elif value.startswith("+"):
        return ""
    if re.fullmatch(r"444[0-9]{4}", digits):
        return digits
    if re.fullmatch(r"(?:[234](?!00|99)[0-9]{2}|850|800)[0-9]{7}", digits) and len(set(digits[3:])) > 1:
        return "+90" + digits
    return ""


def host_of(value: str) -> str:
    return (urlsplit(value if "://" in value else "//" + value).hostname or "").removeprefix("www.")


def public_website(value: str) -> str:
    if value.startswith("http://"):
        public_https("https://" + value[7:])
    elif "://" not in value:
        public_https("https://" + value)
    else:
        public_https(value)
    return value


def turkish_source(value: str) -> str:
    suffix = host_of(public_https(value)).rsplit(".", 1)[-1]
    if len(suffix) == 2 and suffix != "tr":
        raise ValueError("Türkiye dışı alan adı veri kaynağı olamaz.")
    return value


def business_email(value: str, website: str) -> str:
    if not re.fullmatch(r"[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9.-]+\.[a-z]{2,24}", value):
        return ""
    mailbox, domain = value.split("@")
    if domain in FREE_MAIL or domain.endswith(".kep.tr"):
        return ""
    brand = domain.split(".")[0].replace("-", "")
    if ROLE_EMAIL.fullmatch(mailbox) or (
        brand and mailbox == brand and host_of(website) == domain
    ):
        return value
    return ""


def business_social(value: str) -> str:
    try:
        parts = urlsplit(public_https(value))
    except ValueError:
        return ""
    host = host_of(value)
    path = parts.path.rstrip("/")
    if host == "youtube.com":
        profile = re.fullmatch(r"/(?:@[\w.-]+|(?:channel|c|user)/[\w.-]+|[\w.-]+)", path)
        if path in ("/watch", "/shorts", "/feed", "/results", "/playlist", "/live"):
            return ""
    elif host == "linkedin.com":
        profile = re.fullmatch(r"/company/[\w.-]+", path)
    else:
        profile = host in {"instagram.com", "facebook.com", "x.com", "twitter.com", "tiktok.com"} and re.fullmatch(
            r"/@?[\w.-]+", path
        )
        if path in ("/p", "/reel", "/reels", "/share", "/explore", "/accounts"):
            return ""
    return f"https://{host}{path}" if profile else ""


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
    city: str = ""
    phone: str = ""
    email: str = ""
    social: str = ""
    relay: str = ""
    reference_url: str = ""
    consent_ref: str = ""
    notice_version: str = ""
    consent_at: datetime | None = None

    def __post_init__(self):
        if self.segment not in SEGMENTS or not SUPPRESSION_KEY.fullmatch(self.key):
            raise ValueError("Geçersiz kayıt türü veya kimlik.")
        city = city_name(self.city)
        if self.country != "TR" or not city or self.updated_on > date.today():
            raise ValueError("Türkiye ili, TR ülke kodu ve geçerli doğrulama tarihi gerekli.")
        object.__setattr__(self, "city", city)
        object.__setattr__(self, "name", normalized_name(self.name))
        if self.terms_url:
            public_https(self.terms_url)
        if self.website:
            public_website(self.website)
        if self.key.startswith("tr:"):
            turkish_source(self.source_url)
            if self.reference_url:
                turkish_source(self.reference_url)
            if (self.segment == "driver" or self.key != company_key(self.name) or not self.activity.strip()
                    or not self.source.startswith("tr-")):
                raise ValueError("Geçerli işletme adı ve faaliyet gerekli.")
            if self.consent_ref or self.notice_version or self.consent_at or self.relay:
                raise ValueError("Kurumsal kayıt rıza alanı içeremez.")
            phone = business_phone(self.phone.strip())
            email = business_email(self.email.strip().lower(), self.website)
            social = business_social(self.social.strip())
            if not (phone or email) or (self.segment == "creator" and not social):
                raise ValueError("Kaynaktaki kurumsal telefon veya e-posta gerekli. İçerik üreticisinin profili de doğrulanmalıdır.")
            object.__setattr__(self, "phone", phone)
            object.__setattr__(self, "email", email)
            object.__setattr__(self, "social", social)
        elif (
            self.segment != "driver" or self.source != "first-party-consent"
            or self.website or self.activity or self.phone or self.email or self.social or self.reference_url
            or not self.terms_url or self.source_url != self.terms_url or not self.relay
            or host_of(public_https(self.relay)) != host_of(self.terms_url) or self.relay == self.terms_url
            or self.consent_at is None or self.consent_at.tzinfo is None
            or self.consent_at > datetime.now(UTC)
            or not re.fullmatch(r"[a-zA-Z0-9_-]{8,80}", self.consent_ref)
            or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,40}", self.notice_version)
        ):
            raise ValueError("Sürücü için geçerli bir birinci taraf rıza kaydı gerekli.")

def score_lead(segment: str, source: str, website: str, activity: str) -> tuple[int, list[str]]:
    score = FIT[segment] + 25
    reasons = [f"Segment uyumu +{FIT[segment]}", "Doğrulanabilir kayıt +25"]
    if source != "first-party-consent":
        score += 20
        reasons.append("Kaynakta yayımlanan kurumsal iletişim +20")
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
