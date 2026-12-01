#!/usr/bin/env bash
# Load the demo world into a running local / CI backend as START and POLL, not as one request.
#
#   packages/academorix/cli/src/core/scripts/deploy/seed-world.sh
#
# POST /dev/seed-world/start answers at once with a run id; the world loads in the backend (15-30
# minutes, the same run and the same world as POST /dev/seed-world: services/platform/identity/tenancy/
# dev-seed-runs.ts); this script asks GET /dev/seed-world/runs/<id> every few seconds. No request
# stays open for more than a few seconds, so no proxy or gateway in between can cut the seed (CI saw
# `curl: (52) empty reply` at about 600 s with the server still seeding normally).
#
# It prints the seed's duration (a line in the log, and in the job summary when GitHub gives one) and
# keeps it, with the time of every step, as a small JSON file, so the duration can be followed from
# train to train.
#
# Environment:
#   API_URL                   the API origin (default http://localhost:4000)
#   ACADEMORIX_DEMO_PASSWORD  the demo accounts' password (12+ characters; sent on stdin, never an argument)
#   SEED_RESULT_OUT           where the run's result (users, steps, coverage) is written
#                             (default ${RUNNER_TEMP:-/tmp}/seed-world.json)
#   SEED_DURATION_OUT         where the duration file is written
#                             (default ${RUNNER_TEMP:-/tmp}/seed-world-duration.json)
#   SEED_BUDGET_MIN           give up after this many minutes (default 45)
#   SEED_POLL_SEC             seconds between polls (default 10)
# Exit status: 0 = the run succeeded; 1 = it failed, was lost (the backend restarted) or ran out of time.
set -euo pipefail

API_URL="${API_URL:-http://localhost:4000}"
TMP="${RUNNER_TEMP:-/tmp}"
RESULT_OUT="${SEED_RESULT_OUT:-$TMP/seed-world.json}"
DURATION_OUT="${SEED_DURATION_OUT:-$TMP/seed-world-duration.json}"
BUDGET_MIN="${SEED_BUDGET_MIN:-45}"
POLL_SEC="${SEED_POLL_SEC:-10}"
# A poll that fails (curl error, 5xx) is tried again; this many in a row end the wait.
MAX_POLL_FAILURES=12
: "${ACADEMORIX_DEMO_PASSWORD:?the demo password is not set}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
start_out="$work/start.json"
status_out="$work/status.json"

# Reads one field of a JSON file (dotted path); empty when it is missing.
field() { node -e 'let v=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));for(const k of process.argv[2].split("."))v=v?.[k];process.stdout.write(v==null?"":String(v))' "$1" "$2" 2>/dev/null || true; }

body="$(node -e 'process.stdout.write(JSON.stringify({demoPassword: process.env.ACADEMORIX_DEMO_PASSWORD}))')"
started=$SECONDS

# The body travels on stdin (the printf builtin, then curl's stdin): no process argument holds the password.
code="$(printf '%s' "$body" | curl -sS -o "$start_out" -w '%{http_code}' --max-time 60 \
  -X POST "$API_URL/dev/seed-world/start" -H 'content-type: application/json' --data-binary @-)" || code="000"
case "$code" in
  2*) ;;
  *) echo "::error::POST /dev/seed-world/start answered $code: $(head -c 2000 "$start_out" 2>/dev/null || true)"; exit 1 ;;
esac
run_id="$(field "$start_out" runId)"
[ -n "$run_id" ] || { echo "::error::POST /dev/seed-world/start answered no run id"; exit 1; }
echo "seed run $run_id started; polling every ${POLL_SEC}s (budget ${BUDGET_MIN} min)"

last_step=""
last_note=$SECONDS
failures=0
state=""
while :; do
  sleep "$POLL_SEC"
  if [ $((SECONDS - started)) -gt $((BUDGET_MIN * 60)) ]; then
    echo "::error::the demo world was not loaded within ${BUDGET_MIN} min (last step: ${last_step:-none})"; exit 1
  fi
  pcode="$(curl -sS -o "$status_out" -w '%{http_code}' --max-time 30 "$API_URL/dev/seed-world/runs/$run_id")" || pcode="000"
  case "$pcode" in
    2*) failures=0 ;;
    404)
      echo "::error::the backend does not know seed run $run_id any more (it restarted while seeding?) after $(((SECONDS - started) / 60)) min"; exit 1 ;;
    *)
      failures=$((failures + 1))
      echo "poll answered $pcode (${failures}/${MAX_POLL_FAILURES}); trying again"
      [ "$failures" -lt "$MAX_POLL_FAILURES" ] || { echo "::error::the seed status could not be read $MAX_POLL_FAILURES times in a row"; exit 1; }
      continue ;;
  esac
  state="$(field "$status_out" status)"
  step="$(field "$status_out" currentStep)"
  if [ "$step" != "$last_step" ] || [ $((SECONDS - last_note)) -ge 300 ]; then
    echo "seed: ${step:-starting} ($(field "$status_out" stepsDone)/$(field "$status_out" stepsTotal) steps, $(field "$status_out" durationSec) s)"
    last_step="$step"; last_note=$SECONDS
  fi
  case "$state" in
    succeeded|failed) break ;;
  esac
done

if [ "$state" = "failed" ]; then
  echo "::error::the demo world run failed after $(field "$status_out" durationSec) s: $(field "$status_out" error)"
  exit 1
fi

# The run's result, in the shape POST /dev/seed-world answers (callers print the steps and coverage from it).
node -e 'const fs=require("fs");const s=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));fs.writeFileSync(process.argv[2],JSON.stringify(s.result))' "$status_out" "$RESULT_OUT"

# The duration: one log line, the job summary, and a small file (the CI job uploads it as an artifact).
# shellcheck disable=SC2016 # JavaScript, not shell: its ${…} must not expand
node -e '
  const fs = require("fs");
  const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const c = s.result?.coverage ?? {};
  const out = {
    runId: s.runId,
    mode: s.mode,
    status: s.status,
    startedAt: s.startedAt,
    finishedAt: s.finishedAt,
    seconds: s.durationSec,
    minutes: Math.round(s.durationSec / 6) / 10,
    steps: (s.stepSeconds ?? []).filter((x) => x.name !== "settle"),
    settleSeconds: Math.round((s.stepSeconds ?? []).filter((x) => x.name === "settle").reduce((t, x) => t + x.seconds, 0) * 10) / 10,
    failedSteps: (s.steps ?? []).filter((x) => !x.ok).map((x) => x.name),
    tables: c.tables ?? null,
    tablesWithRows: c.withRows ?? null,
    commit: process.env.GITHUB_SHA ?? null,
    workflowRun: process.env.GITHUB_RUN_ID ?? null,
  };
  fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + "\n");
  const slow = [...out.steps].sort((a, b) => b.seconds - a.seconds).slice(0, 3).map((x) => `${x.name} ${x.seconds}s`).join(", ");
  const line = `seed duration: ${out.seconds} s (${out.minutes} min), ${out.steps.length} steps, coverage ${out.tablesWithRows}/${out.tables}; slowest: ${slow}`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Demo world seed\n\n${line}\n`);
' "$status_out" "$DURATION_OUT"
echo "seeded in $(((SECONDS - started) / 60)) min (duration file: $DURATION_OUT)"
