"""Compare a Trivy report with exact, expiring review-time dispositions."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import re
from pathlib import Path

CADDY_WRAPPER_MODULE = "freightos.local/caddy-build"
CADDY_CORE_MODULE = "github.com/caddyserver/caddy/v2"
DOCKERFILE_BY_ROLE = {
    "api": Path("infrastructure/deploy/Dockerfile.api"),
    "web": Path("infrastructure/deploy/Dockerfile.web"),
    "caddy": Path("infrastructure/deploy/Dockerfile.caddy"),
    "postgis": Path("infrastructure/deploy/Dockerfile.postgis"),
    "clamav": Path("infrastructure/deploy/Dockerfile.clamav"),
}


def gateway_identity():
    directory = Path("infrastructure/valhalla")
    inputs = ("Dockerfile", "requirements.txt", "gateway.py", "build_dataset.py")
    digests = (hashlib.sha256((directory / name).read_bytes().replace(b"\r\n", b"\n")).digest() for name in inputs)
    return "sha256:" + hashlib.sha256(b"".join(digests)).hexdigest()


def recipe_identity(path: Path):
    return "sha256:" + hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def pinned_caddy_version(dockerfile: Path = DOCKERFILE_BY_ROLE["caddy"]) -> str:
    text = dockerfile.read_text(encoding="utf-8")
    match = re.search(r"^ARG CADDY_VERSION=(v\d+\.\d+\.\d+)\s*$", text, re.MULTILINE)
    if not match:
        raise ValueError("Missing pinned CADDY_VERSION in Dockerfile.caddy")
    return match.group(1)


def disposition(report, policy, identity, today, release=False, expected_caddy_version=None):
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
                    and p["Name"] == CADDY_WRAPPER_MODULE
                    and artifact.startswith("freightos-security-caddy:")))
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
    if artifact.startswith("freightos-security-caddy:") or artifact.startswith("caddy:"):
        caddy_results = [r for r in results if r["Type"] == "gobinary" and r["Target"] == "usr/bin/caddy"]
        if not caddy_results:
            raise ValueError("Missing Caddy binary inventory")
        pkgs = {p["Name"]: p.get("Version") or "" for r in caddy_results for p in r["Packages"]}
        core_ver = pkgs.get(CADDY_CORE_MODULE, "")
        if not core_ver or core_ver == "(devel)":
            raise ValueError("Missing verifiable Caddy core module version")
        if expected_caddy_version and core_ver != expected_caddy_version:
            raise ValueError(f"Caddy core version mismatch: {core_ver} != {expected_caddy_version}")
        if not pkgs.get("stdlib"):
            raise ValueError("Missing Caddy Go stdlib inventory")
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
    role.add_argument("--api", action="store_true")
    role.add_argument("--web", action="store_true")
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
    selected_role = next((r for r in ("api", "web", "valhalla", "clamav", "postgis", "caddy") if getattr(args, r)), None)
    expected_caddy_version = None
    if selected_role == "valhalla":
        identity = gateway_identity()
    elif selected_role in DOCKERFILE_BY_ROLE:
        identity = recipe_identity(DOCKERFILE_BY_ROLE[selected_role])
        if selected_role == "caddy":
            expected_caddy_version = pinned_caddy_version()
    else:
        identity = args.image
    result = disposition(
        report,
        policy,
        identity,
        datetime.now(timezone.utc).date().isoformat(),
        args.release,
        expected_caddy_version=expected_caddy_version,
    )
    if selected_role:
        if not re.fullmatch(r"sha256:[a-f0-9]{64}", args.expected_id or ""):
            raise ValueError("Missing expected built image ID")
        if result["image_id"] != args.expected_id:
            raise ValueError("Runtime build and scan identities differ")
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
