#!/usr/bin/env bash
# Roll the Encore backend back to an earlier commit on main. A HUMAN runs this
# (apps/academorix/docs/src/internal/runbooks/incident.md §3). It starts the `backend` workflow with `sha`, which skips the
# suite (the commit already passed it on main) and rolls that SHA out; prod waits for the
# production environment's approval. Needs `gh` logged in with workflow scope.
#
#   node packages/academorix/cli/bin/academorix.mjs deploy rollback-backend staging <full-sha>
#   node packages/academorix/cli/bin/academorix.mjs deploy rollback-backend prod <full-sha>      # asks you to type "prod"
#
# Find the previous good SHA with the Encore MCP `rollout_list`, or the release notes.
set -euo pipefail

env_name="${1:?usage: rollback-backend.sh <staging|prod> <full-sha>}"
sha="${2:?usage: rollback-backend.sh <staging|prod> <full-sha>}"

[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "sha must be a full 40-character commit SHA" >&2; exit 1; }
git fetch -q origin main
git merge-base --is-ancestor "$sha" origin/main || { echo "$sha is not on origin/main" >&2; exit 1; }

case "$env_name" in
  staging) ;;
  prod)
    read -r -p "Rolling PRODUCTION back to ${sha:0:7}. Type \"prod\" to continue: " answer
    [[ "$answer" == prod ]] || { echo "aborted" >&2; exit 1; } ;;
  *) echo "environment must be staging or prod" >&2; exit 1 ;;
esac

gh workflow run backend.yml --ref main -f env="$env_name" -f sha="$sha" -f skip-tests=true
echo "Started. Follow it with: gh run watch \$(gh run list --workflow backend.yml --limit 1 --json databaseId -q '.[0].databaseId')"
