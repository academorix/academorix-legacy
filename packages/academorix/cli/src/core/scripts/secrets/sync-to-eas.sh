#!/usr/bin/env bash
# Copy the mobile build's licence tokens from Infisical (/ci) into the Expo (EAS) project's environment
# variables, as Secret, for every EAS environment. Without them `pnpm install` fails on EAS
# (apps/academorix/help/src/internal/runbooks/mobile-release.md, "Licence tokens").
#
# A HUMAN runs this, signed in to Infisical and to eas-cli (an account with access to project
# academorix). Values flow Infisical -> this process -> `eas env:set`; they are never printed or
# written to a file. eas-cli has no stdin input for a value, so it is passed as an argument to the
# local eas process for the moment it runs (visible only to this machine's own process list).
# Infisical is the source of truth: change a value there, run this again.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-eas                 # all names, all three EAS environments
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-eas HEROUI_AUTH_TOKEN
#
# Options (environment variables):
#   EAS_PROJECT_DIR   a checkout's apps/academorix/mobile with node_modules installed (eas reads app.config.ts);
#                     default: this repo's apps/academorix/mobile
#   INFISICAL_PATH    default /ci
#   EAS_ENV_MAP       "eas-env:infisical-env ..." default "production:prod preview:staging development:dev"
#   OPTIONAL_NAMES    names whose empty value is left as it is (sync.sh sets it); any other empty value fails
set -euo pipefail

names=(HEROUI_AUTH_TOKEN UNIWIND_AUTH_TOKEN)
[[ $# -gt 0 ]] && names=("$@")
vault_path="${INFISICAL_PATH:-/ci}"
env_map="${EAS_ENV_MAP:-production:prod preview:staging development:dev}"

command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
# The project id: INFISICAL_PROJECT_ID or the main checkout's .infisical.yaml (lib.sh); found before
# leaving the repo, since a worktree or a release copy has no Infisical file of its own.
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
infisical_project_id
project_dir="${EAS_PROJECT_DIR:-$(git rev-parse --show-toplevel)/apps/academorix/mobile}"
cd "$project_dir"
# A project folder outside git (a release tar extract) needs eas-cli's no-VCS mode and its root.
if ! git rev-parse --git-dir >/dev/null 2>&1; then
  export EAS_NO_VCS=1 EAS_PROJECT_ROOT="${EAS_PROJECT_ROOT:-$(cd ../../.. && pwd)}"
fi
eas=(npx --yes eas-cli)
command -v eas >/dev/null && eas=(eas)

failed=0
for pair in $env_map; do
  eas_env="${pair%%:*}"; inf_env="${pair#*:}"
  for name in "${names[@]}"; do
    if ! infisical_read value "$name" "$inf_env" "$vault_path"; then
      # The CLI's error text names the problem (not found, no access, not signed in); it never holds a value.
      echo "  error    $name  (Infisical $inf_env:$vault_path): $infisical_error"
      failed=1
      continue
    fi
    if [[ -z "$value" ]]; then
      if is_optional "$name"; then
        echo "  optional $name  (Infisical $inf_env:$vault_path is empty; left as it is)"
      else
        echo "  missing  $name  (Infisical $inf_env:$vault_path is empty)"
        failed=1
      fi
      continue
    fi
    # --value=… keeps a value that starts with "-" from being read as an option. eas-cli has the value on its
    # command line, so its error text is never shown (it could repeat an argument): only the exit code.
    rc=0
    "${eas[@]}" env:set "$eas_env" --name "$name" --value="$value" \
      --visibility secret --scope project --non-interactive >/dev/null 2>&1 || rc=$?
    unset value
    if (( rc != 0 )); then
      echo "  fail     $name  (eas env:set refused it, exit $rc; run it by hand without --non-interactive to see why)"
      failed=1
      continue
    fi
    echo "set  $name  ->  EAS $eas_env  (from Infisical $inf_env:$vault_path)"
  done
done
# Non-zero when any name could not be read or written, so sync.sh --apply never ends green on a skipped secret.
exit "$failed"
