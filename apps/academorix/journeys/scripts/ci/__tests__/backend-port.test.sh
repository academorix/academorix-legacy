#!/usr/bin/env bash
# Proof for ACA-1931: two demo-world jobs on ONE machine do not meet on a port, and each one stops only what it started.
# backend.sh runs twice at the same time, as two jobs would (two job temp folders, two Encore namespaces, one machine-wide
# port registry), against stub `encore` / `docker` programs: the stub backend is a real process tree (a shell with a Python
# server under it) that answers GET /health on the port it was given. Nothing here needs Encore, Docker or the network.
#
#   bash apps/academorix/journeys/scripts/ci/__tests__/backend-port.test.sh
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
backend="$here/backend.sh"
work="$(mktemp -d)"
decoy_pid=""
cleanup_test() {
  [ -n "$decoy_pid" ] && kill "$decoy_pid" 2>/dev/null
  for t in "$work"/job-*/tmp; do
    [ -f "$t/encore-run.pid" ] && for p in $(cat "$t/encore-run.pid"); do pkill -TERM -P "$p" 2>/dev/null; kill "$p" 2>/dev/null; done
  done
  rm -rf "$work"
}
trap cleanup_test EXIT
fail=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }
expect() { if eval "$2"; then ok "$1"; else bad "$1 ($2)"; fi; }

# --- stubs --------------------------------------------------------------------------------------------------------
mkdir -p "$work/bin"
cat > "$work/bin/server.py" <<'PY'
import http.server, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"ok")
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
cat > "$work/bin/encore" <<EOF
#!/usr/bin/env bash
# stub: \`encore run --browser=never --port N --namespace X\` is a shell with a server under it; the rest succeed quietly
case "\$1" in
  run) port=""; while [ \$# -gt 0 ]; do [ "\$1" = --port ] && port="\$2"; shift; done
       python3 "$work/bin/server.py" "\$port" & wait ;;
  namespace) exit 0 ;;
esac
EOF
cat > "$work/bin/docker" <<EOF
#!/usr/bin/env bash
case "\$1" in
  ps) printf 'sqldb-app-dev-%s-aaaa\nsqldb-app-dev-%s-bbbb\n' "$work-ns-a" "$work-ns-b" ;;
  --version) echo "Docker version stub" ;;
  *) exit 0 ;;
esac
EOF
chmod +x "$work/bin/encore" "$work/bin/docker"
mkdir -p "$work/repo/services" && echo '{"id": "app-id"}' > "$work/repo/services/encore.app"

claims="$work/claims"
ns_a="$work-ns-a"; ns_b="$work-ns-b"
for j in a b; do mkdir -p "$work/job-$j/tmp"; done

