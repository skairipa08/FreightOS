#!/usr/bin/env bash
set -euo pipefail

reports="$RUNNER_TEMP/freightos-security"
mkdir -p "$reports/sbom"
status=0
for service in api web; do
  image="freightos-security-$service:$GITHUB_SHA"
  docker build -f "infrastructure/deploy/Dockerfile.$service" -t "$image" .
  trivy image --scanners vuln --severity CRITICAL --exit-code 1 --format json \
    --output "$reports/$service-image.json" "$image" || status=1
  trivy image --scanners vuln --format cyclonedx \
    --output "$reports/sbom/$service.cdx.json" "$image"
done
if [[ "$GITHUB_EVENT_NAME" == schedule || "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  mapfile -t runtime_images < <(awk '$1 == "image:" && $2 ~ /@sha256:/ {print $2}' infrastructure/deploy/compose.production.yaml | sort -u)
  [[ ${#runtime_images[@]} == 3 ]]
  for index in "${!runtime_images[@]}"; do
    trivy image --scanners vuln --severity CRITICAL --exit-code 1 --format json \
      --output "$reports/external-$index.json" "${runtime_images[$index]}" || status=1
    trivy image --scanners vuln --format cyclonedx --output "$reports/sbom/external-$index.cdx.json" "${runtime_images[$index]}"
  done
fi
exit "$status"
