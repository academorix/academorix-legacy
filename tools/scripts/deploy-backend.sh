#!/usr/bin/env bash
# Roll out one commit of the backend to Encore Cloud — the same API call as .github/workflows/backend.yml,
# for when GitHub Actions can't run. Encore's own deploy-on-push stays off; this is the only other path.
#
#   bash tools/scripts/deploy-backend.sh staging [sha]   # default sha: origin/main
#   bash tools/scripts/deploy-backend.sh prod <sha>      # production: a HUMAN runs it and types the commit
#   staging-aws / prod-aws: the AWS environments (docs/runbooks/aws-migration.md); prod-aws like prod
#
# The Encore OAuth client (ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET, app-wide) comes from Infisical
# staging:/ci and lives only inside the `infisical run` child — never printed or written to a file.
# Run the commit's checks on ci-box first; Encore's own tests are skipped (skip_tests), like the workflow.
set -euo pipefail

env_name="${1:?usage: deploy-backend.sh <staging|prod|staging-aws|prod-aws> [sha]}"
case "$env_name" in staging | prod | staging-aws | prod-aws) ;; *) echo "environment must be staging, prod, staging-aws or prod-aws" >&2; exit 1 ;; esac
git fetch -q origin main
sha="$(git rev-parse "${2:-origin/main}^{commit}")"
git merge-base --is-ancestor "$sha" origin/main || { echo "$sha is not on origin/main" >&2; exit 1; }

if [ "$env_name" = prod ] || [ "$env_name" = prod-aws ]; then
  [ -t 0 ] || { echo "prod needs a human at the terminal" >&2; exit 1; }
  read -r -p "Type the first 8 characters of the commit to deploy it to $env_name: " typed
  [ "$typed" = "${sha:0:8}" ] || { echo "does not match ${sha:0:8}; nothing deployed" >&2; exit 1; }
fi

echo "rolling out $sha to Encore $env_name"
SHA="$sha" ENCORE_ENV="$env_name" infisical run --silent --env=staging --path=/ci -- bash -c '
  set -euo pipefail
  [ -n "${ENCORE_CLIENT_ID:-}" ] && [ -n "${ENCORE_CLIENT_SECRET:-}" ] || { echo "ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET missing in Infisical staging:/ci" >&2; exit 1; }
  api=https://api.encore.dev app=academorix-xt52
  token=$(curl -fsS -X POST "$api/api/oauth/token" --data-urlencode "client_id=$ENCORE_CLIENT_ID" \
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
