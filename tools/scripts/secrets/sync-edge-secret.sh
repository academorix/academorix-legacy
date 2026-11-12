#!/usr/bin/env bash
# Give our three Workers (landing, academy sites, console) the proof the API checks before it
# trusts a visitor IP they forward: Worker secret EDGE_WORKER_SHARED_SECRET = the API's secret
# EdgeWorkerSharedSecret (Infisical /services/backend). See services/lib/rate-limit.ts.
#
# A HUMAN runs this. The value flows Infisical -> stdin of the Worker secret command; it is never
# printed, written to a file, or put on a command line.
#
#   bash tools/scripts/secrets/sync-edge-secret.sh staging   # staging Workers
#   bash tools/scripts/secrets/sync-edge-secret.sh prod      # production Workers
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
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }

if ! value="$(infisical secrets get EdgeWorkerSharedSecret --env="$infisical_env" --path=/services/backend --plain --silent 2>/dev/null)" \
  || [[ -z "$value" ]]; then
  echo "EdgeWorkerSharedSecret is not set in Infisical /services/backend ($infisical_env)" >&2
  exit 1
fi

for app in web sites console; do
  (
    cd "$root/apps/$app"
    printf '%s' "$value" | pnpm exec wrangler secret put EDGE_WORKER_SHARED_SECRET --env "$wrangler_env" >/dev/null
  )
  echo "set  EDGE_WORKER_SHARED_SECRET  ->  apps/$app ${wrangler_env:-(production)}"
done
unset value
