#!/usr/bin/env bash
# The CI gate on this machine: the same `figentra ci --phase verify` that .github/workflows/ci.yml's
# platform gate runs, for when GitHub Actions is unavailable (billing lock, outage) or to save minutes.
#
#   pnpm ci:gate                                   every member, every verify step
#   pnpm ci:gate --member academorix-console       one member (repeatable)
#   pnpm ci:gate --member academorix-backend --only test
#
# Like the real gate (ADR-0005 §9), verify reads exactly one value: NPM_FIGENTRA_TOKEN (the
# npm.figentra.com read token). `infisical run` only writes it into a 0600 temp npmrc and exits; the
# gate itself runs outside it, so no step inherits any other /ci secret. The npmrc is deleted on exit.
# The backend's `encore test` gets its own local database cluster when services/encore.app is
# unlinked ("id": "", as in every agent worktree).
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
# .infisical.json is gitignored: a worktree reads the main checkout's copy.
main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
cfg="$root/.infisical.json"
[ -f "$cfg" ] || cfg="$main/.infisical.json"
project="$(node -p "require(process.argv[1]).workspaceId" "$cfg")"

umask 077
rc="$(mktemp)"
trap 'rm -f "$rc"' EXIT
infisical run --silent --projectId "$project" --env staging --path /ci -- bash -c '
  test -n "${NPM_FIGENTRA_TOKEN:-}" || { echo "NPM_FIGENTRA_TOKEN missing in Infisical /ci (staging)" >&2; exit 1; }
  printf "@figentra:registry=https://npm.figentra.com/\n//npm.figentra.com/:_authToken=%s\n" "$NPM_FIGENTRA_TOKEN" > "$0"
' "$rc"
NPM_CONFIG_USERCONFIG="$rc" pnpm dlx "@figentra/cli@1" ci --phase verify "$@"
