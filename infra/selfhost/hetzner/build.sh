#!/usr/bin/env bash
# Builds the production images (academorix-backend:<sha>, academorix-migrate:<sha>) for one commit of the
# production worktree's git (/work/academorix-prod/src/.git). Usage: build.sh <40-char sha>
# The run folder gets a frozen copy install (about 270k files, removed after the build: watch df -i /).
# BUILD_INSTALLED_TREE=1 hard-links this worktree's node_modules instead (INSTALLED_TREE), but on this box it
# fails with EMLINK ("Too many links": the shared /work/pnpm-store already holds 65000 links on some inodes).
set -euo pipefail
SHA="${1:-}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: $0 <40-char sha>" >&2; exit 2; }
cd /work/academorix-prod/src
export PATH=/work/academorix-prod/encore/bin:$PATH GIT_DIR_HUB=/work/academorix-prod/src/.git SELFHOST_WORK=/work/academorix-prod/run SELFHOST_REGION=eu-hel-1 INTERIM_EU=1
export PNPM_INSTALL_FLAGS="--frozen-lockfile --package-import-method=copy --store-dir /work/pnpm-store"
if [ "${BUILD_INSTALLED_TREE:-0}" = 1 ] && [ -f node_modules/.modules.yaml ] &&
  cmp -s pnpm-lock.yaml <(git show "$SHA:pnpm-lock.yaml"); then
  export INSTALLED_TREE=/work/academorix-prod/src
fi
mkdir -p /work/academorix-prod/run
exec bash infra/selfhost/build-image.sh "$SHA" --stack production --env-name production-selfhost --env-type production --base-url https://api.academorix.com --bucket-prefix academorix-production-selfhost-
