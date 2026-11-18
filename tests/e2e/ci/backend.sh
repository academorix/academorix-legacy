#!/usr/bin/env bash
# The backend of an e2e row in CI (.github/workflows/e2e.yml): start `encore run`, load the demo world
# once per workflow run, and restore it into every row's own database.
#
#   backend.sh start         unlink the app, start `encore run` in the background, wait for GET /health
#   backend.sh seed          POST /dev/seed-world (15-30 minutes) and print its steps and coverage
#   backend.sh dump DIR      write every database's rows to DIR (one custom-format file per database)
#   backend.sh restore DIR   replace the rows of a freshly started backend with the dump (about a minute);
#                            exit 3 = nothing to restore (the caller fails; a row never seeds by itself)
#   backend.sh cleanup       stop the app, remove this namespace's Postgres container and the namespace
#
# Why: every row seeded the same demo world itself, 15-30 minutes before its first test. The seed job
# runs `start`, `seed` and `dump` once; a row runs `start` and `restore`.
#
# Environment: API_URL (the API origin; its port is passed to `encore run --port`), E2E_ENCORE_NAMESPACE
# (required: this job's own Encore namespace; its Postgres cluster is found by it and by nothing else, so
# a command never touches another job's container), ACADEMORIX_DEMO_PASSWORD (the seed's password),
# RUNNER_TEMP (logs and pid files; default /tmp).
set -euo pipefail

API_URL="${API_URL:-http://localhost:4000}"
TMP="${RUNNER_TEMP:-/tmp}"
LOG="$TMP/encore-run.log"
NAMESPACE="${E2E_ENCORE_NAMESPACE:?E2E_ENCORE_NAMESPACE is not set (the own Encore namespace of this job)}"
PORT="$(printf '%s' "$API_URL" | sed -n -E 's|^https?://[^/:]+:([0-9]+).*|\1|p')"
PORT="${PORT:-4000}"

# The Postgres container of this job's namespace: Encore names a cluster's container
# sqldb-<app>-<type>-<namespace>-<id>. Only a name that carries the namespace counts; no other
# container is ever taken, so a command cannot reach another job's database.
postgres_container() {
  local names pg
  names="$(docker ps --all --format '{{.Names}}' | grep '^sqldb-' | grep -v -- '-test-' || true)"
  pg="$(printf '%s\n' "$names" | grep -- "-${NAMESPACE}-" | head -n 1 || true)"
  if [ -z "$pg" ]; then
    echo "no Postgres container for namespace $NAMESPACE; sqldb containers on this machine:" >&2
    printf '%s\n' "$names" >&2
    return 1
  fi
  printf '%s' "$pg"
}

psql_in() { docker exec -i "$PG" psql -U postgres -qAt -v ON_ERROR_STOP=1 "$@"; }

port_listening() { ss -ltnH "sport = :$PORT" 2>/dev/null | grep -q .; }

cmd_start() {
  # A linked app fetches its secrets from Encore Cloud; unlink it for the run.
  sed -i -E 's/"id":[[:space:]]*"[^"]*"/"id": ""/' services/encore.app

  # The API port is this job's own: something already listening there is not ours, and a 200 from it
  # would be taken for our backend.
  local waited=0
  while port_listening && [ "$waited" -lt 30 ]; do sleep 1; waited=$((waited + 1)); done
  if port_listening; then echo "::error::port $PORT is already in use by another process"; return 1; fi

  encore namespace create "$NAMESPACE" > /dev/null 2>&1 || true
  (cd services && exec encore run --browser=never --port "$PORT" --namespace "$NAMESPACE") > "$LOG" 2>&1 &
  local encore_pid=$!
  echo "$encore_pid" > "$TMP/encore-run.pid"

  # Ready = GET /health answers 200: the app is compiled and running, and a service reads
  # its database (platform/config/health.ts). Not "any answer below 500": that also takes
  # an answer that comes before the app is up.
  local deadline=$((SECONDS + 600))
  until [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$API_URL/health" || true)" = 200 ]; do
    if ! kill -0 "$encore_pid" 2>/dev/null; then
      echo "::error::encore run exited before /health answered"; tail -n 60 "$LOG"; return 1
    fi
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "::error::/health did not answer 200 within 10 minutes"; tail -n 60 "$LOG"; return 1
    fi
    sleep 3
  done
  echo "backend ready on :$PORT after ${SECONDS}s"

  # The database is thrown away with the runner, so it needs no crash safety: turn off fsync and
  # synchronous commit, as `encore test`'s cluster runs (-c fsync=off). Both take effect on a reload.
  # Only this namespace's own container (see postgres_container).
  PG="$(postgres_container)" || { echo "::error::the backend answered but its Postgres container was not found"; return 1; }
  if docker exec "$PG" psql -U postgres -qAt \
      -c "ALTER SYSTEM SET fsync = off" -c "ALTER SYSTEM SET synchronous_commit = off" \
      -c "SELECT pg_reload_conf()" > /dev/null; then
    echo "postgres ($PG): fsync and synchronous_commit off"
  else
    echo "::warning::could not relax durability on $PG; loading the world runs slower"
  fi
}

