#!/usr/bin/env bash
# Give our three Workers (landing, academy sites, console) the proof the API checks before it
# trusts a visitor IP they forward: Worker secret EDGE_WORKER_SHARED_SECRET = the API's secret
# EdgeWorkerSharedSecret (Infisical /services/backend). See services/platform/service-kit/rate-limit.ts.
#
# A HUMAN runs this. The value flows Infisical -> stdin of the Worker secret command; it is never
# printed, written to a file, or put on a command line.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-edge-secret staging   # staging Workers
#   node packages/academorix/cli/bin/academorix.mjs secrets sync-edge-secret prod      # production Workers
#
# The value must be EMPTY (proof off) or 32+ random characters. Never a placeholder: the API
# reads anything shorter than 32 characters as unset.
#
# Set EdgeWorkerSharedSecret in Infisical first, run sync-to-encore.sh for the same environment
# (so the API holds the same value), then run this.
set -euo pipefail

infisical_env="${1:?infisical env (staging|prod)}"
case "$infisical_env" in
  staging) wrangler_env="staging" ;;
  prod) wrangler_env="" ;; # "" = the top-level (production) Worker
  *) echo "unknown env: $infisical_env (staging|prod)" >&2; exit 1 ;;
esac

root="$(git rev-parse --show-toplevel)"
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$root/packages/academorix/cli/src/core/scripts/secrets/lib.sh"
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
infisical_project_id

if ! infisical_read value EdgeWorkerSharedSecret "$infisical_env" /services/backend; then
  echo "EdgeWorkerSharedSecret: Infisical /services/backend ($infisical_env): $infisical_error" >&2
  exit 1
fi
if [[ -z "$value" ]]; then
  echo "EdgeWorkerSharedSecret is not set in Infisical /services/backend ($infisical_env)" >&2
  exit 1
fi

# The API reads anything shorter than 32 characters as unset, so such a value would only look
# configured. Refuse it here (never print it).
if [[ ${#value} -lt 32 ]]; then
  unset value
  echo "EdgeWorkerSharedSecret in Infisical ($infisical_env) is shorter than 32 characters: use 32+ random characters" >&2
  exit 1
fi

for app in apps/academorix/landing apps/sites/renderer apps/academorix/console; do
  (
    cd "$root/$app"
    # The top-level Worker takes no --env at all (never an empty one).
    env_args=()
    [[ -n "$wrangler_env" ]] && env_args=(--env "$wrangler_env")
    printf '%s' "$value" | pnpm exec wrangler secret put EDGE_WORKER_SHARED_SECRET ${env_args[@]+"${env_args[@]}"} >/dev/null
  )
  echo "set  EDGE_WORKER_SHARED_SECRET  ->  $app ${wrangler_env:-(production)}"
done
unset value
