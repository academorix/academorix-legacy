#!/usr/bin/env bash
# Run a command while holding a machine-wide lock, on a machine several runner users share.
#
#   with-lock.sh <lock file> <wait seconds> <command> [args...]
#
# `flock <file> <command>` creates the file, and in a sticky /tmp with fs.protected_regular=2 (box 2: three runner
# users) a second user cannot create over the file the first one made: "Permission denied", the step fails. Here a lock
# that exists is opened WITHOUT creating it (a read-only descriptor is enough for flock); it is created (mode 666) only
# when absent; one this user cannot open at all is reported (file, owner, mode, user) and the command runs without the
# lock, as it would have run before the lock existed (the lock only keeps two jobs from apt or docker at the same
# time). A wait that runs out fails the step, as `flock -w` did.
set -uo pipefail
lock=${1:?lock file}; wait=${2:?wait seconds}; shift 2

if [ -e "$lock" ]; then
  { exec 8<"$lock"; } 2>/dev/null; opened=$?
else
  { exec 8>"$lock"; } 2>/dev/null; opened=$?
  [ "$opened" -eq 0 ] && chmod 666 "$lock" 2>/dev/null
fi
if [ "$opened" -ne 0 ]; then
  echo "::warning::with-lock: cannot open the lock $lock (owner $(stat -c '%U:%G' "$lock" 2>/dev/null || echo '?') mode $(stat -c '%a' "$lock" 2>/dev/null || echo '?'), running as $(id -un)): running without it"
  exec "$@"
fi
if ! flock -w "$wait" 8; then
  echo "::error::with-lock: no lock $lock after ${wait} s"
  exit 1
fi
"$@"
rc=$?
exec 8>&-
exit "$rc"
