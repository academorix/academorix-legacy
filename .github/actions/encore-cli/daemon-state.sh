#!/usr/bin/env bash
# Print who the Encore daemon is right now, so a daemon swapped inside a job is visible in the log:
#   daemon-state.sh <label>      e.g. start / end of the encore test step
# One line: the socket's inode, the process id that listens on the database proxy port (9500) and when it started.
# Read only; never fails the step.
label=${1:-now}
sock=${ENCORE_CI_SOCKET:-}
if [ -z "$sock" ]; then
  logpath=$(encore daemon env 2>/dev/null | sed -n 's/^ENCORE_DAEMON_LOG_PATH=//p')
  dir=$([ -n "$logpath" ] && dirname "$logpath" || echo "${XDG_CACHE_HOME:-$HOME/.cache}/encore")
  sock="$dir/encored.sock"
fi
inode=$(stat -c %i "$sock" 2>/dev/null || echo none)
pid=$(ss -ltnpH "sport = :${ENCORE_CI_STATE_PORT:-9500}" 2>/dev/null | grep -o 'pid=[0-9]*' | head -n1 | cut -d= -f2)
started=$([ -n "$pid" ] && ps -o lstart= -p "$pid" 2>/dev/null | sed 's/  */ /g' || true)
echo "daemon-state $label: socket $sock inode $inode, daemon pid ${pid:-none}, started ${started:-unknown}, $(date -u +%H:%M:%SZ)"
exit 0
