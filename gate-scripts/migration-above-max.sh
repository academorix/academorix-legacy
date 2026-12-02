#!/usr/bin/env bash
# migration-above-max.sh <base> <tip>: CTO 2 Dec, "migration number order = landing order". Every migration file the
# train ADDS must be numbered above the base's highest number in that same migrations folder (Encore skips any number
# <= the applied max, so a lower one would never run). Prints "migration_order ok (<n> added)" or one
# "MIGRATION-ORDER <file> <n> <= base max <m>" line each, and exits 1 on any.
set -u
B=$(git rev-parse "${1:?base}") || exit 2; T=$(git rev-parse "${2:?tip}") || exit 2
bad=0; n=0
while read -r f; do
  d=$(dirname "$f"); num=$(basename "$f" | grep -oE '^[0-9]+') || continue; n=$((n+1))
  max=$(git ls-tree --name-only "$B" "$d/" 2>/dev/null | xargs -r -n1 basename | grep -oE '^[0-9]+' | sort -n | tail -1)
  [ -z "$max" ] && continue   # a new migrations folder: anything is above an empty base
  if [ "$num" -le "$max" ]; then echo "MIGRATION-ORDER $f $num <= base max $max"; bad=1; fi
done < <(git diff --name-only --diff-filter=A "$B"..."$T" | grep -E '/migrations/[0-9]+_[^/]*\.(up|down)\.sql$')
[ $bad = 0 ] && echo "migration_order ok ($n added)" || exit 1
