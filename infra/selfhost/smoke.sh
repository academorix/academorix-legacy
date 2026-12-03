#!/usr/bin/env bash
# Smoke for the self-hosted stack (ACA-3137): GET / HEAD only, no credentials, no writes. Staging runs it on the
# host; the one-click production release (.github/workflows/selfhost-release.yml, RUNBOOK-PROD.md §4b) runs it
# against the production-selfhost API origin after the restart and again after a rollback.
#
#   infra/selfhost/smoke.sh [base url]          # default http://127.0.0.1:8080
#
# Passes when: /health answers 200; /health/deep and /health/pubsub answer 200 (the database, cache and
# Pub/Sub round trip); a private endpoint (the first cron job's path in out/crons.json) is NOT reachable
# from outside (404); an endpoint that needs sign-in refuses an anonymous caller (401); when compose runs
# the stack, the cron scheduler is running. Prints "SELFHOST-SMOKE PASS|FAIL" and the app container's memory.
set -uo pipefail
BASE="${1:-http://127.0.0.1:8080}"
HERE="$(cd "$(dirname "$0")" && pwd)"
fail=0

check() { # name path expected-status...
  local name="$1" path="$2"
  shift 2
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$BASE$path")
  for want in "$@"; do
    if [ "$code" = "$want" ]; then
      echo "ok   $name $path → $code"
      return
    fi
  done
  echo "FAIL $name $path → $code (want $*)"
  fail=1
}

check health /health 200
check deep-health /health/deep 200
check pubsub-health /health/pubsub 200
check signed-in-only /identity/me 401
PRIVATE=$(node -e 'const c=require(process.argv[1]); const p=c.find((x)=>x.access==="private" && x.path && !x.path.includes(":")); console.log(p ? p.path : "")' "$HERE/out/crons.json" 2>/dev/null)
if [ -n "$PRIVATE" ]; then check private-not-exposed "$PRIVATE" 404; fi

if command -v docker >/dev/null && docker compose -f "$HERE/docker-compose.yml" ps -q app >/dev/null 2>&1; then
  ID=$(docker compose -f "$HERE/docker-compose.yml" ps -q app)
  [ -n "$ID" ] && echo "app memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$ID")"
  SID=$(docker compose -f "$HERE/docker-compose.yml" ps -q scheduler 2>/dev/null)
  if [ -n "$ID" ]; then
    STATE=$([ -n "$SID" ] && docker inspect --format '{{.State.Status}}' "$SID" 2>/dev/null)
    if [ "$STATE" = "running" ]; then echo "ok   scheduler running"; else echo "FAIL scheduler ${STATE:-absent}"; fail=1; fi
  fi
fi
if [ "$fail" = 0 ]; then echo "SELFHOST-SMOKE PASS $BASE"; else echo "SELFHOST-SMOKE FAIL $BASE"; exit 1; fi
