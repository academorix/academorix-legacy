#!/usr/bin/env bash
# Usage: wait-for-revision.sh <health-url> <expected-sha> [timeout-seconds=600] [interval-seconds=10]
# Polls a /health endpoint until its JSON "revision" equals the expected commit sha. A bare 200 is
# not enough: the old build answers 200 too. Exit 0 when the new build serves, 1 on timeout.
set -uo pipefail
url=${1:?health url}; want=${2:?expected sha}; timeout=${3:-600}; every=${4:-10}
end=$((SECONDS + timeout))
while :; do
  got=$(curl -fsS --max-time 10 "$url" 2>/dev/null | jq -r '.revision // empty' 2>/dev/null || true)
  if [ "$got" = "$want" ]; then echo "$url serves build $want"; exit 0; fi
  echo "$(date -u +%H:%M:%S) $url serves ${got:-<no revision>}, waiting for $want"
  [ "$SECONDS" -ge "$end" ] && break
  sleep "$every"
done
echo "$url did not report build $want within ${timeout}s (last seen: ${got:-none})" >&2
exit 1
