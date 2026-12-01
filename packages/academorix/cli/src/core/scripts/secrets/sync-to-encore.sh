#!/usr/bin/env bash
# Copy backend secrets from Infisical (/services/backend) into Encore's secret manager.
#
# A HUMAN runs this. Values flow Infisical -> stdin of `encore secret set`; they are never
# printed, written to a file, or put on a command line. Names come from the secret("…")
# declarations in services/, so a new secret is picked up without editing this script.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-encore <infisical-env> <encore-types | env=<name>> [NAME…]
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-encore dev local,dev,pr
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-encore prod prod
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-encore staging env=staging TwilioAccountSid TwilioAuthToken
# env=<name> targets one Encore environment (staging's values are pinned per environment, and a
# per-environment value outranks a per-type one). Trailing NAMEs limit the sync to those secrets.
set -euo pipefail

infisical_env="${1:?infisical env (dev|staging|prod)}"
encore_types="${2:?encore types (e.g. local,dev,pr or prod) or env=<name>}"
shift 2
only=" $* "
target=(--type "$encore_types")
[[ "$encore_types" == env=* ]] && target=(--env "${encore_types#env=}")
vault_path="/services/backend"

root="$(git rev-parse --show-toplevel)"
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$root/packages/academorix/cli/src/core/scripts/secrets/lib.sh"
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
infisical_project_id
cd "$root/services"

command -v encore >/dev/null || { echo "encore CLI not found" >&2; exit 1; }
grep -q '"id": ""' encore.app && [[ "$encore_types" != "local" ]] && {
  echo "services/encore.app has no id — run 'encore app link' first (only --type local works unlinked)." >&2
  exit 1
}

names=$(grep -rhoE 'secret\("[A-Za-z0-9_]+"\)' . --include='*.ts' \
  --exclude-dir=node_modules --exclude-dir=encore.gen | sed -E 's/secret\("(.*)"\)/\1/' | sort -u)

# Names present in the vault (an empty value counts as present: it means "provider off").
# Encore refuses to provision while any declared secret is undefined, so empties are synced too.
command -v jq >/dev/null || { echo "jq not found (brew install jq)" >&2; exit 1; }
# A failed listing used to end the script silently (set -e + pipefail): say why instead.
list_err="$(mktemp)"
if ! listing="$(infisical secrets --projectId="$INFISICAL_PROJECT_ID" --env="$infisical_env" --path="$vault_path" \
  --silent -o json 2>"$list_err")"; then
  # The CLI's error text (not found, no access, not signed in) never holds a value.
  echo "Infisical $infisical_env:$vault_path: $(tr '\n' ' ' <"$list_err" | sed -E 's/\x1b\[[0-9;]*m//g' | cut -c1-200)" >&2
  echo "Run 'infisical login' (EU: https://eu.infisical.com) or set INFISICAL_TOKEN, then run this again." >&2
  rm -f "$list_err"
  exit 1
fi
rm -f "$list_err"
present=" $(printf '%s' "$listing" | jq -r '.[].secretKey' | tr '\n' ' ')"
unset listing

# The selector a conflict is looked up for: the first type asked for (prod -> type:production) or
# the environment (env=staging -> env:staging), as `encore secret list` prints them.
if [[ "$encore_types" == env=* ]]; then
  selector="env:${encore_types#env=}"
else
  case "${encore_types%%,*}" in
    prod) selector="type:production" ;;
    dev) selector="type:development" ;;
    pr) selector="type:preview" ;;
    *) selector="type:${encore_types%%,*}" ;;
  esac
fi
# A value group's id from `encore secret list <name>` (a header, then `<id> <name> <selectors>`
# per group; ids and selectors only, never a value): the first id on the row holding $selector.
group_id() {
  encore secret list "$1" 2>/dev/null |
    awk -v sel="$selector" 'NR > 1 { for (i = 3; i <= NF; i++) { f = $i; sub(/,$/, "", f); if (f == sel) { print $1; exit } } }'
}

set_count=0
empty_count=0
missing=()
conflicts=()
failed=()
for name in $names; do
  [[ "$only" != "  " && "$only" != *" $name "* ]] && continue
  if [[ "$present" != *" $name "* ]]; then
    missing+=("$name")
    continue
  fi
  if ! infisical_read value "$name" "$infisical_env" "$vault_path"; then
    echo "error $name  (Infisical $infisical_env:$vault_path: $infisical_error)"
    failed+=("$name")
    continue
  fi
  # A secret named on the command line is meant to carry a value: never blank it in Encore.
  if [[ -z "$value" && "$only" != "  " ]]; then
    echo "skip $name  (empty in Infisical $infisical_env:$vault_path; Encore left unchanged)"
    continue
  fi
  # One refused name must not stop the rest. Only the error's kind is used; nothing it says is
  # printed.
  if ! err="$(printf '%s' "$value" | encore secret set "${target[@]}" "$name" 2>&1 >/dev/null)"; then
    unset value
    if [[ "$err" == *"conflicts with other secret values"* ]]; then
      gid="$(group_id "$name")"
      echo "conflict $name  (shared value group ${gid:-unknown}: split it first, see encore secret list $name)"
      conflicts+=("$name")
    else
      echo "fail $name  (encore secret set refused it; nothing changed for this name)"
      failed+=("$name")
    fi
    unset err
    continue
  fi
  unset err
  if [[ -z "$value" ]]; then
    echo "set  $name  ->  encore [$encore_types]  (empty: provider off)"
    empty_count=$((empty_count + 1))
  else
    echo "set  $name  ->  encore [$encore_types]"
  fi
  unset value
  set_count=$((set_count + 1))
done

echo "done: $set_count set ($empty_count empty), ${#conflicts[@]} conflicts, ${#failed[@]} failed," \
  "${#missing[@]} missing in Infisical $infisical_env:$vault_path"
for name in ${conflicts[@]+"${conflicts[@]}"}; do echo "  conflict $name"; done
for name in ${failed[@]+"${failed[@]}"}; do echo "  failed   $name"; done
for name in ${missing[@]+"${missing[@]}"}; do echo "  missing  $name"; done
# Non-zero when any name was refused, so a refused secret is never mistaken for a clean sync.
(( ${#conflicts[@]} + ${#failed[@]} == 0 ))
