#!/usr/bin/env bash
# Make sure ONE healthy Encore daemon answers on the machine's socket before a job uses the CLI.
#
# Facts this is built on (measured on the build box with Encore 1.58.8, 18 Nov):
#  - the CLI starts a daemon by itself when nothing answers on the socket (~/.cache/encore/encored.sock);
#  - the daemon binds six FIXED ports (9400 dashboard, 9500 database proxy, 9600 runtime, 9700 debug, 9800
#    object storage, 9900 mcp); `daemon -f` has no port option;
#  - a second daemon (another socket, e.g. another cache folder) serves its socket, retries the taken ports for
#    about 4.6 s and exits with "daemon failed ... address already in use": a short CLI call made in that
#    window still works, a long one (encore gen wrappers, encore test, encore run) loses its stream
#    ("error reading from server: EOF", "encore run exited before /health answered") and later calls find no
#    daemon ("dialing daemon: context deadline exceeded");
#  - many CLIs starting at the same moment each start a daemon, and all but one die the same way.
# So: every job on a machine uses the SAME socket (no per-job cache folder), and this script starts the daemon
# once, explicitly, under a lock held only for the seconds that takes. A job never owns the daemon and never
# ends it (other jobs share it).
# What is dead and what is not (lead's verdict X1): a probe that TIMES OUT means busy, never dead (under load a
# healthy daemon answers slowly); only a refused connection or a missing socket is dead, and only after several
# probes spread over time. A daemon with clients attached to its socket or database port is never ended, whatever
# a probe says; only an idle daemon on another socket that holds the ports can be replaced.
#
#   ensure-daemon.sh        exit 0: a daemon answers on the socket; exit 1: none could be started (log tail shown)
#
# Environment (all optional): ENCORE_BIN (encore), ENCORE_CI_LOCK (/tmp/encore-ci-daemon.lock), ENCORE_CI_PORTS
# ("9400 9500 9600 9700 9800 9900"), ENCORE_CI_SOCKET (the socket path, from `encore daemon env`),
# ENCORE_CI_LOG (the daemon's log file), ENCORE_CI_START_WAIT (seconds to wait for a started daemon, 120: a machine under 24 starting shards starts it slowly),
# ENCORE_CI_DEAD_PROBES (5) and ENCORE_CI_DEAD_GAP (2 s): the probes that must all be refused to call it dead.
set -uo pipefail

ENCORE_BIN="${ENCORE_BIN:-encore}"
LOCK="${ENCORE_CI_LOCK:-/tmp/encore-ci-daemon.lock}"
PORTS="${ENCORE_CI_PORTS:-9400 9500 9600 9700 9800 9900}"
START_WAIT="${ENCORE_CI_START_WAIT:-120}"
# Written next to the socket when this script starts a daemon. A daemon without it (or with another value) was started
# by an older version of this script or by a CLI call: it may hold apps registered with their ids, so it is replaced
# once, when idle. Bump the value when a daemon started by an older version must not be kept.
GENERATION="${ENCORE_CI_GENERATION:-ensure-3}"
DEAD_PROBES="${ENCORE_CI_DEAD_PROBES:-5}"
DEAD_GAP="${ENCORE_CI_DEAD_GAP:-2}"
# A daemon that accepts connections but never answers and has no client attached for WEDGED_PROBES probes WEDGED_GAP seconds
# apart (about a minute) is wedged: it is replaced like a stale idle daemon (follow-up 4: it used to count as alive forever).
WEDGED_PROBES="${ENCORE_CI_WEDGED_PROBES:-6}"
WEDGED_GAP="${ENCORE_CI_WEDGED_GAP:-10}"

# A workflow command (::warning::, ::error::) is read only at the START of a line: print it first, with our name inside.
log() {
  case "$1" in
    ::*) echo "${1}encore-daemon: ${*:2}" ;;
    *) echo "encore-daemon: $*" ;;
  esac
}

# A tool this check needs is missing: skip the check and let the job go on as it did before (never a new failure).
for tool in ${ENCORE_CI_TOOLS:-ss flock curl}; do
  command -v "$tool" >/dev/null 2>&1 || { log "::warning::" "$tool is missing: the daemon check is skipped (a fault that this check would have cured is back)"; exit 0; }
done

