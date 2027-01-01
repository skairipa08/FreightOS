from contextlib import redirect_stdout
from datetime import date
import hashlib
import io
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest


HERE = Path(__file__).resolve().parent
image_gate_mod = runpy.run_path(str(HERE / "image-gate.py"))
image_gate = image_gate_mod["disposition"]
image_gate_main = image_gate_mod["main"]
build_manifest = runpy.run_path(str(HERE / "write-provenance-manifest.py"))["build_manifest"]
semgrep_gate = runpy.run_path(str(HERE / "semgrep-gate.py"))["validate"]
fetch_rules = runpy.run_path(str(HERE / "fetch-semgrep-rules.py"))["run"]


class ImageDispositionTests(unittest.TestCase):
    def setUp(self):
        self.match = {
            "VulnerabilityID": "TEST-ADVISORY",
            "PkgName": "test-package",
            "InstalledVersion": "1.2.3",
            "PkgIdentifier": {"PURL": "pkg:generic/test-package@1.2.3"},
            "Severity": "HIGH",
        }
        self.report = {"SchemaVersion": 2, "ArtifactName": "fixture", "Metadata": {
            "ImageID": "sha256:" + "a"*64, "OS": {"Family": "alpine"}},
            "Results": [{"Target": "fixture", "Type": "alpine", "Class": "os-pkgs",
                         "Packages": [{"Name": "test", "Version": "1"}], "Vulnerabilities": [self.match]}]}
        self.policy = {
            "expires_utc": "2027-01-15",
            "scopes": {"fixture": {
                "identity": "fixture-digest",
                "matches": [["TEST-ADVISORY", "test-package", "1.2.3", "pkg:generic/test-package@1.2.3", "HIGH"]],
            }},
        }
        self.today = date(2026, 12, 21).isoformat()

    def test_reject_incomplete_coverage(self):
        os_result = self.report["Results"][0]
        for results in ([], [{}], [dict(os_result, Packages=[])], [dict(os_result, Type="unknown")]):
            with self.assertRaises(ValueError):
                image_gate(dict(self.report, Results=results), self.policy, "fixture", self.today)
        with self.assertRaises(ValueError):
            image_gate(dict(self.report, ArtifactName="freightos-security-valhalla:test"),
                       self.policy, "fixture", self.today)

    def test_postgis_requires_gosu_and_blocks_new_matches(self):
        report = dict(self.report, ArtifactName="freightos-security-postgis:test")
        binary = {"Target": "usr/local/bin/gosu", "Class": "lang-pkgs", "Type": "gobinary",
                  "Packages": [{"Name": "stdlib", "Version": "v1.24.6"}]}
        report["Results"].append(binary)
        with self.assertRaisesRegex(ValueError, "gosu"):
            image_gate(report, self.policy, "fixture", self.today)
        binary["Packages"].append({"Name": "github.com/tianon/gosu", "Version": "1.19"})
        for severity in ("HIGH", "CRITICAL"):
            self.match["Severity"] = severity
            result = image_gate(report, self.policy, "fixture", self.today)
            self.assertEqual(len(result["blocking"]), 1)

    def test_exact_match_is_visible_and_release_still_blocks(self):
        result = image_gate(self.report, self.policy, "fixture-digest", self.today)
        self.assertEqual(len(result["known_unresolved"]), 1)
        self.assertEqual(result["blocking"], [])
        release = image_gate(self.report, self.policy, "fixture-digest", self.today, release=True)
        self.assertEqual(release["blocking"], result["known_unresolved"])

    def test_changed_scope_expiration_and_escalation_block(self):
        other = image_gate(self.report, self.policy, "other-digest", self.today)
        self.assertEqual(len(other["blocking"]), 1)
        expired = image_gate(self.report, self.policy, "fixture-digest", "2027-01-15")
        self.assertTrue(expired["expired"])
        self.assertEqual(len(expired["blocking"]), 1)
        self.match["Severity"] = "CRITICAL"
        escalation = image_gate(self.report, self.policy, "fixture-digest", self.today)
        self.assertEqual(len(escalation["blocking"]), 1)

    def test_unreported_image_cannot_pass(self):
        with self.assertRaises(ValueError):
            image_gate({"SchemaVersion": 2}, self.policy, "fixture-digest", self.today)

    def test_caddy_requires_explicit_core_version_and_fails_closed(self):
        os_clean = dict(self.report["Results"][0], Vulnerabilities=[])
        report = dict(self.report, ArtifactName="freightos-security-caddy:test", Results=[os_clean])
        with self.assertRaisesRegex(ValueError, "application coverage"):
            image_gate(report, self.policy, "caddy-recipe", self.today, expected_caddy_version="v2.11.9")
        # Empty version on Caddy core module must FAIL CLOSED.
        missing_core_ver = {"Target": "usr/bin/caddy", "Class": "lang-pkgs", "Type": "gobinary",
                            "Packages": [{"Name": "freightos.local/caddy-build", "Version": ""},
                                         {"Name": "github.com/caddyserver/caddy/v2", "Version": ""},
                                         {"Name": "stdlib", "Version": "v1.27.5"}]}
        report["Results"] = [os_clean, missing_core_ver]
        with self.assertRaisesRegex(ValueError, "Incomplete package inventory"):
            image_gate(report, self.policy, "caddy-recipe", self.today, expected_caddy_version="v2.11.9")
        # Missing Caddy core package or wrong version must FAIL CLOSED.
        no_core_pkg = {"Target": "usr/bin/caddy", "Class": "lang-pkgs", "Type": "gobinary",
                       "Packages": [{"Name": "freightos.local/caddy-build", "Version": ""},
                                    {"Name": "stdlib", "Version": "v1.27.5"}]}
        report["Results"] = [os_clean, no_core_pkg]
        with self.assertRaisesRegex(ValueError, "Caddy core module version"):
            image_gate(report, self.policy, "caddy-recipe", self.today, expected_caddy_version="v2.11.9")
        wrong_ver = {"Target": "usr/bin/caddy", "Class": "lang-pkgs", "Type": "gobinary",
                     "Packages": [{"Name": "freightos.local/caddy-build", "Version": ""},
                                  {"Name": "github.com/caddyserver/caddy/v2", "Version": "v2.11.8"},
                                  {"Name": "stdlib", "Version": "v1.27.5"}]}
        report["Results"] = [os_clean, wrong_ver]
        with self.assertRaisesRegex(ValueError, "Caddy core version mismatch"):
            image_gate(report, self.policy, "caddy-recipe", self.today, expected_caddy_version="v2.11.9")
        # Exact pinned version passes; only wrapper module may omit Version.
        exact_ver = {"Target": "usr/bin/caddy", "Class": "lang-pkgs", "Type": "gobinary",
                     "Packages": [{"Name": "freightos.local/caddy-build", "Version": ""},
                                  {"Name": "github.com/caddyserver/caddy/v2", "Version": "v2.11.9"},
                                  {"Name": "stdlib", "Version": "v1.27.5"}]}
        report["Results"] = [os_clean, exact_ver]
        clean = image_gate(
            report,
            {"expires_utc": "2027-01-15", "scopes": {"caddy": {"identity": "caddy-recipe", "matches": []}}},
            "caddy-recipe",
            "2027-02-01",
            expected_caddy_version="v2.11.9",
        )
        self.assertFalse(clean["expired"])
        self.assertEqual(clean["blocking"], [])

    def test_empty_exceptions_block_any_match_even_after_expiry(self):
        empty_policy = {"expires_utc": "2027-01-15", "scopes": {"fixture": {"identity": "fixture-digest", "matches": []}}}
        result = image_gate(self.report, empty_policy, "fixture-digest", "2027-02-01")
        self.assertFalse(result["expired"])
        self.assertEqual(len(result["blocking"]), 1)

    def test_api_and_web_cli_bind_built_image_id_and_revision(self):
        import sys
        from unittest import mock
        sha = "a" * 40
        image_id = "sha256:" + "b" * 64
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for role in ("api", "web"):
                image = f"freightos-security-{role}:{sha}"
                rep = root / f"{role}.json"
                out = root / f"{role}-out.json"
                rep.write_text(json.dumps({
                    "SchemaVersion": 2,
                    "ArtifactName": image,
                    "Metadata": {"ImageID": image_id, "OS": {"Family": "alpine"}},
                    "Results": [
                        {"Target": image, "Type": "alpine", "Class": "os-pkgs",
                         "Packages": [{"Name": "busybox", "Version": "1.38.0-r13"}], "Vulnerabilities": []},
                        {"Target": "node", "Type": "node-pkg", "Class": "lang-pkgs",
                         "Packages": [{"Name": "pkg", "Version": "1.0.0"}], "Vulnerabilities": []},
                    ],
                }), encoding="utf-8")
                with mock.patch.object(sys, "argv", ["image-gate.py", str(rep), image, str(out),
                                                    f"--{role}", "--source", sha, "--expected-id", "sha256:" + "f" * 64]):
                    with self.assertRaisesRegex(ValueError, "identities differ"):
                        image_gate_main()
                with mock.patch.object(sys, "argv", ["image-gate.py", str(rep), image, str(out),
                                                    f"--{role}", "--expected-id", image_id]):
                    with self.assertRaisesRegex(ValueError, "build revision"):
                        image_gate_main()
                with mock.patch.object(sys, "argv", ["image-gate.py", str(rep), image, str(out),
                                                    f"--{role}", "--source", sha, "--expected-id", image_id]):
                    with redirect_stdout(io.StringIO()):
                        self.assertFalse(image_gate_main())
                disp = json.loads(out.read_text(encoding="utf-8"))
                self.assertEqual(disp["build_revision"], sha)
                self.assertEqual(disp["image_id"], image_id)
                self.assertFalse(disp["signed_provenance"])

    def test_provenance_manifest_verifies_raw_trivy_and_required_revisions(self):
        sha = "a" * 40
        img_id = "sha256:" + "b" * 64
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "image-dispositions").mkdir()
            (root / "sbom").mkdir()
            (root / "trivy").mkdir()
            for svc in ("api", "web", "valhalla", "postgis", "clamav", "caddy"):
                image = f"freightos-security-{svc}:{sha}"
                (root / "sbom" / f"{svc}.cdx.json").write_text("{}", encoding="utf-8")
                (root / "trivy" / f"{svc}-image.json").write_text(json.dumps({
                    "SchemaVersion": 2,
                    "ArtifactName": image,
                    "Metadata": {"ImageID": img_id, "OS": {"Family": "alpine"}},
                    "Results": [{"Target": image, "Type": "alpine", "Class": "os-pkgs",
                                 "Packages": [{"Name": "pkg", "Version": "1"}], "Vulnerabilities": []}],
                }), encoding="utf-8")
                (root / "image-dispositions" / f"{svc}.json").write_text(json.dumps({
                    "image": image,
                    "image_id": img_id,
                    "scope_identity": "sha256:" + "c" * 64,
                    "coverage": [["alpine", 1]],
                    "known_unresolved": [],
                    "blocking": [],
                    "expired": False,
                    "build_revision": sha,
                }), encoding="utf-8")
            manifest = build_manifest(root, sha, True)
            self.assertEqual(manifest["release_state"], "NO-GO")
            self.assertFalse(manifest["registry_manifest_signed"])
            self.assertEqual(set(manifest["artifacts"]), {"api", "web", "valhalla", "postgis", "clamav", "caddy"})
            for svc, item in manifest["artifacts"].items():
                self.assertEqual(item["trivy_report_file"], f"trivy/{svc}-image.json")
                self.assertEqual(len(item["trivy_report_sha256"]), 64)
            # Missing build_revision on api must fail closed.
            api_disp = json.loads((root / "image-dispositions" / "api.json").read_text(encoding="utf-8"))
            del api_disp["build_revision"]
            (root / "image-dispositions" / "api.json").write_text(json.dumps(api_disp), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "build_revision"):
                build_manifest(root, sha, True)
            api_disp["build_revision"] = sha
            (root / "image-dispositions" / "api.json").write_text(json.dumps(api_disp), encoding="utf-8")
            # Raw Trivy report containing HIGH finding must fail closed.
            bad_trivy = json.loads((root / "trivy" / "caddy-image.json").read_text(encoding="utf-8"))
            bad_trivy["Results"][0]["Vulnerabilities"] = [{"VulnerabilityID": "CVE-TEST", "Severity": "HIGH"}]
            (root / "trivy" / "caddy-image.json").write_text(json.dumps(bad_trivy), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "HIGH CVE-TEST"):
                build_manifest(root, sha, True)
            bad_trivy["Results"][0]["Vulnerabilities"] = []
            bad_trivy["Metadata"]["ImageID"] = "sha256:" + "d" * 64
            (root / "trivy" / "caddy-image.json").write_text(json.dumps(bad_trivy), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "ImageID mismatch"):
                build_manifest(root, sha, True)
            # Restore valid trivy report; unresolved exception must still fail closed.
            bad_trivy["Metadata"]["ImageID"] = img_id
            (root / "trivy" / "caddy-image.json").write_text(json.dumps(bad_trivy), encoding="utf-8")
            val_disp = json.loads((root / "image-dispositions" / "valhalla.json").read_text(encoding="utf-8"))
            val_disp["known_unresolved"] = [["CVE-1"]]
            (root / "image-dispositions" / "valhalla.json").write_text(json.dumps(val_disp), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "unresolved"):
                build_manifest(root, sha, True)


