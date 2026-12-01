#!/usr/bin/env bash
# Proof of machine-lock.sh with the real flock (no Docker, no Encore): `bash apps/academorix/journeys/scripts/ci/__tests__/machine-lock.test.sh`.
# Several "jobs" are several runner temp folders on one lock directory.
# Every check is `<test> && ok ... || bad ...`: ok only prints, so bad runs only when the test failed.
# shellcheck disable=SC2015
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
lock="$here/machine-lock.sh"
work="$(mktemp -d)"
export MACHINE_LOCK_DIR="$work/locks" MACHINE_LOCK_FORCE=1 GITHUB_WORKFLOW=test
mkdir -p "$MACHINE_LOCK_DIR"
fails=0
ok() { echo "ok    $1"; }
bad() { echo "FAIL  $1"; fails=$((fails + 1)); }
job() { # job NAME COMMAND... : run machine-lock.sh as that job
  local name="$1"; shift
  RUNNER_TEMP="$work/$name" GITHUB_JOB="$name" GITHUB_RUN_ID="$name" "$lock" "$@"
}
cleanup() { for j in a b c; do job $j release > /dev/null 2>&1; done; [ -n "${sleeper:-}" ] && kill "$sleeper" 2>/dev/null; rm -rf "$work"; }
trap cleanup EXIT

# ---- the exclusive slot (pilot, e2e)
out="$(job a acquire)"; echo "$out" | grep -q "got the machine's Encore slot" && ok "a free exclusive slot is taken" || bad "a free exclusive slot is taken: $out"
echo "$out" | grep -q "io pressure (before)" && echo "$out" | grep -q "io pressure (after the wait)" && ok "the io pressure is printed before and after the wait" || bad "io pressure lines: $out"
out="$(job a release)"; echo "$out" | grep -q "free again" && echo "$out" | grep -q "io pressure (after)" && ok "release frees it and prints the io pressure after" || bad "release: $out"

job a acquire > /dev/null
( MACHINE_LOCK_WAIT_SEC=60 job b acquire > "$work/b.out" 2>&1; echo "$?" > "$work/b.rc" ) &
waiter=$!
sleep 4
grep -q "waiting for the machine's Encore slot" "$work/b.out" && grep -q "held by: test / a" "$work/b.out" && ok "a waiting job says who holds the exclusive slot" || bad "waiting line: $(cat "$work/b.out")"
[ ! -e "$work/b.rc" ] && ok "the second job waits while the first holds it" || bad "the second job did not wait"
job a release > /dev/null
wait "$waiter"
[ "$(cat "$work/b.rc")" = 0 ] && ok "the second job gets the slot once the first released it" || bad "second job: $(cat "$work/b.out")"
job b release > /dev/null

job a acquire > /dev/null
MACHINE_LOCK_WAIT_SEC=3 job b acquire > "$work/b2.out" 2>&1; rc=$?
[ "$rc" = 1 ] && grep -q "::error::machine lock: .* was not free after" "$work/b2.out" && ok "the wait runs out with an error line" || bad "timeout (rc=$rc): $(cat "$work/b2.out")"
# The holder that gave up is ended with its whole process group: no flock child of it is still blocked on the lock (it
# would take the slot for an instant once the holder frees it).
bpid="$(cat "$work/b/machine-lock/excl/holder.pid" 2>/dev/null)"
sleep 1
left="$( [ -n "$bpid" ] && pgrep -g "$bpid" 2>/dev/null | tr '\n' ' ')"
[ -n "$bpid" ] && [ -z "$left" ] && ok "a wait that runs out ends the holder's whole process group (no blocked flock child)" || bad "processes left in the holder's group $bpid: $left"
job a release > /dev/null
out="$(MACHINE_LOCK_WAIT_SEC=5 job b acquire)"; echo "$out" | grep -q "got the machine's Encore slot" && ok "a timed-out job left no stale holder" || bad "stale holder: $out"
job b release > /dev/null

job a acquire > /dev/null
kill -9 "$(cat "$work/a/machine-lock/excl/holder.pid")" 2>/dev/null
out="$(MACHINE_LOCK_WAIT_SEC=5 job b acquire)"; echo "$out" | grep -q "got the machine's Encore slot" && ok "a killed holder frees the slot" || bad "killed holder: $out"
job b release > /dev/null

# ---- the holder's name is in a file of its own user, readable by the others
job a acquire > /dev/null
info="$MACHINE_LOCK_DIR/academorix-ci-encore.lock.info.$(id -u)"
[ "$(stat -c %a "$info" 2>/dev/null)" = 644 ] && grep -q "test / a" "$info" && ok "the holder's name goes to a file of its user (<slot>.info.<uid>, 644)" || bad "info file: $(ls -l "$MACHINE_LOCK_DIR")"
job a release > /dev/null

# ---- release ends only this job's holder: a pid that is no longer a holder (reused by the system) is left alone
sleep 600 & other=$!
mkdir -p "$work/d/machine-lock/start" && echo "$other" > "$work/d/machine-lock/start/holder.pid"
out="$(job d release)"
if kill -0 "$other" 2>/dev/null; then ok "release leaves a reused pid alone (it is not a holder any more)"; else bad "release killed an unrelated process: $out"; fi
kill "$other" 2>/dev/null; wait "$other" 2>/dev/null

