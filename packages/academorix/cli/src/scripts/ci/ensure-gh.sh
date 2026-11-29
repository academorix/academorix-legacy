#!/usr/bin/env bash
# Put the GitHub CLI on PATH for a CI job (ACA-1990). Jobs on the self-hosted label land on either
# runner host: box 2 has gh, the runner box has none. If gh is already there this does nothing;
# otherwise it installs one pinned gh release, checked against the SHA-256 GitHub publishes for it,
# into the runner's tool cache (kept between jobs on that runner) and adds it to GITHUB_PATH.
# Linux only (the hosted macOS / Windows images ship gh).
set -euo pipefail
GH_VERSION=2.103.3
if command -v gh >/dev/null 2>&1; then echo "gh already on PATH: $(command -v gh)"; exit 0; fi
[ "$(uname -s)" = Linux ] || { echo "::error::ensure-gh: no gh on PATH and this installer is Linux only"; exit 1; }
case "$(uname -m)" in
  x86_64 | amd64) arch=amd64; sum=4c806978ffce1cec70853302a56d70ac6da4f19bae7adca4e1a8ab00633dd91d ;;
  aarch64 | arm64) arch=arm64; sum=ee32df2323c8847f5fac6cb6b4b69ca75828e9329a8f22f677021f7b3306ce63 ;;
  *) echo "::error::ensure-gh: unsupported machine $(uname -m)"; exit 1 ;;
esac
root=${RUNNER_TOOL_CACHE:-${RUNNER_TEMP:-/tmp}}/gh/$GH_VERSION/$arch
if [ ! -x "$root/bin/gh" ]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  file=gh_${GH_VERSION}_linux_$arch.tar.gz
  curl -fsSL --retry 3 --max-time 120 -o "$tmp/$file" "https://github.com/cli/cli/releases/download/v$GH_VERSION/$file"
  echo "$sum  $tmp/$file" | sha256sum -c --quiet - || { echo "::error::ensure-gh: $file does not match its published SHA-256"; exit 1; }
  mkdir -p "$tmp/x" "$(dirname "$root")"
  tar -xzf "$tmp/$file" -C "$tmp/x" --strip-components=1
  # Another job on this host may have finished first: keep whichever copy is in place.
  mv -T "$tmp/x" "$root" 2>/dev/null || [ -x "$root/bin/gh" ]
fi
"$root/bin/gh" --version | head -1
[ -n "${GITHUB_PATH:-}" ] && echo "$root/bin" >> "$GITHUB_PATH"
echo "gh $GH_VERSION at $root/bin"