# Whatever this job started: the app, this namespace's Postgres container, the namespace. Runs at the
# end of a job, also a failed or cancelled one (`if: always()`); never fails.
cmd_cleanup() {
  local pid pg
  cmd_stop || true
  pid="$(cat "$TMP/console-dev.pid" 2>/dev/null || true)"
  if [ -n "$pid" ]; then kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true; fi
  pg="$(postgres_container 2>/dev/null || true)"
  if [ -n "$pg" ]; then docker rm --force --volumes "$pg" > /dev/null 2>&1 || true; fi
  encore namespace delete "$NAMESPACE" > /dev/null 2>&1 || true
  echo "cleanup: app stopped, namespace $NAMESPACE removed${pg:+ with $pg}"
}

cmd_seed() {
  : "${ACADEMORIX_DEMO_PASSWORD:?the demo password is not set}"
  local body out started rc code took
  body="$(node -e 'process.stdout.write(JSON.stringify({demoPassword: process.env.ACADEMORIX_DEMO_PASSWORD}))')"
  # /dev/seed-world is the full demo world every service holds (what staging gets, what
  # `pnpm seed:dev` loads); the older /dev/seed fills tenancy and identity only, so personas
  # were missing and the console shell never opened. It answers once the whole world is in:
  # 15-30 minutes here, so a 45-minute budget (curl exit 28 = no answer within it).
  out="$TMP/seed-world.json"
  started=$SECONDS
  set +e
  code="$(curl -sS -o "$out" -w '%{http_code}' --max-time 2700 -X POST "$API_URL/dev/seed-world" \
    -H 'content-type: application/json' -d "$body")"
  rc=$?
  set -e
  took=$(((SECONDS - started) / 60))
  if [ "$rc" -ne 0 ]; then
    echo "::error::POST /dev/seed-world: curl exit $rc after ${took} min"; tail -n 60 "$LOG"; return 1
  fi
  case "$code" in
    2*) echo "seeded in ${took} min" ;;
    *) echo "::error::POST /dev/seed-world answered $code after ${took} min: $(head -c 2000 "$out")"; return 1 ;;
  esac
  # The steps and the coverage line, as `pnpm seed:dev` prints them. A failed step or an
  # empty table is a warning: the specs that need the missing rows fail with their own names.
  # shellcheck disable=SC2016 # JavaScript, not shell: its ${…} must not expand
  node -e '
    const b = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    console.log(`${b.users} people, ${b.passwordAccounts} password accounts`);
    for (const s of b.steps.filter((x) => x.name !== "settle"))
      console.log(`${s.ok ? "ok  " : "FAIL"} ${s.name}: ${s.detail}`);
    for (const s of b.steps.filter((x) => !x.ok))
      console.log(`::warning::demo seed step ${s.name} failed: ${s.detail}`);
    const c = b.coverage;
    console.log(`coverage: ${c.withRows}/${c.tables} tenant-owned tables have rows`);
    for (const t of [...c.empty, ...c.unreadable]) console.log(`::warning::demo seed coverage: ${t}`);
  ' "$out"
}

# The application databases of the cluster (not the maintenance ones; not the shadow copies Encore
# keeps for migrations).
databases() {
  psql_in -d postgres -c "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' AND datname NOT LIKE '%\_shadow' ORDER BY 1"
}