# ---- a slot file that is a symbolic link is refused (a predictable /tmp name another user could plant)
mkdir -p "$work/links" && ln -s "$work/elsewhere" "$work/links/academorix-ci-encore.lock"
out="$(MACHINE_LOCK_DIR="$work/links" MACHINE_LOCK_WAIT_SEC=5 job a acquire 2>&1)"; rc=$?
[ "$rc" = 1 ] && echo "$out" | grep -q "symbolic link" && [ ! -e "$work/elsewhere" ] && ok "a symlinked slot file is refused and nothing is created behind it" || bad "symlink (rc=$rc): $out"
MACHINE_LOCK_DIR="$work/links" job a release > /dev/null

# ---- the holder is tied to the job: it ends with the job's runner worker
sleep 600 & sleeper=$!
MACHINE_LOCK_WORKER_PID="$sleeper" job a acquire > /dev/null
kill "$sleeper"; wait "$sleeper" 2>/dev/null; sleeper=""
out="$(MACHINE_LOCK_WAIT_SEC=15 job b acquire)"; echo "$out" | grep -q "got the machine's Encore slot" && ok "the holder ends with the job's runner worker (no release needed)" || bad "tied to the job: $out"
job b release > /dev/null

# ---- a job cancelled while it waits ends its holder (no queued ghost)
job a acquire > /dev/null
( MACHINE_LOCK_WAIT_SEC=120 job b acquire > "$work/b3.out" 2>&1 ) &
waiter=$!
sleep 3
pkill -TERM -P "$waiter" 2>/dev/null; kill -TERM "$waiter" 2>/dev/null; wait "$waiter" 2>/dev/null
sleep 1
bpid="$(cat "$work/b/machine-lock/excl/holder.pid" 2>/dev/null)"
if [ -n "$bpid" ] && kill -0 "$bpid" 2>/dev/null; then bad "a cancelled waiter left its holder (pid $bpid)"; kill -9 "$bpid" 2>/dev/null; else ok "a job cancelled while waiting ends its holder"; fi
job a release > /dev/null

# ---- the counting START slot (backend shards): 2 at once, held only for the start
export MACHINE_LOCK_START_SLOTS=2
job a acquire-start > /dev/null; job b acquire-start > /dev/null
MACHINE_LOCK_START_WAIT_SEC=3 job c acquire-start > "$work/c.out" 2>&1; rc=$?
[ "$rc" = 1 ] && grep -q "was not free after" "$work/c.out" && ok "two starts at once, the third waits (and times out here)" || bad "third start (rc=$rc): $(cat "$work/c.out")"
job a release > /dev/null
out="$(MACHINE_LOCK_START_WAIT_SEC=15 job c acquire-start)"; echo "$out" | grep -q "got an Encore start slot" && ok "a start slot freed by a release goes to the next job" || bad "freed start slot: $out"
job b release > /dev/null; job c release > /dev/null

MACHINE_LOCK_START_HOLD_SEC=4 job a acquire-start > /dev/null; MACHINE_LOCK_START_HOLD_SEC=4 job b acquire-start > /dev/null
out="$(MACHINE_LOCK_START_HOLD_SEC=4 MACHINE_LOCK_START_WAIT_SEC=30 job c acquire-start)"; echo "$out" | grep -q "got an Encore start slot" && ok "a start slot frees itself after the start hold" || bad "start hold: $out"
job a release > /dev/null; job b release > /dev/null; job c release > /dev/null

# ---- the two kinds do not block each other (shards keep running beside a pilot / e2e job)
job a acquire > /dev/null
out="$(MACHINE_LOCK_START_WAIT_SEC=10 job b acquire-start)"; echo "$out" | grep -q "got an Encore start slot" && ok "a start slot is free while the exclusive slot is held" || bad "start beside exclusive: $out"
job a release > /dev/null; job b release > /dev/null

# ---- a slot file made by another user is opened without creating it (read-only), and a missing one is created
touch "$MACHINE_LOCK_DIR/academorix-ci-encore.lock" && chmod 444 "$MACHINE_LOCK_DIR/academorix-ci-encore.lock"
out="$(MACHINE_LOCK_WAIT_SEC=5 job a acquire)"; echo "$out" | grep -q "got the machine's Encore slot" && ok "an existing slot file is opened read-only (no O_CREAT on a file of another user)" || bad "read-only open: $out"
job a release > /dev/null

# ---- release twice, and with nothing taken, is harmless; a hosted runner takes no slot
job a release > /dev/null; out="$(job a release)"; echo "$out" | grep -q "nothing to release" && ok "release twice is harmless" || bad "release twice: $out"
out="$(RUNNER_ENVIRONMENT=github-hosted MACHINE_LOCK_FORCE='' job a acquire)"; echo "$out" | grep -q "machine of its own" && ok "a hosted runner takes no slot" || bad "hosted: $out"

echo
[ "$fails" -eq 0 ] && echo "machine-lock: all checks passed" || echo "machine-lock: $fails failed"
[ "$fails" -eq 0 ]
