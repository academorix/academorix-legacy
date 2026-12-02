#!/usr/bin/env bash
# Copy Worker secrets from Infisical into a Cloudflare Worker.
#
# A HUMAN runs this (or sync.sh --apply for them). Values flow Infisical -> stdin of
# `wrangler secret put`; never printed, written to a file or put on a command line.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-worker <infisical-env> [wrangler-env]
#     the landing's three runtime secrets from /apps/web into apps/academorix/landing's Worker (as before)
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-worker prod
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-worker <infisical-env> [wrangler-env] operator
#     the Ops console's four from /apps/operator into apps/academorix/ops's Worker (ACA-2141): the Cloudflare
#     Access AUD tag and team domain (not passwords, kept out of the repo), CF_ACCESS_AUD_OPS_ONLINE
#     (optional: only when academorix.online is in another Cloudflare account) and OPS_CLAIM_SECRET (a
#     secret: the key the Worker signs the Ops claim with; the API holds the same value as OpsClaimSecret)
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-worker prod "" operator
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-worker staging staging-aws operator
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-worker <infisical-env> --worker <worker-name> --path <vault-path> NAME[:WORKER_NAME]…
#     any Worker by its deployed name; NAME is the Infisical key, WORKER_NAME the binding (default NAME)
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-to-worker staging --worker academorix-sites-staging \
#     --path /services/backend SitesRevalidateToken:SITES_REVALIDATE_TOKEN
#
# OPTIONAL_NAMES="NAME …" (sync.sh sets it from the manifest): an empty value for one of these is left as it is;
# any other empty value fails the run.
# MIN_LENGTH=<n> refuses a value shorter than n characters (never printed): the API reads a shorter
# EdgeWorkerSharedSecret as unset, so such a value would only look configured.
set -euo pipefail

infisical_env="${1:?infisical env (dev|staging|prod)}"
shift
wrangler_env=""
worker=""
vault_path=""
names=()
app="web"
if [[ $# -gt 0 && "$1" != --* ]]; then wrangler_env="$1"; shift; fi
if [[ $# -gt 0 && ( "$1" == web || "$1" == operator ) ]]; then app="$1"; shift; fi
while [[ $# -gt 0 ]]; do
  case "$1" in
    --worker) worker="${2:?--worker needs a Worker name}"; shift 2 ;;
    --path) vault_path="${2:?--path needs a vault path}"; shift 2 ;;
    --*) echo "unknown option: $1" >&2; exit 2 ;;
    *) names+=("$1"); shift ;;
  esac
done
case "$app" in
  web)
    [[ -n "$vault_path" ]] || vault_path="/apps/web"
    [[ ${#names[@]} -eq 0 ]] && names=(SANITY_API_READ_TOKEN SANITY_REVALIDATE_SECRET ResendApiKey)
    ;;
  operator)
    [[ -n "$vault_path" ]] || vault_path="/apps/operator"
    [[ ${#names[@]} -eq 0 ]] && names=(CF_ACCESS_AUD_OPS CF_ACCESS_TEAM_DOMAIN CF_ACCESS_AUD_OPS_ONLINE OPS_CLAIM_SECRET)
    OPTIONAL_NAMES="${OPTIONAL_NAMES:-} CF_ACCESS_AUD_OPS_ONLINE"
    ;;
esac
min_length="${MIN_LENGTH:-0}"
# A whole number only: it goes into bash arithmetic, which would run anything else.
# No leading zero: bash would read 08 as octal.
[[ "$min_length" =~ ^(0|[1-9][0-9]*)$ ]] || { echo "MIN_LENGTH must be a whole number" >&2; exit 2; }

root="$(git rev-parse --show-toplevel)"
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$root/packages/academorix/cli/src/core/scripts/secrets/lib.sh"
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
infisical_project_id
# The app's wrangler.jsonc gives the account id (every Worker is in the one account) and its envs;
# --name picks the Worker when one is named.
case "$app" in
  web) app_dir=apps/academorix/landing ;;
  operator) app_dir=apps/academorix/ops ;;
esac
cd "$root/$app_dir"

target=(--env "")  # "" = the top-level (production) Worker; silences wrangler's multi-env warning
[[ -n "$wrangler_env" ]] && target=(--env "$wrangler_env")
[[ -n "$worker" ]] && target=(--env "" --name "$worker")
label="${worker:-academorix-$app ${wrangler_env:-(default)}}"

failed=0
for pair in "${names[@]}"; do
  name="${pair%%:*}"
  binding="${pair#*:}"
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
  if (( ${#value} < min_length )); then
    unset value
    echo "  refused  $name  (shorter than $min_length characters in Infisical $infisical_env; use 32+ random characters)"
    failed=1
    continue
  fi
  # wrangler gets the value on stdin, so its error text cannot hold it.
  if ! write_stdin value pnpm exec wrangler secret put "$binding" "${target[@]}"; then
    unset value
    echo "  fail     $binding  (worker $label: $run_error)"
    failed=1
    continue
  fi
  unset value
  echo "set  $binding  ->  worker $label  (from Infisical $infisical_env:$vault_path $name)"
done
# Non-zero when any name could not be read or written, so sync.sh --apply never ends green on a skipped secret.
exit "$failed"
