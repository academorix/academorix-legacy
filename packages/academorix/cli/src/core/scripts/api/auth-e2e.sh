#!/usr/bin/env bash
# Auth end to end: every sign-in, session, academy-switch, second-factor and operator-gate
# scenario against a running local backend, with one pass / fail table and a findings report.
#
#   packages/academorix/cli/src/core/scripts/api/auth-e2e.sh                 all auth scenarios (auth, identity, support specs)
#   packages/academorix/cli/src/core/scripts/api/auth-e2e.sh -g "email link" only the scenarios whose name matches
#   packages/academorix/cli/src/core/scripts/api/auth-e2e.sh --rate <url>    throttling check against STAGING only
#                                             (sign-in limits are off on a local backend)
#
# Environment
#   API_URL                   default http://localhost:4000 (must be local, exactly as
#                             apps/academorix/journeys/src/__tests__/api/support/env.ts `isLocalApi` reads it: sessions come
#                             from the local-only POST /dev/sign-in)
#   ACADEMORIX_DEMO_PASSWORD  the password the demo world was seeded with. Unset: the two
#                             scenarios that type the seeded coach's password are skipped. Never
#                             written or printed by this script.
# The backend must already be running and seeded (`encore run`, `pnpm seed:dev`); this script
# never starts, seeds or resets anything. Findings: apps/academorix/journeys/src/__tests__/api/report/FINDINGS.md
#
# --rate <url>: three cases on /auth/*, each telling one limit apart from the others. Only the
# staging API hosts below are accepted; there is no way to point it at production. Every request
# uses a throwaway address that has no account (auth-e2e-<random>@example.test), so no member is
# locked out and no email is sent (sign-up is invite-only there). Prints status and code only,
# never a body.
#   ip       Better Auth's per-network rule (`/sign-in*`: 3 per 10 s per address + path). Six
#            wrong sign-ins back to back, each for a NEW address, so neither per-address limit can
#            fire: a 429 with no `code` (Better Auth's limiter) and a Retry-After must come by #4.
#   lockout  the per-account lockout (sign-in-lockout.ts: 5 wrong passwords per address per
#            15 min). One address, wrong passwords paced 4 s apart (under the per-network rule):
#            #1-#5 are 401, #6 is 429 with code SIGN_IN_LOCKED.
#   address  the per-address limit (auth-rate-limit.ts: /sign-in/magic-link 5 per 15 min). One
#            address asks for a link, paced 4 s apart: #1-#5 are 200, #6 is 429 with code
#            resource_exhausted (the lockout counts wrong passwords only, so it cannot fire here).
# Between cases the script waits 11 s so one case's per-network window never spills into the next.
# A case where every request was unreachable (000) fails; it never reads as "not throttled".
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../../.." && pwd)"

# The staging API hosts (apps/academorix/help/src/internal/runbooks/review-loop.md): staging today, staging-aws after the
# cutover, and their Encore URLs. Nothing else, and never a production host.
RATE_HOSTS=(
  staging.api.academorix.com
  api.academorix.online
  staging-academorix-xt52.encr.app
  staging-aws-academorix-xt52.encr.app
)

