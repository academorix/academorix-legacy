#!/usr/bin/env bash
# Reset the Encore TEST databases of one checkout, so its next `encore test` builds every database from migration 1
# (PL-9b, ACA-695: the box and CI test databases are reset, then the tenancy backfills run on a clean schema).
#
#   packages/academorix/cli/src/core/scripts/deploy/encore-test-db-reset.sh [services folder]        (default: services/ of this repository)
#
# Why: a test cluster keeps its schema between runs. A checkout that ran a branch with other migration numbers (the
# sites branches' tenancy 46 to 51 against development's 46 and 47) leaves a schema_migrations version the next branch
# does not have, and its suites fail before a test runs. A reset drops the databases of the checkout's ACTIVE Encore
# namespace only (`encore db reset --all --test`): another checkout's namespace, the dev cluster and every deployed
# environment are never touched. The migrations, backfills included, run again at the next `encore test`.
#
# The reset waits for the box's suite lock (ENCORE_SUITE_LOCK, default /work/tmp/encore-suite.lock when that file exists),
# so it never drops a database under a running suite; ENCORE_SUITE_LOCK_WAIT seconds (default 1800), then exit 2.
# Prints the namespace, the highest tenancy migration of this checkout and the tenancy migrations that write rows
# (backfills), which the next run applies. Exit: 0 reset, 1 encore failed, 2 no lock in time, 3 no services folder.
# Environment: ENCORE (encore), ENCORE_NAMESPACE (a namespace other than the active one).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
services=${1:-$(cd "$here/../.." && pwd)/services}
encore=${ENCORE:-encore}
lock=${ENCORE_SUITE_LOCK:-}
[ -n "$lock" ] || { [ -e /work/tmp/encore-suite.lock ] && lock=/work/tmp/encore-suite.lock; }
wait=${ENCORE_SUITE_LOCK_WAIT:-1800}
say() { echo "encore-test-db-reset: $*"; }

[ -f "$services/encore.app" ] || { say "no Encore app at $services (encore.app missing)"; exit 3; }

ns_args=()
[ -n "${ENCORE_NAMESPACE:-}" ] && ns_args=(-n "$ENCORE_NAMESPACE")
say "app folder $services; namespace ${ENCORE_NAMESPACE:-the active one}"

# Tenancy: the highest migration here and the ones that write rows (UPDATE / INSERT), named by number.
mig="$services/platform/tenancy/src/database/migrations"
if [ -d "$mig" ]; then
  top=$(ls "$mig" | sed -nE 's/^([0-9]+)_.*\.up\.sql$/\1/p' | sort -n | tail -n 1)
  fills=$(grep -liE '^[[:space:]]*(UPDATE|INSERT)[[:space:]]' "$mig"/*.up.sql 2>/dev/null | sed -E 's#.*/([0-9]+)_.*#\1#' | sort -n | paste -sd' ' -)
  say "tenancy migrations up to ${top:-none}; backfills (row writes) in ${fills:-none}"
fi

reset() { (cd "$services" && "$encore" db reset --all --test "${ns_args[@]}"); }
if [ -n "$lock" ]; then
  say "waiting for the suite lock $lock (at most ${wait} s)"
  exec 9>>"$lock"
  flock -w "$wait" 9 || { say "the suite lock was not free within ${wait} s: nothing was reset"; exit 2; }
fi
reset; rc=$?
[ "$rc" = 0 ] || { say "encore db reset failed (exit $rc)"; exit 1; }
say "test databases reset; the next encore test applies every migration from 1, backfills included"
