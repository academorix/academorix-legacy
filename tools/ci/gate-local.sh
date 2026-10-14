#!/usr/bin/env bash
# The CI gate on this machine: the same `figentra ci --phase verify` that .github/workflows/ci.yml's
# platform gate runs, for when GitHub Actions is unavailable (billing lock, outage) or to save minutes.
#
#   pnpm ci:gate                                   every member, every verify step
#   pnpm ci:gate --member academorix-console       one member (repeatable)
#   pnpm ci:gate --member academorix-backend --only test
#
# The CLI comes from npm.figentra.com, which refuses reads without a token: NPM_FIGENTRA_TOKEN is read
# from Infisical /ci (staging) inside one `infisical run` and written to a 0600 temp npmrc deleted on
# exit — never printed. The backend's `encore test` gets its own local database cluster when
# services/encore.app is unlinked ("id": "", as in every agent worktree).
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
# .infisical.json is gitignored: a worktree reads the main checkout's copy.
main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
cfg="$root/.infisical.json"
[ -f "$cfg" ] || cfg="$main/.infisical.json"
project="$(node -p "require(process.argv[1]).workspaceId" "$cfg")"
exec infisical run --silent --projectId "$project" --env staging --path /ci -- bash -c '
  set -euo pipefail
  umask 077
  rc="$(mktemp)"
  trap "rm -f \"\$rc\"" EXIT
  printf "@figentra:registry=https://npm.figentra.com/\n//npm.figentra.com/:_authToken=%s\n" "$NPM_FIGENTRA_TOKEN" > "$rc"
  NPM_CONFIG_USERCONFIG="$rc" pnpm dlx "@figentra/cli@1" ci --phase verify "$@"
' gate-local "$@"