if [ -z "${ENCORE_CI_SOCKET:-}" ]; then
  logpath=$("$ENCORE_BIN" daemon env 2>/dev/null | sed -n 's/^ENCORE_DAEMON_LOG_PATH=//p')
  dir=$([ -n "$logpath" ] && dirname "$logpath" || echo "${XDG_CACHE_HOME:-$HOME/.cache}/encore")
  ENCORE_CI_SOCKET="$dir/encored.sock"
  ENCORE_CI_LOG="${ENCORE_CI_LOG:-$logpath}"
fi
SOCKET="$ENCORE_CI_SOCKET"
GENERATION_FILE="$(dirname "$SOCKET")/ensure-generation"
FAILED_FILE="$(dirname "$SOCKET")/ensure-failed"
# The CLI version of this job comes from the action (the pinned version), never from `encore version`: that call
# checks for updates on the network. The marker holds: generation, the daemon's process id, the CLI version that
# started it.
CLI_VERSION="${ENCORE_CI_CLI_VERSION:-}"
write_marker() { echo "$GENERATION $1 ${CLI_VERSION:-unknown}" >"$GENERATION_FILE" 2>/dev/null; }
DAEMON_LOG="${ENCORE_CI_LOG:-$(dirname "$SOCKET")/daemon.log}"

# One probe of the socket: 0 = a daemon answered, 2 = busy (the connection was accepted or timed out: never dead),
# 1 = dead (no socket, or the connection was refused; curl exit 7).
probe() {
  [ -S "$SOCKET" ] || return 1
  curl -s --max-time "${ENCORE_CI_PROBE_TIMEOUT:-3}" --unix-socket "$SOCKET" http://localhost/ -o /dev/null
  case $? in
    7) return 1 ;;
    28) return 2 ;;
    *) return 0 ;;
  esac
}
# Not dead: it answers or is busy.
alive() { probe; [ $? -ne 1 ]; }
# Dead only when every one of several probes, spread over time, found it dead.
confirmed_dead() {
  local i
  for i in $(seq 1 "$DEAD_PROBES"); do
    alive && return 1
    [ "$i" -lt "$DEAD_PROBES" ] && sleep "$DEAD_GAP"
  done
  return 0
}

port_pids() {
  local p
  for p in $PORTS; do ss -ltnpH "sport = :$p" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2; done | sort -u
}

# One of our own encore daemons (argv0 is encore, the arguments say daemon, same user): the only thing ever ended.
own_daemon() {
  local pid=$1 exe args
  [ "$(stat -c %u "/proc/$pid" 2>/dev/null)" = "$(id -u)" ] || return 1
  exe=$(basename "$(tr '\0' '\n' <"/proc/$pid/cmdline" 2>/dev/null | head -n1)")
  args=$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null)
  case "$exe" in encore*) ;; *) return 1 ;; esac
  case "$args" in *" daemon"*) return 0 ;; esac
  return 1
}

# Clients attached to a daemon: connections accepted on its unix socket(s) and established on its ports. Anything
# above zero means a job is using it.
attached() {
  local pid=$1 n=0 path
  if [ -n "${ENCORE_CI_TEST_ATTACHED_FILE:-}" ] && [ -s "$ENCORE_CI_TEST_ATTACHED_FILE" ]; then
    local first rest; read -r first rest <"$ENCORE_CI_TEST_ATTACHED_FILE"; echo "$rest" >"$ENCORE_CI_TEST_ATTACHED_FILE"; echo "$first"; return
  fi
  for path in $(ss -xlnpH 2>/dev/null | grep "pid=$pid," | awk '{print $5}'); do
    n=$((n + $(ss -xnpH 2>/dev/null | grep "pid=$pid," | awk -v p="$path" '$5 == p' | wc -l)))
  done
  local p
  for p in $PORTS; do
    n=$((n + $(ss -tnpH state established "sport = :$p" 2>/dev/null | grep -c "pid=$pid,")))
  done
  echo "$n"
}

# Wait until our new daemon answers and owns every port; false if it died or the time ran out.
wait_ready() {
  local pid=$1 waited=0 p ok
  while [ "$waited" -lt $((START_WAIT * 2)) ]; do
    kill -0 "$pid" 2>/dev/null || return 1
    if alive; then
      ok=1
      for p in $PORTS; do ss -ltnpH "sport = :$p" 2>/dev/null | grep -q "pid=$pid," || ok=0; done
      [ "$ok" = 1 ] && return 0
    fi
    waited=$((waited + 1)); sleep 0.5
  done
  return 1
}

