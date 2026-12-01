#!/usr/bin/env bash
# Proof of test-slot.sh: at most SLOTS jobs hold a slot at the same time, the others wait and then run, and a slot is
# free again when its job's worker dies without calling release.
#   bash .github/actions/encore-cli/__tests__/test-slot.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/ts.XXXXXX)
trap 'pkill -f "$work" 2>/dev/null; rm -rf "$work"' EXIT
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }
export ENCORE_CI_SLOT_DIR="$work" ENCORE_CI_SLOTS=2

job() { # job <name> <seconds the job runs>
  local n=$1 secs=$2
  (
    export RUNNER_TEMP="$work/$n-tmp"; mkdir -p "$RUNNER_TEMP"
    export ENCORE_CI_SLOT_STATE="$work/$n-state"
    sleep "$((secs + 60))" & # the job's "runner worker": it ends with the job
    export ENCORE_CI_WORKER_PID=$!
    bash "$here/test-slot.sh" acquire >"$work/$n.out" 2>&1 || { echo "$n failed" >>"$work/failed"; exit 1; }
    echo "$(date +%s.%N) + $n" >>"$work/events"
    sleep "$secs"
    echo "$(date +%s.%N) - $n" >>"$work/events"
    kill "$ENCORE_CI_WORKER_PID"
  )
}

# (1) five jobs at once, two slots
for n in a b c d e; do job $n 3 & done; wait
[ ! -e "$work/failed" ] && [ "$(grep -c ' + ' "$work/events")" = 5 ] && ok "1a: all five jobs got a slot and ran" || bad "1a: $(cat "$work/failed" 2>/dev/null) $(wc -l <"$work/events")"
max=$(sort -n "$work/events" | awk '{ if ($2=="+") c++; else c--; if (c>m) m=c } END { print m }')
[ "$max" -le 2 ] && ok "1b: never more than 2 at the same time (max seen: $max)" || bad "1b: max $max"
[ "$max" = 2 ] && ok "1c: both slots were used (the others waited, not one at a time)" || bad "1c: max $max"

