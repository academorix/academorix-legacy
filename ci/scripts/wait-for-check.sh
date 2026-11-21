#!/usr/bin/env bash
# Wait for a check run on a commit and stop unless it passed (ACA-1990). Needs only bash, curl and
# jq, which both self-hosted runner hosts have; never the GitHub CLI (the runner box has none, so the
# staging deploy stopped there with "gh: command not found").
#   wait-for-check.sh <40-character sha> [check name, default verify]
#   env: GITHUB_TOKEN (or GH_TOKEN), GITHUB_REPOSITORY, GITHUB_API_URL (default api.github.com),
#        WAIT_TRIES (default 240) x WAIT_SECONDS (default 10) = 40 minutes
# Exit 0 passed, 1 finished without success, 2 did not finish in time, 3 bad usage.
set -uo pipefail
sha=${1:-}; name=${2:-verify}
token=${GITHUB_TOKEN:-${GH_TOKEN:-}}
api=${GITHUB_API_URL:-https://api.github.com}
tries=${WAIT_TRIES:-240}; pause=${WAIT_SECONDS:-10}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "::error::wait-for-check: a full 40-character sha is required"; exit 3; }
[[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "::error::wait-for-check: unexpected check name"; exit 3; }
[[ "$tries" =~ ^[1-9][0-9]*$ && "$pause" =~ ^[0-9]+$ ]] || { echo "::error::wait-for-check: bad WAIT_TRIES or WAIT_SECONDS"; exit 3; }
[ -n "${GITHUB_REPOSITORY:-}" ] && [ -n "$token" ] || { echo "::error::wait-for-check: GITHUB_REPOSITORY and GITHUB_TOKEN are required"; exit 3; }
last=""
for ((i = 1; i <= tries; i++)); do
  if body=$(curl -fsS --retry 2 --max-time 30 \
      -H "Authorization: Bearer $token" -H "Accept: application/vnd.github+json" \
      -H "X-GitHub-Api-Version: 2022-11-28" \
      "$api/repos/$GITHUB_REPOSITORY/commits/$sha/check-runs?check_name=$name&per_page=100") \
    && r=$(jq -c '[.check_runs[] | {status, conclusion}] | sort_by(.status) | last // {}' <<<"$body"); then
    status=$(jq -r '.status // "missing"' <<<"$r"); conclusion=$(jq -r '.conclusion // ""' <<<"$r")
    line="check $name on $sha: status=$status conclusion=${conclusion:-none}"
    [ "$line" = "$last" ] || echo "$line (try $i of $tries)"; last=$line
    if [ "$status" = completed ]; then
      [ "$conclusion" = success ] && { echo "$name passed"; exit 0; }
      echo "::error::ci.yml $name on $sha: $conclusion"; exit 1
    fi
  else
    echo "::warning::wait-for-check: no readable answer from the GitHub API (try $i of $tries)"
  fi
  [ "$i" -lt "$tries" ] && sleep "$pause"
done
echo "::error::ci.yml $name did not finish on $sha within $((tries * pause / 60)) minutes"; exit 2
