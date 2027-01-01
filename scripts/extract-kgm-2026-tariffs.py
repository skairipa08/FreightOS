"""
FreightOS LD-03 — Backward-compatible 2026 KGM & YID/BOT Tariff Matrix Extractor wrapper.

Delegates to `scripts/extract-kgm-tariffs.py --year 2026` while preserving the original
2026 positional `[out_json]` CLI contract and public helper exports.
"""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

_CORE_PATH = Path(__file__).with_name("extract-kgm-tariffs.py")
_SPEC = importlib.util.spec_from_file_location("extract_kgm_tariffs", _CORE_PATH)
assert _SPEC is not None and _SPEC.loader is not None
_CORE = importlib.util.module_from_spec(_SPEC)
sys.modules.setdefault("extract_kgm_tariffs", _CORE)
_SPEC.loader.exec_module(_CORE)

# Preserve module-level exports for existing callers/scripts
BASE_URL = _CORE.BASE_URL
VEHICLE_CLASS_LABELS = _CORE.VEHICLE_CLASS_LABELS
AMOUNT_RE = _CORE.AMOUNT_RE
CLASS_RE = _CORE.CLASS_RE
DATE_RE = _CORE.DATE_RE
SPECS = _CORE.SPECS
PdfWord = _CORE.PdfWord
parse_tr_amount = _CORE.parse_tr_amount
clean_text = _CORE.clean_text
norm_plaza = _CORE.norm_plaza
extract_effective_date = _CORE.extract_effective_date
page_words = _CORE.page_words
cluster_rows = _CORE.cluster_rows
detect_class_column_x = _CORE.detect_class_column_x
detect_data_columns = _CORE.detect_data_columns
assign_header_labels = _CORE.assign_header_labels
parse_matrix_region = _CORE.parse_matrix_region
parse_bridge_pdf = _CORE.parse_bridge_pdf
parse_yss_freeflow_table = _CORE.parse_yss_freeflow_table
make_tariff_row = _CORE.make_tariff_row
check_monotonic = _CORE.check_monotonic


def main(argv: list[str] | None = None) -> int:
    raw_args = list(sys.argv[1:] if argv is None else argv)
    forwarded: list[str] = ["--year", "2026", "--verify-sha256"]
    if raw_args and not raw_args[0].startswith("-"):
        forwarded.extend(["--out-json", raw_args[0]])
        forwarded.extend(raw_args[1:])
    else:
        forwarded.extend(raw_args)
    return _CORE.main(forwarded)


if __name__ == "__main__":
    raise SystemExit(main())
