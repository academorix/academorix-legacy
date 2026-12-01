#!/usr/bin/env bash
# Proof of ensure-daemon.sh without the real daemon (the build box's own daemon holds 9400 to 9900): a stub `encore`
# that behaves like the measured real one where it matters: it serves its socket, binds fixed ports (here 19400 and
# 19500) and, when one is taken, keeps serving for a moment and then exits with an error.
#   bash .github/actions/encore-cli/__tests__/ensure-daemon.test.sh
# Cases: (1) no daemon: one is started and answers; a second call changes nothing; (2) eight jobs at the same
# moment: one daemon, every call exits 0; (3) an idle daemon of another socket holds the ports (the second-daemon
# failure): it is ended and a daemon answers on our socket (the checks are plain conjunctions: they fail when a condition
# fails); (4) a stale socket file with no daemon: replaced; (5) a process that is not an Encore daemon on a port is never
# killed, the call fails clearly; (6) a slow start (3 s before it listens) is waited for; (7) a BUSY daemon with a client
# attached (the probe times out) is left alone; (8) an orphan of another socket with a client attached is never ended;
# (9) a stale daemon (install folder gone) is replaced when idle, left alone with a client; (10) a daemon of an older
# version of the check is replaced once; (11) waiters leave the lock queue when a daemon is up; (12) the lock-file cases
# (read-only, unreadable, none); (13 to 21) the later follow-up cases in the file; (22) a WEDGED daemon (accepts, never
# answers, no client) is replaced; (23) a freshly started daemon that gained a client before it owned every port is not
# killed after START_WAIT.
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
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
held = []
pd = float(os.environ.get("STUB_PORT_DELAY", "0"))
if pd:
    u.settimeout(0.2); end = time.time() + pd
    while time.time() < end:
        try: c, _ = u.accept(); held.append(c)
        except OSError: pass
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
if os.environ.get("STUB_BUSY"):
    time.sleep(100000)          # listens, never accepts: a probe times out (a busy daemon)
while True:
    try:
        c, _ = u.accept()
        if os.environ.get("STUB_HOLD"): held.append(c)   # a client stays attached
        else: c.close()
    except OSError: pass
PY
cat >"$work/encore" <<EOF
#!/usr/bin/env bash
case "\$*" in "daemon -f") exec -a encore python3 "$work/stub.py" daemon -f ;; "daemon env") exit 0 ;; esac
EOF
chmod +x "$work/encore"
export ENCORE_BIN="$work/encore" ENCORE_CI_PORTS="19400 19500" ENCORE_CI_LOCK="$work/lock" ENCORE_CI_START_WAIT=15
export STUB_SOCKET="$work/home/encored.sock" ENCORE_CI_SOCKET="$work/home/encored.sock" ENCORE_CI_LOG="$work/home/daemon.log"
export STUB_PORTS="19400 19500" ENCORE_CI_DEAD_PROBES=3 ENCORE_CI_DEAD_GAP=1
export ENCORE_CI_GENERATION=test-gen ENCORE_CI_CLI_VERSION=1.0.0 ENCORE_CI_FAIL_MEMORY=5
# The marker the script writes: generation, the daemon's process id, the CLI version (the test writes it for stubs it starts itself).
mark() { echo "test-gen $1 ${2:-1.0.0}" >"$work/home/ensure-generation"; }
mkdir -p "$work/home"
daemons() { pgrep -f "$work/stub.py" | wc -l; }
ensure() { bash "$here/ensure-daemon.sh"; }

