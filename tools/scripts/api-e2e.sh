#!/usr/bin/env bash
# API e2e: start the backend if needed, seed, run the Playwright "api" project, print the summary.
#
#   ACADEMORIX_DEMO_PASSWORD=... tools/scripts/api-e2e.sh [playwright args...]
#
# Environment
#   API_URL                   default http://localhost:4000
#   ACADEMORIX_DEMO_PASSWORD  the password handed to POST /dev/seed (never written anywhere).
#                             Unset: the seed gets no password; the suite still works because it
#                             signs in through the local-only POST /dev/sign-in.
#   API_E2E_KEEP=1            leave an `encore run` that this script started running afterwards
#   API_SWEEP_WRITES=0        sweeps send GET requests only
#   API_SWEEP_SERVICE=a,b     sweep only these services
# Exit code: 0 when every test passed, else Playwright's. Findings: tests/e2e/api/report/FINDINGS.md
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
api="${API_URL:-${E2E_API_URL:-http://localhost:4000}}"
api="${api%/}"
export API_URL="$api"
started_pid=""

cleanup() {
  if [[ -n "$started_pid" && "${API_E2E_KEEP:-0}" != "1" ]]; then
    kill "$started_pid" 2>/dev/null || true
    wait "$started_pid" 2>/dev/null || true
  fi
}
trap cleanup EXIT

# Any answer from the app (even 404) means it is up; 000 is no listener, 5xx the gateway alone.
up() {
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$api/dev/demo-accounts" || true)"
  # 502 / 503: the gateway answers while the app is still compiling — not up yet.
  [[ "$code" != 000 && "$code" -lt 500 ]]
}

if up; then
  echo "backend already running at $api"
else
  case "$api" in
    http://localhost:*|http://127.0.0.1:*) ;;
    *) echo "error: $api is not reachable and is not local; refusing to start encore for it" >&2; exit 2 ;;
  esac
  command -v encore >/dev/null || { echo "error: the encore CLI is not installed" >&2; exit 2; }
  log="$(mktemp -t api-e2e-encore.XXXXXX)"
  echo "starting encore run (log: $log)"
  (cd "$root/services" && exec encore run) >"$log" 2>&1 &
  started_pid=$!
  for _ in $(seq 1 180); do
    up && break
    kill -0 "$started_pid" 2>/dev/null || { echo "encore run exited early:" >&2; tail -n 30 "$log" >&2; exit 2; }
    sleep 2
  done
  up || { echo "error: backend did not become reachable within 6 minutes" >&2; tail -n 30 "$log" >&2; exit 2; }
fi

echo "seeding the demo world"
if [[ -n "${ACADEMORIX_DEMO_PASSWORD:-}" ]]; then
  seed_body="$(node -e 'process.stdout.write(JSON.stringify({demoPassword: process.env.ACADEMORIX_DEMO_PASSWORD}))')"
else
  seed_body='{}'
fi
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 300 -X POST "$api/dev/seed" \
  -H 'content-type: application/json' -H "Idempotency-Key: api-e2e-$(date +%s)" -d "$seed_body")"
if [[ "$code" != 2* ]]; then
  echo "error: POST /dev/seed answered $code" >&2
  exit 2
fi

echo "running the api project"
status=0
(cd "$root" && pnpm --filter @academorix/e2e api:e2e -- "$@") || status=$?

report="$root/tests/e2e/api/report/FINDINGS.md"
echo
echo "== summary =="
if [[ -f "$report" ]]; then sed -n '1,4p' "$report"; else echo "no report was written"; fi
echo "full report: $report"
exit "$status"
