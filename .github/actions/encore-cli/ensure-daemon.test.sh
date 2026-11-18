#!/usr/bin/env bash
# Proof of ensure-daemon.sh without the real daemon (the build box's own daemon holds 9400 to 9900): a stub `encore`
# that behaves like the measured real one where it matters: it serves its socket, binds fixed ports (here 19400 and
# 19500) and, when one is taken, keeps serving for a moment and then exits with an error.
#   bash .github/actions/encore-cli/ensure-daemon.test.sh
# Cases: (1) no daemon: one is started and answers; a second call changes nothing; (2) eight jobs at the same
# moment: one daemon, every call exits 0; (3) a daemon of another socket holds the ports (the second-daemon
# failure): it is ended and a daemon answers on our socket; (4) a stale socket file with no daemon: replaced;
# (5) a process that is not an Encore daemon on a port is never killed and the call fails with a clear message;
# (6) a slow daemon start (3 s before it listens) still ends in a daemon that answers.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d /tmp/ed.XXXXXX)
trap 'pkill -f "$work" 2>/dev/null; rm -rf "$work"' EXIT
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }

cat >"$work/stub.py" <<'PY'
import os, socket, sys, time
sock_path = os.environ["STUB_SOCKET"]
ports = [int(p) for p in os.environ.get("STUB_PORTS", "19400 19500").split()]
time.sleep(float(os.environ.get("STUB_DELAY", "0")))
os.makedirs(os.path.dirname(sock_path), exist_ok=True)
if os.path.exists(sock_path): os.unlink(sock_path)
u = socket.socket(socket.AF_UNIX); u.bind(sock_path); u.listen(16)
socks = []; failed = None
for p in ports:
    s = socket.socket()
    try: s.bind(("127.0.0.1", p)); s.listen(8); socks.append(s)
    except OSError as e: failed = (p, e)
if failed:
    # like the real one: serve the socket while it retries, then give up
    u.settimeout(0.2); end = time.time() + 2.5
    while time.time() < end:
        try: c, _ = u.accept(); c.close()
        except OSError: pass
    os.unlink(sock_path)
    print("daemon failed: bind", failed, file=sys.stderr); sys.exit(1)
open(sock_path + ".started", "a").write("%d\n" % os.getpid())
while True:
    try: c, _ = u.accept(); c.close()
    except OSError: pass
PY
cat >"$work/encore" <<EOF
#!/usr/bin/env bash
case "\$*" in "daemon -f") exec -a encore python3 "$work/stub.py" daemon -f ;; "daemon env") exit 0 ;; esac
EOF
chmod +x "$work/encore"
export ENCORE_BIN="$work/encore" ENCORE_CI_PORTS="19400 19500" ENCORE_CI_LOCK="$work/lock" ENCORE_CI_START_WAIT=15
export STUB_SOCKET="$work/home/encored.sock" ENCORE_CI_SOCKET="$work/home/encored.sock" ENCORE_CI_LOG="$work/home/daemon.log"
export STUB_PORTS="19400 19500"
mkdir -p "$work/home"
daemons() { pgrep -f "$work/stub.py" | wc -l; }
ensure() { bash "$here/ensure-daemon.sh"; }

# (1)
out=$(ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && ok "1a: no daemon: one was started ($(echo "$out" | head -1))" || bad "1a: rc=$rc $out"
out=$(ensure 2>&1); [ "$(daemons)" = 1 ] && echo "$out" | grep -q "already answers" && ok "1b: a second call starts nothing" || bad "1b: $out"

# (2)
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/encored.sock.started"
for i in 1 2 3 4 5 6 7 8; do (ensure >"$work/c$i.out" 2>&1; echo $? >"$work/c$i.rc") & done; wait
allok=1; for i in 1 2 3 4 5 6 7 8; do [ "$(cat "$work/c$i.rc")" = 0 ] || allok=0; done
[ "$allok" = 1 ] && ok "2a: eight jobs at once: every call succeeded" || bad "2a"
[ "$(daemons)" = 1 ] && [ "$(wc -l <"$work/home/encored.sock.started")" = 1 ] && ok "2b: exactly one daemon was ever started" || bad "2b: $(daemons) alive, started: $(cat "$work/home/encored.sock.started")"

# (3) a daemon of ANOTHER socket holds the ports (its socket answers for a moment, then it dies; make it a long-lived orphan)
pkill -f "$work/stub.py"; sleep 1
STUB_SOCKET="$work/other/encored.sock" setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
rm -f "$work/home/encored.sock"
out=$(ensure 2>&1); rc=$?
if [ "$rc" = 0 ] && echo "$out" | grep -q "ending daemon" && [ "$(daemons)" = 1 ] && curl -s --max-time 3 --unix-socket "$work/home/encored.sock" http://localhost/ -o /dev/null; [ $? -ne 7 ]; then
  ok "3: the orphan of another socket was ended; a daemon answers on ours"
else bad "3: rc=$rc $out"; fi

# (4) stale socket file, no daemon
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
python3 -c "import socket;s=socket.socket(socket.AF_UNIX);s.bind('$work/home/encored.sock')"   # leaves a socket file nobody listens on
out=$(ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && ok "4: a stale socket file was replaced by a daemon" || bad "4: rc=$rc $out"

# (5) a foreign process on a port
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
python3 -c "import socket,time;s=socket.socket();s.bind(('127.0.0.1',19500));s.listen(1);time.sleep(40)" & other=$!
sleep 1
out=$(ensure 2>&1); rc=$?
[ "$rc" != 0 ] && kill -0 "$other" 2>/dev/null && echo "$out" | grep -q "not an Encore daemon" && ok "5: a foreign process on a port is never killed; the call fails clearly" || bad "5: rc=$rc $out"
kill "$other" 2>/dev/null; sleep 1

# (6) a slow start
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
out=$(STUB_DELAY=3 ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && ok "6: a daemon that listens only after 3 s was waited for" || bad "6: rc=$rc $out"

[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
