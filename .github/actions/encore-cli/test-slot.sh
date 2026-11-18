#!/usr/bin/env bash
# A memory-bounded slot for a job that starts Encore test clusters, on a machine several runners share.
#
#   test-slot.sh acquire   wait for a free slot, then return; the slot is kept until the job's runner worker ends
#   test-slot.sh release   give the slot back now (optional)
#
# Why: `encore test` starts a Postgres container per run (about 1.3 GiB each, measured with docker stats on the build
# box) next to a build and Vitest. When every runner of a machine starts a shard at the same moment the machine runs
# out of memory and earlyoom / the kernel kills the container ("could not start sql database as docker container:
# signal: killed": 20 of 24 shards on 17 Nov). A slot is one flock on /tmp/encore-ci-slot.<n>: at most SLOTS shards
# hold one at a time on a machine, the others wait (their own timeout still applies). The holder is a detached
# process that ends with the runner worker of the job (cancelled, crashed or finished), so no slot stays taken.
#
# Environment (optional): ENCORE_CI_SLOTS (slots per machine; default (MemTotal GiB - 8) / 10, at least 1),
# ENCORE_CI_SLOT_DIR (/tmp), ENCORE_CI_SLOT_WAIT (seconds to wait, 1500), ENCORE_CI_WORKER_PID (the pid to watch).
# The numbers fit the shard job's 60-minute limit (backend.yml): up to 30 minutes of work after at most 25 minutes of
# waiting for a slot. A holder that dies before it reports fails the job at once (the kernel frees its lock), and a
# job whose runner process cannot be found holds its slot for at most 65 minutes, never hours.
set -uo pipefail

DIR="${ENCORE_CI_SLOT_DIR:-/tmp}"
WAIT="${ENCORE_CI_SLOT_WAIT:-1500}"
NO_WORKER_LIFETIME="${ENCORE_CI_NO_WORKER_LIFETIME:-3900}"
STATE="${ENCORE_CI_SLOT_STATE:-${RUNNER_TEMP:-/tmp}/encore-ci-slot-${GITHUB_RUN_ID:-local}-${GITHUB_JOB:-job}-${ENCORE_CI_JOB_KEY:-0}}"
log() { echo "encore-slot: $*"; }

slots() {
  if [ -n "${ENCORE_CI_SLOTS:-}" ]; then echo "$ENCORE_CI_SLOTS"; return; fi
  local gib
  gib=$(awk '/^MemTotal:/ {print int($2 / 1048576)}' /proc/meminfo)
  local n=$(((gib - 8) / 10))
  [ "$n" -ge 1 ] && echo "$n" || echo 1
}

find_worker() {
  local pid=$$ comm
  while [ "$pid" -gt 1 ]; do
    comm=$(cat "/proc/$pid/comm" 2>/dev/null)
    case "$comm" in Runner.Worker*) echo "$pid"; return ;; esac
    pid=$(awk '{print $4}' "/proc/$pid/stat" 2>/dev/null)
    [ -n "$pid" ] || return
  done
}

hold() { # hold <worker pid or empty>: take one slot, signal, keep it until the worker is gone or `release`
  local worker=$1 n i waited=0 f openable
  n=$(slots)
  mkdir -p "$STATE"
  while :; do
    # A cancelled job's holder must not keep polling for a slot (follow-up 19): the worker is checked on every turn, before
    # any slot is taken.
    if [ -n "$worker" ] && ! kill -0 "$worker" 2>/dev/null; then
      echo "the job's runner worker ended while waiting for a slot" >"$STATE/failed"; return 1
    fi
    openable=0
    for i in $(seq 1 "$n"); do
      f="$DIR/encore-ci-slot.$i"
      # A slot file that exists is opened WITHOUT creating it (a read-only descriptor is enough for flock): the file of
      # a slot taken first by another runner user cannot be created over by us in a sticky /tmp with
      # fs.protected_regular=2 (box 2: three runner users; "cannot open /tmp/encore-ci-slot.1"). It is created only
      # when absent. A file this user cannot open at all moves on to the next slot.
      if [ -e "$f" ]; then
        { exec 9<"$f"; } 2>/dev/null || continue
      else
        { exec 9>"$f"; } 2>/dev/null || continue
        chmod 666 "$f" 2>/dev/null || true
      fi
      openable=$((openable + 1))
      if flock -n 9; then
        echo "$i of $n" >"$STATE/ready"
        while [ ! -e "$STATE/release" ] && { [ -z "$worker" ] || kill -0 "$worker" 2>/dev/null; }; do sleep 2; done
        return 0
      fi
      exec 9>&-
    done
    if [ "$openable" -eq 0 ]; then
      echo "cannot open any slot file under $DIR (the first: $f owner $(stat -c '%U:%G' "$f" 2>/dev/null || echo '?') mode $(stat -c '%a' "$f" 2>/dev/null || echo '?'), running as $(id -un))" >"$STATE/failed"
      return 1
    fi
    waited=$((waited + 2))
    if [ "$waited" -ge "$WAIT" ]; then echo "no free slot after ${WAIT}s" >"$STATE/failed"; return 1; fi
    sleep 2
  done
}

acquire() {
  mkdir -p "$STATE"
  echo "$STATE" >"${RUNNER_TEMP:-/tmp}/encore-ci-slot.state"
  # ENCORE_CI_WORKER_SEARCH=off skips the walk to Runner.Worker (the tests: on a real runner the walk would find the real worker)
  local worker="${ENCORE_CI_WORKER_PID:-$([ "${ENCORE_CI_WORKER_SEARCH:-on}" = off ] || find_worker)}" holder
  [ -n "$worker" ] || log "no runner worker found: the slot ends after $((NO_WORKER_LIFETIME / 60)) minutes or at 'release'"
  if [ -n "$worker" ]; then setsid "$0" _hold "$worker" >"$STATE/holder.out" 2>&1 </dev/null &
  else setsid timeout "$NO_WORKER_LIFETIME" "$0" _hold "" >"$STATE/holder.out" 2>&1 </dev/null &
  fi
  holder=$!
  local waited=0
  while [ ! -e "$STATE/ready" ] && [ ! -e "$STATE/failed" ]; do
    # A holder that died before it reported (it never will): fail now, its lock (if any) died with it.
    if ! kill -0 "$holder" 2>/dev/null && [ ! -e "$STATE/ready" ] && [ ! -e "$STATE/failed" ]; then
      echo "the slot holder died before it reported: $(tail -n 3 "$STATE/holder.out" 2>/dev/null | tr '\n' ' ')" >"$STATE/failed"
      break
    fi
    waited=$((waited + 1))
    [ $((waited % 120)) -eq 0 ] && log "waiting for a free slot ($((waited / 2)) s; $(slots) per machine)"
    sleep 0.5
  done
  if [ -e "$STATE/ready" ]; then log "slot $(cat "$STATE/ready")"; return 0; fi
  echo "::error::encore-slot: $(cat "$STATE/failed")"
  return 1
}

release() {
  local s
  s=$(cat "${RUNNER_TEMP:-/tmp}/encore-ci-slot.state" 2>/dev/null) || return 0
  : >"$s/release"
}

case "${1:-}" in
  acquire) acquire ;;
  release) release ;;
  _hold) hold "${2:-}" ;;
  *) echo "usage: test-slot.sh acquire|release" >&2; exit 2 ;;
esac
