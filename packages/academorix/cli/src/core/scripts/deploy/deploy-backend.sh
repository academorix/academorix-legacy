#!/usr/bin/env bash
# Roll out one commit of the backend to Encore Cloud — the same API call as .github/workflows/backend.yml,
# for when GitHub Actions can't run. Encore's own deploy-on-push stays off; this is the only other path.
#
#   node packages/academorix/cli/bin/academorix.mjs deploy backend staging [sha]   # default sha: origin/main
#   node packages/academorix/cli/bin/academorix.mjs deploy backend prod <sha>      # production: a HUMAN runs it and types the commit
#
# The Encore OAuth client (ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET, app-wide) comes from Infisical
# staging:/ci and lives only inside the `infisical run` child — never printed or written to a file.
# Deploy only a commit whose CI is green; Encore's own tests are skipped (skip_tests), like the workflow.
# The migration-order guard (ACA-2851) runs first, as in the workflow: in blocking mode a refusal deploys nothing.
# After a successful rollout the roll ledger writer records it (ACA-2851 r3), as in the workflow.
set -euo pipefail

env_name="${1:?usage: deploy-backend.sh <staging|prod> [sha]}"
case "$env_name" in staging | prod) ;; *) echo "environment must be staging or prod" >&2; exit 1 ;; esac
git fetch -q origin main
sha="$(git rev-parse "${2:-origin/main}^{commit}")"
git merge-base --is-ancestor "$sha" origin/main || { echo "$sha is not on origin/main" >&2; exit 1; }

if [ "$env_name" = prod ]; then
  [ -t 0 ] || { echo "prod needs a human at the terminal" >&2; exit 1; }
  read -r -p "Type the first 8 characters of the commit to deploy it to $env_name: " typed
  [ "$typed" = "${sha:0:8}" ] || { echo "does not match ${sha:0:8}; nothing deployed" >&2; exit 1; }
fi

# Migration-order guard (ACA-2851), read-only, no database credential: asks the environment's
# GET /internal/deploy/migrations with DEPLOY_GUARD_TOKEN from Infisical <env>:/ci (that environment's own token,
# inside the `infisical run` child only). The release's packages/academorix/cli/src/config/ci/migration-guard.json decides: advisory warns and the roll goes
# on; blocking refuses the roll and nothing is deployed.
guard_inf_env=$([ "$env_name" = prod ] && echo prod || echo staging)
echo "migration-order guard for $sha -> $env_name (read-only)"
infisical run --silent --env="$guard_inf_env" --path=/ci -- \
  node packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs --env "$env_name" --release "$sha" --app academorix-xt52 \
  || { echo "migration-order guard refused $sha for $env_name; nothing deployed" >&2; exit 1; }

echo "rolling out $sha to Encore $env_name"
SHA="$sha" ENCORE_ENV="$env_name" infisical run --silent --env=staging --path=/ci -- bash -c '
  set -euo pipefail
  [ -n "${ENCORE_CLIENT_ID:-}" ] && [ -n "${ENCORE_CLIENT_SECRET:-}" ] || { echo "ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET missing in Infisical staging:/ci" >&2; exit 1; }
  api=https://api.encore.dev app=academorix-xt52
  token=$(curl -fsS -X POST "$api/api/oauth/token" --data-urlencode "grant_type=client_credentials" \
    --data-urlencode "client_id=$ENCORE_CLIENT_ID" \
    --data-urlencode "client_secret=$ENCORE_CLIENT_SECRET" | jq -r .access_token)
  [ -n "$token" ] && [ "$token" != null ] || { echo "Encore OAuth token request failed" >&2; exit 1; }
  rollout=$(curl -fsS -X POST "$api/api/apps/$app/envs/$ENCORE_ENV/rollouts" -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" -d "{\"sha\":\"$SHA\",\"skip_tests\":true}" | jq -r ".data.id // .id")
  [ -n "$rollout" ] && [ "$rollout" != null ] || { echo "Encore did not create a rollout" >&2; exit 1; }
  echo "rollout $rollout → https://app.encore.dev/$app/envs/$ENCORE_ENV/deploys/${rollout#roll_}"
  for _ in $(seq 1 240); do # tokens last 1h; cap 40 min
    r=$(curl -fsS "$api/api/apps/$app/rollouts/$rollout" -H "Authorization: Bearer $token" | jq ".data // .")
    status=$(jq -r .status <<<"$r") conclusion=$(jq -r .conclusion <<<"$r")
    echo "$(date -u +%H:%M:%S) $status / $conclusion (build $(jq -r .build.status <<<"$r"), infra $(jq -r .infra.status <<<"$r"), deploy $(jq -r .deploy.status <<<"$r"))"
    if [ "$status" = completed ]; then [ "$conclusion" = success ] && exit 0; echo "rollout ended: $conclusion" >&2; exit 1; fi
    sleep 10
  done
  echo "rollout $rollout still running after 40 minutes" >&2; exit 1'

# Roll ledger (ACA-2851 r3): reached only when the rollout above succeeded (set -e). One record in the environment's
# ledger with that environment's DEPLOY_GUARD_TOKEN from Infisical <env>:/ci; a failure is a warning, the roll stands.
echo "recording the roll in the migration ledger"
infisical run --silent --env="$guard_inf_env" --path=/ci -- \
  node packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs --env "$env_name" --release "$sha" --app academorix-xt52 --writer hand \
  || echo "WARNING: the roll of $sha to $env_name is not in the migration ledger (reasons above); the roll stands" >&2
