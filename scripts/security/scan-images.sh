#!/usr/bin/env bash
set -euo pipefail

reports="$RUNNER_TEMP/freightos-security"
mkdir -p "$reports/sbom" "$reports/image-dispositions"
status=0
release=()
if [[ "$GITHUB_REF" == refs/tags/v* || "${RELEASE_SCAN:-false}" == true ]]; then
  release+=(--release)
fi

scan_image() {
  local role=$1 image=$2
  shift 2
  local report="$reports/$role-image.json"
  trivy image --scanners vuln --list-all-pkgs --severity HIGH,CRITICAL --format json --output "$report" "$image"
  python3 scripts/security/image-gate.py "$report" "$image" \
    "$reports/image-dispositions/$role.json" "${release[@]}" "$@" || status=1
  trivy image --scanners vuln --format cyclonedx --output "$reports/sbom/$role.cdx.json" "$image"
}

for service in api web valhalla; do
  image="freightos-security-$service:$GITHUB_SHA"
  if [[ "$service" == valhalla ]]; then
    docker build -f infrastructure/valhalla/Dockerfile -t "$image" .
    docker image inspect --format '{{.Id}}' "$image" > "$reports/valhalla.id"
    scan_image "$service" "$image" --valhalla --source "$GITHUB_SHA" --expected-id "$(cat "$reports/valhalla.id")"
  else
    docker build -f "infrastructure/deploy/Dockerfile.$service" -t "$image" .
    scan_image "$service" "$image"
  fi
done

mapfile -t runtime_images < <(awk '$1 == "image:" {print $2}' infrastructure/deploy/compose.production.yaml | sort -u)
[[ ${#runtime_images[@]} == 3 ]]
for index in "${!runtime_images[@]}"; do
  image=${runtime_images[$index]}
  [[ "$image" =~ ^[a-z0-9./_:-]+@sha256:[a-f0-9]{64}$ ]]
  scan_image "external-$index" "$image"
done
exit "$status"
