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
# Environment: API_URL (the API origin; its port is passed to `encore run --port`) OR E2E_API_PORT=auto (the demo-world
# job: `start` picks a FREE port of its own, so two jobs on one machine never meet on a fixed one, ACA-1931), E2E_ENCORE_NAMESPACE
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

# A job that asks for E2E_API_PORT=auto gets its own free port at `start`, written to a file in the job's temp folder; every
# later command of the job (seed, dump, restore, cleanup) reads it from there. Claims are one folder per port in a
# machine-wide registry, made atomically (mkdir), so two jobs that start at the same moment never take the same port.
PORT_FILE="$TMP/encore-run.port"
PORT_CLAIMS="${E2E_PORT_CLAIMS:-/tmp/academorix-e2e-ports}"
PORT_RANGE_START="${E2E_PORT_RANGE_START:-21000}" # below Linux's ephemeral range (32768+), above the fixed rows 4001-4008
PORT_RANGE_SIZE="${E2E_PORT_RANGE_SIZE:-1000}"
# A claim older than this belongs to a run that died without cleaning up (a job is at most 90 minutes).
PORT_CLAIM_MAX_AGE_MIN="${E2E_PORT_CLAIM_MAX_AGE_MIN:-300}"
if [ -s "$PORT_FILE" ]; then
  PORT="$(cat "$PORT_FILE")"
  API_URL="http://localhost:$PORT"
fi

port_in_use() { ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }

# Take a free port of the range: start where this job's namespace hashes to (two jobs rarely start at the same place),
# walk on; a port counts as free when nothing listens on it and its claim can be made (a stale claim is cleared first).
pick_port() {
  mkdir -p "$PORT_CLAIMS"
  local start i p
  start=$(( $(printf '%s' "$NAMESPACE" | cksum | cut -d' ' -f1) % PORT_RANGE_SIZE ))
  for i in $(seq 0 $((PORT_RANGE_SIZE - 1))); do
    p=$(( PORT_RANGE_START + (start + i) % PORT_RANGE_SIZE ))
    find "$PORT_CLAIMS/$p" -maxdepth 0 -mmin "+$PORT_CLAIM_MAX_AGE_MIN" -exec rm -rf {} + 2>/dev/null || true
    port_in_use "$p" && continue
    if mkdir "$PORT_CLAIMS/$p" 2>/dev/null; then
      printf '%s' "$NAMESPACE" > "$PORT_CLAIMS/$p/owner"
      printf '%s' "$p"
      return 0
    fi
  done
  return 1
}

# Give the claim back (only a claim this job's namespace owns).
release_port() {
  local p="${1:-}"
  [ -n "$p" ] || return 0
  if [ "$(cat "$PORT_CLAIMS/$p/owner" 2>/dev/null || true)" = "$NAMESPACE" ]; then rm -rf "$PORT_CLAIMS/$p"; fi
}

