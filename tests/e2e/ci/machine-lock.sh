#!/usr/bin/env bash
# Machine-wide slots for CI jobs that start Encore, on a machine several runners share.
#
#   machine-lock.sh acquire         EXCLUSIVE slot (the full-checks pilot): one job per machine at a time; waits up to
#                                   MACHINE_LOCK_WAIT_MIN minutes (default 120, longer than the longest holder, about
#                                   100); kept until the job's runner worker ends or `release`
#   machine-lock.sh acquire-start   COUNTING START slot (the backend test shards): at most MACHINE_LOCK_START_SLOTS
#                                   (default 2) Encore starts per machine at once; held only for the start, then freed
#                                   by itself after MACHINE_LOCK_START_HOLD_SEC seconds (default 120); waits up to
#                                   MACHINE_LOCK_START_WAIT_SEC (default 1500) seconds. It does NOT queue behind the
#                                   exclusive slot and does not block it: the shards keep running in parallel
#   machine-lock.sh release         give the slots of this job back now (also prints the io pressure after); safe twice
#   machine-lock.sh pressure [WHAT] print the machine's disk (io) pressure: `some avg10 / avg60` from /proc/pressure/io
#
# Who takes what: full-checks.yml's pilot takes the exclusive slot, backend.yml's shards a start slot. e2e.yml's jobs run
# on GitHub-hosted ubuntu-latest (ACA-2112) and take nothing; a job that moves back to our machines and starts `encore run`
# for its whole length takes `acquire` like the pilot.
#
# Why: on the self-hosted runners several jobs start `encore run` / `encore test` at once; Encore creates a Postgres
# container per run and, with the disk saturated (io pressure some avg10=66 on academorix-ci-4, train 14 shard 5/24), the
# host killed it ("could not start sql database as docker container: signal: killed", trains 13 and 14). Every acquire and
# the release print the io pressure, so the effect is measured in the job log, before and after.
#
# How: a step cannot hold a flock after it ends, so `acquire` starts a holder process in its own session (this script
# again, `_holder`; the session's process group is the holder and its flock child): it takes the flock (blocking for the
# exclusive slot, polling the slot files for the counting one), writes a ready file and waits. The kernel frees the lock
# when the holder dies. The holder is TIED TO THE JOB: it ends with the job's Runner.Worker process (finished, failed,
# cancelled or crashed), on `release`, after the start hold, or at the latest after a cap (MACHINE_LOCK_HOLD_MAX_MIN,
# default 150 minutes with the worker known, 90 when the runner process cannot be found), so no slot stays taken. The cap
# is longer than a waiter's 120 minutes on purpose (the worker tie is the real bound): a waiter behind two long holders in
# a row runs out and says "run this job again". Ending a holder (a wait that runs out, a cancel while waiting, `release`)
# ends its whole process group, so no flock child that was still blocked takes the lock after it; `release` ends a pid only
# while it is still this job's holder (a holder that ended by itself after the start hold may have its pid reused).
#
# Files: a slot file that exists is opened WITHOUT creating it (a read-only descriptor is enough for flock): a file made by
# another runner user cannot be opened with O_CREAT in a sticky /tmp with fs.protected_regular=2 (what
# .github/actions/encore-cli/test-slot.sh found on box 2). It is created only when absent (mode 666, so the other runner
# users can open it). A slot file that is a symbolic link is refused (a predictable /tmp name another local user could
# plant). The holder's name for the waiters' lines goes to a file of its own user (<slot>.info.<uid>, mode 644; the newest
# one is the holder): one shared info file could not be rewritten by another runner user for the same reason. A job
# cancelled while it waits ends its holder too (a trap). Use `release` in a final step with `if: always()`.
#
# Only on a self-hosted runner: a GitHub-hosted runner is a machine of its own and the script does nothing there
# (MACHINE_LOCK_FORCE=1 takes the slot anyway: the test). Environment: MACHINE_LOCK_DIR (/tmp), MACHINE_LOCK_WAIT_MIN,
# MACHINE_LOCK_WAIT_SEC (overrides the minutes: the test), MACHINE_LOCK_START_SLOTS, MACHINE_LOCK_START_HOLD_SEC,
# MACHINE_LOCK_START_WAIT_SEC, MACHINE_LOCK_HOLD_MAX_MIN, MACHINE_LOCK_WORKER_PID (the pid to watch: the test),
# RUNNER_TEMP (state folder).
set -uo pipefail

