#!/usr/bin/env bash
# Seed the Uniwind Pro installer cache of THIS user's home from the repo's private `ci-cache-uniwind-pro-<version>` release,
# when the folder has no copy yet. The folder (~/.uniwind/cache/pro) belongs to the user and the machine and outlives the job
# (like the pnpm store); the installer still checks the file against Uniwind's published checksum.
#
# Several jobs of one user can run this at the same moment: the download goes to a temporary folder BESIDE the target and is
# moved in afterwards, the .tgz LAST, so a job that sees the .tgz sees a complete file (the old step downloaded straight into
# the target: a second job could find a half-written .tgz and skip the download).
#
#   seed-uniwind-cache.sh        environment: GH_TOKEN, GITHUB_REPOSITORY, HOME; GH (gh), UNIWIND_VERSION (else read from the app)
set -uo pipefail
gh=${GH:-gh}
version="${UNIWIND_VERSION:-$(node -p "require('./apps/academorix/mobile/node_modules/uniwind/package.json').version" 2>/dev/null \
  || grep -o 'uniwind-pro@[0-9.]*' pnpm-workspace.yaml | head -1 | cut -d@ -f2)}"
dir="$HOME/.uniwind/cache/pro/$version"
if [ -z "$version" ] || [ -f "$dir/uniwind-pro-$version.tgz" ]; then
  [ -n "$version" ] && echo "Uniwind Pro $version is already in $dir"
  exit 0
fi
mkdir -p "$dir"
tmp=$(mktemp -d "$dir.dl.XXXXXX")
if "$gh" release download "ci-cache-uniwind-pro-$version" --repo "$GITHUB_REPOSITORY" --pattern "uniwind-pro-$version.tgz*" --dir "$tmp"; then
  for f in "$tmp"/*; do
    case "$f" in *.tgz) ;; *) mv -n "$f" "$dir/" ;; esac
  done
  for f in "$tmp"/*.tgz; do [ -e "$f" ] && mv -n "$f" "$dir/"; done
  echo "Uniwind Pro $version cache seeded from the CI release into $dir"
else
  echo "::notice::No ci-cache-uniwind-pro-$version release; the installer will download"
fi
rm -rf "$tmp"
exit 0
