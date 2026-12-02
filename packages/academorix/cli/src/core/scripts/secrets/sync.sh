#!/usr/bin/env bash
# Copy every secret from Infisical to where manifest.yaml says it goes. NAMES only on screen.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync <dev|staging|prod> [--apply] [--only NAME…] [--target encore|worker|aws|ssm|eas|github]
#
# Without --apply (the default) nothing is written: a DRY RUN prints, per secret and destination,
#   would set            the destination lacks it, is older than Infisical, or cannot show a time
#   unchanged            the destination was updated after Infisical's value
#   missing in Infisical the row's Infisical key does not exist (fix Infisical first)
#   infisical error      the CLI / API error text (never a value)
#   optional, unset      an optional row not in Infisical: the destination is left as it is (--apply too)
# --apply copies through the per-target scripts in this folder (sync-to-encore.sh, sync-to-worker.sh,
# sync-to-eas.sh, sync-to-github.sh, infra/platform/scripts/sync-secrets.sh): each reads the value
# from Infisical into a variable and hands it to the target CLI on stdin (eas-cli: as an argument to
# the local process, it has no stdin), never printing it. For staging and prod --apply asks you to
# type the environment's name; SECRETS_SYNC_CONFIRM=<env> answers it in a script (then it runs unattended: only
# the owner sets it). Runs on bash 3.2 (macOS) and later.
# Then: node packages/academorix/cli/bin/academorix.mjs secrets doctor <env>. Owner's page: apps/academorix/docs/src/internal/runbooks/secrets-sync.md
set -euo pipefail

env_name="${1:?usage: sync.sh <dev|staging|prod> [--apply] [--only NAME…] [--target T…]}"
shift
case "$env_name" in dev|staging|prod) ;; *) echo "environment must be dev, staging or prod" >&2; exit 2 ;; esac
apply=0
pass=()
for a in "$@"; do
  if [[ "$a" == --apply ]]; then apply=1; else pass+=("$a"); fi
done

root="$(git rev-parse --show-toplevel)"
here="$root/packages/academorix/cli/src/core/scripts/secrets"
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$here/lib.sh"
# Every Infisical call below (the dry run's and each script's) names the project.
infisical_project_id

# Never unattended in CI: the confirmation is the owner's, at their own terminal or script. Refused before anything runs.
if (( apply )) && [[ -n "${SECRETS_SYNC_CONFIRM:-}" && ( -n "${CI:-}" || -n "${GITHUB_ACTIONS:-}" ) ]]; then
  echo "SECRETS_SYNC_CONFIRM is refused in CI: nothing written" >&2; exit 1
fi

node "$here/doctor.mjs" "$env_name" --as-dry-run ${pass[@]+"${pass[@]}"}
if (( ! apply )); then
  echo
  echo "Dry run only: nothing was written. To copy: node packages/academorix/cli/bin/academorix.mjs secrets sync $env_name --apply ${pass[*]:-}"
  exit 0
fi

if [[ "$env_name" != dev ]]; then
  answer="${SECRETS_SYNC_CONFIRM:-}"
  if [[ -z "$answer" && -t 0 ]]; then
    read -r -p "This writes $env_name secrets to every destination above. Type '$env_name' to go on: " answer
  fi
  [[ "$answer" == "$env_name" ]] || { echo "not confirmed: nothing written" >&2; exit 1; }
fi

# One call per (target, where, Infisical env, path, region, minimum length), all its names together: grouped by
# manifest.mjs, so this works on macOS's bash 3.2 (no associative array). Fields are |-separated: a tab is IFS
# whitespace and would swallow an empty field. The doctor leaves out the optional rows Infisical shows unset (it
# names them on stderr): a script would read such a name as "not found" and fail the run.
plan="$(node "$here/doctor.mjs" "$env_name" --apply-plan ${pass[@]+"${pass[@]}"})"
github_repo="$(node "$here/manifest.mjs" github-repo)"
failed=0
# The plan is read on fd 3, so a script that reads stdin can never swallow the remaining lines. OPTIONAL_NAMES
# (the group's optional rows) tells the Worker, EAS and GitHub scripts that an empty value there is no failure.
while IFS='|' read -r -u 3 target at inf_env path region min items optional; do
  [[ -z "$target" ]] && continue
  read -r -a list <<<"$items"
  export OPTIONAL_NAMES="$optional"
  echo
  echo "== $target $at  (Infisical $inf_env:$path): ${list[*]}"
  case "$target" in
    encore)
      where="${at#type:}"; [[ "$at" == env:* ]] && where="env=${at#env:}"
      [[ "$path" == /services/backend ]] || { echo "skip: sync-to-encore.sh reads /services/backend only (row says $path)"; failed=1; continue; }
      bash "$here/sync-to-encore.sh" "$inf_env" "$where" "${list[@]}" || failed=1 ;;
    worker)
      MIN_LENGTH="$min" bash "$here/sync-to-worker.sh" "$inf_env" --worker "$at" --path "$path" "${list[@]}" || failed=1 ;;
    aws)
      INFISICAL_ENV="$inf_env" INFISICAL_PATH="$path" bash "$root/infra/platform/scripts/sync-secrets.sh" "${list[@]}" || failed=1 ;;
    ssm)
      echo "by hand: the owner types each self-host SSM SecureString ($at ...), infra/selfhost RUNBOOK-PROD.md section 3 (ACA-3137); nothing written" ;;
    eas)
      INFISICAL_PATH="$path" EAS_ENV_MAP="$at:$inf_env" bash "$here/sync-to-eas.sh" "${list[@]}" || failed=1 ;;
    github)
      GITHUB_REPO="$github_repo" INFISICAL_PATH="$path" bash "$here/sync-to-github.sh" "$inf_env" "$at" "${list[@]}" || failed=1 ;;
    box)
      echo "by hand: box 1 reads $at, owner-only (apps/academorix/docs/src/internal/runbooks/secrets-sync.md, box proposal); nothing written" ;;
    runtime)
      echo "nothing to copy: read from Infisical at run time ($at)" ;;
  esac
done 3<<<"$plan"

echo
echo "Now check: node packages/academorix/cli/bin/academorix.mjs secrets doctor $env_name"
exit "$failed"
