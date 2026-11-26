#!/usr/bin/env bash
# Copy a Worker's runtime secrets from Infisical into its Cloudflare Worker: the landing (default) or the Ops console.
#
# A HUMAN runs this. Values flow Infisical -> stdin of `wrangler secret put`; never printed.
#
#   bash tools/scripts/secrets/sync-to-worker.sh <infisical-env> [wrangler-env]            # the landing (/apps/web)
#   bash tools/scripts/secrets/sync-to-worker.sh prod
#   bash tools/scripts/secrets/sync-to-worker.sh <infisical-env> [wrangler-env] operator   # Ops (/apps/operator), ACA-2141
#   bash tools/scripts/secrets/sync-to-worker.sh prod "" operator
#   bash tools/scripts/secrets/sync-to-worker.sh staging staging operator
#   bash tools/scripts/secrets/sync-to-worker.sh staging staging-aws operator
set -euo pipefail

infisical_env="${1:?infisical env (staging|prod)}"
wrangler_env="${2:-}"
app="${3:-web}"
case "$app" in
  web)
    vault_path="/apps/web"
    names=(SANITY_API_READ_TOKEN SANITY_REVALIDATE_SECRET ResendApiKey)
    worker="academorix-web"
    ;;
  operator)
    # The Cloudflare Access application's AUD tag and team domain (docs/runbooks/ops-access.md, step 4). Not
    # passwords, but kept as Worker secrets so no value is in the repository. CF_ACCESS_AUD_OPS_ONLINE exists
    # only when academorix.online is in another Cloudflare account (skipped with "missing" when not set).
    # OPS_CLAIM_SECRET (ACA-2141) IS a secret: the key the Worker signs the Ops claim with; the API holds the same value
    # as the Encore secret OpsClaimSecret. A human generates it (openssl rand -base64 32) and puts it in Infisical.
    vault_path="/apps/operator"
    names=(CF_ACCESS_AUD_OPS CF_ACCESS_TEAM_DOMAIN CF_ACCESS_AUD_OPS_ONLINE OPS_CLAIM_SECRET)
    worker="academorix-operator"
    ;;
  *)
    echo "unknown app '$app' (web|operator)" >&2
    exit 2
    ;;
esac

root="$(git rev-parse --show-toplevel)"
cd "$root/apps/$app"

env_flag=(--env "")  # "" = the top-level (production) Worker; silences wrangler's multi-env warning
[[ -n "$wrangler_env" ]] && env_flag=(--env "$wrangler_env")

for name in "${names[@]}"; do
  if ! value="$(infisical secrets get "$name" --env="$infisical_env" --path="$vault_path" --plain --silent 2>/dev/null)" \
    || [[ -z "$value" ]]; then
    echo "  missing  $name"
    continue
  fi
  printf '%s' "$value" | pnpm exec wrangler secret put "$name" ${env_flag[@]+"${env_flag[@]}"} >/dev/null
  unset value
  echo "set  $name  ->  worker $worker ${wrangler_env:-(default)}"
done
