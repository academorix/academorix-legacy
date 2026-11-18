#!/usr/bin/env bash
# Proof of daemon.sh without a real Encore daemon (the box's own daemon holds 9500): a stub `encore` that behaves
# like the real one where it matters, binds fixed ports and exits when they are taken, on ports 19500 / 19400.
#   bash .github/actions/encore-cli/daemon.test.sh
# Cases: (1) an orphan holds the ports: without daemon.sh a job's daemon cannot start; with it the orphan is
# ended and the job's daemon runs; (2) two jobs started at once: one runs, the other waits for the lock and
# starts after the first ends, both get a daemon, never two at once; (3) a job whose worker dies (cancelled) leaves
# no daemon and frees the lock; (4) a port held by something that is not an Encore daemon is never killed.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'pkill -f "$work" 2>/dev/null; [ -n "${KEEP:-}" ] || rm -rf "$work"' EXIT
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }

cat >"$work/stub.py" <<'PY'
import os, socket, sys, time
ports = [int(p) for p in os.environ.get("ENCORE_CI_PORTS", "19500 19400").split()]
socks = []
for p in ports:
    s = socket.socket();
    try:
        s.bind(("127.0.0.1", p)); s.listen(8)
    except OSError as e:
        print("bind", p, e, file=sys.stderr); sys.exit(1)
    socks.append(s)
d = os.environ["ENCORE_CI_SOCKET_DIR"]; os.makedirs(d, exist_ok=True)
u = socket.socket(socket.AF_UNIX); u.bind(os.path.join(d, "encored.sock")); u.listen(1)
open(os.path.join(d, "started"), "a").write("%d\n" % os.getpid())
time.sleep(100000)
PY
cat >"$work/encore" <<EOF
#!/usr/bin/env bash
case "\$*" in "daemon -f") exec -a encore python3 "$work/stub.py" daemon -f ;; "daemon env") exit 0 ;; esac
EOF
chmod +x "$work/encore"
export ENCORE_BIN="$work/encore" ENCORE_CI_PORTS="19500 19400" ENCORE_CI_LOCK="$work/lock" RUNNER_TEMP="$work"
export PATH="$work:$PATH"

orphan() { (ENCORE_CI_SOCKET_DIR="$work/orphan-home" setsid "$work/encore" daemon -f >/dev/null 2>&1 &) ; sleep 1; }
daemons() { pgrep -f "$work/stub.py" | wc -l; }
job() { # job <name> [worker-pid]: one job's start, its work, its end
  local n=$1
  (
    export ENCORE_CI_SOCKET_DIR="$work/$n-home" ENCORE_CI_STATE="$work/$n-state" ENCORE_CI_WORKER_PID="${2:-$BASHPID}"
    export GITHUB_JOB=$n RUNNER_TEMP="$work/$n-tmp"; mkdir -p "$RUNNER_TEMP"
    bash "$here/daemon.sh" start >"$work/$n.out" 2>&1 || exit 1
    echo "$(date +%s.%N) $(daemons)" >>"$work/$n.up"
    sleep "${JOB_SECONDS:-4}"
    echo "$(date +%s.%N) $(daemons)" >>"$work/$n.up"
    bash "$here/daemon.sh" stop >>"$work/$n.out" 2>&1
  )
}

# (1) an orphan of an earlier job holds the ports
orphan
[ "$(daemons)" = 1 ] && ok "1a: an orphan daemon holds the ports" || bad "1a: no orphan"
(ENCORE_CI_SOCKET_DIR="$work/plain-home" "$work/encore" daemon -f >"$work/plain.out" 2>&1); grep -q "bind" "$work/plain.out" \
  && ok "1b: WITHOUT daemon.sh a new daemon cannot start while the orphan holds the ports (the CI failure)" || bad "1b: stub does not model the failure"
JOB_SECONDS=1 job one
[ -s "$work/one.up" ] && ok "1c: with daemon.sh the job got its daemon (orphan ended: $(head -c 80 "$work/one.up" | tr '\n' ' '))" || { bad "1c: job one failed: $(cat "$work/one.out")"; }
sleep 1
[ "$(daemons)" = 0 ] && ok "1d: no daemon left after the job" || bad "1d: $(daemons) daemons left"

# (2) two jobs started at once
rm -f "$work"/a.up "$work"/b.up
JOB_SECONDS=4 job a & JOB_SECONDS=4 job b & wait
a0=$(head -1 "$work/a.up" | cut -d' ' -f1); a1=$(tail -1 "$work/a.up" | cut -d' ' -f1)
b0=$(head -1 "$work/b.up" | cut -d' ' -f1); b1=$(tail -1 "$work/b.up" | cut -d' ' -f1)
if [ -s "$work/a.up" ] && [ -s "$work/b.up" ]; then ok "2a: both jobs got a working daemon"; else bad "2a: a=$(cat "$work/a.out") b=$(cat "$work/b.out")"; fi
if awk -v a0="$a0" -v a1="$a1" -v b0="$b0" -v b1="$b1" 'BEGIN{exit !((a1<=b0)||(b1<=a0))}'; then ok "2b: the jobs did not overlap (one waited for the lock)"; else bad "2b: overlap"; fi
if ! grep -qv ' 1$' "$work/a.up" "$work/b.up" 2>/dev/null; then ok "2c: one daemon at a time on the machine"; else bad "2c: $(cat "$work/a.up" "$work/b.up")"; fi
[ "$(daemons)" = 0 ] && ok "2d: no daemon left" || bad "2d: $(daemons) left"

# (3) a job whose worker dies: no stop call
sleep 300 & worker=$!
( export ENCORE_CI_SOCKET_DIR="$work/c-home" ENCORE_CI_STATE="$work/c-state" ENCORE_CI_WORKER_PID=$worker GITHUB_JOB=c
  bash "$here/daemon.sh" start >"$work/c.out" 2>&1 ) && [ "$(daemons)" = 1 ] && ok "3a: job c has its daemon" || bad "3a: $(cat "$work/c.out")"
kill "$worker"; sleep 6
[ "$(daemons)" = 0 ] && ok "3b: the worker died: the daemon ended by itself" || bad "3b: daemon left"
JOB_SECONDS=1 job d && [ -s "$work/d.up" ] && ok "3c: the lock was free for the next job" || bad "3c: $(cat "$work/d.out")"

# (4) the port is held by something that is not an Encore daemon
python3 -c "import socket,time;s=socket.socket();s.bind(('127.0.0.1',19500));s.listen(1);time.sleep(30)" & other=$!
sleep 1
JOB_SECONDS=1 job e; kill -0 "$other" 2>/dev/null && ok "4a: a foreign process on the port is never killed" || bad "4a: killed"
grep -q "not an Encore daemon" "$work/e.out" && ok "4b: the job fails with a clear message" || bad "4b: $(cat "$work/e.out")"
kill "$other" 2>/dev/null

[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
