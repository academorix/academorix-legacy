#!/usr/bin/env bash
# Copy CI secrets from Infisical into GitHub Actions secrets (repository or one GitHub Environment).
#
# A HUMAN runs this (or sync.sh --apply for them), signed in to Infisical and to gh with admin on the
# repository. Values flow Infisical -> stdin of `gh secret set` (no --body, so gh reads stdin); they
# are never printed, written to a file or put on a command line.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-github <infisical-env> <repo | env:<github-environment>> NAME…
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-github prod repo HEROUI_AUTH_TOKEN UNIWIND_AUTH_TOKEN
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-github staging env:staging CLOUDFLARE_API_TOKEN
#
# Options (environment variables):
#   INFISICAL_PATH   default /ci
#   GITHUB_REPO      default academorix/academorix-legacy
#   OPTIONAL_NAMES   names whose empty value is left as it is (sync.sh sets it); any other empty value fails
set -euo pipefail

infisical_env="${1:?infisical env (dev|staging|prod)}"
scope="${2:?repo or env:<github-environment>}"
shift 2
[[ $# -gt 0 ]] || { echo "name at least one secret" >&2; exit 2; }
vault_path="${INFISICAL_PATH:-/ci}"
repo="${GITHUB_REPO:-academorix/academorix-legacy}"
target=(--repo "$repo")
case "$scope" in
  repo) ;;
  env:?*) target+=(--env "${scope#env:}") ;;
  *) echo "scope must be repo or env:<github-environment>, not '$scope'" >&2; exit 2 ;;
esac

root="$(git rev-parse --show-toplevel)"
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$root/packages/academorix/cli/src/core/scripts/secrets/lib.sh"
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
command -v gh >/dev/null || { echo "gh CLI not found" >&2; exit 1; }
infisical_project_id

failed=0
for name in "$@"; do
  if ! infisical_read value "$name" "$infisical_env" "$vault_path"; then
    echo "  error    $name  (Infisical $infisical_env:$vault_path: $infisical_error)"
    failed=1
    continue
  fi
  if [[ -z "$value" ]]; then
    if is_optional "$name"; then
      echo "  optional $name  (empty in Infisical $infisical_env:$vault_path; left as it is)"
    else
      echo "  missing  $name  (empty in Infisical $infisical_env:$vault_path)"
      failed=1
    fi
    continue
  fi
  # gh gets the value on stdin (no --body), so its error text cannot hold it.
  if ! write_stdin value gh secret set "$name" "${target[@]}"; then
    unset value
    echo "  fail     $name  (GitHub $repo $scope: $run_error)"
    failed=1
    continue
  fi
  unset value
  echo "set  $name  ->  GitHub $repo $scope  (from Infisical $infisical_env:$vault_path)"
done
# Non-zero when any name could not be read or written, so sync.sh --apply never ends green on a skipped secret.
exit "$failed"