# Keep the previous daemon's logs beside the new ones before a new daemon starts (daemon.log and daemon.log.start,
# three kept: .1 newest, .2, .3): a restart used to overwrite the only evidence of why the daemon before it ended.
rotate_logs() {
  local f
  for f in "$DAEMON_LOG" "${DAEMON_LOG}.start"; do
    [ -f "$f" ] || continue
    rm -f "$f.3"
    [ -f "$f.2" ] && mv -f "$f.2" "$f.3"
    [ -f "$f.1" ] && mv -f "$f.1" "$f.2"
    mv -f "$f" "$f.1"
  done
}

# Called with the lock held.
start_daemon() {
  local pid attempt
  for attempt in 1 2; do
    # Ports held by an encore daemon of another socket (we never share it): replaced only when it is idle. A
    # daemon with clients attached is never ended; anything that is not an Encore daemon of ours is not touched.
    for pid in $(port_pids); do
      if ! own_daemon "$pid"; then
        log "::error::" "a port is held by process $pid, which is not an Encore daemon of this user"
        return 1
      fi
      if [ "$(attached "$pid")" -gt 0 ]; then
        log "::error::" "daemon $pid holds the ports with $(attached "$pid") client(s) attached and is not on $SOCKET: not ended"
        return 3
      fi
      if [ -n "$STALE" ]; then log "ending idle stale daemon $pid ($STALE): no client is attached"
      else log "ending idle daemon $pid: it holds the ports, no client is attached and nothing answers on $SOCKET"; fi
      kill "$pid" 2>/dev/null || true
    done
    for _ in $(seq 1 40); do [ -z "$(port_pids)" ] && break; sleep 0.5; done
    for pid in $(port_pids); do
      # only an Encore daemon of ours, and only while no client is attached: a daemon a running job's CLI has just
      # started (the CLI takes no lock) or a foreign process that bound a port meanwhile is not ours to end (follow-up 3)
      if own_daemon "$pid" && [ "$(attached "$pid")" -eq 0 ]; then kill -9 "$pid" 2>/dev/null || true; fi
    done
    [ -z "$(port_pids)" ] || { log "::error::" "the ports are still held after the wait: not forcing"; return 1; }
    rm -f "$SOCKET"
    mkdir -p "$(dirname "$SOCKET")"
    rotate_logs
    # Detached on purpose: the daemon is the machine's, not this step's, and outlives it. `setsid nohup` is not enough: the
    # runner ends a job's leftovers by an environment variable, not by session. Source (actions/runner,
    # src/Runner.Worker/JobExtension.cs): `_processLookupId = $"github_{Guid.NewGuid()}"` (line 51); at job start
    # `Environment.SetEnvironmentVariable(Constants.ProcessTrackingId, _processLookupId)` (593) so every step inherits
    # RUNNER_TRACKING_ID (Constants.ProcessTrackingId = "RUNNER_TRACKING_ID"); at "Complete job" every process that was NOT
    # running at job start is read with `GetEnvironmentVariable(HostContext, Constants.ProcessTrackingId)` (916) and
    # `if (string.Equals(lookupId, _processLookupId, ...)) { "Terminate orphan process: pid (..) (..)"; proc.Value.Kill(); }`
    # (924 to 928). The daemon started here, and every docker command it runs for OTHER jobs, carried this job's id and
    # was killed with it (train 6: "Terminate orphan process: pid (891902) (encore)" and "(893487) (docker)"). A process
    # whose environment has no such variable (or another value) does not match: the daemon is started WITHOUT it, so its
    # children have none either. Only this start is changed: a job's own background work (io-pressure, the slot holder, an
    # `encore run`) keeps the id and is cleaned up with its job, as it should be.
    env -u RUNNER_TRACKING_ID setsid nohup "$ENCORE_BIN" daemon -f >>"${DAEMON_LOG:-/dev/null}.start" 2>&1 9>&- </dev/null &
    pid=$!
    if wait_ready "$pid"; then log "daemon $pid started (attempt $attempt)"; return 0; fi
    # Another job may already be using this daemon (the lock-free fast path of a job that arrived meanwhile sees it
    # answer): a daemon with clients attached is never ended, not even by the job that started it (follow-up 1).
    if kill -0 "$pid" 2>/dev/null && [ "$(attached "$pid")" -gt 0 ]; then
      log "::warning::" "daemon $pid did not own every port within ${START_WAIT} s but has $(attached "$pid") client(s) attached: left alone"
      return 0
    fi
    log "attempt $attempt: the daemon did not come up"
    kill "$pid" 2>/dev/null || true
  done
  return 1
}

