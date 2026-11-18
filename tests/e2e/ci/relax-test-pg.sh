#!/usr/bin/env bash
# Relaxes the durability of the TEST Postgres cluster `encore test` starts, in the background, on a GitHub-hosted runner only
# (item 40: the dev-seed test took 312 s on the hosted 4-core runner against 66 s on a pinned box, a serial chain of ~1,500
# small transactions each waiting for an fsync on the runner's disk). Same relaxation tests/e2e/ci/backend.sh makes for the
# e2e backend's own container: fsync = off and synchronous_commit = off, applied by ALTER SYSTEM + pg_reload_conf().
#
# Scope, on purpose narrow: only a container whose name carries `-test-` (the clusters `encore test` creates: the names are
# sqldb-<app>-test-<namespace>-<id>), only on a runner that is GitHub-hosted (a fresh VM per job: nothing else runs on it),
# only when ENCORE_TEST_PG_RELAX=1 (the repository variable CI_TEST_PG_RELAX). Never an Encore environment (no Encore Cloud
# cluster can be named here: it only reaches docker containers on this runner), never the app's own settings or code.
#
# Prints "proof:" lines: when each cluster was seen, its settings after the change. Runs until the job ends (or 55 minutes).
set -uo pipefail

if [ "${RUNNER_ENVIRONMENT:-}" != github-hosted ] || [ "${ENCORE_TEST_PG_RELAX:-0}" != 1 ]; then
  echo "relax-test-pg: not active (runner environment '${RUNNER_ENVIRONMENT:-?}', ENCORE_TEST_PG_RELAX='${ENCORE_TEST_PG_RELAX:-0}')"
  exit 0
fi

t0=$SECONDS
declare -A done_names=()
echo "proof: relax-test-pg: watching for encore test clusters"
while [ $((SECONDS - t0)) -lt 3300 ]; do
  while read -r name; do
    [ -n "$name" ] || continue
    [ -z "${done_names[$name]:-}" ] || continue
    case "$name" in *-test-*) ;; *) continue ;; esac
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
  done < <(docker ps --format '{{.Names}}' 2> /dev/null | grep '^sqldb-' || true)
  sleep 1
done
echo "relax-test-pg: stopped after 55 minutes"
