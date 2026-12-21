"""Compare a Trivy report with exact, expiring review-time dispositions."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path


def gateway_identity():
    directory = Path("infrastructure/valhalla")
    inputs = ("Dockerfile", "requirements.txt", "gateway.py", "build_dataset.py")
    digests = (hashlib.sha256((directory / name).read_bytes().replace(b"\r\n", b"\n")).digest() for name in inputs)
    return "sha256:" + hashlib.sha256(b"".join(digests)).hexdigest()


def disposition(report, policy, identity, today, release=False):
    if report.get("SchemaVersion") != 2 or not isinstance(report.get("Results"), list):
        raise ValueError("Invalid Trivy image report")
    reviews = [entry for entry in policy["scopes"].values() if entry["identity"] == identity]
    if len(reviews) > 1:
        raise ValueError("Ambiguous image disposition scope")
    approved = {tuple(match) for match in reviews[0]["matches"]} if reviews else set()
    matches = {
        (item["VulnerabilityID"], item["PkgName"], item["InstalledVersion"],
         (item.get("PkgIdentifier") or {}).get("PURL") or "", item["Severity"])
        for result in report["Results"] for item in result.get("Vulnerabilities", []) or []
        if item["Severity"] in {"HIGH", "CRITICAL"}
    }
    expired = today >= policy["expires_utc"]
    known = matches & approved
    blocking = matches if release or expired else matches - known
    return {
        "image": report["ArtifactName"],
        "scope_identity": identity,
        "expires_utc": policy["expires_utc"],
        "release": release,
        "expired": expired,
        "known_unresolved": sorted(known),
        "blocking": sorted(blocking),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("report", type=Path)
    parser.add_argument("image")
    parser.add_argument("output", type=Path)
    parser.add_argument("--valhalla", action="store_true")
    parser.add_argument("--release", action="store_true")
    args = parser.parse_args()
    report = json.loads(args.report.read_bytes())
    if report.get("ArtifactName") != args.image:
        raise ValueError("Trivy report image does not match the requested image")
    policy = json.loads(Path(__file__).with_name("image-dispositions.json").read_bytes())
    identity = gateway_identity() if args.valhalla else args.image
    result = disposition(report, policy, identity, datetime.now(timezone.utc).date().isoformat(), args.release)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f'{args.image}: {len(result["known_unresolved"])} reviewed unresolved, {len(result["blocking"])} blocking')
    for advisory, package, version, _, severity in result["blocking"]:
        print(f"  {severity} {advisory} {package} {version}")
    return bool(result["blocking"] or result["expired"])


if __name__ == "__main__":
    raise SystemExit(main())