# (2) a job whose worker dies without release frees its slot
rm -f "$work/events" "$work/failed"
export ENCORE_CI_SLOTS=1
( export RUNNER_TEMP="$work/x-tmp" ENCORE_CI_SLOT_STATE="$work/x-state"; mkdir -p "$RUNNER_TEMP"
  sleep 300 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/x.out" 2>&1; echo $ENCORE_CI_WORKER_PID >"$work/x.pid" )
kill "$(cat "$work/x.pid")"; sleep 4
( export RUNNER_TEMP="$work/y-tmp" ENCORE_CI_SLOT_STATE="$work/y-state" ENCORE_CI_SLOT_WAIT=10; mkdir -p "$RUNNER_TEMP"
  sleep 60 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/y.out" 2>&1; rc=$?; kill "$ENCORE_CI_WORKER_PID"; exit $rc ) \
  && ok "2: the slot of a dead worker was free for the next job" || bad "2: $(cat "$work/y.out")"

# (3) with one slot taken and a short wait the next job fails clearly
( export RUNNER_TEMP="$work/p-tmp" ENCORE_CI_SLOT_STATE="$work/p-state"; mkdir -p "$RUNNER_TEMP"
  sleep 40 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/p.out" 2>&1; echo $ENCORE_CI_WORKER_PID >"$work/p.pid" )
( export RUNNER_TEMP="$work/q-tmp" ENCORE_CI_SLOT_STATE="$work/q-state" ENCORE_CI_SLOT_WAIT=4; mkdir -p "$RUNNER_TEMP"
  sleep 30 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/q.out" 2>&1; rc=$?; kill "$ENCORE_CI_WORKER_PID"; exit $rc ); rc=$?
[ "$rc" != 0 ] && grep -q "no free slot" "$work/q.out" && ok "3: a full machine makes the waiting job fail with a clear message after its wait" || bad "3: rc=$rc $(cat "$work/q.out")"
kill "$(cat "$work/p.pid")" 2>/dev/null

# (4) a holder that cannot take a slot or dies before it reports: the job fails at once, not after the wait
( export RUNNER_TEMP="$work/h-tmp" ENCORE_CI_SLOT_STATE="$work/h-state" ENCORE_CI_SLOT_DIR="/nonexistent/slots" ENCORE_CI_SLOT_WAIT=600; mkdir -p "$RUNNER_TEMP"
  sleep 60 & export ENCORE_CI_WORKER_PID=$!
  start=$SECONDS; bash "$here/test-slot.sh" acquire >"$work/h.out" 2>&1; rc=$?; took=$((SECONDS - start)); kill "$ENCORE_CI_WORKER_PID"
  echo "$rc $took" >"$work/h.res" )
read -r hrc htook <"$work/h.res"
[ "$hrc" != 0 ] && [ "$htook" -lt 15 ] && grep -q -E "holder died before it reported|cannot open" "$work/h.out" && ok "4: a holder that died before reporting failed the job in ${htook}s (wait was 600 s)" || bad "4: rc=$hrc took=$htook $(cat "$work/h.out")"

# (5) no runner process found: the slot is held for the short fallback lifetime, never hours
( export RUNNER_TEMP="$work/n-tmp" ENCORE_CI_SLOT_STATE="$work/n-state" ENCORE_CI_NO_WORKER_LIFETIME=5; mkdir -p "$RUNNER_TEMP"
  unset ENCORE_CI_WORKER_PID
  export ENCORE_CI_WORKER_SEARCH=off   # on a real runner the walk would find the real Runner.Worker (follow-up 12)
  bash "$here/test-slot.sh" acquire >"$work/n.out" 2>&1; echo $? >"$work/n.rc" )
[ "$(cat "$work/n.rc")" = 0 ] && grep -q "no runner worker found: the slot ends after" "$work/n.out" && ok "5a: no worker found: acquire works and says when the slot ends" || bad "5a: $(cat "$work/n.out")"
sleep 8
( export RUNNER_TEMP="$work/m-tmp" ENCORE_CI_SLOT_STATE="$work/m-state" ENCORE_CI_SLOT_WAIT=3; mkdir -p "$RUNNER_TEMP"; sleep 30 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/m.out" 2>&1; rc=$?; kill "$ENCORE_CI_WORKER_PID"; exit $rc ) && ok "5b: the slot of a job without a worker is free after the fallback lifetime" || bad "5b: $(cat "$work/m.out")"

# (6) slot files of another runner user (box 2: three users share a sticky /tmp with fs.protected_regular=2). The test cannot
# become another user; it models the two ways such a file can look to us. (6a) an existing slot file we can only read
# (mode 444) is opened without creating it: a read-only descriptor is enough for flock.
sd="$work/slots6"; mkdir -p "$sd"; : >"$sd/encore-ci-slot.1"; chmod 444 "$sd/encore-ci-slot.1"
( export ENCORE_CI_SLOT_DIR="$sd" ENCORE_CI_SLOTS=1 RUNNER_TEMP="$work/s6a-tmp" ENCORE_CI_SLOT_STATE="$work/s6a-state"; mkdir -p "$RUNNER_TEMP"
  sleep 30 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/s6a.out" 2>&1; rc=$?; kill "$ENCORE_CI_WORKER_PID"; exit $rc ) \
  && grep -q "slot 1 of 1" "$work/s6a.out" && ok "6a: a read-only slot file was opened without creating it" || bad "6a: $(cat "$work/s6a.out")"
# (6b) a slot file we cannot open at all (mode 000) moves on to the next slot.
sd="$work/slots6b"; mkdir -p "$sd"; : >"$sd/encore-ci-slot.1"; chmod 000 "$sd/encore-ci-slot.1"
( export ENCORE_CI_SLOT_DIR="$sd" ENCORE_CI_SLOTS=2 RUNNER_TEMP="$work/s6b-tmp" ENCORE_CI_SLOT_STATE="$work/s6b-state"; mkdir -p "$RUNNER_TEMP"
  sleep 30 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/s6b.out" 2>&1; rc=$?; kill "$ENCORE_CI_WORKER_PID"; exit $rc ) \
  && grep -q "slot 2 of 2" "$work/s6b.out" && ok "6b: an unopenable slot file moved on to the next slot" || bad "6b: $(cat "$work/s6b.out")"
# (6c) no slot file can be opened: fails at once, naming the file, owner, mode and user (not a guess at memory).
sd="$work/slots6c"; mkdir -p "$sd"; : >"$sd/encore-ci-slot.1"; chmod 000 "$sd/encore-ci-slot.1"
( export ENCORE_CI_SLOT_DIR="$sd" ENCORE_CI_SLOTS=1 ENCORE_CI_SLOT_WAIT=600 RUNNER_TEMP="$work/s6c-tmp" ENCORE_CI_SLOT_STATE="$work/s6c-state"; mkdir -p "$RUNNER_TEMP"
  sleep 60 & export ENCORE_CI_WORKER_PID=$!
  start=$SECONDS; bash "$here/test-slot.sh" acquire >"$work/s6c.out" 2>&1; rc=$?; took=$((SECONDS - start)); kill "$ENCORE_CI_WORKER_PID"
  echo "$rc $took" >"$work/s6c.res" )
read -r crc ctook <"$work/s6c.res"
[ "$crc" != 0 ] && [ "$ctook" -lt 15 ] && grep -q "cannot open any slot file" "$work/s6c.out" && grep -q "owner $(id -un):$(id -gn) mode 0, running as $(id -un)" "$work/s6c.out" && ok "6c: no openable slot file failed in ${ctook}s with file, owner, mode and user" || bad "6c: rc=$crc took=$ctook $(cat "$work/s6c.out")"
chmod 600 "$work/slots6b/encore-ci-slot.1" "$work/slots6c/encore-ci-slot.1" 2>/dev/null

# (7) find_worker: the walk up the parent chain finds a process named Runner.Worker, and the holder ends with it (follow-up 11).
# A symlink named Runner.Worker to bash gives the process that name (comm is the file name that was executed).
ln -s "$(command -v bash)" "$work/Runner.Worker"
sd="$work/slots7"; mkdir -p "$sd"
cat >"$work/job7.sh" <<EOS
export ENCORE_CI_SLOT_DIR="$sd" ENCORE_CI_SLOTS=1 RUNNER_TEMP="$work/s7-tmp" ENCORE_CI_SLOT_STATE="$work/s7-state"
unset ENCORE_CI_WORKER_PID ENCORE_CI_WORKER_SEARCH
mkdir -p "\$RUNNER_TEMP"
bash "$here/test-slot.sh" acquire >"$work/s7.out" 2>&1
echo \$? >"$work/s7.rc"
sleep 3
EOS
"$work/Runner.Worker" "$work/job7.sh" & w7=$!
sleep 2
[ "$(cat "$work/s7.rc" 2>/dev/null)" = 0 ] && grep -q "slot 1 of 1" "$work/s7.out" && ! grep -q "no runner worker found" "$work/s7.out" && ok "7a: find_worker found the parent named Runner.Worker (no 'no runner worker found')" || bad "7a: $(cat "$work/s7.out" 2>/dev/null)"
wait "$w7" 2>/dev/null; sleep 4
# the "worker" has ended: its holder has ended with it, so the slot is free again
( export ENCORE_CI_SLOT_DIR="$sd" ENCORE_CI_SLOTS=1 RUNNER_TEMP="$work/s7b-tmp" ENCORE_CI_SLOT_STATE="$work/s7b-state" ENCORE_CI_SLOT_WAIT=4 ENCORE_CI_WORKER_SEARCH=off; mkdir -p "$RUNNER_TEMP"
  sleep 30 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/s7b.out" 2>&1; rc=$?; kill "$ENCORE_CI_WORKER_PID"; exit $rc ) \
  && ok "7b: the holder ended with its Runner.Worker: the slot was free for the next job" || bad "7b: $(cat "$work/s7b.out")"

# (8) a cancelled job's holder leaves the wait loop at once (follow-up 19): the slot is taken, a second job starts waiting, its
# worker dies, and its holder ends well before the 600 s wait
sd="$work/slots8"; mkdir -p "$sd"
( export ENCORE_CI_SLOT_DIR="$sd" ENCORE_CI_SLOTS=1 RUNNER_TEMP="$work/s8a-tmp" ENCORE_CI_SLOT_STATE="$work/s8a-state" ENCORE_CI_WORKER_SEARCH=off; mkdir -p "$RUNNER_TEMP"
  sleep 40 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/s8a.out" 2>&1; echo $ENCORE_CI_WORKER_PID >"$work/s8a.pid" )
( export ENCORE_CI_SLOT_DIR="$sd" ENCORE_CI_SLOTS=1 ENCORE_CI_SLOT_WAIT=600 RUNNER_TEMP="$work/s8b-tmp" ENCORE_CI_SLOT_STATE="$work/s8b-state" ENCORE_CI_WORKER_SEARCH=off; mkdir -p "$RUNNER_TEMP"
  sleep 3 & export ENCORE_CI_WORKER_PID=$!   # this job is "cancelled" after 3 s
  start=$SECONDS; bash "$here/test-slot.sh" acquire >"$work/s8b.out" 2>&1; rc=$?; echo "$rc $((SECONDS - start))" >"$work/s8b.res" )
read -r brc btook <"$work/s8b.res"
[ "$brc" != 0 ] && [ "$btook" -lt 15 ] && grep -q "runner worker ended while waiting" "$work/s8b.out" && ok "8: the cancelled job's holder left the wait loop after ${btook}s (the wait was 600 s)" || bad "8: rc=$brc took=$btook $(cat "$work/s8b.out")"
kill "$(cat "$work/s8a.pid")" 2>/dev/null

[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
