#!/usr/bin/env bash
# Give the Shopify embedded app's Worker its two secrets: SHOPIFY_API_KEY (the app's client id) and
# SHOPIFY_API_SECRET (its client secret), from Infisical /packages/integrations/shopify to the Worker's own secrets.
# Code: packages/integrations/shopify/academorix-app (wrangler.jsonc, README.md).
#
# A HUMAN runs this. The values flow Infisical -> stdin of `wrangler secret put`; they are never
# printed, written to a file or put on a command line.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-shopify-app prod       # the production app Worker
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-shopify-app staging    # the UAE staging app Worker (staging-aws)
#
# Set both names in Infisical first (owner steps: apps/academorix/docs/src/internal/runbooks/OWNER-STEPS-PLUGINS.md, Shopify one-click app).
# The Worker must exist before a secret can be put: deploy it once (`pnpm run owner:deploy-worker`
# in the app folder, the owner's or CI's step), then run this.
set -euo pipefail

infisical_env="${1:?infisical env (staging|prod)}"
case "$infisical_env" in
  staging) wrangler_env="staging-aws" ;;
  prod) wrangler_env="" ;; # "" = the top-level (production) Worker
  *) echo "unknown env: $infisical_env (staging|prod)" >&2; exit 1 ;;
esac
vault_path="/packages/integrations/shopify"
names=(SHOPIFY_API_KEY SHOPIFY_API_SECRET)

root="$(git rev-parse --show-toplevel)"
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
cd "$root/packages/integrations/shopify/academorix-app"

env_args=(--env "") # "" = the top-level (production) Worker, named so wrangler does not warn
[[ -n "$wrangler_env" ]] && env_args=(--env "$wrangler_env")

for name in "${names[@]}"; do
  if ! value="$(infisical secrets get "$name" --env="$infisical_env" --path="$vault_path" --plain --silent 2>/dev/null)" \
    || [[ -z "$value" ]]; then
    echo "  missing  $name  (Infisical $vault_path, $infisical_env)" >&2
    exit 1
  fi
  # Shape only, never the value: one token, no quotes, not tiny (copy it from the Partner dashboard).
  if [[ "$value" =~ [[:space:]] || "$value" == *[\"\']* || ${#value} -lt 20 ]]; then
    unset value
    echo "  wrong    $name  (one token with no spaces or quotes, at least 20 characters)" >&2
    exit 1
  fi
  printf '%s' "$value" | npx --yes wrangler@4.151.0 secret put "$name" ${env_args[@]+"${env_args[@]}"} >/dev/null
  unset value
  echo "set  $name  ->  worker academorix-shopify-app ${wrangler_env:-(production)}"
done