class SemgrepDiagnosticTests(unittest.TestCase):
    def test_only_reviewed_spans_and_bytes_pass(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "fixture.ts"
            source.write_bytes(b"const a = 1;\n")
            finding = {
                "path": "fixture.ts", "type": ["PartialParsing", [
                    {"start": {"line": 1, "col": 1}, "end": {"line": 1, "col": 2}},
                ]],
            }
            report = {"paths": {}, "errors": [finding]}
            policy = {"expires_utc": "2027-01-15", "partial_parsing": [{
                "path": "fixture.ts", "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                "spans": [[1, 1, 1, 2]],
            }]}
            with redirect_stdout(io.StringIO()):
                self.assertFalse(semgrep_gate(report, policy, "2026-12-21", root))
                self.assertTrue(semgrep_gate(report, policy, "2027-01-15", root))
                source.write_bytes(b"const b = 1;\n")
                self.assertTrue(semgrep_gate(report, policy, "2026-12-21", root))
                finding["type"] = "Timeout"
                self.assertTrue(semgrep_gate(report, policy, "2026-12-21", root))
                report["errors"] = []
                report["paths"]["skipped"] = [{
                    "path": "fixture.ts", "reason": "analysis_failed_parser_or_internal_error",
                }]
                self.assertTrue(semgrep_gate(report, policy, "2026-12-21", root))


class SemgrepManifestTests(unittest.TestCase):
    def _init_rule_repo(self, path: Path, content: bytes) -> str:
        path.mkdir(parents=True, exist_ok=True)
        (path / "javascript").mkdir()
        (path / "javascript" / "rule.yaml").write_bytes(content)
        subprocess.run(["git", "init", "-q", str(path)], check=True)
        subprocess.run(["git", "-C", str(path), "config", "user.email", "ci@freightos.test"], check=True)
        subprocess.run(["git", "-C", str(path), "config", "user.name", "CI"], check=True)
        subprocess.run(["git", "-C", str(path), "add", "."], check=True)
        subprocess.run(["git", "-C", str(path), "commit", "-q", "-m", "fixture"], check=True)
        return subprocess.run(
            ["git", "-C", str(path), "rev-parse", "HEAD"],
            capture_output=True, text=True, check=True,
        ).stdout.strip()

    def test_verifies_manifest_and_pinned_blobs(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            rule_bytes = b"rules:\n  - id: fixture-rule\n"
            repo = root / "mirror"
            commit = self._init_rule_repo(repo, rule_bytes)
            manifest = {
                "schema_version": 1,
                "sources": {
                    "semgrep": {
                        "url": "https://github.com/semgrep/semgrep-rules.git",
                        "commit": commit,
                    }
                },
                "files": [
                    {
                        "source": "semgrep",
                        "path": "javascript/rule.yaml",
                        "sha256": hashlib.sha256(rule_bytes).hexdigest(),
                    }
                ],
            }
            manifest_path = root / "semgrep-rules.manifest.json"
            checksum_path = root / "semgrep-rules.sha256"
            raw = (json.dumps(manifest) + "\n").encode("utf-8")
            manifest_path.write_bytes(raw)
            checksum_path.write_text(f"{hashlib.sha256(raw).hexdigest()}  semgrep-rules.manifest.json\n", encoding="utf-8")

            counts = fetch_rules(
                manifest_path, checksum_path, root / "cache", root / "dest", {"semgrep": repo}
            )
            self.assertEqual(counts, {"semgrep": 1})
            self.assertEqual((root / "dest" / "semgrep" / "javascript" / "rule.yaml").read_bytes(), rule_bytes)

            # Tampered blob hash fails closed.
            bad_manifest = json.loads(raw.decode("utf-8"))
            bad_manifest["files"][0]["sha256"] = "0" * 64
            bad_raw = (json.dumps(bad_manifest) + "\n").encode("utf-8")
            manifest_path.write_bytes(bad_raw)
            checksum_path.write_text(f"{hashlib.sha256(bad_raw).hexdigest()}  semgrep-rules.manifest.json\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                fetch_rules(manifest_path, checksum_path, root / "cache", root / "dest", {"semgrep": repo})

            # Path traversal fails closed.
            traversal = json.loads(raw.decode("utf-8"))
            traversal["files"][0]["path"] = "../escape.yaml"
            trav_raw = (json.dumps(traversal) + "\n").encode("utf-8")
            manifest_path.write_bytes(trav_raw)
            checksum_path.write_text(f"{hashlib.sha256(trav_raw).hexdigest()}  semgrep-rules.manifest.json\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Unsafe rule path"):
                fetch_rules(manifest_path, checksum_path, root / "cache", root / "dest", {"semgrep": repo})

            # Manifest checksum mismatch fails closed.
            manifest_path.write_bytes(raw)
            with self.assertRaisesRegex(ValueError, "Manifest checksum mismatch"):
                fetch_rules(manifest_path, checksum_path, root / "cache", root / "dest", {"semgrep": repo})


if __name__ == "__main__":
    unittest.main()