# The daemon that holds our socket was started by an earlier job from ITS install folder (runner.temp/encore). A
# folder that is gone (the runner cleaned its temp) or a CLI of another version breaks the later jobs that use it:
# such a daemon is stale. Empty when it is fine, otherwise the reason. Only looked at, never acted on here.
stale_reason() {
  local pid exe inst
  pid=$(port_pids | head -n1)
  [ -n "$pid" ] && own_daemon "$pid" || return 0
  local mgen="" mpid="" mver=""
  if [ -r "$GENERATION_FILE" ]; then read -r mgen mpid mver <"$GENERATION_FILE" || true; fi
  if [ "$mgen" != "$GENERATION" ]; then echo "it was not started by this version of the check (it may hold apps registered with their ids)"; return; fi
  if [ "$mpid" != "$pid" ]; then echo "the daemon on the ports (process $pid) is not the one this check started (process ${mpid:-none}): a CLI call started it"; return; fi
  if [ -n "$CLI_VERSION" ] && [ -n "$mver" ] && [ "$mver" != "unknown" ] && [ "$mver" != "$CLI_VERSION" ]; then echo "it was started by CLI $mver, this job pins $CLI_VERSION"; return; fi
  exe=$(readlink "/proc/$pid/exe" 2>/dev/null)
  case "$exe" in *"(deleted)") echo "its program file is deleted"; return ;; esac
  inst=$(tr '\0' '\n' <"/proc/$pid/environ" 2>/dev/null | sed -n 's/^ENCORE_INSTALL=//p')
  if [ -n "$inst" ] && [ ! -d "$inst" ]; then echo "its install folder $inst is gone"; return; fi
}

# A daemon that is BUSY (the probe timed out) is never judged stale or replaced: only one that answered is.
usable() { probe; case $? in 0) [ -z "$(stale_reason)" ] ;; 2) return 0 ;; *) return 1 ;; esac; }
# Wedged: it accepts connections, answers nothing for WEDGED_PROBES probes spread over about a minute, and has no client
# attached. Busy with a client attached, or one answer in between, is not wedged (the X1 rule stays: a timeout alone is busy).
wedged() {
  local i spid
  for i in $(seq 1 "$WEDGED_PROBES"); do
    probe; [ $? -eq 2 ] || return 1
    spid=$(port_pids | head -n1)
    { [ -n "$spid" ] && own_daemon "$spid" && [ "$(attached "$spid")" -eq 0 ]; } || return 1
    [ "$i" -lt "$WEDGED_PROBES" ] && sleep "$WEDGED_GAP"
  done
  return 0
}
STALE=""
WAS_WEDGED=0
probe; pr=$?
if [ "$pr" -eq 2 ]; then
  if wedged; then
    WAS_WEDGED=1
    STALE="it accepts connections but has not answered for about a minute and has no client attached (wedged)"
    log "::warning::" "the daemon on $SOCKET is wedged: $STALE; it is replaced"
  else
    log "a daemon on $SOCKET is busy: not touched"; exit 0
  fi
fi
if [ "$pr" -eq 0 ]; then
  STALE=$(stale_reason)
  if [ -z "$STALE" ]; then log "a daemon answers on $SOCKET: not touched"; exit 0; fi
  log "the daemon on $SOCKET is stale: $STALE; it is replaced if no client is attached"
