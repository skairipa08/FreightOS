#!/usr/bin/env bash
set -euo pipefail

tools_dir=$1
mkdir -p "$tools_dir/bin"
cd "$tools_dir"

download() {
  local url=$1 sha256=$2 target=$3
  curl --fail --silent --show-error --location --proto '=https' --retry 2 -o "$target" "$url"
  printf '%s  %s\n' "$sha256" "$target" | sha256sum --check --status
}

download https://github.com/google/osv-scanner/releases/download/v2.8.0/osv-scanner_linux_amd64 \
  8ef2f8645e489d8801cfa658c6e7baca2a51e8972170a09e80bedd4ccb768494 bin/osv-scanner
download https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz \
  c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 trivy.tar.gz
download https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz \
  551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb gitleaks.tar.gz
download https://github.com/zizmorcore/zizmor/releases/download/v1.33.1/zizmor-x86_64-unknown-linux-gnu.tar.gz \
  3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43 zizmor.tar.gz
tar --extract --gzip --file trivy.tar.gz --directory bin trivy
tar --extract --gzip --file gitleaks.tar.gz --directory bin gitleaks
tar --extract --gzip --file zizmor.tar.gz --directory bin zizmor
chmod +x bin/osv-scanner

python3 -m venv semgrep
# The accepted SEC-00 lock was compiled on Windows. Keep its hashes and gate the Windows-only wheel.
sed -E 's/^pywin32==([0-9]+) /pywin32==\1; sys_platform == "win32" /' \
  "$GITHUB_WORKSPACE/docs/sec00/requirements.txt" > requirements-linux.txt
semgrep/bin/python -m pip install --disable-pip-version-check --require-hashes --only-binary=:all: \
  -r requirements-linux.txt
printf '%s\n' "$tools_dir/bin" "$tools_dir/semgrep/bin" >> "$GITHUB_PATH"