# The Postgres container of this job's namespace: Encore names a cluster's container
# sqldb-<app>-<type>-<namespace>-<id>. Only a name that carries the namespace counts; no other
# container is ever taken, so a command cannot reach another job's database.
postgres_container() {
  local names pg app_id
  # This checkout's own Encore app id (services/.encore/manifest.json "local_id"): a container of ANOTHER checkout on the
  # same machine can carry the same namespace name, and the cleanup below removes what this returns, so the name must
  # start with this app's id as well as carry this job's namespace.
  app_id="$(sed -n 's/.*"local_id"[[:space:]]*:[[:space:]]*"\([a-z0-9]*\)".*/\1/p' services/.encore/manifest.json 2>/dev/null | head -n1 || true)"
  names="$(docker ps --all --format '{{.Names}}' | grep "^sqldb-${app_id}${app_id:+-}" | grep -v -- '-test-' || true)"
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

# The machine this job runs on, as proof lines: size, memory, disk, Docker, the runner's own facts.
cmd_machine() {
  echo "proof: runner ${RUNNER_NAME:-?} (${RUNNER_ENVIRONMENT:-?}), ${RUNNER_OS:-?} ${RUNNER_ARCH:-?}, image ${ImageOS:-?} ${ImageVersion:-?}"
  echo "proof: nproc $(nproc)"
  free -g | sed 's/^/proof: free -g: /'
  df -h / "${RUNNER_TEMP:-/tmp}" 2>/dev/null | sed 's/^/proof: df: /'
  echo "proof: $(docker --version 2>&1)"
}

# This job's Encore namespace must exist before `encore run --namespace`. Namespaces belong to the app, so the command
# runs inside services/ (where encore.app is: from the repository root it finds no app and the run later fails with
# "namespace not found", run 44313529678). A failure stops the job with the command's own output; "already exists"
# (the second start of a restore) is fine.
ensure_namespace() {
  local out
  if (cd services && encore namespace list 2>/dev/null) | grep -qw -- "$NAMESPACE"; then return 0; fi
  if ! out="$(cd services && encore namespace create "$NAMESPACE" 2>&1)"; then
    if printf '%s' "$out" | grep -qi "already exists"; then return 0; fi
    echo "::error::encore namespace create $NAMESPACE failed:"; printf '%s\n' "$out"; return 1
  fi
}

cmd_start() {
  # A linked app fetches its secrets from Encore Cloud; unlink it for the run.
  sed -i -E 's/"id":[[:space:]]*"[^"]*"/"id": ""/' services/encore.app

  # E2E_API_PORT=auto: a free port of this job's own (see above); a second `start` in the job keeps the first one's.
  if [ "${E2E_API_PORT:-}" = auto ] && [ ! -s "$PORT_FILE" ]; then
    PORT="$(pick_port)" || { echo "::error::no free port in $PORT_RANGE_START-$((PORT_RANGE_START + PORT_RANGE_SIZE - 1))"; return 1; }
    printf '%s' "$PORT" > "$PORT_FILE"
    API_URL="http://localhost:$PORT"
    echo "API port $PORT (claimed for $NAMESPACE)"
  fi

  # The API port is this job's own: something already listening there is not ours, and a 200 from it
  # would be taken for our backend.
  local waited=0
  while port_listening && [ "$waited" -lt 30 ]; do sleep 1; waited=$((waited + 1)); done
  if port_listening; then echo "::error::port $PORT is already in use by another process"; return 1; fi

  ensure_namespace || return 1
  local t_run=$SECONDS cluster_seen="" cluster_ready="" cluster_c=""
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
    # Proof lines (a hosted runner's first run): when this namespace's Postgres cluster container appears, and when it accepts connections.
    if [ -z "$cluster_seen" ]; then
      cluster_c="$(postgres_container 2>/dev/null || true)"
      [ -n "$cluster_c" ] && cluster_seen=$((SECONDS - t_run))
    fi
    if [ -n "$cluster_seen" ] && [ -z "$cluster_ready" ] && docker exec "$cluster_c" pg_isready -U postgres -q 2>/dev/null; then
      cluster_ready=$((SECONDS - t_run))
    fi
    sleep 3
  done
  # Not seen while polling (the app answered at the first poll): it exists now, so its time is "at most this".
  if [ -z "$cluster_seen" ]; then
    cluster_c="$(postgres_container 2>/dev/null || true)"
    [ -n "$cluster_c" ] && cluster_seen="<=$((SECONDS - t_run))" && cluster_ready="<=$((SECONDS - t_run))"
  fi
  echo "backend ready on :$PORT after $((SECONDS - t_run)) s of encore run"
  echo "proof: encore run to /health: $((SECONDS - t_run)) s; PostgreSQL cluster container (${cluster_c:-none seen}) visible after ${cluster_seen:-unknown} s, accepting connections after ${cluster_ready:-unknown} s (polled every 3 s)"
  grep -i "postgresql" "$LOG" | head -n 6 | sed 's/^/proof: encore log: /' || true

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
  if [ -n "$pg" ]; then
    docker rm --force --volumes "$pg" > /dev/null 2>&1 || echo "::warning::cleanup: could not remove container $pg"
  fi
  # Inside services/ (the app's folder), and a failure is reported, not hidden (it never fails the job).
  (cd services && encore namespace delete "$NAMESPACE" < /dev/null 2>&1) \
    || echo "::warning::cleanup: could not delete namespace $NAMESPACE (its containers are removed above)"
  # The port: its claim goes back to the registry and the job's port file goes away.
  if [ -s "$PORT_FILE" ]; then release_port "$(cat "$PORT_FILE")"; rm -f "$PORT_FILE"; fi
  echo "cleanup: app stopped, port ${PORT} freed, namespace $NAMESPACE removed${pg:+ with $pg}"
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
  # The JSON (it holds the demo password) goes to curl on STDIN (`--data-binary @-`), never as a command argument:
  # an argument is visible to every user of the runner in `ps` and /proc/<pid>/cmdline. `printf` is a shell
  # builtin, so the value is not on any process's command line either.
  code="$(printf '%s' "$body" | curl -sS -o "$out" -w '%{http_code}' --max-time 2700 -X POST "$API_URL/dev/seed-world" \
    -H 'content-type: application/json' --data-binary @-)"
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
# Every process under `pid` (children, grandchildren), by parent pid: never by name or pattern.
descendants() {
  local c
  for c in $(pgrep -P "$1" 2>/dev/null || true); do
    echo "$c"
    descendants "$c"
  done
}

# Stops the backend THIS job started, by the pid `start` wrote, and everything under it (the app process Encore starts),
# then waits for the port to be free. Nothing else is touched: no pattern, no other job's process.
cmd_stop() {
  local pid tree p
  pid="$(cat "$TMP/encore-run.pid" 2>/dev/null || true)"
  [ -n "$pid" ] || return 0
  rm -f "$TMP/encore-run.pid"
  tree="$pid $(descendants "$pid" | tr '\n' ' ')"
  # TERM, not INT: a background job of a script starts with SIGINT ignored.
  for p in $tree; do kill -TERM "$p" 2>/dev/null || true; done
  for _ in $(seq 1 30); do
    local alive=0
    for p in $tree; do kill -0 "$p" 2>/dev/null && alive=1; done
    [ "$alive" = 0 ] && break
    sleep 1
  done
  for p in $tree; do kill -9 "$p" 2>/dev/null || true; done
  # The port is free again (a socket in TIME_WAIT does not listen); if something else still holds it, say so.
  for _ in $(seq 1 10); do port_listening || return 0; sleep 1; done
  echo "::warning::port $PORT is still in use after stopping this job's backend (pid $pid); it is not ours to kill"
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
  machine) cmd_machine ;;
  cleanup) cmd_cleanup ;;
  *) echo "usage: backend.sh start | seed | dump DIR | restore DIR | machine | cleanup" >&2; exit 2 ;;
esac