# Test ports 22100-22139: below Linux's ephemeral range (32768+), where a busy runner machine's outgoing connections
# could hold one, and outside the real registry range (21000-21999) so a real job on the same machine is never met.
# The same environment the demo-world job has, apart from the job's own temp folder and namespace.
job() { # job <a|b> <backend.sh command...>
  local j="$1"; shift
  ( cd "$work/repo" && env -i HOME="$HOME" PATH="$work/bin:/usr/bin:/bin" \
      RUNNER_TEMP="$work/job-$j/tmp" E2E_ENCORE_NAMESPACE="$work-ns-$j" E2E_API_PORT=auto \
      E2E_PORT_CLAIMS="$claims" E2E_PORT_RANGE_START=22100 E2E_PORT_RANGE_SIZE=40 \
      bash "$backend" "$@" )
}
health() { curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:$1/health"; }
listening() { ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }

# --- two jobs start at the same moment ----------------------------------------------------------------------------------
job a start > "$work/a.log" 2>&1 &
pa=$!
job b start > "$work/b.log" 2>&1 &
pb=$!
wait "$pa"; ra=$?
wait "$pb"; rb=$?
expect "both jobs start (exit 0 and 0)" '[ "$ra" = 0 ] && [ "$rb" = 0 ]'
port_a="$(cat "$work/job-a/tmp/encore-run.port" 2>/dev/null)"
port_b="$(cat "$work/job-b/tmp/encore-run.port" 2>/dev/null)"
expect "each job has a port of its own" '[ -n "$port_a" ] && [ -n "$port_b" ] && [ "$port_a" != "$port_b" ]'
expect "both backends answer /health at the same time" '[ "$(health "$port_a")" = 200 ] && [ "$(health "$port_b")" = 200 ]'
expect "each port is claimed by its job's namespace" '[ "$(cat "$claims/$port_a/owner")" = "$ns_a" ] && [ "$(cat "$claims/$port_b/owner")" = "$ns_b" ]'
expect "the port is in the registry's range, not the old fixed 4008" '[ "$port_a" -ge 22100 ] && [ "$port_a" -lt 22140 ]'

# --- a process that is not ours, with the words of a pattern kill in its command line ----------------------------------
bash -c "exec -a 'encore run --port $port_a' sleep 600" > /dev/null 2>&1 &
decoy_pid=$!
pid_a="$(cat "$work/job-a/tmp/encore-run.pid")"
kids_a="$(pgrep -P "$pid_a" | tr '\n' ' ')"
expect "job a's backend has a child process (the tree is more than the pid we started)" '[ -n "$kids_a" ]'

# --- job a ends (a failed or cancelled job runs cleanup too): only a goes away --------------------------------------------
job a cleanup > "$work/a-cleanup.log" 2>&1; rc_a=$?
expect "cleanup of job a exits 0" '[ "$rc_a" = 0 ]'
expect "job a's port is free and its claim is released" '! listening "$port_a" && [ ! -e "$claims/$port_a" ] && [ ! -e "$work/job-a/tmp/encore-run.port" ]'
alive_a=0; for p in $pid_a $kids_a; do kill -0 "$p" 2>/dev/null && alive_a=1; done
expect "job a's whole process tree is gone (the shell and the server under it)" '[ "$alive_a" = 0 ]'
expect "job b is untouched: still serving, still claimed" '[ "$(health "$port_b")" = 200 ] && [ "$(cat "$claims/$port_b/owner")" = "$ns_b" ]'
expect "nothing was killed by pattern: the decoy with the same words in its command line lives" 'kill -0 "$decoy_pid" 2>/dev/null'

# --- a second cleanup is harmless; job b ends the same way ---------------------------------------------------------------
job a cleanup > /dev/null 2>&1; rc_a2=$?
expect "a second cleanup of job a is harmless" '[ "$rc_a2" = 0 ]'
job b cleanup > "$work/b-cleanup.log" 2>&1
expect "job b's port is free and its claim released after its own cleanup" '! listening "$port_b" && [ ! -e "$claims/$port_b" ]'
expect "the registry is empty again" '[ -z "$(ls -A "$claims")" ]'

# --- a claim left by a run that died is reclaimed once it is old ----------------------------------------------------------
mkdir -p "$claims/22100" && echo stale-ns > "$claims/22100/owner" && touch -d '10 hours ago' "$claims/22100" "$claims/22100/owner"
( cd "$work/repo" && env -i HOME="$HOME" PATH="$work/bin:/usr/bin:/bin" RUNNER_TEMP="$work/job-a/tmp" E2E_ENCORE_NAMESPACE="$ns_a" \
    E2E_API_PORT=auto E2E_PORT_CLAIMS="$claims" E2E_PORT_RANGE_START=22100 E2E_PORT_RANGE_SIZE=1 E2E_PORT_CLAIM_MAX_AGE_MIN=60 \
    bash "$backend" start ) > "$work/stale.log" 2>&1
expect "a stale claim (10 hours old) is reclaimed, a fresh one would not be" '[ "$(cat "$claims/22100/owner" 2>/dev/null)" = "$ns_a" ]'
job a cleanup > /dev/null 2>&1

# On a failure, show what each job's start said (the checks above only say that it failed).
if [ "$fail" != 0 ]; then
  for j in a b; do echo "--- job $j start log"; sed 's/^/    /' "$work/$j.log" 2>/dev/null; done
fi
echo
[ "$fail" = 0 ] && echo "backend-port: all checks passed" || echo "backend-port: FAILED"
exit "$fail"
