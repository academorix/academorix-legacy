#!/usr/bin/env bash
# A working Encore daemon for ONE job on a shared self-hosted runner machine.
#
#   daemon.sh start   take the machine-wide lock, clear an orphaned daemon, start `encore daemon -f`
#                     owned by this job, wait until it listens; the lock is kept until the job ends
#   daemon.sh stop    end the job's daemon and release the lock now (optional: the job's end does it)
#
# Why: the Encore daemon holds fixed ports (9500 the database proxy, 9400). A second daemon cannot start while
# another one holds them, and the CLI then waits on a socket that never appears ("dialing daemon: context
# deadline exceeded"). Daemons were never stopped at the end of a job, so an orphan of an earlier job (often
# another runner's home, so another socket) kept the ports for every later job on the machine.
# So: every job that uses Encore holds one lock for the machine while it does (a holder process owns the lock
# file), so anything that holds the ports while we hold the lock is an orphan, never a running job. The holder
# ends the daemon and frees the lock when the runner's worker process of the job is gone (cancelled, crashed,
# finished) or when `stop` is called: nothing outlives the job.
#
# Environment (all optional): ENCORE_BIN (encore), ENCORE_CI_LOCK (/tmp/encore-ci-daemon.lock), ENCORE_CI_PORTS
# ("9500 9400"), ENCORE_CI_SOCKET_DIR (the folder of the daemon's log path from `encore daemon env`),
# ENCORE_CI_LOCK_WAIT (seconds to wait for the lock, 14400: the longest Encore job holds it 4 h, so the waiting
# job's own timeout-minutes ends the wait, never a lock error that comes earlier), ENCORE_CI_STATE (state folder).
set -uo pipefail

ENCORE_BIN="${ENCORE_BIN:-encore}"
LOCK="${ENCORE_CI_LOCK:-/tmp/encore-ci-daemon.lock}"
PORTS="${ENCORE_CI_PORTS:-9500 9400}"
LOCK_WAIT="${ENCORE_CI_LOCK_WAIT:-14400}"
STATE="${ENCORE_CI_STATE:-${RUNNER_TEMP:-/tmp}/encore-ci-daemon-${GITHUB_RUN_ID:-local}-${GITHUB_JOB:-job}-$$}"
# Where the state folder is remembered for `stop` (the same job's later steps share RUNNER_TEMP).
POINTER="${RUNNER_TEMP:-/tmp}/encore-ci-daemon.state"

log() { echo "encore-daemon: $*"; }

socket_dir() {
  if [ -n "${ENCORE_CI_SOCKET_DIR:-}" ]; then echo "$ENCORE_CI_SOCKET_DIR"; return; fi
  local p
  p=$("$ENCORE_BIN" daemon env 2>/dev/null | sed -n 's/^ENCORE_DAEMON_LOG_PATH=//p')
  if [ -n "$p" ]; then dirname "$p"; else echo "${XDG_CACHE_HOME:-$HOME/.cache}/encore"; fi
}

# pids that listen on one of the daemon ports
port_pids() {
  local p
  for p in $PORTS; do
    ss -ltnpH "sport = :$p" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2
  done | sort -u
}

# True when the pid is one of our own encore daemons (never kill anything else).
is_own_encore_daemon() {
  local pid=$1 exe args
  [ "$(stat -c %u "/proc/$pid" 2>/dev/null)" = "$(id -u)" ] || return 1
  exe=$(basename "$(tr '\0' '\n' <"/proc/$pid/cmdline" 2>/dev/null | head -n1)")
  args=$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null)
  case "$exe" in encore*) ;; *) return 1 ;; esac
  case "$args" in *" daemon"*) return 0 ;; esac
  return 1
}

clear_orphans() {
  local pid waited=0
  for pid in $(port_pids); do
    if is_own_encore_daemon "$pid"; then
      log "ending orphaned daemon $pid (it holds the daemon ports; no job holds the lock but us)"
      kill "$pid" 2>/dev/null || true
    else
      log "::error::port in use by process $pid, which is not an Encore daemon of this user: $(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null)"
      return 1
    fi
  done
  while [ -n "$(port_pids)" ] && [ "$waited" -lt 20 ]; do sleep 1; waited=$((waited + 1)); done
  for pid in $(port_pids); do kill -9 "$pid" 2>/dev/null || true; done
  sleep 1
  [ -z "$(port_pids)" ]
}

ready() { # the daemon we started is alive, owns its socket and listens on every port
  local pid=$1 sock=$2 p
  kill -0 "$pid" 2>/dev/null || return 1
  [ -S "$sock" ] || return 1
  for p in $PORTS; do
    ss -ltnpH "sport = :$p" 2>/dev/null | grep -q "pid=$pid," || return 1
  done
  return 0
}