fi
mkdir -p "$(dirname "$LOCK")" 2>/dev/null
# Open the lock WITHOUT creating it when it exists: a read-only descriptor is enough for flock, and creating it
# (O_CREAT) on a file another runner user owns is refused in a sticky /tmp with fs.protected_regular=2 (box 2: runners
# of three users; the first run died on "Permission denied" and "flock: 9: Bad file descriptor"). When two users both
# find no file, the one that loses the creation finds it there a moment later and opens it read-only before it falls
# back (M6). A lock this user cannot open at all is reported (file, owner, mode, user) and replaced by a lock file of its
# own.
describe_lock() { echo "$1 owner $(stat -c '%U:%G' "$1" 2>/dev/null || echo '?') mode $(stat -c '%a' "$1" 2>/dev/null || echo '?'), running as $(id -un)"; }
open_lock() {
  if [ ! -e "$LOCK" ]; then
    if [ -n "${ENCORE_CI_TEST_LOSE_CREATE:-}" ]; then
      # test hook: another user wins the creation (the file appears, ours is refused)
      : >"$LOCK"; chmod 444 "$LOCK"
    else
      { exec 9>"$LOCK"; } 2>/dev/null && { chmod 666 "$LOCK" 2>/dev/null || true; return 0; }
    fi
  fi
  # exists now (or already did): read-only, never creating
  if [ -e "$LOCK" ]; then
    { exec 9<"$LOCK"; } 2>/dev/null && return 0
  fi
  log "::warning::" "cannot open the lock $(describe_lock "$LOCK"); using a lock file of this user instead (daemons of other users cannot be shared anyway)"
  LOCK="${LOCK}.$(id -u)"
  { exec 9>"$LOCK"; } 2>/dev/null && return 0
  log "::error::" "cannot open the lock file $(describe_lock "$LOCK") either"
  return 1
}
open_lock || exit 1
# Wait for the lock in short turns: the moment a healthy daemon is up (another job's start succeeded) nobody still
# queued needs the lock (train 2: nine shards queued behind slow starts and died on "no lock after 300 s").
# A start that failed leaves a note (the reason and the time); a job that finds a fresh one fails at once instead of
# taking the lock and trying for minutes in turn (24 jobs would otherwise hold a machine that cannot start a daemon).
failed_note() {
  local ts reason now; [ -f "$FAILED_FILE" ] || return 1
  { read -r ts; read -r reason; } <"$FAILED_FILE"
  now=$(date +%s)
  if [ -n "$ts" ] && [ $((now - ts)) -lt "${ENCORE_CI_FAIL_MEMORY:-180}" ]; then
    log "::error::" "an earlier job could not start the daemon $((now - ts)) s ago: $reason"
    return 0
  fi
  return 1
}
lock_waited=0
# flock -E 99: 99 means "still locked after the 5 s"; any other failure is an error and ends the wait at once (it used
# to loop without sleeping: "no lock after 900 s" within 43 ms).
while :; do
  flock -x -w 5 -E 99 9; rc=$?
  [ "$rc" -eq 0 ] && break
  if [ "$rc" -ne 99 ]; then log "::error::" "flock failed (exit $rc) on $(describe_lock "$LOCK")"; exit 1; fi
  if usable; then log "a daemon was started by another job"; exit 0; fi
  if ! alive && failed_note; then exit 1; fi
  lock_waited=$((lock_waited + 5))
  if [ "$lock_waited" -ge "${ENCORE_CI_LOCK_WAIT:-900}" ]; then log "::error::" "no lock after ${lock_waited} s"; exit 1; fi
done
# Judge again with the lock held: another job may have started or replaced it while we waited.
STALE=""
if ! alive && failed_note; then exit 1; fi
probe; pr=$?
if [ "$pr" -eq 2 ]; then
  # still unanswering with the lock held: wedged only if it was found wedged before and still has no client
  spid=$(port_pids | head -n1)
  if [ "$WAS_WEDGED" = 1 ] && [ -n "$spid" ] && own_daemon "$spid" && [ "$(attached "$spid")" -eq 0 ]; then
    STALE="it accepts connections but has not answered for about a minute and has no client attached (wedged)"
  else
    log "a daemon on $SOCKET is busy: not touched"; exit 0
  fi
fi
if [ "$pr" -eq 0 ]; then
  STALE=$(stale_reason)
  if [ -z "$STALE" ]; then log "a daemon was started by another job"; exit 0; fi
fi
if [ -n "$STALE" ]; then
  # Stale but answering: replaced only when idle (start_daemon refuses a daemon with clients attached; then the job
  # goes on with the old daemon, which is what it had before).
  spid=$(port_pids | head -n1)
  if [ -n "$spid" ] && [ "$(attached "$spid")" -gt 0 ]; then log "the stale daemon has clients attached: left alone"; exit 0; fi
else
  # Several probes, spread over time, must all find it dead (a refused connection or no socket).
  if ! confirmed_dead; then log "the daemon answered a later probe: not dead, not touched"; exit 0; fi
fi
start_daemon; start_rc=$?
if [ "$start_rc" -eq 0 ]; then
  rm -f "$FAILED_FILE"
  write_marker "$(port_pids | head -n1)"
  exit 0
fi
# A stale daemon that gained a client between the check and the start: the old daemon works, the job goes on with it.
if [ "$start_rc" -eq 3 ] && [ -n "$STALE" ]; then log "the stale daemon gained clients while we looked: left alone"; exit 0; fi
printf '%s\n%s\n' "$(date +%s)" "start failed (code $start_rc); see the log below" >"$FAILED_FILE" 2>/dev/null
log "::error::" "no Encore daemon could be started"
tail -n 30 "${DAEMON_LOG}.start" "$DAEMON_LOG" 2>/dev/null
exit 1
