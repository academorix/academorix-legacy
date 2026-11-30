#!/usr/bin/env bash
# Roll the console and/or landing Worker back to its previous version. A HUMAN runs this
# (apps/academorix/docs/src/internal/runbooks/incident.md). The Encore backend: packages/academorix/cli/src/core/scripts/deploy/rollback-backend.sh.
#
#   node packages/academorix/cli/bin/academorix.mjs deploy rollback-frontends staging [console|web|all]
#   node packages/academorix/cli/bin/academorix.mjs deploy rollback-frontends prod all     # asks you to type "prod"
set -euo pipefail

env_name="${1:?usage: rollback-frontends.sh <staging|prod> [console|web|all]}"
target="${2:-all}"
root="$(git rev-parse --show-toplevel)"

case "$env_name" in
  staging) wrangler_env=(--env staging) ;;
  prod)
    wrangler_env=()
    read -r -p 'Rolling back PRODUCTION. Type "prod" to continue: ' answer
    [[ "$answer" == prod ]] || { echo "aborted" >&2; exit 1; } ;;
  *) echo "environment must be staging or prod" >&2; exit 1 ;;
esac

case "$target" in
  console) apps=(console) ;;
  web) apps=(landing) ;;
  all) apps=(console landing) ;;
  *) echo "target must be console, web or all" >&2; exit 1 ;;
esac

for app in "${apps[@]}"; do
  echo "== $app: rolling back to the previous version"
  (cd "$root/apps/$app" && pnpm exec wrangler rollback ${wrangler_env[@]+"${wrangler_env[@]}"} --message "rollback via rollback-frontends.sh")
done
