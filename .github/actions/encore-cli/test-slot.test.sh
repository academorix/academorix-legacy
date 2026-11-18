#!/usr/bin/env bash
# Proof of test-slot.sh: at most SLOTS jobs hold a slot at the same time, the others wait and then run, and a slot is
# free again when its job's worker dies without calling release.
#   bash .github/actions/encore-cli/test-slot.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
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
  bash "$here/test-slot.sh" acquire >"$work/n.out" 2>&1; echo $? >"$work/n.rc" )
[ "$(cat "$work/n.rc")" = 0 ] && grep -q "no runner worker found: the slot ends after" "$work/n.out" && ok "5a: no worker found: acquire works and says when the slot ends" || bad "5a: $(cat "$work/n.out")"
sleep 8
( export RUNNER_TEMP="$work/m-tmp" ENCORE_CI_SLOT_STATE="$work/m-state" ENCORE_CI_SLOT_WAIT=3; mkdir -p "$RUNNER_TEMP"; sleep 30 & export ENCORE_CI_WORKER_PID=$!
  bash "$here/test-slot.sh" acquire >"$work/m.out" 2>&1; rc=$?; kill "$ENCORE_CI_WORKER_PID"; exit $rc ) && ok "5b: the slot of a job without a worker is free after the fallback lifetime" || bad "5b: $(cat "$work/m.out")"

[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
