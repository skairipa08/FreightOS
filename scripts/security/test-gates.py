from contextlib import redirect_stdout
from datetime import date
import hashlib
import io
from pathlib import Path
import runpy
import tempfile
import unittest


HERE = Path(__file__).resolve().parent
image_gate = runpy.run_path(str(HERE / "image-gate.py"))["disposition"]
semgrep_gate = runpy.run_path(str(HERE / "semgrep-gate.py"))["validate"]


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


if __name__ == "__main__":
    unittest.main()
