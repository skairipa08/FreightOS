import csv
import io
import json
import unicodedata

from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from .model import SEGMENTS


COLUMNS = (
    "Kayıt", "Kurum veya takma ad", "Kategori", "Ülke", "İl", "Sektör",
    "Kurumsal telefon", "Kurumsal e-posta", "Web sitesi", "Kurumsal sosyal profil", "İletişim bağlantısı",
    "Kaynak adresi", "Ek kanıt", "Yayıncı", "Yayın ve izin bağlantısı", "Doğrulama tarihi",
    "Son içe aktarım", "Puan", "Puan kuralı sürümü", "Puan gerekçesi", "Kaynak kanıtları",
)
WIDTHS = (22, 45, 27, 10, 16, 37, 21, 37, 36, 36, 36, 64, 45, 28, 42, 19, 32, 10, 16, 44, 54)


def export_rows(rows):
    for row in rows:
        yield (
            "" if row["segment"] == "driver" else row["lead_key"],
            row["name"], SEGMENTS[row["segment"]], row["country"], row["city"], row["activity"],
            row["phone"], row["email"], row["verified_website"], row["social"], row["relay"],
            row["source_url"], row["reference_url"], row["publisher"], row["terms_url"],
            row["updated_on"].isoformat(), row["last_seen"].isoformat(), row["score"],
            row["score_version"], " | ".join(row["reasons"]), json.dumps(row["sources"], ensure_ascii=False),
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
    rows = list(rows)
    header_fill = PatternFill("solid", fgColor="173A38")
    header_font = Font(bold=True, color="FFFFFF")
    for segment, label in SEGMENTS.items():
        sheet = workbook.create_sheet(label)
        sheet.freeze_panes = "C2"
        sheet.row_dimensions[1].height = 24
        for index, width in enumerate(WIDTHS, start=1):
            sheet.column_dimensions[get_column_letter(index)].width = width
        records = [record for record in rows if record["segment"] == segment]
        sheet.auto_filter.ref = f"A1:{get_column_letter(len(COLUMNS))}{len(records) + 1}"
        header = []
        for label in COLUMNS:
            cell = WriteOnlyCell(sheet, value=label)
            cell.fill = header_fill
            cell.font = header_font
            header.append(cell)
        sheet.append(header)
        for record in export_rows(records):
            cells = []
            for value in record:
                cell = WriteOnlyCell(sheet, value=value)
                if isinstance(value, str):
                    cell.data_type = "s"
                cells.append(cell)
            sheet.append(cells)
    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()
