#!/usr/bin/env bash
set -euo pipefail

reports="$RUNNER_TEMP/freightos-security"
mkdir -p "$reports/sbom"
status=0
gate() {
  local label=$1 result=0
  shift
  "$@" > "$reports/$label.log" 2>&1 || result=$?
  printf '%s exit %s\n' "$label" "$result"
  if ((result)); then status=1; fi
}

history=()
semgrep_base=()
baseline=
if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then
  [[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ ]]
  baseline=$BASE_SHA
elif [[ "$GITHUB_EVENT_NAME" == push && "$BEFORE_SHA" =~ ^[0-9a-f]{40}$ && "$BEFORE_SHA" != 0000000000000000000000000000000000000000 ]]; then
  baseline=$BEFORE_SHA
fi
if [[ -n "$baseline" ]]; then
  git cat-file -e "$baseline^{commit}"
  history+=("--log-opts=$baseline..HEAD")
  semgrep_base+=("--baseline-commit=$baseline")
else
  expires=2027-02-01
  if [[ "$(date -u +%F)" < "$expires" ]]; then
    history+=(--gitleaks-ignore-path scripts/security/known-history.gitleaksignore)
  else
    printf 'History dispositions expired. Re-review exact fingerprints.\n'
    status=1
  fi
fi

gate gitleaks gitleaks git --redact=100 --report-format json --report-path "$reports/gitleaks.json" "${history[@]}" .
gate osv osv-scanner scan source --lockfile pnpm-lock.yaml --format json --output-file "$reports/osv.json"
gate trivy trivy fs --scanners vuln,misconfig --severity HIGH,CRITICAL --format json --output "$reports/trivy.json" .
allow_toolchain_exception=false
if [[ "$(date -u +%F)" < 2027-01-15 ]] \
  && curl --fail --silent --show-error --proto '=https' --max-time 30 \
    https://pypi.org/pypi/semgrep/json -o "$reports/semgrep-release.json" \
  && jq -e 'any(.info.requires_dist[]?; test("^mcp\\s*==\\s*1\\.29\\.0($|[; ])"))' \
    "$reports/semgrep-release.json" >/dev/null; then
  allow_toolchain_exception=true
else
  printf 'SEC01-EX01 expired, a different Semgrep pin is available, or upstream pin verification failed. Review the exception.\n'
  status=1
fi
if [[ -s "$reports/trivy.json" ]]; then
  jq --argjson allow "$allow_toolchain_exception" -f scripts/security/trivy-gate.jq \
    "$reports/trivy.json" > "$reports/trivy-disposition.json"
  jq -c '{accepted, blocking}' "$reports/trivy-disposition.json"
  if ! jq -e '.blocking | length == 0' "$reports/trivy-disposition.json" >/dev/null; then status=1; fi
else
  status=1
fi
gate zizmor zizmor --offline --format json .github/workflows
mkdir -p "$reports/semgrep-home"
snapshot="$GITHUB_WORKSPACE/.sec00/snapshots/$(cut -d ' ' -f1 scripts/security/semgrep-rules.sha256)/semgrep-rules.yaml"
get_rules() {
  if [[ -f "$snapshot" ]]; then
    cp "$snapshot" "$reports/semgrep-rules.yaml"
    return
  fi
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  --max-time 60 https://semgrep.dev/c/p/default -o "$reports/semgrep-rules.yaml"
}
if get_rules \
  && (cd "$reports" && sha256sum --check "$GITHUB_WORKSPACE/scripts/security/semgrep-rules.sha256"); then
  gate semgrep env -i PATH="$PATH" HOME="$reports/semgrep-home" LANG=C.UTF-8 \
    semgrep scan --config "$reports/semgrep-rules.yaml" --metrics off --disable-version-check --error \
    --timeout 20 --max-target-bytes 5000000 "${semgrep_base[@]}" --json --output "$reports/semgrep.json" \
    apps/api/src apps/web/src apps/web/public packages infrastructure scripts
  python3 scripts/security/semgrep-gate.py "$reports/semgrep.json" || status=1
else
  printf 'Semgrep rules could not be verified against the reviewed snapshot hash.\n'
  status=1
fi
gate sbom trivy fs --scanners vuln --format cyclonedx --output "$reports/sbom/workspace.cdx.json" .
exit "$status"