DIR="${MACHINE_LOCK_DIR:-/tmp}"
EXCL="$DIR/academorix-ci-encore.lock"
START_SLOTS="${MACHINE_LOCK_START_SLOTS:-2}"
START_PREFIX="$DIR/academorix-ci-encore-start"
EXCL_WAIT_SEC="${MACHINE_LOCK_WAIT_SEC:-$((${MACHINE_LOCK_WAIT_MIN:-120} * 60))}"
START_WAIT_SEC="${MACHINE_LOCK_START_WAIT_SEC:-1500}"
START_HOLD_SEC="${MACHINE_LOCK_START_HOLD_SEC:-120}"
CAP_MIN="${MACHINE_LOCK_HOLD_MAX_MIN:-}"
STATE_ROOT="${RUNNER_TEMP:-/tmp}/machine-lock"
WHO="${GITHUB_WORKFLOW:-?} / ${GITHUB_JOB:-?} (run ${GITHUB_RUN_ID:-?}, ${RUNNER_NAME:-$(hostname)})"

hosted() { [ "${RUNNER_ENVIRONMENT:-self-hosted}" = "github-hosted" ] && [ "${MACHINE_LOCK_FORCE:-}" != 1 ]; }
log() { echo "machine lock: $*"; }

pressure() {
  local what="${1:-now}" p
  if [ -r /proc/pressure/io ]; then
    p="$(awk '/^some/ {printf "%s %s", $2, $3}' /proc/pressure/io)"
    log "io pressure ($what): some ${p:-unavailable}"
  else
    log "io pressure ($what): unavailable on this kernel"
  fi
}

find_worker() {
  if [ -n "${MACHINE_LOCK_WORKER_PID:-}" ]; then echo "$MACHINE_LOCK_WORKER_PID"; return; fi
  local pid=$$ comm
  while [ "$pid" -gt 1 ]; do
    comm="$(cat "/proc/$pid/comm" 2>/dev/null)"
    case "$comm" in Runner.Worker*) echo "$pid"; return ;; esac
    pid="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')"
    [ -n "$pid" ] || return
  done
}

# Open a slot file on fd 9 without creating it when it exists (see the header). 3 = a symbolic link (refused), 2 = this
# user cannot open it at all.
open_slot() {
  local f="$1"
  [ -L "$f" ] && return 3
  if [ -e "$f" ]; then
    { exec 9<"$f"; } 2>/dev/null || return 2
  else
    { exec 9>"$f"; } 2>/dev/null || return 2
    chmod 666 "$f" 2>/dev/null || true
  fi
}

# The holder's name for the waiters, in a file of this user (see the header). Never fails the holder.
write_info() {
  local f
  f="$1.info.$(id -u)"
  [ -L "$f" ] && return 0
  (umask 022 && printf '%s\n' "$WHO" > "$f") 2>/dev/null || true
}

# The newest holder name written for a slot file (any user), or "unknown".
info_of() {
  local f newest=""
  for f in "$1".info.*; do
    if [ ! -f "$f" ] || [ -L "$f" ]; then continue; fi
    if [ -z "$newest" ] || [ "$f" -nt "$newest" ]; then newest="$f"; fi
  done
  if [ -n "$newest" ]; then cat "$newest" 2>/dev/null || echo unknown; else echo unknown; fi
}

# The holder (a detached copy of this script): _holder KIND STATE WORKER CAP_SEC HOLD_SEC
holder() {
  local kind="$1" state="$2" worker="$3" cap="$4" hold="$5" k rc openable got="" end started
  umask 000
  if [ "$kind" = excl ]; then
    open_slot "$EXCL"; rc=$?
    if [ "$rc" -eq 3 ]; then echo "$EXCL is a symbolic link: refused (remove it on the machine)" > "$state/failed"; return 1; fi
    if [ "$rc" -ne 0 ]; then echo "cannot open $EXCL as $(id -un) (owner $(stat -c '%U' "$EXCL" 2>/dev/null || echo '?'))" > "$state/failed"; return 1; fi
    flock -x 9 || { echo "flock failed" > "$state/failed"; return 1; }
    write_info "$EXCL"
  else
    while [ -z "$got" ]; do
      openable=0
      for k in $(seq 1 "$START_SLOTS"); do
        open_slot "$START_PREFIX.$k" || continue
        openable=$((openable + 1))
        if flock -n 9; then got="$k"; break; fi
        exec 9>&-
      done
      if [ "$openable" -eq 0 ]; then echo "cannot open any start slot file under $DIR as $(id -un) (or each is a symbolic link)" > "$state/failed"; return 1; fi
      [ -n "$got" ] || sleep 2
    done
    write_info "$START_PREFIX.$got"
  fi
  if [ "$kind" = excl ]; then echo "exclusive" > "$state/ready"; else echo "$got of ${START_SLOTS}" > "$state/ready"; fi
  started=$SECONDS
  end=$((started + cap))
  [ "$hold" -gt 0 ] && [ "$((started + hold))" -lt "$end" ] && end=$((started + hold))
  # fds closed for the sleeps: a killed holder must not leave its lock to a child
  while [ "$SECONDS" -lt "$end" ] && [ ! -e "$state/release" ]; do
    if [ -n "$worker" ] && ! kill -0 "$worker" 2>/dev/null; then break; fi
    sleep 2 9<&-
  done
}

