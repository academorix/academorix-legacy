#!/bin/sh
# One heavy command at a time across every agent session on this machine (a 16 GB laptop and one
# shared Encore test cluster). The pre-push hook (ci/scripts/pre-push.mjs) takes it by itself.
#
#   tools/scripts/heavy.sh <command> [args...]
#   HEAVY_PRIORITY=1  …   a priority ticket (launch pushes only): served before the others
#   HEAVY_WAIT_MAX=<s> …  give up after <s> seconds of waiting: exit 75, the command never runs
#   HEAVY_DIR=<dir>   …   where heavy.lock and heavy.queue/ live (below)
#
# Fair: each waiter takes a ticket in heavy.queue/ and only the oldest live ticket may take the
# lock (priority tickets first); tickets of waiters that died are dropped by the next waiter. While
# its holder lives the lock stays fresh (a heartbeat touches it every minute); a lock untouched for
# 90 minutes means its holder died, and the next caller may take it.
#
# Re-entrant: the command runs with HEAVY_LOCK_HELD=1, and a heavy.sh started under it (the hook of
# a wrapped `git push`, a script that wraps its own steps) runs its command at once instead of
# waiting for the lock its own ancestor holds.
#
# Lock directory: HEAVY_DIR, else the directory the first, session-local copy of this script used
# (so wrapped commands of that copy and this one share one lock during the switch), else
# ${TMPDIR:-/tmp}/academorix-heavy.
if [ "${HEAVY_LOCK_HELD:-}" = 1 ]; then
  "$@"
  exit $?
fi
LEGACY_DIR=/private/tmp/claude-501/-Users-akouta-Projects-figentra-products-academorix-legacy/5fabe35d-155b-4f12-9b4b-220391203f4a/scratchpad
if [ -n "${HEAVY_DIR:-}" ]; then D="$HEAVY_DIR"
elif [ -d "$LEGACY_DIR/heavy.queue" ]; then D="$LEGACY_DIR"
else D="${TMPDIR:-/tmp}/academorix-heavy"
fi
LOCK="$D/heavy.lock"
Q="$D/heavy.queue"
mkdir -p "$Q" 2>/dev/null
pri=5; [ -n "${HEAVY_PRIORITY:-}" ] && pri=1
start=$(date +%s)
ticket="$Q/$pri-$start-$$"
: > "$ticket"
trap 'rm -f "$ticket"' EXIT
trap 'rm -f "$ticket"; exit 130' INT TERM
while :; do
  for t in "$Q"/*; do
    [ -e "$t" ] || continue
    kill -0 "${t##*-}" 2>/dev/null || rm -f "$t"
  done
  head="$(ls "$Q" 2>/dev/null | sort | head -1)"
  if [ "$Q/$head" = "$ticket" ]; then
    mkdir "$LOCK" 2>/dev/null && break
    if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +90 2>/dev/null)" ]; then rmdir "$LOCK" 2>/dev/null; continue; fi
  fi
  if [ -n "${HEAVY_WAIT_MAX:-}" ] && [ $(( $(date +%s) - start )) -ge "$HEAVY_WAIT_MAX" ]; then
    echo "heavy.sh: waited ${HEAVY_WAIT_MAX}s for $LOCK (queue: $(ls "$Q" | wc -l | tr -d ' ') waiting); giving up" >&2
    exit 75
  fi
  sleep 5
done
rm -f "$ticket"
me=$$
( trap - EXIT INT TERM; while kill -0 "$me" 2>/dev/null; do touch -c "$LOCK" 2>/dev/null; sleep 60; done ) </dev/null >/dev/null 2>&1 &
beat=$!
trap 'kill "$beat" 2>/dev/null; rmdir "$LOCK" 2>/dev/null' EXIT
trap 'kill "$beat" 2>/dev/null; rmdir "$LOCK" 2>/dev/null; exit 130' INT TERM
HEAVY_LOCK_HELD=1 "$@"
