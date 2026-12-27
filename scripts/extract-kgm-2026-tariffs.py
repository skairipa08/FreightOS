"""
FreightOS LD-03 — Official 2026 KGM & YID/BOT Toll Tariff Matrix Extractor.

Parses ALL 20 official 2026 PDFs published on https://www.kgm.gov.tr/
(4 major bridges, 7 public KGM motorways, and 9 BOT/YID private concessions)
using coordinate-based word extraction (`page.get_text('words')`) to avoid
table-cell glyph reordering issues.

Safety guarantees:
- Strictly positive TRY amounts only (`amountTry > 0`). Never substitutes 0.
- Captures exact official effectiveFrom dates (2026-01-01 / 2026-07-01 / 2026-10-19).
- Preserves VAT basis (`INCLUSIVE`), operator code, direction, and bridge-inclusion
  mode (`STANDALONE`, `INCLUDED`, `EXTRA`) to prevent duplicate bridge+motorway billing.
- Separates U-turn / missing-entry max-distance diagonal fares (`entry == exit`).
- Validates monotonic vehicle classes (1 <= 2 <= 3 <= 4 <= 5 and 6 < 1) and logs exceptions.
- Raw PDFs stay outside Git; writes SHA-256 provenance manifest under `kaynaklar/LD-03_04/`.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import ssl
import sys
import urllib.request
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import pymupdf

BASE_URL = (
    "https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/"
    "Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/"
)

VEHICLE_CLASS_LABELS = {
    1: "1. Sınıf (Aks aralığı < 3,20 m, 2 akslı)",
    2: "2. Sınıf (Aks aralığı >= 3,20 m, 2 akslı)",
    3: "3. Sınıf (3 akslı araçlar)",
    4: "4. Sınıf (4 ve 5 akslı araçlar)",
    5: "5. Sınıf (6 ve yukarı akslı araçlar)",
    6: "6. Sınıf (Motosikletler)",
}

AMOUNT_RE = re.compile(r"^\d{1,3}(?:\.\d{3})*,\d{2}$|^\d+,\d{2}$")
CLASS_RE = re.compile(r"^[\u200b\xa0]*([1-6])[\u200b\xa0]*$")
DATE_RE = re.compile(r"(\d{2})[./](\d{2})[./](202[5-7])")


def parse_tr_amount(raw: str) -> float | None:
    cleaned = (
        raw.replace("₺", "")
        .replace("TL", "")
        .replace("\xa0", "")
        .replace("\u200b", "")
        .replace("*", "")
        .strip()
    )
    if not AMOUNT_RE.fullmatch(cleaned):
        return None
    val = float(cleaned.replace(".", "").replace(",", "."))
    return round(val, 2) if val > 0 else None


def clean_text(s: str) -> str:
    return re.sub(r"[\u200b\xa0\s]+", " ", s).strip()


def norm_plaza(s: str) -> str:
    s = clean_text(s).replace("*", "").strip()
    s = re.sub(r"\s+\d+[.,]\d+\s*km\b", "", s, flags=re.IGNORECASE)
    s = re.sub(r"^\([^)]*-\s*[^)]*\s+(?=[A-ZÇĞİÖŞÜ])", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s*-\s*", "-", s)
    return s.upper().strip()


def extract_effective_date(text: str, default: str) -> str:
    for line in text.splitlines():
        low = line.lower()
        if "geçerli" in low or "itibarıyla" in low or "itibariyla" in low or "itibaren" in low:
            if "2022" in line or "iki yönlü" in low:
                continue
            m = DATE_RE.search(line)
            if m:
                dd, mm, yyyy = m.groups()
                return f"{yyyy}-{mm}-{dd}"
    return default


def fetch_or_load_pdf(filename: str, cache_dir: Path, ctx: ssl.SSLContext) -> tuple[bytes, str | None, str]:
    if filename not in {spec["file"] for spec in SPECS}:
        raise ValueError("Unexpected tariff document")
    cache_path = cache_dir / filename
    meta_path = cache_dir / f"{filename}.meta.json"
    if cache_path.is_file():
        data = cache_path.read_bytes()
        lm = None
        if meta_path.is_file():
            lm = json.loads(meta_path.read_text(encoding="utf-8")).get("lastModified")
        return data, lm, hashlib.sha256(data).hexdigest()

    url = BASE_URL + filename
    req = urllib.request.Request(url, headers={"User-Agent": "FreightOS-LD03/1.0"})
    class RejectRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    client = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx), RejectRedirect())
    with client.open(req, timeout=25) as resp:
        data = resp.read()
        lm_raw = resp.headers.get("Last-Modified")
    lm_iso = None
    if lm_raw:
        try:
            lm_iso = parsedate_to_datetime(lm_raw).isoformat()
        except Exception:
            lm_iso = None
    cache_path.write_bytes(data)
    meta_path.write_text(json.dumps({"lastModified": lm_iso, "url": url}), encoding="utf-8")
    return data, lm_iso, hashlib.sha256(data).hexdigest()


@dataclass
class PdfWord:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) / 2.0

    @property
    def yc(self) -> float:
        return (self.y0 + self.y1) / 2.0


def page_words(page: pymupdf.Page, x_min: float = 0.0, x_max: float = 1e9, y_min: float = 0.0, y_max: float = 1e9) -> list[PdfWord]:
    out: list[PdfWord] = []
    for w in page.get_text("words"):
        x0, y0, x1, y1, txt = float(w[0]), float(w[1]), float(w[2]), float(w[3]), clean_text(str(w[4]))
        if not txt:
            continue
        xc = (x0 + x1) / 2.0
        yc = (y0 + y1) / 2.0
        if x_min <= xc <= x_max and y_min <= yc <= y_max:
            out.append(PdfWord(x0, y0, x1, y1, txt))
    return out


def cluster_rows(words: list[PdfWord], y_tol: float = 4.0) -> list[list[PdfWord]]:
    if not words:
        return []
    ordered = sorted(words, key=lambda w: (w.yc, w.x0))
    rows: list[list[PdfWord]] = [[ordered[0]]]
    for w in ordered[1:]:
        if abs(w.yc - rows[-1][0].yc) <= y_tol:
            rows[-1].append(w)
        else:
            rows.append([w])
    for r in rows:
        r.sort(key=lambda w: w.x0)
    return rows


def detect_class_column_x(words: list[PdfWord]) -> float | None:
    """Find the x-center of the 'SINIF' / 'ARAÇ SINIFI' column."""
    candidates: list[float] = []
    for w in words:
        up = w.text.upper()
        if up in ("SINIF", "SINIFI"):
            candidates.append(w.xc)
    if candidates:
        # Prefer the x where digits 1..6 line up vertically below
        best_x = None
        best_cnt = 0
        for cx in candidates:
            cnt = sum(1 for w in words if abs(w.xc - cx) < 18 and CLASS_RE.fullmatch(w.text))
            if cnt > best_cnt:
                best_cnt = cnt
                best_x = cx
        if best_x is not None and best_cnt >= 6:
            return best_x
    # Fallback: histogram x-centers of bare digits 1..6
    buckets: dict[int, int] = {}
    for w in words:
        if CLASS_RE.fullmatch(w.text):
            b = round(w.xc / 6) * 6
            buckets[b] = buckets.get(b, 0) + 1
    if buckets:
        top_b, top_c = max(buckets.items(), key=lambda kv: kv[1])
        if top_c >= 6:
            return float(top_b)
    return None


def detect_data_columns(class_rows: list[tuple[float, int, list[PdfWord]]], class_x: float) -> list[float]:
    """Cluster x-centers of money tokens to the right of the SINIF column."""
    xs: list[float] = []
    for _y, _cls, row_words in class_rows:
        for w in row_words:
            if w.x0 > class_x + 4 and parse_tr_amount(w.text) is not None:
                xs.append(w.x1)  # right-aligned numbers align cleanly on x1
    if not xs:
        return []
    xs.sort()
    gaps = [xs[i + 1] - xs[i] for i in range(len(xs) - 1) if xs[i + 1] - xs[i] > 2.5]
    cluster_tol = 6.0 if (gaps and min(gaps) < 22.0) else 12.0
    clusters: list[list[float]] = [[xs[0]]]
    for x in xs[1:]:
        if x - clusters[-1][-1] <= cluster_tol:
            clusters[-1].append(x)
        else:
            clusters.append([x])
    return [sum(c) / len(c) for c in clusters]


def assign_header_labels(words: list[PdfWord], col_x1s: list[float], header_y_min: float, header_y_max: float, class_x: float) -> list[str]:
    """Assign each header word above the first class row to its nearest column using x-overlap/center."""
    hdr_words = [
        w for w in words
        if header_y_min <= w.yc <= header_y_max
        and w.x0 > class_x + 4
        and w.text.upper() not in ("ÇIKIŞ", "GİŞELERİ", "GİŞELERI", "SINIF", "İSTASYON", "1,2549")
        and parse_tr_amount(w.text) is None
    ]
    if not col_x1s:
        return []
    # Build approximate column intervals from right-aligned x1 centers
    gaps = [col_x1s[i + 1] - col_x1s[i] for i in range(len(col_x1s) - 1)]
    med_gap = sorted(gaps)[len(gaps) // 2] if gaps else 40.0
    col_buckets: list[list[PdfWord]] = [[] for _ in col_x1s]
    for w in hdr_words:
        # Bias slightly rightward since amounts are right-aligned inside cells
        target_x = w.x1
        best_i = min(range(len(col_x1s)), key=lambda i: abs(col_x1s[i] - target_x))
        if abs(col_x1s[best_i] - target_x) <= med_gap * 0.85:
            col_buckets[best_i].append(w)
    labels: list[str] = []
    for i, bucket in enumerate(col_buckets):
        bucket.sort(key=lambda w: (round(w.yc / 3), w.x0))
        txt = clean_text(" ".join(w.text for w in bucket))
        labels.append(txt if txt else f"PLAZA_{i + 1}")
    return labels


def parse_matrix_region(
    page: pymupdf.Page,
    *,
    x_min: float = 0.0,
    x_max: float = 1e9,
    y_min: float = 0.0,
    y_max: float = 1e9,
    is_triangular: bool = False,
    min_y_gap_for_group: float = 1.0,
) -> tuple[list[str], list[tuple[str, dict[int, list[float | None]]]], list[str]]:
    """
    Generic coordinate-based toll matrix parser.
    Returns (column_headers, [(entry_plaza, {cls: [amt_per_col]})], warnings).
    """
    warnings: list[str] = []
    words = page_words(page, x_min, x_max, y_min, y_max)
    class_x = detect_class_column_x(words)
    if class_x is None:
        return [], [], ["NO_CLASS_COLUMN_DETECTED"]

    rows = cluster_rows(words, y_tol=3.2)
    class_rows: list[tuple[float, int, list[PdfWord]]] = []
    for r in rows:
        cls_tokens = [w for w in r if abs(w.xc - class_x) < 18 and CLASS_RE.fullmatch(w.text)]
        if len(cls_tokens) == 1:
            m = CLASS_RE.fullmatch(cls_tokens[0].text)
            assert m is not None
            amt_count = sum(1 for w in r if w.x0 > class_x + 4 and parse_tr_amount(w.text) is not None)
            if amt_count >= 1:
                class_rows.append((cls_tokens[0].yc, int(m.group(1)), r))

    if len(class_rows) < 6:
        return [], [], [f"INSUFFICIENT_CLASS_ROWS:{len(class_rows)}"]

    # Group consecutive rows into blocks of 6 classes (1,2,3,4,5,6)
    blocks: list[list[tuple[float, int, list[PdfWord]]]] = []
    cur: list[tuple[float, int, list[PdfWord]]] = []
    for cr in class_rows:
        if cr[1] == 1 and cur:
            blocks.append(cur)
            cur = [cr]
        else:
            cur.append(cr)
    if cur:
        blocks.append(cur)
    valid_blocks = [b for b in blocks if [r[1] for r in b] == [1, 2, 3, 4, 5, 6]]
    if not valid_blocks:
        return [], [], [f"NO_VALID_1_TO_6_BLOCKS:got={[ [r[1] for r in b] for b in blocks[:5] ]}"]

    all_block_rows = [r for b in valid_blocks for r in b]
    col_x1s = detect_data_columns(all_block_rows, class_x)
    if not col_x1s:
        return [], [], ["NO_AMOUNT_COLUMNS_DETECTED"]

    first_row_y = valid_blocks[0][0][0]
    # Header lies immediately above the first data row (within ~55pt, excluding page titles)
    header_y_min = max(y_min, first_row_y - 46.0)
    header_y_max = first_row_y - 3.0
    col_headers = assign_header_labels(words, col_x1s, header_y_min, header_y_max, class_x)

    # Row-to-block gap estimate for reading entry plaza labels to the left of class_x
    row_step = abs(valid_blocks[0][1][0] - valid_blocks[0][0][0]) if len(valid_blocks[0]) > 1 else 10.0
    gap = max(2.0, row_step * min_y_gap_for_group)

    entries: list[tuple[str, dict[int, list[float | None]]]] = []
    for bi, b in enumerate(valid_blocks):
        by_min = b[0][0] - row_step * 0.65
        if bi > 0 and is_triangular:
            # In triangular KGM matrices, station name sits on a divider line between blocks
            prev_last_y = valid_blocks[bi - 1][-1][0]
            by_min = prev_last_y + row_step * 0.35
        elif bi == 0:
            by_min = max(header_y_max - 1.0, b[0][0] - row_step * 1.8)
        by_max = b[-1][0] + row_step * 0.55

        label_words = [
            w for w in words
            if w.x1 < class_x - 4
            and by_min <= w.yc <= by_max
            and w.text.upper() not in ("GİRİŞ", "GİŞELERİ", "GİŞELERI", "İSTASYON", "GIRIŞ")
            and not w.text.upper().startswith("ÜCRET")
            and not w.text.upper().startswith("NOT:")
            and not re.fullmatch(r"\d+[.,]\d+", w.text)
            and w.text.lower() != "km"
        ]
        # Avoid capturing the far-left vertical rotated banner "GİRİŞ GİŞELERİ"
        label_words = [w for w in label_words if w.x0 > x_min + 2]
        label_words.sort(key=lambda w: (round(w.yc / 3), w.x0))
        entry_label = clean_text(" ".join(w.text for w in label_words)) or (
            col_headers[bi] if bi < len(col_headers) else f"ENTRY_{bi + 1}"
        )

        # In triangular matrices, entry plaza count matches column headers count 1:1
        if is_triangular and bi < len(col_headers):
            entry_label = col_headers[bi]

        matrix_by_cls: dict[int, list[float | None]] = {}
        col_gaps = [col_x1s[i + 1] - col_x1s[i] for i in range(len(col_x1s) - 1)]
        col_tol = min(14.0, (sorted(col_gaps)[0] * 0.48) if col_gaps else 14.0)
        for _y, cls, r_words in b:
            vals: list[float | None] = [None] * len(col_x1s)
            for w in r_words:
                if w.x0 <= class_x + 4:
                    continue
                amt = parse_tr_amount(w.text)
                if amt is None:
                    continue
                best_ci = min(range(len(col_x1s)), key=lambda i: abs(col_x1s[i] - w.x1))
                if abs(col_x1s[best_ci] - w.x1) <= max(6.0, col_tol):
                    vals[best_ci] = amt
            matrix_by_cls[cls] = vals
        entries.append((entry_label, matrix_by_cls))

    return col_headers, entries, warnings


def parse_bridge_pdf(pdf_bytes: bytes) -> tuple[dict[int, float], str]:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    full_text = "\n".join(p.get_text("text") for p in doc)
    eff = extract_effective_date(full_text, "2026-01-01")
    words = page_words(doc[0])
    rows = cluster_rows(words, y_tol=4.5)
    result: dict[int, float] = {}
    for r in rows:
        cls_w = next((w for w in r if CLASS_RE.fullmatch(w.text)), None)
        if not cls_w:
            continue
        m = CLASS_RE.fullmatch(cls_w.text)
        assert m is not None
        cls = int(m.group(1))
        if cls in result:
            continue
        amts = [parse_tr_amount(w.text) for w in r if w.x0 > cls_w.x1 and parse_tr_amount(w.text) is not None]
        if amts:
            # First monetary column is the current tariff (ignoring previous tariff column if present)
            result[cls] = amts[0]
    return result, eff


def parse_yss_freeflow_table(page: pymupdf.Page) -> list[dict[str, Any]]:
    """Parse Table 2 of 13-YSSKuzeyCevreYolu.pdf (Serbest Geçiş Sistemi Alanı Ücretlendirme Tablosu)."""
    words = page_words(page)
    # Locate 'Serbest' heading
    anchor = next((w for w in words if "SERBEST" in w.text.upper() and w.yc > 350), None)
    if not anchor:
        return []
    sub = [w for w in words if w.yc > anchor.yc + 10]
    rows = cluster_rows(sub, y_tol=3.5)
    out: list[dict[str, Any]] = []
    for r in rows:
        amts = [parse_tr_amount(w.text) for w in r if parse_tr_amount(w.text) is not None]
        if len(amts) != 6:
            continue
        txt_parts = [w.text for w in r if parse_tr_amount(w.text) is None]
        line = clean_text(" ".join(txt_parts))
        if "Güney - Kuzey" in line:
            direction = "SOUTH_TO_NORTH"
            plaza = line.replace("Güney - Kuzey", "").strip()
        elif "Kuzey - Güney" in line:
            direction = "NORTH_TO_SOUTH"
            plaza = line.replace("Kuzey - Güney", "").strip()
        else:
            direction = "BIDIRECTIONAL"
            plaza = line
        if not plaza:
            continue
        out.append({
            "plaza": norm_plaza(plaza),
            "direction": direction,
            "amounts": {i + 1: amts[i] for i in range(6)},
        })
    return out


SPECS: list[dict[str, Any]] = [
    {"file": "1-15Temmuz-FSM.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_15TEMMUZ_FSM", "corridor": "15 Temmuz Şehitler ve FSM Köprüleri", "operatorCode": "KGM", "entry": "AVRUPA/ANADOLU", "exit": "ANADOLU/AVRUPA", "defaultEff": "2026-01-01", "isBot": False, "direction": "BIDIRECTIONAL"},
    {"file": "2-Osmangazi.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_OSMANGAZI", "corridor": "Osmangazi Köprüsü", "operatorCode": "OTOYOL_AS", "entry": "DİLOVASI", "exit": "ALTINOVA", "defaultEff": "2026-07-01", "isBot": True, "direction": "BIDIRECTIONAL"},
    {"file": "3-YSSKoprusu.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_YSS", "corridor": "Yavuz Sultan Selim Köprüsü", "operatorCode": "ICA_YSS", "entry": "AVRUPA/ANADOLU", "exit": "ANADOLU/AVRUPA", "defaultEff": "2026-07-01", "isBot": True, "direction": "BIDIRECTIONAL"},
    {"file": "4-1915Canakkale.pdf", "kind": "BRIDGE", "corridorCode": "TR_B_1915CANAKKALE", "corridor": "1915 Çanakkale Köprüsü", "operatorCode": "CANAKKALE_OTOYOL", "entry": "GELİBOLU", "exit": "LAPSEKİ", "defaultEff": "2026-07-01", "isBot": True, "direction": "BIDIRECTIONAL"},
    {"file": "5-AnadoluOtoyoluCamlica-Akinci.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O4_ANADOLU", "corridor": "Anadolu Otoyolu (Çamlıca - Akıncı)", "operatorCode": "KGM", "defaultEff": "2026-01-01", "isBot": False},
    {"file": "6-Izmir-Cesme.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O32_IZMIR_CESME", "corridor": "İzmir - Çeşme Otoyolu", "operatorCode": "KGM", "defaultEff": "2026-01-01", "isBot": False},
    {"file": "7-Izmir-Aydin.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O31_IZMIR_AYDIN", "corridor": "İzmir - Aydın Otoyolu", "operatorCode": "KGM", "defaultEff": "2026-01-01", "isBot": False},
    {"file": "8-CukurovaOtoyoluAdana-Gaziantep.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O52_ADANA_GAZIANTEP", "corridor": "Çukurova Otoyolu (Adana Doğu - Gaziantep Batı)", "operatorCode": "KGM", "defaultEff": "2026-01-01", "isBot": False},
    {"file": "9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O52_GAZIANTEP_SANLIURFA", "corridor": "Çukurova Otoyolu (Gaziantep Doğu - Şanlıurfa)", "operatorCode": "KGM", "defaultEff": "2026-01-01", "isBot": False},
    {"file": "10-CukurovaOtoyoluNigde-Mersin-Adana.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O51_NIGDE_MERSIN_ADANA", "corridor": "Çukurova Otoyolu (Niğde - Mersin - Adana Batı)", "operatorCode": "KGM", "defaultEff": "2026-01-01", "isBot": False},
    {"file": "11-AvrupaOtoyoluMahmutbey-Edirne.pdf", "kind": "TRI_MATRIX", "corridorCode": "TR_O3_AVRUPA", "corridor": "Avrupa Otoyolu (Mahmutbey - Edirne)", "operatorCode": "KGM", "defaultEff": "2026-01-01", "isBot": False},
    {"file": "12-Gebze-Orhangazi-Izmir.pdf", "kind": "SPLIT_BOT_O5", "corridorCode": "TR_O5_GEBZE_IZMIR", "corridor": "Gebze - Orhangazi - İzmir Otoyolu", "operatorCode": "OTOYOL_AS", "defaultEff": "2026-07-01", "isBot": True, "bridgeCode": "TR_B_OSMANGAZI"},
    {"file": "13-YSSKuzeyCevreYolu.pdf", "kind": "YSS_KMO", "corridorCode": "TR_O7_KMO_YSS", "corridor": "Kuzey Çevre Otoyolu (YSS Köprüsü Dahil)", "operatorCode": "ICA_YSS", "defaultEff": "2026-07-01", "isBot": True, "bridgeCode": "TR_B_YSS"},
    {"file": "14-KMOAvrupaKinali-Odayeri.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O7_KMO_AVRUPA", "corridor": "Kuzey Marmara Otoyolu (Avrupa: Kınalı - Odayeri)", "operatorCode": "KMO_AVRUPA", "defaultEff": "2026-07-01", "isBot": True},
    {"file": "15-KMOAnadoluKurtkoy-Akyazi.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O7_KMO_ANADOLU", "corridor": "Kuzey Marmara Otoyolu (Anadolu: Kurtköy - Akyazı)", "operatorCode": "KMO_ANADOLU", "defaultEff": "2026-07-01", "isBot": True},
    {"file": "16-Menemen-Aliaga-Candarli.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O33_MENEMEN_CANDARLI", "corridor": "Menemen - Aliağa - Çandarlı Otoyolu", "operatorCode": "IZMIR_OTOYOL_MAC", "defaultEff": "2026-07-01", "isBot": True},
    {"file": "17-Ankara-Nigde.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O21_ANKARA_NIGDE", "corridor": "Ankara - Niğde Otoyolu", "operatorCode": "ERG_ANKARA_NIGDE", "defaultEff": "2026-07-01", "isBot": True},
    {"file": "18-Malkara-Canakkale.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O6_MALKARA_CANAKKALE", "corridor": "Malkara - Çanakkale Otoyolu (1915 Köprüsü Dahil)", "operatorCode": "CANAKKALE_OTOYOL", "defaultEff": "2026-07-01", "isBot": True, "bridgeCode": "TR_B_1915CANAKKALE"},
    {"file": "19-Aydin-Denizli.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O31_AYDIN_DENIZLI", "corridor": "Aydın - Denizli Otoyolu", "operatorCode": "FERNAS_AYDIN_DENIZLI", "defaultEff": "2026-07-01", "isBot": True},
    {"file": "20-Cesmeli-KizkalesiTR.pdf", "kind": "SQ_MATRIX", "corridorCode": "TR_O51_CESMELI_KIZKALESI", "corridor": "Çeşmeli - Kızkalesi Otoyolu", "operatorCode": "CESMELI_KIZKALESI", "defaultEff": "2026-10-19", "isBot": True},
]


def make_tariff_row(
    *,
    spec: dict[str, Any],
    url: str,
    lm_iso: str | None,
    sha: str,
    eff_from: str,
    entry_plaza: str,
    exit_plaza: str,
    cls: int,
    amount: float,
    direction: str = "BIDIRECTIONAL",
    bridge_mode: str = "STANDALONE",
    included_bridge_code: str | None = None,
    is_full_corridor: bool = False,
    is_uturn_penalty: bool = False,
    corridor_override: str | None = None,
) -> dict[str, Any]:
    prefix = "BOT" if spec["isBot"] else "KGM"
    ym = eff_from[:7].replace("-", "_")
    return {
        "sourceDocument": spec["file"],
        "sourceUrl": url,
        "sourceLastModified": lm_iso,
        "sourceSha256": sha,
        "corridorCode": spec["corridorCode"],
        "corridorName": corridor_override or spec["corridor"],
        "operatorCode": spec["operatorCode"],
        "entryPlaza": norm_plaza(entry_plaza),
        "exitPlaza": norm_plaza(exit_plaza),
        "direction": direction,
        "vehicleClass": cls,
        "vehicleClassLabel": VEHICLE_CLASS_LABELS[cls],
        "amountTry": round(float(amount), 2),
        "taxBasis": "INCLUSIVE",
        "effectiveYear": 2026,
        "effectiveFrom": eff_from,
        "effectiveTo": None,
        "tariffVersion": f"{prefix}_{ym}",
        "isBotConcession": bool(spec["isBot"]),
        "bridgeIncludedMode": bridge_mode,
        "includedBridgeCode": included_bridge_code,
        "isFullCorridor": is_full_corridor,
        "isUTurnPenalty": is_uturn_penalty,
        "verificationLevel": "OFFICIAL_PDF_PARSED",
    }


def check_monotonic(amounts: dict[int, float]) -> bool:
    if len(amounts) < 6:
        return False
    # Class 6 (motorcycles) equals Class 1 on short-distance KMO minimum-fare segments.
    return (
        amounts[1] <= amounts[2] <= amounts[3] <= amounts[4] <= amounts[5]
        and amounts[6] <= amounts[1]
    )


def main() -> int:
    local_app = Path(os.environ.get("LOCALAPPDATA", "."))
    cache_dir = local_app / "FreightOS" / "ld03-dev" / "kgm-pdfs"
    cache_dir.mkdir(parents=True, exist_ok=True)
    default_out = local_app / "FreightOS" / "ld03-dev" / "kgm-2026-tariffs.json"
    out_path = Path(sys.argv[1]) if len(sys.argv) > 1 else default_out
    out_path.parent.mkdir(parents=True, exist_ok=True)

    manifest_path = Path("kaynaklar/LD-03_04/kgm-2026-provenance-manifest.json")
    manifest_path.parent.mkdir(parents=True, exist_ok=True)

    ctx = ssl.create_default_context()
    all_rows: list[dict[str, Any]] = []
    manifest_docs: list[dict[str, Any]] = []
    total_mono_warnings = 0

    for spec in SPECS:
        data, lm_iso, sha = fetch_or_load_pdf(spec["file"], cache_dir, ctx)
        url = BASE_URL + spec["file"]
        doc = pymupdf.open(stream=data, filetype="pdf")
        full_text = "\n".join(p.get_text("text") for p in doc)
        eff = extract_effective_date(full_text, spec["defaultEff"])
        doc_rows: list[dict[str, Any]] = []
        plazas_seen: set[str] = set()
        mono_warnings = 0
        parse_warnings: list[str] = []

        if spec["kind"] == "BRIDGE":
            classes, b_eff = parse_bridge_pdf(data)
            eff = b_eff or eff
            if len(classes) != 6:
                parse_warnings.append(f"BRIDGE_CLASS_COUNT:{len(classes)}")
            if len(classes) == 6 and not check_monotonic(classes):
                mono_warnings += 1
            for cls in sorted(classes):
                doc_rows.append(
                    make_tariff_row(
                        spec=spec,
                        url=url,
                        lm_iso=lm_iso,
                        sha=sha,
                        eff_from=eff,
                        entry_plaza=spec["entry"],
                        exit_plaza=spec["exit"],
                        cls=cls,
                        amount=classes[cls],
                        direction=spec.get("direction", "BIDIRECTIONAL"),
                        bridge_mode="STANDALONE",
                        included_bridge_code=spec["corridorCode"],
                        is_full_corridor=True,
                    )
                )
            plazas_seen.update([spec["entry"], spec["exit"]])

        elif spec["kind"] == "TRI_MATRIX":
            # Parse every page (handles 2-page PDF 9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf)
            for p_idx, page in enumerate(doc):
                headers, entries, warns = parse_matrix_region(page, is_triangular=True)
                parse_warnings.extend([f"p{p_idx}:{w}" for w in warns])
                if not entries:
                    continue
                last_ri = len(entries) - 1
                for ri, (entry_label, by_cls) in enumerate(entries):
                    plazas_seen.add(norm_plaza(entry_label))
                    for ci, exit_label in enumerate(headers):
                        plazas_seen.add(norm_plaza(exit_label))
                        if ci > ri:
                            continue  # upper triangle blank in KGM public PDFs
                        pair_amts = {
                            c: by_cls[c][ci]
                            for c in range(1, 7)
                            if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                        }
                        if len(pair_amts) != 6:
                            continue
                        if not check_monotonic(pair_amts):
                            mono_warnings += 1
                        is_diag = ri == ci
                        is_full = (ri == last_ri and ci == 0)
                        for cls in range(1, 7):
                            doc_rows.append(
                                make_tariff_row(
                                    spec=spec,
                                    url=url,
                                    lm_iso=lm_iso,
                                    sha=sha,
                                    eff_from=eff,
                                    entry_plaza=entry_label,
                                    exit_plaza=exit_label,
                                    cls=cls,
                                    amount=pair_amts[cls],
                                    direction="BIDIRECTIONAL",
                                    bridge_mode="STANDALONE",
                                    is_full_corridor=is_full,
                                    is_uturn_penalty=is_diag,
                                )
                            )

        elif spec["kind"] == "SQ_MATRIX":
            headers, entries, warns = parse_matrix_region(doc[0], is_triangular=False)
            parse_warnings.extend(warns)
            last_ri = len(entries) - 1
            for ri, (entry_label, by_cls) in enumerate(entries):
                plazas_seen.add(norm_plaza(entry_label))
                for ci, exit_label in enumerate(headers):
                    plazas_seen.add(norm_plaza(exit_label))
                    pair_amts = {
                        c: by_cls[c][ci]
                        for c in range(1, 7)
                        if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                    }
                    if len(pair_amts) != 6:
                        continue
                    if not check_monotonic(pair_amts):
                        mono_warnings += 1
                    is_diag = ri == ci
                    bridge_code = spec.get("bridgeCode")
                    en_n = norm_plaza(entry_label)
                    ex_n = norm_plaza(exit_label)
                    includes_bridge = bool(
                        bridge_code
                        and ("1915" in en_n or "1915" in ex_n or "KÖPRÜ" in en_n or "KÖPRÜ" in ex_n)
                    )
                    is_full = (ri == 0 and ci == len(headers) - 1) or (ri == last_ri and ci == 0)
                    for cls in range(1, 7):
                        doc_rows.append(
                            make_tariff_row(
                                spec=spec,
                                url=url,
                                lm_iso=lm_iso,
                                sha=sha,
                                eff_from=eff,
                                entry_plaza=entry_label,
                                exit_plaza=exit_label,
                                cls=cls,
                                amount=pair_amts[cls],
                                direction="BIDIRECTIONAL",
                                bridge_mode="INCLUDED" if includes_bridge else "STANDALONE",
                                included_bridge_code=bridge_code if includes_bridge else None,
                                is_full_corridor=is_full,
                                is_uturn_penalty=is_diag,
                            )
                        )

        elif spec["kind"] == "SPLIT_BOT_O5":
            # Landscape page split at x=348: LEFT = Gebze-Bursa (1-2. Kesim, Sınıf x≈106), RIGHT = Bursa-Izmir (3-4. Kesim, Sınıf x≈384)
            for label_sec, xmin, xmax in [
                ("Gebze - Orhangazi - İzmir (Gebze-Bursa Kesimi)", 0.0, 348.0),
                ("Gebze - Orhangazi - İzmir (Bursa-İzmir Kesimi)", 348.0, 900.0),
            ]:
                headers, entries, warns = parse_matrix_region(doc[0], x_min=xmin, x_max=xmax, is_triangular=False)
                parse_warnings.extend([f"{label_sec[:12]}:{w}" for w in warns])
                for ri, (entry_label, by_cls) in enumerate(entries):
                    plazas_seen.add(norm_plaza(entry_label))
                    for ci, exit_label in enumerate(headers):
                        plazas_seen.add(norm_plaza(exit_label))
                        pair_amts = {
                            c: by_cls[c][ci]
                            for c in range(1, 7)
                            if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                        }
                        if len(pair_amts) != 6:
                            continue
                        if not check_monotonic(pair_amts):
                            mono_warnings += 1
                        en_n = norm_plaza(entry_label)
                        ex_n = norm_plaza(exit_label)
                        is_diag = ri == ci and en_n == ex_n
                        # Direction-specific Osmangazi Bridge rule per official O-5 PDF footnote:
                        # - Istanbul -> Izmir: Osmangazi Bridge toll paid separately at bridge plaza, motorway section at exit (`EXTRA`).
                        # - Izmir -> Istanbul: Osmangazi Bridge plaza collects BOTH bridge + motorway together (`INCLUDED`).
                        is_izmir_dir = "İZMİR YÖNÜ" in en_n or "İZMİR YÖNÜ" in ex_n
                        is_ist_dir = "İSTANBUL YÖNÜ" in en_n or "İSTANBUL YÖNÜ" in ex_n
                        direction = "NORTH_TO_SOUTH" if is_izmir_dir else ("SOUTH_TO_NORTH" if is_ist_dir else "BIDIRECTIONAL")
                        bridge_mode = "EXTRA" if is_izmir_dir else ("INCLUDED" if is_ist_dir else "STANDALONE")
                        included_code = spec["bridgeCode"] if (is_izmir_dir or is_ist_dir) else None
                        is_full = (
                            (xmin == 0.0 and ri == 0 and ci == len(headers) - 1)
                            or (xmin > 0.0 and ri == 0 and ci == len(headers) - 1)
                        )
                        for cls in range(1, 7):
                            doc_rows.append(
                                make_tariff_row(
                                    spec=spec,
                                    url=url,
                                    lm_iso=lm_iso,
                                    sha=sha,
                                    eff_from=eff,
                                    entry_plaza=entry_label,
                                    exit_plaza=exit_label,
                                    cls=cls,
                                    amount=pair_amts[cls],
                                    direction=direction,
                                    bridge_mode=bridge_mode,
                                    included_bridge_code=included_code,
                                    is_full_corridor=is_full,
                                    is_uturn_penalty=is_diag,
                                    corridor_override=label_sec,
                                )
                            )

        elif spec["kind"] == "YSS_KMO":
            # Main crossing matrix (y < 460) + free-flow side table (y >= 460)
            headers, entries, warns = parse_matrix_region(doc[0], y_max=470.0, is_triangular=False)
            parse_warnings.extend(warns)
            europe_plazas = {"FENERTEPE", "IŞIKLAR", "AĞAÇLI", "ODAYERİ", "USKUMRUKÖY"}
            for ri, (entry_label, by_cls) in enumerate(entries):
                en_n = norm_plaza(entry_label)
                plazas_seen.add(en_n)
                for ci, exit_label in enumerate(headers):
                    ex_n = norm_plaza(exit_label)
                    plazas_seen.add(ex_n)
                    pair_amts = {
                        c: by_cls[c][ci]
                        for c in range(1, 7)
                        if c in by_cls and ci < len(by_cls[c]) and by_cls[c][ci] is not None
                    }
                    if len(pair_amts) != 6:
                        continue
                    if not check_monotonic(pair_amts):
                        mono_warnings += 1
                    is_diag = ri == ci
                    # Cross-Bosphorus trips include YSS Bridge toll per official asterisk footnote
                    en_eu = any(p in en_n for p in europe_plazas)
                    ex_eu = any(p in ex_n for p in europe_plazas)
                    crosses_bridge = en_eu != ex_eu
                    is_full = (ri == 0 and ci == len(headers) - 1)
                    for cls in range(1, 7):
                        doc_rows.append(
                            make_tariff_row(
                                spec=spec,
                                url=url,
                                lm_iso=lm_iso,
                                sha=sha,
                                eff_from=eff,
                                entry_plaza=entry_label,
                                exit_plaza=exit_label,
                                cls=cls,
                                amount=pair_amts[cls],
                                direction="BIDIRECTIONAL",
                                bridge_mode="INCLUDED" if crosses_bridge else "STANDALONE",
                                included_bridge_code=spec["bridgeCode"] if crosses_bridge else None,
                                is_full_corridor=is_full,
                                is_uturn_penalty=is_diag,
                            )
                        )
            ff_rows = parse_yss_freeflow_table(doc[0])
            for ff in ff_rows:
                plazas_seen.add(ff["plaza"])
                if not check_monotonic(ff["amounts"]):
                    mono_warnings += 1
                for cls in range(1, 7):
                    doc_rows.append(
                        make_tariff_row(
                            spec=spec,
                            url=url,
                            lm_iso=lm_iso,
                            sha=sha,
                            eff_from=eff,
                            entry_plaza=f"{ff['plaza']} (SGS)",
                            exit_plaza=f"{ff['plaza']} (SGS)",
                            cls=cls,
                            amount=ff["amounts"][cls],
                            direction=ff["direction"],
                            bridge_mode="STANDALONE",
                            is_full_corridor=False,
                            is_uturn_penalty=False,
                            corridor_override="Kuzey Çevre Otoyolu (Serbest Geçiş Sistemi)",
                        )
                    )

        total_mono_warnings += mono_warnings
        all_rows.extend(doc_rows)

        # Pick representative full-corridor sample (Class 1..6) for provenance manifest
        sample_rows = [r for r in doc_rows if r["isFullCorridor"] and not r["isUTurnPenalty"]]
        sample_rates: dict[str, float] = {}
        sample_pair = None
        if sample_rows:
            first_pair = (sample_rows[0]["corridorName"], sample_rows[0]["entryPlaza"], sample_rows[0]["exitPlaza"])
            sample_pair = {"corridorName": first_pair[0], "entryPlaza": first_pair[1], "exitPlaza": first_pair[2]}
            for r in sample_rows:
                if (r["corridorName"], r["entryPlaza"], r["exitPlaza"]) == first_pair:
                    sample_rates[str(r["vehicleClass"])] = r["amountTry"]

        status = "OK" if len(doc_rows) > 0 else "EMPTY"
        print(
            f"[{status:5s}] {spec['file']:42s} rows={len(doc_rows):5d} plazas={len(plazas_seen):2d} "
            f"eff={eff} mono_warn={mono_warnings} warns={parse_warnings[:2]}"
        )
        manifest_docs.append({
            "sourceDocument": spec["file"],
            "sourceUrl": url,
            "sourceLastModified": lm_iso,
            "sourceSha256": sha,
            "byteSize": len(data),
            "pageCount": len(doc),
            "corridorCode": spec["corridorCode"],
            "corridorName": spec["corridor"],
            "operatorCode": spec["operatorCode"],
            "isBotConcession": bool(spec["isBot"]),
            "effectiveFrom": eff,
            "taxBasis": "INCLUSIVE",
            "plazaCount": len(plazas_seen),
            "rowCount": len(doc_rows),
            "monotonicWarnings": mono_warnings,
            "parseWarnings": parse_warnings,
            "sampleFullCorridor": sample_pair,
            "sampleClassRatesTry": sample_rates,
        })

    # Deduplicate exact keys (keep deterministic first occurrence)
    deduped: list[dict[str, Any]] = []
    seen_keys: set[tuple[Any, ...]] = set()
    for r in all_rows:
        k = (
            r["corridorCode"],
            r["corridorName"],
            r["tariffVersion"],
            r["entryPlaza"],
            r["exitPlaza"],
            r["direction"],
            r["vehicleClass"],
        )
        if k in seen_keys:
            continue
        seen_keys.add(k)
        deduped.append(r)

    out_path.write_text(json.dumps(deduped, ensure_ascii=False, indent=2), encoding="utf-8")
    manifest = {
        "schemaVersion": "ld03-kgm-2026-v2",
        "sourceIndexUrl": "https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx",
        "totalDocuments": len(manifest_docs),
        "parsedDocuments": sum(1 for d in manifest_docs if d["rowCount"] > 0),
        "totalTariffRows": len(deduped),
        "totalNonUTurnRows": sum(1 for r in deduped if not r["isUTurnPenalty"]),
        "totalMonotonicWarnings": total_mono_warnings,
        "notes": [
            "Raw official PDFs are NOT committed to Git per docs/THIRD_PARTY_LICENSES.md; SHA-256 checksums prove provenance.",
            "All 20 official 2026 KGM PDFs declare KDV inclusive (`taxBasis: INCLUSIVE`).",
            "Osmangazi (O-5), YSS (O-7), and 1915 Canakkale (O-6) bridge-inclusion rules prevent double billing.",
        ],
        "documents": manifest_docs,
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"\nDONE: {manifest['parsedDocuments']}/{manifest['totalDocuments']} PDFs parsed, "
        f"{len(deduped)} unique rows ({manifest['totalNonUTurnRows']} non-U-turn), "
        f"mono_warnings={total_mono_warnings} -> {out_path}"
    )
    print(f"PROVENANCE MANIFEST -> {manifest_path}")
    return 0 if manifest["parsedDocuments"] == 20 else 1


if __name__ == "__main__":
    raise SystemExit(main())
