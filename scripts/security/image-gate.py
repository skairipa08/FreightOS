"""Compare a Trivy report with exact, expiring review-time dispositions."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import re
from pathlib import Path


def gateway_identity():
    directory = Path("infrastructure/valhalla")
    inputs = ("Dockerfile", "requirements.txt", "gateway.py", "build_dataset.py")
    digests = (hashlib.sha256((directory / name).read_bytes().replace(b"\r\n", b"\n")).digest() for name in inputs)
    return "sha256:" + hashlib.sha256(b"".join(digests)).hexdigest()


def recipe_identity(path: Path):
    return "sha256:" + hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def disposition(report, policy, identity, today, release=False):
    if report.get("SchemaVersion") != 2 or not isinstance(report.get("Results"), list):
        raise ValueError("Invalid Trivy image report")
    metadata = report.get("Metadata") or {}
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", metadata.get("ImageID", "")):
        raise ValueError("Missing final image identity")
    os_family = (metadata.get("OS") or {}).get("Family")
    results = report["Results"]
    if not os_family or not any(r.get("Class") == "os-pkgs" and r.get("Type") == os_family for r in results):
        raise ValueError("Missing operating system coverage")
    artifact = report["ArtifactName"]
    for result in results:
        packages = result.get("Packages")
        if (not result.get("Target") or not result.get("Type") or not isinstance(packages, list)
                or not packages or any(not p.get("Name") or (not p.get("Version") and not (
                    result["Type"] == "gobinary" and result.get("Target") == "usr/bin/caddy"
                    and p["Name"] in {"caddy", "github.com/caddyserver/caddy/v2"}
                    and (artifact.startswith("caddy:") or artifact.startswith("freightos-security-caddy:"))))
                    for p in packages)):
            raise ValueError("Incomplete package inventory")
    for prefix, kind in (("freightos-security-valhalla:", "python-pkg"), ("freightos-security-api:", "node-pkg"),
                         ("freightos-security-web:", "node-pkg"), ("caddy:", "gobinary"),
                         ("freightos-security-caddy:", "gobinary"), ("freightos-security-postgis:", "gobinary"),
                         ("postgis/postgis:", "gobinary")):
        if artifact.startswith(prefix) and not any(
                r.get("Class") == "lang-pkgs" and r["Type"] == kind for r in results):
            raise ValueError("Missing application coverage")
    if artifact.startswith("freightos-security-postgis:") and not any(
            r["Type"] == "gobinary" and r["Target"] == "usr/local/bin/gosu"
            and {"github.com/tianon/gosu", "stdlib"} <= {p["Name"] for p in r["Packages"]}
            for r in results):
        raise ValueError("Missing PostGIS gosu inventory")
    if artifact.startswith("freightos-security-caddy:") and not any(
            r["Type"] == "gobinary" and r["Target"] == "usr/bin/caddy"
            and "stdlib" in {p["Name"] for p in r["Packages"]}
            for r in results):
        raise ValueError("Missing Caddy binary inventory")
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
    # Zero active exceptions means zero findings are waived on any date.
    expired = bool(approved) and today >= policy["expires_utc"]
    known = matches & approved
    blocking = matches if release or expired else matches - known
    return {
        "image": artifact,
        "image_id": metadata["ImageID"],
        "coverage": [[r["Type"], len(r["Packages"])] for r in results],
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
    role = parser.add_mutually_exclusive_group()
    role.add_argument("--valhalla", action="store_true")
    role.add_argument("--clamav", action="store_true")
    role.add_argument("--postgis", action="store_true")
    role.add_argument("--caddy", action="store_true")
    parser.add_argument("--release", action="store_true")
    parser.add_argument("--expected-id")
    parser.add_argument("--source")
    args = parser.parse_args()
    report = json.loads(args.report.read_bytes())
    if report.get("ArtifactName") != args.image:
        raise ValueError("Trivy report image does not match the requested image")
    policy = json.loads(Path(__file__).with_name("image-dispositions.json").read_bytes())
    tracked = args.valhalla or args.postgis or args.clamav or args.caddy
    if args.valhalla:
        identity = gateway_identity()
    elif args.postgis:
        identity = recipe_identity(Path("infrastructure/deploy/Dockerfile.postgis"))
    elif args.clamav:
        identity = recipe_identity(Path("infrastructure/deploy/Dockerfile.clamav"))
    elif args.caddy:
        identity = recipe_identity(Path("infrastructure/deploy/Dockerfile.caddy"))
    else:
        identity = args.image
    result = disposition(report, policy, identity, datetime.now(timezone.utc).date().isoformat(), args.release)
    if tracked and result["image_id"] != args.expected_id:
        raise ValueError("Runtime build and scan identities differ")
    if tracked:
        if not re.fullmatch(r"[a-f0-9]{40}", args.source or ""):
            raise ValueError("Missing runtime build revision")
        result["build_revision"] = args.source
        result["signed_provenance"] = False
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f'{args.image}: {len(result["known_unresolved"])} reviewed unresolved, {len(result["blocking"])} blocking')
    for advisory, package, version, _, severity in result["blocking"]:
        print(f"  {severity} {advisory} {package} {version}")
    return bool(result["blocking"] or result["expired"])


if __name__ == "__main__":
    raise SystemExit(main())
