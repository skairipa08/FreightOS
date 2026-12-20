"""
FreightOS LD-01 — Official 2026 KGM Toll Tariff PDF Extractor.
Fetches official KGM bridge & highway PDFs from https://www.kgm.gov.tr/
and extracts strictly positive, provenance-tagged TRY tariff rows.
Never substitutes missing or unparseable tolls with zero.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import ssl
import sys
import urllib.request
from email.utils import parsedate_to_datetime
from pathlib import Path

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

BRIDGE_SPECS = [
    {
        "file": "1-15Temmuz-FSM.pdf",
        "corridor": "15 Temmuz Şehitler ve FSM Köprüleri",
        "entry": "Avrupa/Anadolu",
        "exit": "Anadolu/Avrupa",
        "effective_from": "2026-01-01",
        "is_bot": False,
    },
    {
        "file": "2-Osmangazi.pdf",
        "corridor": "Osmangazi Köprüsü",
        "entry": "Dilovası",
        "exit": "Altınova",
        "effective_from": "2026-07-01",
        "is_bot": True,
    },
    {
        "file": "3-YSSKoprusu.pdf",
        "corridor": "Yavuz Sultan Selim Köprüsü",
        "entry": "Avrupa/Anadolu",
        "exit": "Anadolu/Avrupa",
        "effective_from": "2026-07-01",
        "is_bot": True,
    },
    {
        "file": "4-1915Canakkale.pdf",
        "corridor": "1915 Çanakkale Köprüsü",
        "entry": "Gelibolu",
        "exit": "Lapseki",
        "effective_from": "2026-07-01",
        "is_bot": True,
    },
]


def parse_tr_amount(raw: str) -> float | None:
    cleaned = raw.replace("₺", "").replace("TL", "").replace("\xa0", "").replace("\u200b", "").strip()
    m = re.search(r"(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:,\d{1,2})?)", cleaned)
    if not m:
        return None
    val = float(m.group(1).replace(".", "").replace(",", "."))
    return round(val, 2) if val > 0 else None


def fetch_pdf(filename: str, ctx: ssl.SSLContext) -> tuple[bytes, str | None, str]:
    url = BASE_URL + filename
    req = urllib.request.Request(url, headers={"User-Agent": "FreightOS-LD01/1.0"})
    with urllib.request.urlopen(req, timeout=25, context=ctx) as resp:
        data = resp.read()
        lm_raw = resp.headers.get("Last-Modified")
    lm_iso = None
    if lm_raw:
        try:
            lm_iso = parsedate_to_datetime(lm_raw).isoformat()
        except Exception:
            lm_iso = None
    return data, lm_iso, hashlib.sha256(data).hexdigest()


def extract_bridge_classes(pdf_bytes: bytes) -> dict[int, float]:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    result: dict[int, float] = {}
    for page in doc:
        text = page.get_text("text")
        lines = [
            re.sub(r"[\u200b\xa0]+", " ", l).strip()
            for l in text.splitlines()
        ]
        lines = [l for l in lines if l]
        # Walk lines: when a line is exactly "1".."6", capture the first valid TRY amount within next 4 lines
        for i, line in enumerate(lines):
            if re.fullmatch(r"[1-6]", line):
                cls = int(line)
                if cls in result:
                    continue
                for nxt in lines[i + 1 : i + 6]:
                    # Skip descriptive lines containing "AKSLI" or "SINIF" or "MOTOSİKLET" without currency
                    if re.search(r"(\d+,\d{2})", nxt):
                        amt = parse_tr_amount(nxt)
                        if amt is not None:
                            result[cls] = amt
                            break
    return result


def find_first_monotonic_class_row(lines: list[str]) -> dict[int, float]:
    """Exact consecutive class sequence 1, <amt>, 2, <amt>, ..., 6, <amt> with monotonic class order."""
    best: dict[int, float] = {}
    for i in range(len(lines) - 11):
        if lines[i] == "1":
            candidate: dict[int, float] = {}
            ok = True
            for k in range(6):
                lbl = lines[i + k * 2]
                val_raw = lines[i + k * 2 + 1]
                if lbl != str(k + 1):
                    ok = False
                    break
                amt = parse_tr_amount(val_raw)
                if amt is None:
                    ok = False
                    break
                candidate[k + 1] = amt
            if ok and candidate[1] <= candidate[2] <= candidate[3] <= candidate[4] <= candidate[5] and candidate[6] < candidate[1]:
                best = candidate
                break
    return best


def extract_anadolu_corridor_endpoints(pdf_bytes: bytes, source_doc: str, url: str, lm_iso: str | None, sha: str) -> list[dict]:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    entries: list[dict] = []
    if len(doc) == 0:
        return entries
    lines = [re.sub(r"[\u200b\xa0]+", " ", l).strip() for l in doc[0].get_text("text").splitlines() if l.strip()]
    found = find_first_monotonic_class_row(lines)
    if len(found) == 6:
        for cls in sorted(found):
            entries.append(
                {
                    "sourceDocument": source_doc,
                    "sourceUrl": url,
                    "sourceLastModified": lm_iso,
                    "sourceSha256": sha,
                    "corridorName": "Anadolu Otoyolu (Çamlıca - Akıncı Tam Parkur)",
                    "entryPlaza": "ANADOLU (ÇAMLICA)",
                    "exitPlaza": "AKINCI",
                    "vehicleClass": cls,
                    "vehicleClassLabel": VEHICLE_CLASS_LABELS[cls],
                    "amountTry": found[cls],
                    "effectiveYear": 2026,
                    "effectiveFrom": "2026-01-01",
                    "isBotConcession": False,
                    "verificationLevel": "OFFICIAL_PDF_PARSED",
                }
            )
    return entries


def extract_matrix_full_corridor(filename: str, corridor_name: str, entry_label: str, exit_label: str, is_bot: bool, ctx: ssl.SSLContext) -> list[dict]:
    data, lm_iso, sha = fetch_pdf(filename, ctx)
    url = BASE_URL + filename
    doc = pymupdf.open(stream=data, filetype="pdf")
    entries: list[dict] = []
    if len(doc) == 0:
        return entries
    lines = [re.sub(r"[\u200b\xa0]+", " ", l).strip() for l in doc[0].get_text("text").splitlines() if l.strip()]
    # Look for first table row where class 1..6 appears in order with positive currency values
    best: dict[int, float] = {}
    # Find the earliest sequence of 1, <amt>, 2, <amt>, ..., 6, <amt>
    for i in range(len(lines) - 11):
        if lines[i] == "1":
            candidate: dict[int, float] = {}
            ok = True
            for k in range(6):
                lbl = lines[i + k * 2]
                val_raw = lines[i + k * 2 + 1]
                if lbl != str(k + 1):
                    ok = False
                    break
                amt = parse_tr_amount(val_raw)
                if amt is None:
                    ok = False
                    break
                candidate[k + 1] = amt
            if ok:
                best = candidate
                break
    if len(best) == 6:
        for cls in sorted(best):
            entries.append(
                {
                    "sourceDocument": filename,
                    "sourceUrl": url,
                    "sourceLastModified": lm_iso,
                    "sourceSha256": sha,
                    "corridorName": corridor_name,
                    "entryPlaza": entry_label,
                    "exitPlaza": exit_label,
                    "vehicleClass": cls,
                    "vehicleClassLabel": VEHICLE_CLASS_LABELS[cls],
                    "amountTry": best[cls],
                    "effectiveYear": 2026,
                    "effectiveFrom": "2026-07-01" if is_bot else "2026-01-01",
                    "isBotConcession": is_bot,
                    "verificationLevel": "OFFICIAL_PDF_PARSED",
                }
            )
    return entries


def main() -> int:
    default_out = Path(os.environ.get("LOCALAPPDATA", ".")) / "FreightOS" / "ld01-dev" / "kgm-2026-tariffs.json"
    out_path = Path(sys.argv[1]) if len(sys.argv) > 1 else default_out
    out_path.parent.mkdir(parents=True, exist_ok=True)
    ctx = ssl.create_default_context()
    all_entries: list[dict] = []

    for spec in BRIDGE_SPECS:
        data, lm_iso, sha = fetch_pdf(spec["file"], ctx)
        classes = extract_bridge_classes(data)
        if len(classes) != 6:
            print(f"WARN {spec['file']}: expected 6 classes, got {len(classes)}: {classes}", file=sys.stderr)
        for cls in sorted(classes):
            all_entries.append(
                {
                    "sourceDocument": spec["file"],
                    "sourceUrl": BASE_URL + spec["file"],
                    "sourceLastModified": lm_iso,
                    "sourceSha256": sha,
                    "corridorName": spec["corridor"],
                    "entryPlaza": spec["entry"],
                    "exitPlaza": spec["exit"],
                    "vehicleClass": cls,
                    "vehicleClassLabel": VEHICLE_CLASS_LABELS[cls],
                    "amountTry": classes[cls],
                    "effectiveYear": 2026,
                    "effectiveFrom": spec["effective_from"],
                    "isBotConcession": spec["is_bot"],
                    "verificationLevel": "OFFICIAL_PDF_PARSED",
                }
            )

    # Full-corridor official endpoints for major highways (first row of official matrix PDFs)
    highway_specs = [
        ("5-AnadoluOtoyoluCamlica-Akinci.pdf", "Anadolu Otoyolu (Çamlıca - Akıncı)", "ANADOLU (ÇAMLICA)", "AKINCI", False),
        ("11-AvrupaOtoyoluMahmutbey-Edirne.pdf", "Avrupa Otoyolu (Mahmutbey - Edirne)", "MAHMUTBEY", "EDİRNE", False),
        ("6-Izmir-Cesme.pdf", "İzmir - Çeşme Otoyolu", "İZMİR", "ÇEŞME", False),
        ("7-Izmir-Aydin.pdf", "İzmir - Aydın Otoyolu", "IŞIKKENT", "AYDIN BATI", False),
    ]
    for filename, cname, entry_l, exit_l, is_bot in highway_specs:
        try:
            if filename.startswith("5-"):
                data, lm_iso, sha = fetch_pdf(filename, ctx)
                rows = extract_anadolu_corridor_endpoints(data, filename, BASE_URL + filename, lm_iso, sha)
            else:
                rows = extract_matrix_full_corridor(filename, cname, entry_l, exit_l, is_bot, ctx)
            print(f"PARSED {filename}: {len(rows)} rows")
            all_entries.extend(rows)
        except Exception as exc:
            print(f"WARN {filename}: {exc}", file=sys.stderr)

    out_path.write_text(json.dumps(all_entries, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"WROTE {len(all_entries)} official 2026 KGM tariff rows -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
