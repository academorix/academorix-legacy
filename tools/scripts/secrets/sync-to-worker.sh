#!/usr/bin/env bash
# Copy the landing's runtime secrets from Infisical (/apps/web) into its Cloudflare Worker.
#
# A HUMAN runs this. Values flow Infisical -> stdin of `wrangler secret put`; never printed.
#
#   bash tools/scripts/secrets/sync-to-worker.sh <infisical-env> [wrangler-env]
#   bash tools/scripts/secrets/sync-to-worker.sh prod
set -euo pipefail

infisical_env="${1:?infisical env (staging|prod)}"
wrangler_env="${2:-}"
vault_path="/apps/web"
names=(SANITY_API_READ_TOKEN SANITY_REVALIDATE_SECRET ResendApiKey)

root="$(git rev-parse --show-toplevel)"
cd "$root/apps/web"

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
  echo "set  $name  ->  worker academorix-web ${wrangler_env:-(default)}"
done
