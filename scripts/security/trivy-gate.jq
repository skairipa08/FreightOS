def approved_toolchain_match:
  .target == "docs/sec00/requirements.txt"
    and .id == "CVE-2026-115563"
    and .package == "mcp"
    and .version == "1.29.0"
    and .purl == "pkg:pypi/mcp@1.29.0";

if (.Results | type) != "array" then error("Invalid Trivy report") else . end
| [
    .Results[] as $result
    | (($result.Vulnerabilities // [])[]
       | {target: $result.Target, id: .VulnerabilityID, package: .PkgName,
          version: .InstalledVersion, purl: .PkgIdentifier.PURL}),
      (($result.Misconfigurations // [])[]
       | {target: $result.Target, id: .ID})
  ] as $matches
| {
    accepted: [$matches[] | select($allow and approved_toolchain_match)],
    blocking: [$matches[] | select(($allow and approved_toolchain_match) | not)]
  }
