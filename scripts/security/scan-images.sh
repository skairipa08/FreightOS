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

for service in api web valhalla postgis; do
  image="freightos-security-$service:$GITHUB_SHA"
  if [[ "$service" == valhalla ]]; then
    docker build -f infrastructure/valhalla/Dockerfile -t "$image" .
    docker run --rm --network none "$image" python3 -c 'import valhalla, osmium, requests'
    docker run --rm --network none "$image" /opt/valhalla/valhalla/bin/valhalla_build_tiles --version
    docker image inspect --format '{{.Id}}' "$image" > "$reports/valhalla.id"
    scan_image "$service" "$image" --valhalla --source "$GITHUB_SHA" --expected-id "$(cat "$reports/valhalla.id")"
  elif [[ "$service" == postgis ]]; then
    [[ $(grep -c 'dockerfile: Dockerfile.postgis$' infrastructure/deploy/compose.production.yaml) == 2 ]]
    docker build -f infrastructure/deploy/Dockerfile.postgis -t "$image" infrastructure/deploy
    [[ $(docker run --rm --network none "$image" id -u) == 70 ]]
    docker run --rm --network none --user 1000:1000 --entrypoint sh "$image" -ec 'test -w /backups'
    image_id=$(docker image inspect --format '{{.Id}}' "$image")
    scan_image "$service" "$image" --postgis --source "$GITHUB_SHA" --expected-id "$image_id"
  else
    docker build -f "infrastructure/deploy/Dockerfile.$service" -t "$image" .
    scan_image "$service" "$image"
  fi
done

mapfile -t runtime_images < <(awk '$1 == "image:" {print $2}' infrastructure/deploy/compose.production.yaml | sort -u)
[[ ${#runtime_images[@]} == 1 && ${runtime_images[0]} == caddy:* ]]
[[ $(grep -c 'dockerfile: Dockerfile.clamav$' infrastructure/deploy/compose.production.yaml) == 1 ]]
clam="freightos-security-clamav:$GITHUB_SHA"
docker build -f infrastructure/deploy/Dockerfile.clamav -t "$clam" infrastructure/deploy
docker run --rm --network none --entrypoint clamd "$clam" --version
scan_image external-1 "$clam" --clamav --source "$GITHUB_SHA" --expected-id "$(docker image inspect --format '{{.Id}}' "$clam")"
for index in "${!runtime_images[@]}"; do
  image=${runtime_images[$index]}
  [[ "$image" =~ ^[a-z0-9./_:-]+@sha256:[a-f0-9]{64}$ ]]
  scan_image "external-$index" "$image"
done
exit "$status"
