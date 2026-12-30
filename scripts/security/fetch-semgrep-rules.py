"""Fetch and verify immutable commit-pinned Semgrep rules without storing rule text in Git.

Validates:
- semgrep-rules.sha256 matches semgrep-rules.manifest.json bytes exactly.
- Every upstream source URL uses https://github.com/ and a 40-char hex commit SHA.
- Every rule path is a safe relative POSIX .yaml/.yml path without traversal segments.
- Every rule blob is read directly from the verified Git commit object (immune to symlinks
  and CRLF checkout rewriting) and matches its pinned SHA-256 digest byte-for-byte.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys

COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
SOURCE_RE = re.compile(r"^[a-z0-9_-]+$")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def parse_expected_checksum(checksum_path: Path, expected_name: str) -> str:
    lines = [
        line.strip()
        for line in checksum_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if len(lines) != 1:
        raise ValueError(f"Expected exactly 1 checksum line in {checksum_path}")
    parts = lines[0].split()
    if len(parts) != 2 or parts[1].lstrip("*") != expected_name or not SHA256_RE.match(parts[0]):
        raise ValueError(f"Invalid checksum entry in {checksum_path}: {lines[0]!r}")
    return parts[0]


def validate_relpath(relpath: str) -> PurePosixPath:
    if not isinstance(relpath, str) or not relpath or "\\" in relpath or ":" in relpath:
        raise ValueError(f"Unsafe rule path: {relpath!r}")
    posix = PurePosixPath(relpath)
    if posix.is_absolute() or any(part in ("", ".", "..") for part in posix.parts):
        raise ValueError(f"Unsafe rule path: {relpath!r}")
    if posix.suffix not in (".yaml", ".yml"):
        raise ValueError(f"Unexpected rule extension: {relpath!r}")
    return posix


def load_manifest(manifest_path: Path, checksum_path: Path) -> dict:
    expected = parse_expected_checksum(checksum_path, manifest_path.name)
    raw = manifest_path.read_bytes()
    actual = sha256_bytes(raw)
    if actual != expected:
        raise ValueError(f"Manifest checksum mismatch: expected {expected}, got {actual}")
    manifest = json.loads(raw.decode("utf-8"))
    if manifest.get("schema_version") != 1:
        raise ValueError("Unsupported manifest schema_version")
    sources = manifest.get("sources")
    files = manifest.get("files")
    if not isinstance(sources, dict) or not sources or not isinstance(files, list) or not files:
        raise ValueError("Manifest must contain non-empty sources and files")
    for name, meta in sources.items():
        if not SOURCE_RE.match(name) or not isinstance(meta, dict):
            raise ValueError(f"Invalid source key: {name!r}")
        url = meta.get("url", "")
        commit = meta.get("commit", "")
        if not isinstance(url, str) or not url.startswith("https://github.com/"):
            raise ValueError(f"Disallowed source URL for {name}: {url!r}")
        if not isinstance(commit, str) or not COMMIT_RE.match(commit):
            raise ValueError(f"Invalid commit SHA for {name}: {commit!r}")
    seen: set[tuple[str, str]] = set()
    for entry in files:
        if not isinstance(entry, dict):
            raise ValueError("Manifest file entry must be an object")
        src = entry.get("source")
        rel = entry.get("path")
        digest = entry.get("sha256")
        if src not in sources:
            raise ValueError(f"Unknown source in manifest entry: {src!r}")
        posix = validate_relpath(rel)
        if not isinstance(digest, str) or not SHA256_RE.match(digest):
            raise ValueError(f"Invalid sha256 for {src}:{rel!r}")
        key = (src, posix.as_posix())
        if key in seen:
            raise ValueError(f"Duplicate manifest entry: {key!r}")
        seen.add(key)
    return manifest


def fetch_commit(repo_dir: Path, url: str, commit: str) -> None:
    if repo_dir.exists():
        shutil.rmtree(repo_dir)
    repo_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-q", str(repo_dir)], check=True)
    subprocess.run(["git", "-C", str(repo_dir), "remote", "add", "origin", url], check=True)
    subprocess.run(
        ["git", "-C", str(repo_dir), "fetch", "--depth", "1", "-q", "origin", commit],
        check=True,
    )
    resolved = subprocess.run(
        ["git", "-C", str(repo_dir), "rev-parse", "FETCH_HEAD"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    if resolved != commit:
        raise ValueError(f"Fetched commit mismatch for {url}: expected {commit}, got {resolved}")


def materialize_verified_blobs(
    repo_dir: Path,
    commit: str,
    entries: list[dict],
    source_dest: Path,
) -> int:
    source_dest_resolved = source_dest.resolve()
    source_dest_resolved.mkdir(parents=True, exist_ok=True)
    spec = "\n".join(f"{commit}:{entry['path']}" for entry in entries) + "\n"
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "cat-file", "--batch"],
        input=spec.encode("utf-8"),
        capture_output=True,
        check=True,
    )
    data = proc.stdout
    pos = 0
    for entry in entries:
        rel = validate_relpath(entry["path"])
        nl = data.index(b"\n", pos)
        header = data[pos:nl].decode("utf-8").split()
        if len(header) != 3 or header[1] != "blob":
            raise ValueError(f"Missing or non-blob Git object for {entry['source']}:{rel.as_posix()}: {header!r}")
        size = int(header[2])
        start = nl + 1
        end = start + size
        blob = data[start:end]
        pos = end + 1
        actual = sha256_bytes(blob)
        if actual != entry["sha256"]:
            raise ValueError(
                f"Rule blob checksum mismatch for {entry['source']}:{rel.as_posix()}: "
                f"expected {entry['sha256']}, got {actual}"
            )
        target = (source_dest_resolved / Path(*rel.parts)).resolve()
        if source_dest_resolved not in target.parents:
            raise ValueError(f"Resolved output escapes destination: {target}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(blob)
    return len(entries)


def run(
    manifest_path: Path,
    checksum_path: Path,
    cache_dir: Path,
    dest_dir: Path,
    local_mirrors: dict[str, Path] | None = None,
) -> dict[str, int]:
    manifest = load_manifest(manifest_path, checksum_path)
    if dest_dir.exists():
        shutil.rmtree(dest_dir)
    dest_dir.mkdir(parents=True, exist_ok=True)
    grouped: dict[str, list[dict]] = {}
    for entry in manifest["files"]:
        grouped.setdefault(entry["source"], []).append(entry)
    counts: dict[str, int] = {}
    for source_name, meta in manifest["sources"].items():
        entries = grouped.get(source_name, [])
        if not entries:
            continue
        if local_mirrors and source_name in local_mirrors:
            repo_dir = local_mirrors[source_name]
            resolved = subprocess.run(
                ["git", "-C", str(repo_dir), "rev-parse", f"{meta['commit']}^{{commit}}"],
                capture_output=True,
                text=True,
                check=True,
            ).stdout.strip()
            if resolved != meta["commit"]:
                raise ValueError(f"Mirror commit mismatch for {source_name}: expected {meta['commit']}, got {resolved}")
        else:
            repo_dir = cache_dir / source_name
            fetch_commit(repo_dir, meta["url"], meta["commit"])
        counts[source_name] = materialize_verified_blobs(
            repo_dir, meta["commit"], entries, dest_dir / source_name
        )
    return counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--checksum", type=Path, required=True)
    parser.add_argument("--cache-dir", type=Path, required=True)
    parser.add_argument("--dest-dir", type=Path, required=True)
    parser.add_argument("--local-mirror", action="append", default=[], metavar="NAME=PATH")
    args = parser.parse_args(argv)
    mirrors: dict[str, Path] = {}
    for item in args.local_mirror:
        name, sep, path = item.partition("=")
        if not sep or not name or not path:
            parser.error(f"Invalid --local-mirror value: {item!r}")
        mirrors[name] = Path(path)
    counts = run(args.manifest, args.checksum, args.cache_dir, args.dest_dir, mirrors or None)
    total = sum(counts.values())
    summary = ", ".join(f"{name}={count}" for name, count in sorted(counts.items()))
    print(f"Verified immutable Semgrep rule blobs: total={total} ({summary})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
