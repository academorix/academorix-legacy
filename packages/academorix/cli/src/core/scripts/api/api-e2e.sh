#!/usr/bin/env bash
# API e2e: start the backend if needed, seed, run the Playwright "api" project, print the summary.
#
#   ACADEMORIX_DEMO_PASSWORD=... packages/academorix/cli/src/core/scripts/api/api-e2e.sh [playwright args...]
#
# Environment
#   API_URL                   default http://localhost:4000
#   ACADEMORIX_DEMO_PASSWORD  the password handed to POST /dev/seed (never written anywhere).
#                             Unset: the seed gets no password; the suite still works because it
#                             signs in through the local-only POST /dev/sign-in.
#   API_E2E_KEEP=1            leave an `encore run` that this script started running afterwards
#   API_SWEEP_WRITES=0        sweeps send GET requests only
#   API_SWEEP_SERVICE=a,b     sweep only these services
# Exit code: 0 when every test passed, else Playwright's. Findings: apps/academorix/journeys/src/__tests__/api/report/FINDINGS.md
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../../.." && pwd)"
api="${API_URL:-${E2E_API_URL:-http://localhost:4000}}"
api="${api%/}"
export API_URL="$api"
started_pid=""
own_ns=""

cleanup() {
  if [[ -n "$started_pid" && "${API_E2E_KEEP:-0}" != "1" ]]; then
    kill "$started_pid" 2>/dev/null || true
    wait "$started_pid" 2>/dev/null || true
  fi
  # In CI the backend ran in this job's OWN namespace: remove that namespace and its SQL container, nothing else.
  if [[ -n "${own_ns:-}" && "${API_E2E_KEEP:-0}" != "1" ]]; then
    bash "$root/.github/actions/encore-cli/own-namespace.sh" stop "$root/services" || true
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
  # In CI (GITHUB_RUN_ID is set) the backend gets its own Encore namespace, so its Postgres container is its own and no
  # other job on the machine shares it (the default namespace is shared by every job that tests this app folder).
  ns_args=()
  if [[ -n "${GITHUB_RUN_ID:-}" ]]; then
    bash "$root/.github/actions/encore-cli/own-namespace.sh" start api-e2e "$root/services"
    own_ns="$(cat "$root/services/.encore/job-namespace")"
    ns_args=(--namespace "$own_ns")
  fi
  echo "starting encore run (log: $log)"
  (cd "$root/services" && exec encore run --browser=never ${ns_args[@]+"${ns_args[@]}"}) >"$log" 2>&1 &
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
# The body (it can hold the demo password) goes to curl on stdin, never as a command argument: an argument is visible
# to every user of the machine in `ps`. `printf` is a shell builtin.
code="$(printf '%s' "$seed_body" | curl -s -o /dev/null -w '%{http_code}' --max-time 300 -X POST "$api/dev/seed" \
  -H 'content-type: application/json' -H "Idempotency-Key: api-e2e-$(date +%s)" --data-binary @-)"
if [[ "$code" != 2* ]]; then
  echo "error: POST /dev/seed answered $code" >&2
  exit 2
fi

echo "running the api project"
status=0
(cd "$root" && pnpm --filter @academorix/journeys api:e2e -- "$@") || status=$?

report="$root/apps/e2e/src/__tests__/api/report/FINDINGS.md"
echo
echo "== summary =="
if [[ -f "$report" ]]; then sed -n '1,4p' "$report"; else echo "no report was written"; fi
echo "full report: $report"
exit "$status"