# (1)
out=$(ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && ok "1a: no daemon: one was started ($(echo "$out" | head -1))" || bad "1a: rc=$rc $out"
out=$(ensure 2>&1); [ "$(daemons)" = 1 ] && echo "$out" | grep -q "not touched" && ok "1b: a second call starts nothing" || bad "1b: $out"

# (2)
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/encored.sock.started"
for i in 1 2 3 4 5 6 7 8; do (ensure >"$work/c$i.out" 2>&1; echo $? >"$work/c$i.rc") & done; wait
allok=1; for i in 1 2 3 4 5 6 7 8; do [ "$(cat "$work/c$i.rc")" = 0 ] || allok=0; done
[ "$allok" = 1 ] && ok "2a: eight jobs at once: every call succeeded" || bad "2a"
[ "$(daemons)" = 1 ] && [ "$(wc -l <"$work/home/encored.sock.started")" = 1 ] && ok "2b: exactly one daemon was ever started" || bad "2b: $(daemons) alive, started: $(cat "$work/home/encored.sock.started")"

# (3) an IDLE daemon of ANOTHER socket holds the ports (its socket answers for a moment, then it dies; make it a long-lived orphan)
pkill -f "$work/stub.py"; sleep 1
STUB_SOCKET="$work/other/encored.sock" setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
orphan=$(pgrep -f "$work/stub.py" | head -1)
rm -f "$work/home/encored.sock"
out=$(ensure 2>&1); rc=$?
curl -s --max-time 3 --unix-socket "$work/home/encored.sock" http://localhost/ -o /dev/null; crc=$?
if [ "$rc" = 0 ] && echo "$out" | grep -q "ending idle daemon" && ! kill -0 "$orphan" 2>/dev/null && [ "$(daemons)" = 1 ] && [ "$crc" != 7 ]; then
  ok "3: the idle orphan of another socket was ended; a daemon answers on ours"
else bad "3: rc=$rc crc=$crc orphan-alive=$(kill -0 "$orphan" 2>/dev/null && echo yes || echo no) $out"; fi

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
kill "$other" 2>/dev/null; rm -f "$work/home/ensure-failed"; sleep 1

# (6) a slow start
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
out=$(STUB_DELAY=3 ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && ok "6: a daemon that listens only after 3 s was waited for" || bad "6: rc=$rc $out"

# (7) a busy daemon: it listens but does not answer within 3 s (curl: timeout): never dead, never ended
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
STUB_HOLD=1 setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
busy=$(pgrep -f "$work/stub.py" | head -1)
python3 -c "import socket,time;s=socket.socket(socket.AF_UNIX);s.connect('$work/home/encored.sock');time.sleep(25)" & c7=$!
sleep 1
out=$(ensure 2>&1); rc=$?
[ "$rc" = 0 ] && kill -0 "$busy" 2>/dev/null && echo "$out" | grep -q "not touched" && ok "7: a busy daemon with a client attached (the probe times out) was left alone and counted as alive" || bad "7: rc=$rc $out"
kill "$c7" 2>/dev/null
pkill -f "$work/stub.py"; sleep 1

# (8) an orphan of ANOTHER socket with a client attached: not ended, clear message
rm -f "$work/home/encored.sock"
STUB_SOCKET="$work/held/encored.sock" STUB_HOLD=1 setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
held=$(pgrep -f "$work/stub.py" | head -1)
python3 -c "import socket,time;s=socket.socket(socket.AF_UNIX);s.connect('$work/held/encored.sock');time.sleep(25)" & client=$!
sleep 1
out=$(ensure 2>&1); rc=$?
[ "$rc" != 0 ] && kill -0 "$held" 2>/dev/null && echo "$out" | grep -q "client(s) attached" && ok "8: a daemon with a client attached was never ended; the call failed clearly" || bad "8: rc=$rc held-alive=$(kill -0 "$held" 2>/dev/null && echo yes || echo no) $out"
kill "$client" 2>/dev/null; pkill -f "$work/stub.py"; sleep 1

# (9) a stale daemon (started from an install folder that is gone) is replaced when idle, left alone when a client is attached
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
mkdir -p "$work/inst"
ENCORE_INSTALL="$work/inst" setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
old=$(pgrep -f "$work/stub.py" | head -1); mark "$old"
rm -rf "$work/inst"
out=$(ensure 2>&1); rc=$?
new=$(pgrep -f "$work/stub.py" | head -1)
[ "$rc" = 0 ] && echo "$out" | grep -q "is stale: its install folder" && [ -n "$new" ] && [ "$new" != "$old" ] && ok "9a: an idle daemon whose install folder is gone was replaced" || bad "9a: rc=$rc old=$old new=$new $out"
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
mkdir -p "$work/inst"
ENCORE_INSTALL="$work/inst" STUB_HOLD=1 setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
old=$(pgrep -f "$work/stub.py" | head -1); mark "$old"
python3 -c "import socket,time;s=socket.socket(socket.AF_UNIX);s.connect('$work/home/encored.sock');time.sleep(20)" & client=$!
sleep 1; rm -rf "$work/inst"
out=$(ensure 2>&1); rc=$?
[ "$rc" = 0 ] && kill -0 "$old" 2>/dev/null && echo "$out" | grep -q -E "clients attached: left alone|busy: not touched" && ok "9b: a stale daemon with a client attached was left alone (held connections make it busy, never replaced)" || bad "9b: rc=$rc $out"
kill "$client" 2>/dev/null; pkill -f "$work/stub.py"; sleep 1

# (10) a daemon started before this version of the check (no generation file): replaced once when idle, then left alone
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-generation"
setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
old=$(pgrep -f "$work/stub.py" | head -1)
out=$(ensure 2>&1); rc=$?; new=$(pgrep -f "$work/stub.py" | head -1)
[ "$rc" = 0 ] && echo "$out" | grep -q "not started by this version" && [ "$new" != "$old" ] && [ -f "$work/home/ensure-generation" ] && ok "10a: a daemon of an older version was replaced once" || bad "10a: rc=$rc old=$old new=$new $out"
out=$(ensure 2>&1); again=$(pgrep -f "$work/stub.py" | head -1)
[ "$again" = "$new" ] && echo "$out" | grep -q "not touched" && ok "10b: and then left alone" || bad "10b: $out"

# (11) waiters leave the lock queue as soon as a healthy daemon is up (the lock is held by a slow start elsewhere)
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
( flock -x 9; sleep 14 ) 9>"$work/lock" &
sleep 1
( sleep 3; setsid "$work/encore" daemon -f >/dev/null 2>&1 & sleep 1; mark "$(pgrep -f "$work/stub.py" | head -1)" ) &
start=$SECONDS; out=$(ensure 2>&1); rc=$?; took=$((SECONDS - start))
[ "$rc" = 0 ] && [ "$took" -lt 13 ] && echo "$out" | grep -q "started by another job" && ok "11: a waiter left the queue ${took}s in, while the lock was still held (14 s)" || bad "11: rc=$rc took=$took $out"
pkill -f "$work/stub.py"; sleep 1

# (12) the tool check: a missing tool skips the check, and the annotation starts the line (GitHub reads a command only there)
out=$(ENCORE_CI_TOOLS="ss flock curl no-such-tool-xyz" ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(echo "$out" | head -1 | cut -c1-11)" = "::warning::" ] && echo "$out" | grep -q "no-such-tool-xyz is missing" && ok "12: a missing tool skips the check; the ::warning:: starts the line" || bad "12: rc=$rc $out"

# (13) the version reason: a daemon started by another CLI version, idle, is replaced (no `encore version` is run)
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
old=$(pgrep -f "$work/stub.py" | head -1); mark "$old" 0.9.0
out=$(ensure 2>&1); rc=$?; new=$(pgrep -f "$work/stub.py" | head -1)
[ "$rc" = 0 ] && echo "$out" | grep -q "started by CLI 0.9.0, this job pins 1.0.0" && [ "$new" != "$old" ] && ok "13: a daemon of another CLI version was replaced when idle" || bad "13: rc=$rc old=$old new=$new $out"
grep -q " 1.0.0$" "$work/home/ensure-generation" && ok "13b: the marker names the version" || bad "13b: $(cat "$work/home/ensure-generation")"

# (14) the pid reason: the marker names another process (a CLI call started the daemon after ours died)
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
old=$(pgrep -f "$work/stub.py" | head -1); mark 999999
out=$(ensure 2>&1); rc=$?; new=$(pgrep -f "$work/stub.py" | head -1)
[ "$rc" = 0 ] && echo "$out" | grep -q "not the one this check started" && [ "$new" != "$old" ] && ok "14: a daemon the marker does not name was replaced when idle" || bad "14: rc=$rc old=$old new=$new $out"

# (15) M1: a stale daemon gains a client between the check and the start: the job goes on with it, exit 0
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
old=$(pgrep -f "$work/stub.py" | head -1); mark "$old" 0.9.0
echo "0 1" >"$work/attached.seq"
out=$(ENCORE_CI_TEST_ATTACHED_FILE="$work/attached.seq" ensure 2>&1); rc=$?
[ "$rc" = 0 ] && kill -0 "$old" 2>/dev/null && echo "$out" | grep -q "gained clients while we looked: left alone" && ok "15: a client that attached between the two checks did not fail the job" || bad "15: rc=$rc $out"

# (16) a failed start leaves a note: the next job fails at once (does not try for minutes), and the note ages out
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-generation"
printf '%s\n%s\n' "$(date +%s)" "start failed (code 1); test" >"$work/home/ensure-failed"
python3 -c "import socket,time;s=socket.socket();s.bind(('127.0.0.1',19400));s.listen(1);time.sleep(30)" & blocker=$!
( flock -x 9; sleep 12 ) 9>"$work/lock" &
sleep 1
start=$SECONDS; out=$(ENCORE_CI_FAIL_MEMORY=60 ensure 2>&1); rc=$?; took=$((SECONDS - start))
[ "$rc" != 0 ] && [ "$took" -lt 10 ] && echo "$out" | grep -q "an earlier job could not start the daemon" && ok "16a: a job that found a fresh failure note failed in ${took}s, not after a queue" || bad "16a: rc=$rc took=$took $out"
echo "$out" | head -1 | grep -q "^::error::" && ok "16b: the ::error:: starts the line" || bad "16b: $(echo "$out" | head -2)"
kill "$blocker" 2>/dev/null; rm -f "$work/home/ensure-failed"; sleep 1

# (17) the lock file of another runner user (box 2: three users share /tmp, fs.protected_regular=2 refuses O_CREAT on
# a file another user owns). The test cannot become another user; it models the two ways that file can look to us:
# (17a) read-only (mode 444): a read-only descriptor is enough for flock, nothing is created or written.
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-generation"
ro="$work/readonly.lock"; : >"$ro"; chmod 444 "$ro"
out=$(ENCORE_CI_LOCK="$ro" ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && ! echo "$out" | grep -q "cannot open the lock" && ok "17a: a read-only lock file was opened without creating it; a daemon was started" || bad "17a: rc=$rc $out"
# (17b) not even readable (mode 000): reported with file, owner, mode and user; a lock file of our own is used; the job goes on.
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-generation"
nr="$work/unreadable.lock"; : >"$nr"; chmod 000 "$nr"
out=$(ENCORE_CI_LOCK="$nr" ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && echo "$out" | grep -q "cannot open the lock $nr owner $(id -un):$(id -gn) mode 0, running as $(id -un)" && [ -f "$nr.$(id -u)" ] && ok "17b: an unreadable lock was reported (file, owner, mode, user) and replaced by a lock of this user" || bad "17b: rc=$rc $out"
# (17c) no lock can be opened at all: fails at once with the reason, not after a wait loop.
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-generation"
start=$SECONDS; out=$(ENCORE_CI_LOCK="/nonexistent/dir/encore.lock" ensure 2>&1); rc=$?; took=$((SECONDS - start))
[ "$rc" != 0 ] && [ "$took" -lt 5 ] && echo "$out" | grep -q "cannot open the lock file" && ok "17c: no usable lock path failed in ${took}s with the reason (it used to loop: 'no lock after 900 s' in 43 ms)" || bad "17c: rc=$rc took=$took $out"
chmod 600 "$nr" 2>/dev/null; pkill -f "$work/stub.py"; sleep 1

# (18) M6: two users both find no lock file; the loser of the creation finds it there and opens it read-only before it
# falls back to a lock of its own (the hook makes the creation lose)
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-generation" "$work/m6.lock" "$work/m6.lock.$(id -u)"
out=$(ENCORE_CI_TEST_LOSE_CREATE=1 ENCORE_CI_LOCK="$work/m6.lock" ensure 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(daemons)" = 1 ] && ! echo "$out" | grep -q "cannot open the lock" && [ ! -e "$work/m6.lock.$(id -u)" ] && ok "18: the loser of the lock creation opened the winner's file read-only (no own-lock fallback, no warning)" || bad "18: rc=$rc $out"
chmod 600 "$work/m6.lock" 2>/dev/null; pkill -f "$work/stub.py"; sleep 1
# (19) the previous daemon's logs are kept (.1 newest, .2, .3: three) when a new daemon starts, not overwritten
rm -f "$work/home/daemon.log"* "$work/home/ensure-failed"
for n in A B C D; do
  pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"
  echo "log-$n" >"$work/home/daemon.log"; echo "start-$n" >"$work/home/daemon.log.start"
  ensure >/dev/null 2>&1
done
l1=$(cat "$work/home/daemon.log.1" 2>/dev/null); l2=$(cat "$work/home/daemon.log.2" 2>/dev/null); l3=$(cat "$work/home/daemon.log.3" 2>/dev/null)
s1=$(cat "$work/home/daemon.log.start.1" 2>/dev/null)
[ "$l1" = log-D ] && [ "$l2" = log-C ] && [ "$l3" = log-B ] && [ ! -e "$work/home/daemon.log.4" ] && [ "$s1" = start-D ] && ok "19: after four starts the logs of the last three daemons are kept (.1 D, .2 C, .3 B; A is gone; .start rotated too)" || bad "19: .1=$l1 .2=$l2 .3=$l3 start.1=$s1"

# (20) daemon-state.sh names the socket's inode and the daemon's process id; it never fails
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock"; ensure >/dev/null 2>&1
out=$(ENCORE_CI_STATE_PORT=19500 bash "$here/daemon-state.sh" start 2>&1); rc=$?
pid=$(pgrep -f "$work/stub.py" | head -1)
[ "$rc" = 0 ] && echo "$out" | grep -q "daemon-state start: socket $work/home/encored.sock inode [0-9]*, daemon pid $pid," && ok "20: daemon-state names the socket inode and the daemon pid" || bad "20: rc=$rc pid=$pid $out"
rm -f "$work/home/encored.sock"; pkill -f "$work/stub.py"; sleep 1
out=$(ENCORE_CI_STATE_PORT=19500 bash "$here/daemon-state.sh" end 2>&1); rc=$?
[ "$rc" = 0 ] && echo "$out" | grep -q "inode none, daemon pid none" && ok "20b: with no daemon it says so and still exits 0" || bad "20b: rc=$rc $out"

# (15) the daemon is started WITHOUT the job's RUNNER_TRACKING_ID (the runner kills a job's leftovers by that variable)
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-generation" "$work/home/ensure-failed"
out=$(RUNNER_TRACKING_ID=github_test_job ensure 2>&1); rc=$?
dpid=$(pgrep -f "$work/stub.py" | head -1)
has=$(tr '\0' '\n' </proc/$dpid/environ 2>/dev/null | grep -c '^RUNNER_TRACKING_ID=')
RUNNER_TRACKING_ID=github_test_job setsid sleep 30 & sib=$!; sleep 0.3
sibhas=$(tr '\0' '\n' </proc/$sib/environ 2>/dev/null | grep -c '^RUNNER_TRACKING_ID=github_test_job')
kill "$sib" 2>/dev/null
[ "$rc" = 0 ] && [ -n "$dpid" ] && [ "$has" = 0 ] && [ "$sibhas" = 1 ] && ok "15: the daemon started by ensure carries no RUNNER_TRACKING_ID (a sibling started the same way does)" || bad "15: rc=$rc dpid=$dpid has=$has sibling=$sibhas $out"
pkill -f "$work/stub.py"; sleep 1

# (22) a WEDGED daemon: it accepts connections, never answers and no client is attached: replaced after the probes, not counted alive forever
pkill -f "$work/stub.py"; sleep 1; rm -f "$work/home/encored.sock" "$work/home/ensure-failed"
STUB_BUSY=1 setsid "$work/encore" daemon -f >/dev/null 2>&1 &
sleep 1.5
wpid=$(pgrep -f "$work/stub.py" | head -1)
out=$(ENCORE_CI_WEDGED_PROBES=3 ENCORE_CI_WEDGED_GAP=1 ensure 2>&1); rc=$?
npid=$(pgrep -f "$work/stub.py" | head -1)
curl -s --max-time 3 --unix-socket "$work/home/encored.sock" http://localhost/ -o /dev/null; crc=$?
[ "$rc" = 0 ] && echo "$out" | grep -q "wedged" && [ -n "$npid" ] && [ "$npid" != "$wpid" ] && [ "$crc" != 28 ] && [ "$crc" != 7 ] && ok "22: a wedged daemon (no answer, no client) was replaced by one that answers" || bad "22: rc=$rc crc=$crc old=$wpid new=$npid $out"
pkill -f "$work/stub.py"; sleep 1

# (23) a freshly started daemon that gained a client before it owned every port is NOT killed after START_WAIT
rm -f "$work/home/encored.sock" "$work/home/ensure-generation" "$work/home/ensure-failed"
# the client waits for the socket to exist (the start is preceded by the dead probes), then stays attached
python3 -c "
import os,socket,time
p='$work/home/encored.sock'
t=time.time()
while not os.path.exists(p) and time.time()-t<30: time.sleep(0.1)
s=socket.socket(socket.AF_UNIX); s.connect(p); time.sleep(25)" & c23=$!
out=$(STUB_PORT_DELAY=9 ENCORE_CI_START_WAIT=3 ENCORE_CI_PROBE_TIMEOUT=1 ensure 2>&1); rc=$?
fpid=$(pgrep -f "$work/stub.py" | head -1)
[ "$rc" = 0 ] && [ -n "$fpid" ] && echo "$out" | grep -q "client(s) attached: left alone" && ok "23: a daemon with a client attached was not killed after START_WAIT (it owned the ports later)" || bad "23: rc=$rc pid=$fpid $out"
kill "$c23" 2>/dev/null; pkill -f "$work/stub.py"; sleep 1

[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
