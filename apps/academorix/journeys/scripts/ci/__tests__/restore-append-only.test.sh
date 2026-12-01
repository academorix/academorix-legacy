#!/usr/bin/env bash
# Proof for backend.sh restore_database against a REAL Postgres with the REAL audit migrations (red item 41):
#   1. a plain TRUNCATE of audit_events is refused (the bug: "audit_events is append-only"),
#   2. restore_database (the function `backend.sh restore` uses) replaces the rows anyway,
#   3. afterwards, in an ordinary session, DELETE and TRUNCATE of audit_events are STILL refused and the row is still there
#      (the trigger was never touched).
# Needs Docker and the Encore test image (encoredotdev/postgres:18; pulled when absent). One throw-away container, removed at the end.
#
#   bash apps/academorix/journeys/scripts/ci/__tests__/restore-append-only.test.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"
img="${E2E_TEST_PG_IMAGE:-encoredotdev/postgres:18}"
name="e2e-restore-test-$$"
work="$(mktemp -d)"
fail() { echo "FAIL: $*" >&2; exit 1; }
cleanup() { docker rm --force --volumes "$name" > /dev/null 2>&1 || echo "::warning::could not remove the test container $name"; rm -rf "$work"; }
trap cleanup EXIT

docker image inspect "$img" > /dev/null 2>&1 || docker pull "$img" > /dev/null
docker run -d --name "$name" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_PASSWORD=test "$img" > /dev/null
for _ in $(seq 1 60); do docker exec "$name" pg_isready -U postgres -q 2> /dev/null && break; sleep 1; done
docker exec "$name" pg_isready -U postgres -q || fail "the test database did not start"

psql_db() { docker exec -i "$name" psql -U postgres -d auditdb -qAt -v ON_ERROR_STOP=1 "$@"; }
docker exec "$name" psql -U postgres -qAt -v ON_ERROR_STOP=1 -c "CREATE DATABASE auditdb" > /dev/null
for f in 1_audit_log 2_retention_purge; do
  psql_db < "$root/services/platform/audit/migrations/$f.up.sql" > /dev/null
done

row() { # seq
  echo "INSERT INTO audit_events (id, tenant_id, seq, dedupe_key, occurred_at, action, module, target_type, target_id, scope_path, event, hash, prev_hash)
        VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', $1, 'k$1', now(), 'a.b', 'm', 't', 'x', 'root', '{}', 'h$1', 'p$1');"
}
row 1 | psql_db > /dev/null
docker exec "$name" pg_dump -U postgres --format=custom --data-only auditdb > "$work/auditdb.dump"
row 2 | psql_db > /dev/null   # the database now holds a row the dump does not: the restore must replace it

# 1. the bug is reproduced: a plain TRUNCATE is refused
out="$(psql_db -c "TRUNCATE audit_events" 2>&1 || true)"
case "$out" in *"audit_events is append-only"*) echo "ok 1: a plain TRUNCATE is refused ($(printf '%s' "$out" | head -n 1))" ;; *) fail "expected the append-only refusal, got: $out" ;; esac

# 2. the restore passes (the function backend.sh uses, from the same file)
export E2E_BACKEND_SOURCED=1 E2E_ENCORE_NAMESPACE=restore-test RUNNER_TEMP="$work"
# shellcheck source=backend.sh
source "$root/apps/e2e/scripts/ci/backend.sh"
PG="$name"
restore_database auditdb "$work/auditdb.dump" || fail "restore_database failed"
n="$(psql_db -c "SELECT count(*) FROM audit_events")"
[ "$n" = 1 ] || fail "expected the 1 dumped row after the restore, found $n"
echo "ok 2: the restore passed and audit_events holds exactly the dumped row"

# 3. the trigger still refuses an ordinary session
for stmt in "DELETE FROM audit_events" "UPDATE audit_events SET hash = 'x'" "TRUNCATE audit_events"; do
  out="$(psql_db -c "$stmt" 2>&1 || true)"
  case "$out" in *"audit_events is append-only"*) echo "ok 3: '$stmt' is still refused" ;; *) fail "'$stmt' was not refused: $out" ;; esac
done
n="$(psql_db -c "SELECT count(*) FROM audit_events")"
[ "$n" = 1 ] || fail "the row count changed after the refused statements: $n"
role="$(psql_db -c "SHOW session_replication_role")"
[ "$role" = origin ] || fail "a new session has session_replication_role = $role (must stay origin)"
echo "ok 3: the row is still there and a new session runs with session_replication_role = origin"
echo "PASS: restore-append-only"
