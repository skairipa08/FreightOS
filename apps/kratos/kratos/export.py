import csv
import io
import json
import unicodedata

from openpyxl import Workbook

from .model import SEGMENTS


COLUMNS = (
    "Kayıt", "Kurum veya takma ad", "Segment", "Ülke", "Departman", "Faaliyet",
    "Puan", "Puan kuralı sürümü", "Puan gerekçesi", "Web sitesi", "Yayıncı",
    "Kaynak adresi", "Kullanım koşulları", "Kaynak güncellemesi", "Son kontrol", "Kaynak kanıtları",
)


def export_rows(rows):
    for row in rows:
        yield (
            "" if row["segment"] == "driver" else row["lead_key"],
            row["name"], SEGMENTS[row["segment"]], row["country"], row["department"], row["activity"],
            row["score"], row["score_version"], " | ".join(row["reasons"]), row["verified_website"],
            row["publisher"], row["source_url"], row["terms_url"], row["updated_on"].isoformat(),
            row["last_seen"].isoformat(), json.dumps(row["sources"], ensure_ascii=False),
        )


def safe_cell(value):
    if not isinstance(value, str):
        return value
    normalized = unicodedata.normalize("NFKC", value)
    if normalized.startswith(("\t", "\r", "\n")) or normalized.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def as_csv(rows) -> bytes:
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(COLUMNS)
    writer.writerows(tuple(safe_cell(value) for value in row) for row in export_rows(rows))
    return output.getvalue().encode("utf-8-sig")


def as_xlsx(rows) -> bytes:
    workbook = Workbook(write_only=True)
    sheet = workbook.create_sheet("Adaylar")
    sheet.freeze_panes = "A2"
    sheet.append(COLUMNS)
    for row in export_rows(rows):
        sheet.append(tuple(safe_cell(value) for value in row))
    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()
