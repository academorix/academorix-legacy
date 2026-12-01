#!/usr/bin/env bash
# Relaxes the durability of THIS JOB'S OWN test Postgres cluster `encore test` starts, in the background, on a GitHub-hosted
# runner only (item 40: the dev-seed test took 312 s on the hosted 4-core runner against 66 s on a pinned box). The Encore test
# cluster already starts with `-c fsync=off`; what this changes is synchronous_commit = off (ALTER SYSTEM + pg_reload_conf()),
# the same relaxation apps/academorix/journeys/scripts/ci/backend.sh makes for the e2e backend's own container.
#
#   relax-test-pg.sh [app dir]      (default: the current directory, the services folder)
#
# WHICH CONTAINER, on purpose narrow (the lead's ruling): only a container whose name starts with
# sqldb-<this app's local id>-test-, the way remove-own-created-container.sh finds this job's own. The local id is the app's
# own, written by Encore to <app dir>/.encore/manifest.json ("local_id"); another job or another lane has another id, so its
# containers can never match. No pattern like `-test-` alone, no name from anywhere else. Not active unless the runner is
# GitHub-hosted (RUNNER_ENVIRONMENT, set by the runner itself) and ENCORE_TEST_PG_RELAX=1 (the repository variable
# CI_TEST_PG_RELAX, not created). Never an Encore environment, never the app's own settings or code. It must never be run by
# hand on a shared machine such as box 1.
#
# Prints "proof:" lines: when each cluster was seen, its settings after the change. Runs until the job ends (or 55 minutes).
set -uo pipefail
dir="${1:-.}"
manifest="$dir/.encore/manifest.json"

if [ "${RUNNER_ENVIRONMENT:-}" != github-hosted ] || [ "${ENCORE_TEST_PG_RELAX:-0}" != 1 ]; then
  echo "relax-test-pg: not active (runner environment '${RUNNER_ENVIRONMENT:-?}', ENCORE_TEST_PG_RELAX='${ENCORE_TEST_PG_RELAX:-0}')"
  exit 0
fi

t0=$SECONDS
declare -A done_names=()
id=""
echo "proof: relax-test-pg: watching for this job's own test clusters (app dir $dir)"
while [ $((SECONDS - t0)) -lt 3300 ]; do
  # The local id appears once Encore has registered the app (the first encore command); until then there is nothing of ours.
  if [ -z "$id" ] && [ -f "$manifest" ]; then
    id="$(sed -n 's/.*"local_id"[[:space:]]*:[[:space:]]*"\([a-z0-9]*\)".*/\1/p' "$manifest" | head -n 1)"
    [ -z "$id" ] || echo "proof: relax-test-pg: this app's local id is $id: only sqldb-$id-test-* is touched"
  fi
  if [ -n "$id" ]; then
    while read -r name; do
      [ -n "$name" ] || continue
      case "$name" in "sqldb-$id-test-"*) ;; *) continue ;; esac
      [ -z "${done_names[$name]:-}" ] || continue
      seen=$((SECONDS - t0))
      # Wait for it to accept connections (up to 60 s), then change it.
      for _ in $(seq 1 60); do docker exec "$name" pg_isready -U postgres -q 2> /dev/null && break; sleep 1; done
      if docker exec "$name" psql -U postgres -qAt -v ON_ERROR_STOP=1 \
          -c "ALTER SYSTEM SET fsync = off" -c "ALTER SYSTEM SET synchronous_commit = off" -c "SELECT pg_reload_conf()" > /dev/null; then
        sleep 1
        now="$(docker exec "$name" psql -U postgres -qAt -c "SHOW fsync" -c "SHOW synchronous_commit" 2>&1 | tr '\n' ' ')"
        echo "proof: relax-test-pg: $name seen after ${seen} s, relaxed after $((SECONDS - t0)) s; now fsync / synchronous_commit = ${now}"
      else
        echo "::warning::relax-test-pg: could not relax $name (the tests run with the default durability)"
      fi
      done_names[$name]=1
    done < <(docker ps --format '{{.Names}}' 2> /dev/null | grep "^sqldb-$id-test-" || true)
  fi
  sleep 1
done
echo "relax-test-pg: stopped after 55 minutes"
