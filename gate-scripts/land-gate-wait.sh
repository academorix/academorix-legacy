#!/usr/bin/env bash
# land-gate-wait.sh: lanes call this before taking the Encore suite or gen lock (CTO 2 Dec: the land gate always
# comes first). A waiting land gate writes /work/state/land-gate-waiting/<pid>.flag = "waiting <epoch> <sha>" and
# overwrites it with "clear <epoch>" on exit (no file is ever deleted). This returns once no flag is live: a flag
# counts only while it says "waiting", its process is alive and it is younger than 60 min (a crash can't block lanes).
# Usage: land-gate-wait.sh [max-wait-seconds, default 3600]
D=/work/state/land-gate-waiting; max=${1:-3600}; t0=$(date +%s); said=0
live() { for f in "$D"/*.flag; do [ -f "$f" ] || continue
  read -r st ep _ < "$f" 2>/dev/null || continue; [ "$st" = waiting ] || continue
  pid=$(basename "$f" .flag); [ $(( $(date +%s) - ep )) -lt 3600 ] && kill -0 "$pid" 2>/dev/null && return 0
done; return 1; }
while live; do
  [ $said = 0 ] && { echo "land-gate-wait: a land gate is queued; waiting (max ${max}s)" >&2; said=1; }
  [ $(( $(date +%s) - t0 )) -ge "$max" ] && { echo "land-gate-wait: waited ${max}s, going ahead" >&2; break; }
  sleep 20
done
exit 0
