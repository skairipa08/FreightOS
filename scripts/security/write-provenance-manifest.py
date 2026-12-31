"""Build a deterministic provenance manifest binding scanned images, SBOMs, and revision."""
import argparse
import hashlib
import json
from pathlib import Path
import re

SERVICES = ("api", "web", "valhalla", "postgis", "clamav", "caddy")


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_manifest(reports_dir: Path, source_sha: str, release: bool) -> dict:
    if not re.fullmatch(r"[a-f0-9]{40}", source_sha):
        raise ValueError("Invalid build revision SHA")
    artifacts = {}
    for service in SERVICES:
        disp_path = reports_dir / "image-dispositions" / f"{service}.json"
        sbom_path = reports_dir / "sbom" / f"{service}.cdx.json"
        report_path = reports_dir / f"{service}-image.json"
        for required in (disp_path, sbom_path, report_path):
            if not required.is_file():
                raise ValueError(f"Missing required evidence file: {required}")
        disp = json.loads(disp_path.read_bytes())
        if disp.get("blocking"):
            raise ValueError(f"{service} has blocking vulnerabilities")
        if disp.get("known_unresolved"):
            raise ValueError(f"{service} has unresolved exceptions")
        if disp.get("expired"):
            raise ValueError(f"{service} disposition is expired")
        if "build_revision" in disp and disp["build_revision"] != source_sha:
            raise ValueError(f"{service} build_revision mismatch")
        image_id = disp.get("image_id", "")
        if not re.fullmatch(r"sha256:[a-f0-9]{64}", image_id):
            raise ValueError(f"{service} has invalid image_id")
        artifacts[service] = {
            "image": disp["image"],
            "image_id": image_id,
            "scope_identity": disp["scope_identity"],
            "sbom_file": f"sbom/{service}.cdx.json",
            "sbom_sha256": sha256_file(sbom_path),
            "trivy_report_sha256": sha256_file(report_path),
            "coverage": disp["coverage"],
            "known_unresolved_count": len(disp["known_unresolved"]),
            "blocking_count": len(disp["blocking"]),
            "registry_manifest_signed": False,
        }
    return {
        "schema_version": 1,
        "build_revision": source_sha,
        "release_scan": release,
        "release_state": "NO-GO",
        "attestation_scope": "ci-subject-manifest-and-sbom",
        "registry_manifest_signed": False,
        "artifacts": artifacts,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("reports_dir", type=Path)
    parser.add_argument("--source", required=True)
    parser.add_argument("--release", action="store_true")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    manifest = build_manifest(args.reports_dir, args.source, args.release)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Wrote provenance manifest for {len(manifest['artifacts'])} images at {args.output}")


if __name__ == "__main__":
    main()