cmd_dump() {
  local dir="$1" db dbs started=$SECONDS
  PG="$(postgres_container)"
  rm -rf "$dir"; mkdir -p "$dir"
  databases > "$dir/databases.txt"
  mapfile -t dbs < "$dir/databases.txt"
  [ "${#dbs[@]}" -gt 0 ] || { echo "::error::no databases to dump in $PG"; return 1; }
  for db in "${dbs[@]}"; do
    # Rows only: the restore goes into a backend that has run its own migrations. Custom format is compressed.
    docker exec "$PG" pg_dump -U postgres --format=custom --data-only "$db" > "$dir/$db.dump"
  done
  echo "dumped ${#dbs[@]} databases ($(du -sh "$dir" | cut -f1)) in $((SECONDS - started)) s"
}

# Ends the backend `start` began: the app stops, its Postgres container stays.
cmd_stop() {
  local pid
  pid="$(cat "$TMP/encore-run.pid" 2>/dev/null || true)"
  [ -n "$pid" ] || return 0
  rm -f "$TMP/encore-run.pid"
  # TERM, not INT: a background job of a script starts with SIGINT ignored.
  kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 30); do kill -0 "$pid" 2>/dev/null || return 0; sleep 1; done
  kill -9 "$pid" 2>/dev/null || true
}

# Replaces the rows of ONE database (in $PG, this job's own throw-away container) with its dump: every table is truncated, then
# the data-only dump is loaded. Both steps run with session_replication_role = replica (see below). Used by cmd_restore and by
# restore-append-only.test.sh, which proves it against a real Postgres with the real audit triggers.
restore_database() {
  local db="$1" dump="$2" tables
  # Every table of the database, except the ones an extension owns (they come back with the dump or stay).
  tables="$(psql_in -d "$db" -c "SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_toast'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')")"
  # audit_events refuses TRUNCATE (its BEFORE TRUNCATE trigger raises "audit_events is append-only": every e2e row failed
  # here on trains 7 to 9). This session replaces the rows of a THROW-AWAY test database as the superuser, so it runs with
  # session_replication_role = replica: the ordinary triggers do not fire in it (and foreign keys are not checked). The
  # trigger itself is not touched, dropped or disabled: it stays in force for every other session, the app's included.
  if [ -n "$tables" ]; then
    psql_in -d "$db" -c "SET session_replication_role = replica" -c "TRUNCATE $tables RESTART IDENTITY CASCADE" > /dev/null
  fi
  # One transaction, superuser: foreign keys, row security and the append-only triggers do not get in the way of the data
  # (the same session role for the load; --disable-triggers needs the superuser too).
  docker exec -i -e PGOPTIONS='-c session_replication_role=replica' "$PG" pg_restore -U postgres --data-only --disable-triggers --single-transaction --exit-on-error -d "$db" < "$dump"
}

# Exit status 3: no usable dump (the caller fails the row with that message); any other failure is a failure too.
cmd_restore() {
  local dir="$1" db dbs started=$SECONDS
  [ -s "$dir/databases.txt" ] || { echo "no demo-world dump in $dir"; return 3; }
  mapfile -t dbs < "$dir/databases.txt"
  for db in "${dbs[@]}"; do
    [ -s "$dir/$db.dump" ] || { echo "no dump for database $db"; return 3; }
  done
  PG="$(postgres_container)"
  # The app stops while its rows are replaced and starts again after (about 16 s): a service that
  # read its tables before the restore (a cache, a setting) never serves a stale answer.
  cmd_stop
  docker start "$PG" > /dev/null
  for db in "${dbs[@]}"; do
    restore_database "$db" "$dir/$db.dump"
  done
  echo "restored ${#dbs[@]} databases in $((SECONDS - started)) s"
  cmd_start
}

# Sourced by restore-append-only.test.sh (E2E_BACKEND_SOURCED=1): only the functions are wanted.
[ -z "${E2E_BACKEND_SOURCED:-}" ] || return 0

case "${1:-}" in
  start) cmd_start ;;
  seed) cmd_seed ;;
  dump) cmd_dump "${2:?usage: backend.sh dump DIR}" ;;
  restore) cmd_restore "${2:?usage: backend.sh restore DIR}" ;;
  cleanup) cmd_cleanup ;;
  *) echo "usage: backend.sh start | seed | dump DIR | restore DIR | cleanup" >&2; exit 2 ;;
esac
