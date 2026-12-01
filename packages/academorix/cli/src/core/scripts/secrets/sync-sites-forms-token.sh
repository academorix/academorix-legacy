#!/usr/bin/env bash
# Give the academy sites Worker the token it sends with every form request: Worker secret
# SITES_FORMS_TOKEN = the API's secret SitesFormsToken (Infisical /services/backend). See
# services/academorix/comms/marketing/src/modules/site/actions/site-forms.action.ts and apps/sites/renderer/src/components/site/booking-forms/api.ts.
#
# A HUMAN runs this. The value flows Infisical -> stdin of the Worker secret command; it is never
# printed, written to a file, or put on a command line.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-sites-forms-token staging   # staging sites Worker
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-sites-forms-token prod      # production sites Worker
#
# Set SitesFormsToken in Infisical first, run sync-to-encore.sh for the same environment (so the
# API holds the same value), then run this.
set -euo pipefail

infisical_env="${1:?infisical env (staging|prod)}"
case "$infisical_env" in
  staging) wrangler_env="staging" ;;
  prod) wrangler_env="" ;; # "" = the top-level (production) Worker
  *) echo "unknown env: $infisical_env (staging|prod)" >&2; exit 1 ;;
esac

root="$(git rev-parse --show-toplevel)"
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }

if ! value="$(infisical secrets get SitesFormsToken --env="$infisical_env" --path=/services/backend --plain --silent 2>/dev/null)" \
  || [[ -z "$value" ]]; then
  echo "SitesFormsToken is not set in Infisical /services/backend ($infisical_env)" >&2
  exit 1
fi
if [[ ${#value} -lt 32 ]]; then
  unset value
  echo "SitesFormsToken in Infisical ($infisical_env) is shorter than 32 characters: use 32+ random characters" >&2
  exit 1
fi

cd "$root/apps/sites/sites"
env_args=(--env "") # "" = the top-level (production) Worker, named so wrangler does not warn
[[ -n "$wrangler_env" ]] && env_args=(--env "$wrangler_env")
printf '%s' "$value" | pnpm exec wrangler secret put SITES_FORMS_TOKEN ${env_args[@]+"${env_args[@]}"} >/dev/null
unset value
echo "set  SITES_FORMS_TOKEN  ->  apps/sites/renderer ${wrangler_env:-(production)}"
