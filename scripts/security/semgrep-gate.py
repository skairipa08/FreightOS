"""Fail unexpected Semgrep diagnostics, including every timeout."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys


def validate(report, policy, today, root=Path.cwd()):
    if not isinstance(report.get("errors"), list) or not isinstance(report.get("paths"), dict):
        raise ValueError("Invalid Semgrep report")
    for finding in report.get("results", []):
        print("Semgrep rule", finding.get("check_id"), "at", repr(finding.get("path")), finding.get("start", {}).get("line"))
    reviewed = {row["path"]: row for row in policy["partial_parsing"]} if today < policy["expires_utc"] else {}
    accepted = set()
    failed = False
    for error in report["errors"]:
        location = error.get("path") or ""
        path = location.replace("\\", "/")
        detail = error.get("type")
        kind = detail[0] if isinstance(detail, list) and detail else detail
        row = reviewed.get(path)
        if kind == "PartialParsing" and row:
            source = (root / path).read_bytes().replace(b"\r\n", b"\n")
            spans = [[part["start"]["line"], part["start"]["col"],
                      part["end"]["line"], part["end"]["col"]] for part in detail[1]]
            if hashlib.sha256(source).hexdigest() == row["source_sha256"] and spans == row["spans"]:
                accepted.add(path)
                print(f"Semgrep reviewed partial parse: {path}")
                continue
        print(f"Semgrep blocking diagnostic: {kind} {path}")
        failed = True
    for skipped in report["paths"].get("skipped", []):
        if skipped.get("reason") == "analysis_failed_parser_or_internal_error":
            path = skipped["path"].replace("\\", "/")
            if path not in accepted:
                print(f"Semgrep blocking analysis skip: {path}")
                failed = True
    print(f"Semgrep diagnostics: {len(report['errors'])}; reviewed paths: {len(accepted)}")
    return failed


if __name__ == "__main__":
    policy = json.loads(Path(__file__).with_name("semgrep-diagnostics.json").read_bytes())
    raise SystemExit(validate(json.loads(Path(sys.argv[1]).read_bytes()), policy, datetime.now(timezone.utc).date().isoformat()))