if [[ "${1:-}" == "--rate" ]]; then
  url="${2:-}"
  while [[ "$url" == */ ]]; do url="${url%/}"; done
  host=""
  if [[ "$url" =~ ^https://([a-z0-9.-]+)$ ]]; then host="${BASH_REMATCH[1]}"; fi
  allowed=""
  for h in "${RATE_HOSTS[@]}"; do if [[ "$host" == "$h" ]]; then allowed=1; fi; done
  if [[ -z "$allowed" ]]; then
    echo "refused: --rate runs only against a staging API origin: ${RATE_HOSTS[*]/#/https://}" >&2
    echo "         (got '${url}'; production and every other host are never accepted)" >&2
    exit 2
  fi

  # A trusted console origin of that environment (Better Auth checks the Origin of a sign-in).
  case "$host" in
    api.academorix.online | staging-aws-*) origin="https://app.academorix.online" ;;
    *) origin="https://staging.console.academorix.com" ;;
  esac
  hdr="$(mktemp)"
  body="$(mktemp)"
  trap 'rm -f "$hdr" "$body"' EXIT
  # shellcheck disable=SC2329 # post and the *_each callbacks are called through run_case
  # One POST; prints "<status> <code>" (code = the body's "code" field or "-"). Body never shown.
  post() {
    local path="$1" data="$2" status code
    : >"$hdr"
    : >"$body"
    status="$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' --max-time 15 -X POST "$url$path" \
      -H 'content-type: application/json' -H "origin: $origin" \
      --data "$data" || true)"
    code="$(grep -o '"code" *: *"[A-Za-z_]*"' "$body" 2>/dev/null | head -1 | sed 's/.*"\([A-Za-z_]*\)"$/\1/' || true)"
    echo "${status:-000} ${code:--}"
  }
  retry_after() { grep -i '^retry-after:' "$hdr" 2>/dev/null | tr -d '\r' | sed 's/^[^:]*: *//' || true; }
  fresh() { echo "auth-e2e-$(date +%s)-$RANDOM$RANDOM@example.test"; }
  failures=0
  fail() { echo "  FAIL: $*"; failures=$((failures + 1)); }

  # Runs `n` requests via the callback `$1 <i>`, paced `$2` seconds; stops at the first 429.
  # Sets: seen (statuses), reached (all non-000?), hit (index of the 429), hitcode, hitretry.
  run_case() {
    local each="$1" pace="$2" n="$3" i out status code
    seen=""; reached=""; hit=""; hitcode=""; hitretry=""
    for ((i = 1; i <= n; i++)); do
      out="$("$each" "$i")"
      status="${out%% *}"
      code="${out#* }"
      printf '    #%-2s %s %s\n' "$i" "$status" "$code"
      seen="$seen $status"
      if [[ "$status" != 000 ]]; then reached=1; fi
      if [[ "$status" == 429 ]]; then hit="$i"; hitcode="$code"; hitretry="$(retry_after)"; break; fi
      if ((i < n && pace > 0)); then sleep "$pace"; fi
    done
  }

  echo "== ip: per-network rule (new address every request, no pause) =="
  # shellcheck disable=SC2329
  ip_each() { post /auth/sign-in/email "{\"email\":\"$(fresh)\",\"password\":\"wrong-$1-$RANDOM\"}"; }
  run_case ip_each 0 6
  if [[ -z "$reached" ]]; then fail "ip: $url was unreachable (every request 000)"
  elif [[ -z "$hit" ]]; then fail "ip: 6 back-to-back sign-ins were never throttled (statuses:$seen)"
  elif ((hit > 4)); then fail "ip: throttled only at #$hit (the rule is 3 per 10 s)"
  elif [[ "$hitcode" == SIGN_IN_LOCKED || "$hitcode" == resource_exhausted ]]; then
    fail "ip: the 429 at #$hit carries $hitcode, which is not the per-network rule"
  elif [[ -z "$hitretry" ]]; then fail "ip: throttled at #$hit but with no Retry-After"
  else echo "  PASS: per-network rule at #$hit (status 429, code $hitcode, Retry-After $hitretry)"; fi
  sleep 11

  echo "== lockout: per-account lockout (one address, wrong passwords, 4 s apart) =="
  locked="$(fresh)"
  # shellcheck disable=SC2329
  lock_each() { post /auth/sign-in/email "{\"email\":\"$locked\",\"password\":\"wrong-$1-$RANDOM\"}"; }
  run_case lock_each 4 6
  if [[ -z "$reached" ]]; then fail "lockout: $url was unreachable (every request 000)"
  elif [[ -z "$hit" ]]; then fail "lockout: 6 wrong passwords for one address were never refused (statuses:$seen)"
  elif [[ "$hit" != 6 || "$hitcode" != SIGN_IN_LOCKED ]]; then
    fail "lockout: expected 429 SIGN_IN_LOCKED at #6, got 429 $hitcode at #$hit"
  elif [[ "$seen" != " 401 401 401 401 401 429" ]]; then fail "lockout: expected 401 x5 then 429 (statuses:$seen)"
  else echo "  PASS: lockout at #6 (status 429, code $hitcode${hitretry:+, Retry-After $hitretry})"; fi
  sleep 11

  echo "== address: per-address limit (one address asks for a link, 4 s apart) =="
  linked="$(fresh)"
  # shellcheck disable=SC2329
  link_each() { post /auth/sign-in/magic-link "{\"email\":\"$linked\",\"callbackURL\":\"/\"}"; }
  run_case link_each 4 6
  if [[ -z "$reached" ]]; then fail "address: $url was unreachable (every request 000)"
  elif [[ -z "$hit" ]]; then fail "address: 6 links for one address were never refused (statuses:$seen)"
  elif [[ "$hit" != 6 || "$hitcode" != resource_exhausted ]]; then
    fail "address: expected 429 resource_exhausted at #6, got 429 $hitcode at #$hit"
  elif [[ -z "$hitretry" ]]; then fail "address: throttled at #6 but with no Retry-After"
  else echo "  PASS: per-address limit at #6 (status 429, code $hitcode, Retry-After $hitretry)"; fi

  if ((failures)); then echo "FAIL: $failures of 3 cases"; exit 1; fi
  echo "PASS: all 3 limits answer as designed"
  exit 0