# The holder: owns the lock for the job, runs the daemon, ends both when the job is over.
hold() {
  local worker=$1 sock dir pid
  mkdir -p "$STATE"
  exec 9>"$LOCK"
  chmod 666 "$LOCK" 2>/dev/null || true
  if ! flock -x -w "$LOCK_WAIT" 9; then
    echo "no lock after ${LOCK_WAIT}s: another job on this machine kept Encore" >"$STATE/failed"
    exit 1
  fi
  dir=$(socket_dir)
  sock="$dir/encored.sock"
  mkdir -p "$dir"
  if ! clear_orphans >>"$STATE/holder.log" 2>&1; then
    echo "the daemon ports are held by something that is not an Encore daemon of this user" >"$STATE/failed"
    exit 1
  fi
  rm -f "$sock"
  setsid "$ENCORE_BIN" daemon -f >"$STATE/daemon.log" 2>&1 9>&- &
  pid=$!
  local waited=0
  until ready "$pid" "$sock"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "the daemon exited at start" >"$STATE/failed"
      exit 1
    fi
    waited=$((waited + 1))
    if [ "$waited" -gt 120 ]; then
      echo "the daemon did not listen within 60 s" >"$STATE/failed"
      kill "$pid" 2>/dev/null
      exit 1
    fi
    sleep 0.5
  done
  echo "$pid" >"$STATE/daemon.pid"
  : >"$STATE/ready"
  # Hold until the job is over: its worker is gone, or `stop` asked.
  while [ ! -e "$STATE/stop" ] && { [ -z "$worker" ] || kill -0 "$worker" 2>/dev/null; }; do sleep 2; done
  kill "$pid" 2>/dev/null || true
  # Wait for it (it is our child: a plain `kill -0` stays true for a zombie); 20 s, then no mercy.
  ( sleep 20; kill -9 "$pid" 2>/dev/null ) 9>&- &
  local killer=$!
  wait "$pid" 2>/dev/null
  kill "$killer" 2>/dev/null
  : >"$STATE/done"
  # Leaving the function closes fd 9: the lock is released.
}

# The runner's worker process of this job: the ancestor whose name says so (empty when unknown).
find_worker() {
  local pid=$$ comm
  while [ "$pid" -gt 1 ]; do
    comm=$(cat "/proc/$pid/comm" 2>/dev/null)
    case "$comm" in Runner.Worker*) echo "$pid"; return ;; esac
    pid=$(awk '{print $4}' "/proc/$pid/stat" 2>/dev/null)
    [ -n "$pid" ] || return
  done
}

start() {
  mkdir -p "$STATE"
  echo "$STATE" >"$POINTER"
  export ENCORE_CI_STATE="$STATE" # the holder is another process: it must use this folder
  local worker
  worker="${ENCORE_CI_WORKER_PID:-$(find_worker)}"
  [ -n "$worker" ] || log "no runner worker process found: the daemon ends after 6 h or at 'stop'"
  # The holder is detached: it must outlive this step.
  if [ -n "$worker" ]; then
    setsid "$0" _hold "$worker" >"$STATE/holder.out" 2>&1 </dev/null &
  else
    setsid timeout 21600 "$0" _hold "" >"$STATE/holder.out" 2>&1 </dev/null &
  fi
  local waited=0
  while [ ! -e "$STATE/ready" ] && [ ! -e "$STATE/failed" ]; do
    waited=$((waited + 1))
    if [ "$waited" -gt $(((LOCK_WAIT + 90) * 2)) ]; then break; fi
    if [ $((waited % 60)) -eq 0 ]; then log "waiting for the machine's Encore lock (${waited}/2 s)"; fi
    sleep 0.5
  done
  if [ -e "$STATE/ready" ]; then
    log "daemon $(cat "$STATE/daemon.pid") ready (state $STATE)"
    return 0
  fi
  echo "::error::encore daemon for this job did not start: $(cat "$STATE/failed" 2>/dev/null || echo timed out)"
  tail -n 30 "$STATE/holder.log" "$STATE/daemon.log" "$STATE/holder.out" 2>/dev/null
  return 1
}

stop() {
  local s
  s=$(cat "$POINTER" 2>/dev/null) || { log "nothing to stop"; return 0; }
  : >"$s/stop"
  local waited=0
  while [ ! -e "$s/done" ] && [ ! -e "$s/failed" ] && [ "$waited" -lt 80 ]; do sleep 0.5; waited=$((waited + 1)); done
  log "stopped"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  _hold) hold "${2:-}" ;;
  *) echo "usage: daemon.sh start|stop" >&2; exit 2 ;;
esac