# Is PID still the holder of STATE (and not a pid the system gave to another process since)?
is_holder() {
  local pid="$1" state="$2" args
  kill -0 "$pid" 2>/dev/null || return 1
  args="$(ps -ww -o args= -p "$pid" 2>/dev/null)" || return 1
  case "$args" in *" _holder "*" $state "*) return 0 ;; *) return 1 ;; esac
}

# End the holder PID and its process group (its flock child too). SIG defaults to TERM.
end_holder() {
  local pid="$1" sig="${2:-TERM}"
  kill "-$sig" -- "-$pid" 2>/dev/null || kill "-$sig" "$pid" 2>/dev/null || true
}

start_infos() {
  local k out=""
  for k in $(seq 1 "$START_SLOTS"); do out="${out:+$out / }$(info_of "$START_PREFIX.$k")"; done
  echo "$out"
}

cmd_acquire() { # cmd_acquire KIND
  local kind="$1" pid worker state waited=0 last=-1 started=$SECONDS wait_sec cap_sec what
  if hosted; then log "a GitHub-hosted runner is a machine of its own, nothing to wait for"; return 0; fi
  state="$STATE_ROOT/$kind"
  mkdir -p "$state"
  rm -f "$state/ready" "$state/failed" "$state/release" "$state/holder.pid"
  worker="$(find_worker || true)"
  if [ "$kind" = excl ]; then
    wait_sec="$EXCL_WAIT_SEC"; what="the machine's Encore slot (exclusive)"
  else
    wait_sec="$START_WAIT_SEC"; what="an Encore start slot (${START_SLOTS} per machine)"
  fi
  cap_sec=$((${CAP_MIN:-$([ -n "$worker" ] && echo 150 || echo 90)} * 60))
  pressure "before"
  setsid bash "$0" _holder "$kind" "$state" "$worker" "$cap_sec" "$([ "$kind" = start ] && echo "$START_HOLD_SEC" || echo 0)" \
    > "$state/holder.log" 2>&1 < /dev/null &
  pid=$!
  echo "$pid" > "$state/holder.pid"
  # A job cancelled while it waits ends its holder too (it would otherwise queue on, and take a slot for nothing).
  # shellcheck disable=SC2064 # the pid is fixed now, on purpose
  trap "end_holder $pid; log 'cancelled while waiting; the holder is ended'; exit 143" TERM INT
  sleep 1
  while [ ! -e "$state/ready" ]; do
    if [ -e "$state/failed" ] || ! kill -0 "$pid" 2>/dev/null; then
      echo "::error::machine lock: no slot: $(cat "$state/failed" 2>/dev/null || cat "$state/holder.log" 2>/dev/null)"
      end_holder "$pid"
      return 1
    fi
    waited=$((SECONDS - started))
    if [ "$((waited / 60))" -ne "$last" ]; then
      last=$((waited / 60))
      if [ "$kind" = excl ]; then
        log "waiting for ${what}, ${last} of $((wait_sec / 60)) min; held by: $(info_of "$EXCL"). This is a queue, not a hang."
      else
        log "waiting for ${what}, ${last} of $((wait_sec / 60)) min; the slots are taken by: $(start_infos). This is a queue, not a hang."
      fi
    fi
    if [ "$waited" -ge "$wait_sec" ]; then
      end_holder "$pid"
      echo "::error::machine lock: ${what} was not free after $((wait_sec / 60)) min; run this job again"
      return 1
    fi
    sleep 5 & wait $! # not a foreground sleep: the cancel trap runs at once
  done
  trap - TERM INT
  log "got ${what} (slot $(cat "$state/ready")) after $((SECONDS - started)) s; it is kept until $([ "$kind" = start ] && echo "the start is over (${START_HOLD_SEC} s) or " || echo "")this job ends"
  pressure "after the wait"
}

cmd_release() {
  local kind pid state released=0
  if hosted; then return 0; fi
  for kind in excl start; do
    state="$STATE_ROOT/$kind"
    pid="$(cat "$state/holder.pid" 2>/dev/null || true)"
    [ -n "$pid" ] || continue
    touch "$state/release"
    if is_holder "$pid" "$state"; then
      end_holder "$pid"
      for _ in $(seq 1 20); do is_holder "$pid" "$state" || break; sleep 0.5; done
      is_holder "$pid" "$state" && end_holder "$pid" KILL
    fi
    rm -f "$state/ready" "$state/holder.pid"
    released=1
  done
  if [ "$released" = 1 ]; then log "this job's Encore slot is free again"; else log "nothing to release"; fi
  pressure "after"
}

case "${1:-}" in
  acquire) cmd_acquire excl ;;
  acquire-start) cmd_acquire start ;;
  release) cmd_release ;;
  pressure) pressure "${2:-now}" ;;
  _holder) shift; holder "$@" ;;
  *) echo "usage: machine-lock.sh acquire | acquire-start | release | pressure [WHAT]" >&2; exit 2 ;;
esac
