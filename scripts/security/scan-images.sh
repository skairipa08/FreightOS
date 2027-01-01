#!/usr/bin/env bash
set -euo pipefail

reports="$RUNNER_TEMP/freightos-security"
mkdir -p "$reports/sbom" "$reports/image-dispositions" "$reports/provenance" "$reports/trivy"
status=0
release=()
is_release=false
if [[ "$GITHUB_REF" == refs/tags/v* || "${RELEASE_SCAN:-false}" == true ]]; then
  release+=(--release)
  is_release=true
fi

scan_image() {
  local role=$1 image=$2
  shift 2
  local report="$reports/trivy/$role-image.json"
  trivy image --scanners vuln --list-all-pkgs --severity HIGH,CRITICAL --format json --output "$report" "$image"
  python3 scripts/security/image-gate.py "$report" "$image" \
    "$reports/image-dispositions/$role.json" "${release[@]}" "$@" || status=1
  trivy image --scanners vuln --format cyclonedx --output "$reports/sbom/$role.cdx.json" "$image"
}

[[ $(grep -c 'dockerfile: Dockerfile.postgis$' infrastructure/deploy/compose.production.yaml) == 2 ]]
[[ $(grep -c 'dockerfile: Dockerfile.clamav$' infrastructure/deploy/compose.production.yaml) == 1 ]]
[[ $(grep -c 'dockerfile: Dockerfile.caddy$' infrastructure/deploy/compose.production.yaml) == 1 ]]
mapfile -t runtime_images < <(awk '$1 == "image:" {print $2}' infrastructure/deploy/compose.production.yaml | sort -u)
[[ ${#runtime_images[@]} == 0 ]]

caddy_version=$(awk -F= '/^ARG CADDY_VERSION=/{print $2; exit}' infrastructure/deploy/Dockerfile.caddy)
caddy_commit=$(awk -F= '/^ARG CADDY_COMMIT=/{print $2; exit}' infrastructure/deploy/Dockerfile.caddy)
caddy_mod_h1=$(awk -F= '/^ARG CADDY_MOD_H1=/{print $2; exit}' infrastructure/deploy/Dockerfile.caddy)
[[ -n "$caddy_version" && "$caddy_commit" =~ ^[a-f0-9]{40}$ && "$caddy_mod_h1" == h1:* ]]

for service in api web valhalla postgis clamav caddy; do
  image="freightos-security-$service:$GITHUB_SHA"
  if [[ "$service" == valhalla ]]; then
    docker build -f infrastructure/valhalla/Dockerfile -t "$image" .
    docker run --rm --network none "$image" python3 -c 'import valhalla, osmium, requests'
    docker run --rm --network none "$image" /opt/valhalla/valhalla/bin/valhalla_build_tiles --version
  elif [[ "$service" == postgis ]]; then
    docker build -f infrastructure/deploy/Dockerfile.postgis -t "$image" infrastructure/deploy
    [[ $(docker run --rm --network none "$image" id -u) == 70 ]]
    docker run --rm --network none --user 1000:1000 --entrypoint sh "$image" -ec 'test -w /backups'
  elif [[ "$service" == clamav ]]; then
    docker build -f infrastructure/deploy/Dockerfile.clamav -t "$image" infrastructure/deploy
    docker run --rm --network none --entrypoint clamd "$image" --version
  elif [[ "$service" == caddy ]]; then
    docker build -f infrastructure/deploy/Dockerfile.caddy -t "$image" infrastructure/deploy
    actual_ver=$(docker run --rm --network none "$image" caddy version)
    printf '%s\n' "$actual_ver"
    [[ "$actual_ver" == *"$caddy_version"* && "$actual_ver" == *"$caddy_mod_h1"* ]]
    [[ $(docker image inspect --format '{{ index .Config.Labels "org.freightos.caddy.version" }}' "$image") == "$caddy_version" ]]
    [[ $(docker image inspect --format '{{ index .Config.Labels "org.freightos.caddy.commit" }}' "$image") == "$caddy_commit" ]]
    docker run --rm --network none -e APP_DOMAIN=isolated.example.test \
      -v "$PWD/infrastructure/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" \
      "$image" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
    docker run --rm --network none \
      -v "$PWD/infrastructure/deploy/Caddyfile.closed:/etc/caddy/Caddyfile:ro" \
      "$image" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  else
    docker build -f "infrastructure/deploy/Dockerfile.$service" -t "$image" .
  fi
  image_id=$(docker image inspect --format '{{.Id}}' "$image")
  scan_image "$service" "$image" "--$service" --source "$GITHUB_SHA" --expected-id "$image_id"
done

if [[ "$status" == 0 ]]; then
  manifest_args=(--source "$GITHUB_SHA" --output "$reports/provenance/release-provenance.json")
  if [[ "$is_release" == true ]]; then
    manifest_args+=(--release)
  fi
  python3 scripts/security/write-provenance-manifest.py "$reports" "${manifest_args[@]}"
fi

exit "$status"