fi

api="${API_URL:-${E2E_API_URL:-http://localhost:4000}}"
while [[ "$api" == */ ]]; do api="${api%/}"; done # env.ts trimSlash: every trailing slash
export API_URL="$api"
# Exactly env.ts `isLocalApi`: /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
if ! [[ "$api" =~ ^https?://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$ ]]; then
  echo "error: $api is not local; these scenarios mint sessions with the local-only /dev/sign-in" >&2
  exit 2
fi
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$api/dev/demo-accounts" || true)"
if [[ "$code" == 000 || "$code" -ge 500 ]]; then
  echo "error: no backend at $api (start it with: cd services && encore run)" >&2
  exit 2
fi
if [[ -z "${ACADEMORIX_DEMO_PASSWORD:-}" ]]; then
  echo "note: ACADEMORIX_DEMO_PASSWORD is not set; the two seeded-password scenarios are skipped"
fi

results="$(mktemp)"
trap 'rm -f "$results"' EXIT
status=0
(cd "$root/apps/e2e" && PLAYWRIGHT_JSON_OUTPUT_NAME="$results" E2E_ONLY=api pnpm exec playwright test \
  --project=api api/scenarios/auth.spec.ts api/scenarios/identity.spec.ts api/scenarios/support.spec.ts \
  --reporter=list,json,./api/support/findings-reporter.ts "$@") || status=$?

report="$root/apps/e2e/src/__tests__/api/report/FINDINGS.md"
echo
echo "== summary =="
if [[ -f "$report" ]]; then sed -n '1,4p' "$report"; else echo "no report was written"; fi
echo "full report: $report"
# A run where every scenario was skipped (or none ran) proves nothing: fail it.
# shellcheck disable=SC2016 # the JavaScript is single-quoted on purpose
counts="$(node -e '
  const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).stats ?? {};
  const ran = (s.expected ?? 0) + (s.unexpected ?? 0) + (s.flaky ?? 0);
  console.log(`${ran} passed ${s.expected ?? 0}, failed ${s.unexpected ?? 0}, flaky ${s.flaky ?? 0}, skipped ${s.skipped ?? 0}`);
' "$results" 2>/dev/null || echo "0 no results were written")"
echo "scenarios: ${counts#* }"
if [[ "${counts%% *}" == 0 ]]; then
  echo "FAIL: no scenario ran (every one was skipped, or the run never started)"
  if [[ "$status" == 0 ]]; then status=1; fi
fi
exit "$status"
