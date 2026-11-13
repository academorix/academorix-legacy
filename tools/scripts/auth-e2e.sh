#!/usr/bin/env bash
# Auth end to end: every sign-in, session, academy-switch, second-factor and operator-gate
# scenario against a running local backend, with one pass / fail table and a findings report.
#
#   tools/scripts/auth-e2e.sh                 all auth scenarios (auth, identity, support specs)
#   tools/scripts/auth-e2e.sh -g "email link" only the scenarios whose name matches
#   tools/scripts/auth-e2e.sh --rate <url>    throttling check against a DEPLOYED environment
#                                             (sign-in limits are off on a local backend)
#
# Environment
#   API_URL                   default http://localhost:4000 (must be local: sessions come from
#                             the local-only POST /dev/sign-in)
#   ACADEMORIX_DEMO_PASSWORD  the password the demo world was seeded with. Unset: the two
#                             scenarios that type a real password are skipped. Never written
#                             or printed by this script.
# The backend must already be running and seeded (`encore run`, `pnpm seed:dev`); this script
# never starts, seeds or resets anything. Findings: tests/e2e/api/report/FINDINGS.md
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

if [[ "${1:-}" == "--rate" ]]; then
  url="${2:-}"
  url="${url%/}"
  case "$url" in
    https://*) ;;
    *) echo "usage: auth-e2e.sh --rate https://<deployed api origin>   (not a local backend)" >&2; exit 2 ;;
  esac
  # A throwaway address that can have no account: 12 wrong sign-ins, the limit is 10 per 15 min.
  email="auth-e2e-$(date +%s)@example.test"
  echo "sending 12 wrong sign-ins for a throwaway address to $url"
  limited=""
  for i in $(seq 1 12); do
    code="$(curl -s -o /dev/null -D /tmp/auth-e2e-headers.$$ -w '%{http_code}' --max-time 15 \
      -X POST "$url/auth/sign-in/email" -H 'content-type: application/json' \
      -d "{\"email\":\"$email\",\"password\":\"wrong-$i-$RANDOM\"}" || true)"
    printf '  #%-2s %s\n' "$i" "$code"
    if [[ "$code" == 429 ]]; then limited="$i"; break; fi
  done
  retry="$(grep -i '^retry-after:' /tmp/auth-e2e-headers.$$ 2>/dev/null | tr -d '\r' || true)"
  rm -f /tmp/auth-e2e-headers.$$
  if [[ -z "$limited" ]]; then echo "FAIL: 12 wrong sign-ins were never throttled"; exit 1; fi
  if [[ -z "$retry" ]]; then echo "FAIL: throttled at #$limited but with no Retry-After"; exit 1; fi
  echo "PASS: throttled at #$limited ($retry)"
  exit 0
fi

api="${API_URL:-${E2E_API_URL:-http://localhost:4000}}"
api="${api%/}"
export API_URL="$api"
case "$api" in
  http://localhost:*|http://127.0.0.1:*) ;;
  *) echo "error: $api is not local; these scenarios mint sessions with the local-only /dev/sign-in" >&2; exit 2 ;;
esac
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$api/dev/demo-accounts" || true)"
if [[ "$code" == 000 || "$code" -ge 500 ]]; then
  echo "error: no backend at $api (start it with: cd services && encore run)" >&2
  exit 2
fi
if [[ -z "${ACADEMORIX_DEMO_PASSWORD:-}" ]]; then
  echo "note: ACADEMORIX_DEMO_PASSWORD is not set; the two real-password scenarios are skipped"
fi

status=0
(cd "$root/tests/e2e" && E2E_ONLY=api pnpm exec playwright test --project=api \
  api/scenarios/auth.spec.ts api/scenarios/identity.spec.ts api/scenarios/support.spec.ts \
  --reporter=list,./api/support/findings-reporter.ts "$@") || status=$?

report="$root/tests/e2e/api/report/FINDINGS.md"
echo
echo "== summary =="
if [[ -f "$report" ]]; then sed -n '1,4p' "$report"; else echo "no report was written"; fi
echo "full report: $report"
exit "$status"
