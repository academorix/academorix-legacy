#!/usr/bin/env bash
# Load the demo world into ANY non-production environment — owner decisions 2026-10-04: local,
# dev, preview and staging all hold the same full demo world. Production is refused in code
# (services/platform/service-kit/seed/policy.ts); this script refuses it too.
#
#   node packages/academorix/cli/bin/academorix.mjs deploy seed-env <local|dev|preview|staging-gcp|staging-aws> [--reset] [--pr <n>] [--no-wait]
#
#   (no flag)   seed: idempotent, a rerun creates no duplicates
#   --reset     FULL wipe first: EVERY row of EVERY app table in every service — real sign-ups
#               included — then the demo world. You are asked to type the environment's name;
#               with no terminal (CI: .github/workflows/seed-staging.yml) the typed name comes from
#               SEED_RESET_CONFIRM and must equal it, else nothing is done.
#   --pr <n>    preview only: the pull request number (or set SEED_API_URL)
#   --testers add|remove
#               acceptance testers (ACA-2016): invite (add) or revoke the pending invites of (remove)
#               the people named in the ACCEPTANCE_TESTERS environment variable, a JSON object of role
#               to email ({"admin":"a@x.example","front_desk":"b@y.example","coach":"c@z.example"};
#               owner and guardian are refused: use the demo personas). The list reaches the server on
#               curl's stdin only, never as an argument, in a file or in the output (counts only). Not
#               combined with --reset. With the variable unset nothing is done and the script says so.
#   --world demo|review
#               which world a cloud run loads (ACA-2849): demo (default) or the App Store review academy
#               ({"mode":"review"}); not combined with --reset, --testers or local. `academorix db seed` passes it.
#   --no-wait   queue the run and stop (CI after every dev deploy: backend.yml); the server runs
#               one at a time, so a run already in flight is answered instead of doubled
#
# Environments (apps/academorix/docs/src/internal/runbooks/review-loop.md):
#   staging       REFUSED (CTO 24 Nov): Encore Cloud's old environment, awaiting deletion
#   staging-aws   Encore `staging-aws` (UAE), https://api.academorix.online
#   staging-gcp   Encore `staging-gcp` (academorix-staging, europe-west1); no fixed address yet:
#                 set SEED_API_URL (the staging-gcp GitHub Environment's variable in CI)
#   dev           the Encore env that tracks integrate/launch: DEV_ENCORE_ENV (default `dev`; never
#                 `staging`), https://<DEV_ENCORE_ENV>-academorix-xt52.encr.app
#   preview       Encore `pr<N>`, https://pr<N>-academorix-xt52.encr.app (it also seeds itself at start)
#
# local    needs `encore run` (services/). --reset runs `encore db reset --all` (every service
#          database, migrations re-applied), then POST /dev/seed-world. The demo accounts get
#          ACADEMORIX_DEMO_PASSWORD from your shell when set (else passwordless).
# cloud    POST /ops/seed-demo | /ops/reset-demo with that environment's SeedKey, read from
#          Infisical (/services/backend; dev and previews use the `dev` values, staging `staging`)
#          into a shell variable and handed to curl on stdin — never echoed, never on a command
#          line, never in a file. In CI the key comes from the job's SEED_KEY secret instead (same
#          rules). The run is queued; the script follows it and prints the coverage.
#
# Demo accounts and what to test: apps/academorix/docs/src/internal/standards/demo-accounts.md. Their password is the
# DemoAccountPassword secret in Infisical — this script never reads it.
set -euo pipefail
set +x

usage() { echo "usage: $0 <local|dev|preview|staging-gcp|staging-aws> [--reset] [--pr <n>] [--testers add|remove] [--world demo|review]" >&2; exit 2; }
env_name="${1:-}"; shift || true
reset=0; pr=""; wait_run=1; testers=""; world="demo"
while (($#)); do
  case "$1" in
    --reset) reset=1 ;;
    --no-wait) wait_run=0 ;;
    --testers) testers="${2:-}"; shift ;;
    --pr) pr="${2:-}"; shift ;;
    --world) world="${2:-}"; shift ;;
    *) usage ;;
  esac
  shift
done

case "$testers" in ""|add|remove) ;; *) usage ;; esac
case "$world" in demo|review) ;; *) usage ;; esac
if [[ "$world" == review ]] && { ((reset)) || [[ -n "$testers" || "$env_name" == local ]]; }; then
  echo "--world review is its own cloud run (not with --reset, --testers or local)." >&2; exit 2
fi
if [[ -n "$testers" ]] && { ((reset)) || [[ "$env_name" == local ]]; }; then
  echo "--testers is its own run (not with --reset, not on local)." >&2; exit 2
fi
case "$env_name" in
  local|dev|preview|staging-aws|staging-gcp) ;;
  staging) echo "plain staging is not seeded any more (old environment, awaiting deletion): use staging-gcp or staging-aws." >&2; exit 1 ;;
  prod|production-aws|production|production-gcp) echo "production is never seeded or wiped." >&2; exit 1 ;;
  *) usage ;;
esac

root="$(git rev-parse --show-toplevel)"

confirm_reset() {
  local expect="$1"
  echo "--reset WIPES EVERY ROW of every app table in every service of '$expect'"
  echo "(real sign-ups included), then loads the demo world."
  if [[ -n "${SEED_RESET_CONFIRM:-}" ]]; then
    typed="$SEED_RESET_CONFIRM"
  elif [[ -t 0 ]]; then
    read -r -p "Type the environment name ($expect) to continue: " typed
  else
    echo "no terminal and SEED_RESET_CONFIRM is not set; nothing done." >&2; exit 1
  fi
  [[ "$typed" == "$expect" ]] || { echo "not confirmed; nothing done." >&2; exit 1; }
}

# --- local ---------------------------------------------------------------------------------------
if [[ "$env_name" == "local" ]]; then
  command -v encore >/dev/null || { echo "encore CLI not found" >&2; exit 1; }
  if ((reset)); then
    confirm_reset local
    (cd "$root/services" && encore db reset --all)
    echo "databases reset; if \`encore run\` was running, give it a moment to reconnect (or restart it)."
  fi
  cd "$root/services"
  exec node scripts/seed-dev.mjs
fi

# --- cloud: dev, preview, staging ------------------------------------------------------------------
app_id="academorix-xt52"
case "$env_name" in
  staging-aws) infisical_env="staging"; encore_env="staging-aws"; default_url="https://api.academorix.online" ;;
  staging-gcp)
    infisical_env="staging"; encore_env="staging-gcp"; default_url=""
    [[ -n "${SEED_API_URL:-}" ]] || { echo "staging-gcp has no fixed address yet: set SEED_API_URL." >&2; exit 2; } ;;
  dev)
    encore_env="${DEV_ENCORE_ENV:-dev}"
    [[ "$encore_env" != staging && "$encore_env" != staging-aws && "$encore_env" != staging-gcp && "$encore_env" != prod* ]] ||
      { echo "dev is never the Encore environment '$encore_env'." >&2; exit 1; }
    infisical_env="dev"; default_url="https://$encore_env-$app_id.encr.app" ;;
  preview)
    infisical_env="dev"
    [[ -n "$pr" || -n "${SEED_API_URL:-}" ]] || { echo "preview needs --pr <n> or SEED_API_URL" >&2; exit 2; }
    encore_env="pr$pr"; default_url="https://pr$pr-$app_id.encr.app" ;;
esac
api="${SEED_API_URL:-$default_url}"

[[ -n "${SEED_KEY:-}" ]] || command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
command -v curl >/dev/null || { echo "curl not found" >&2; exit 1; }
command -v node >/dev/null || { echo "node not found (reads the JSON answers)" >&2; exit 1; }

((reset)) && confirm_reset "$encore_env"

if [[ -n "${SEED_KEY:-}" ]]; then
  key="$SEED_KEY"; unset SEED_KEY
elif ! key="$(infisical secrets get SeedKey --env="$infisical_env" --path=/services/backend --plain --silent 2>/dev/null)" \
  || [[ -z "$key" ]]; then
  echo "SeedKey is missing in Infisical ($infisical_env, /services/backend)." >&2
  exit 1
fi
trap 'unset key' EXIT

idem="seed-env-$env_name-$(date -u +%Y%m%dT%H%M%S)-$RANDOM$RANDOM"

# The key travels on stdin (`-H @-`), never as an argument. Prints the body, then the status code.
post() {
  printf 'X-Seed-Key: %s\nIdempotency-Key: %s\n' "$key" "$idem" |
    curl --silent --show-error --max-time 60 -X POST -H @- \
      -H 'content-type: application/json' --data-binary "$2" \
      --write-out '\n%{http_code}' "$api$1"
}
get() {
  printf 'X-Seed-Key: %s\n' "$key" |
    curl --silent --show-error --max-time 60 -H @- --write-out '\n%{http_code}' "$api$1"
}
json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);const r=('"$1"')(v);if(r!==undefined)console.log(r)})'; }

if [[ -n "$testers" ]]; then
  if [[ -z "${ACCEPTANCE_TESTERS:-}" ]]; then
    echo "ACCEPTANCE_TESTERS is not set: no testers to $testers (setting the list is an owner step)."; exit 0
  fi
  list="$ACCEPTANCE_TESTERS"; unset ACCEPTANCE_TESTERS
  # The body is built from the variable by node (stdin in, stdout out); a bad list is named, never echoed.
  if ! body="$(printf '%s' "$list" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let t;try{t=JSON.parse(s)}catch{process.exit(3)}const o={mode:"testers",testers:t};if(process.argv[1]==="remove")o.remove=true;process.stdout.write(JSON.stringify(o))})' "$testers")"; then
    unset list; echo "ACCEPTANCE_TESTERS is not a valid JSON object of role to email." >&2; exit 2
  fi
  unset list
  echo "POST $api/ops/seed-demo (testers $testers)"
  # Headers through a process substitution and the body on stdin: neither the key nor an address is ever an argument.
  out="$(printf '%s' "$body" | curl --silent --show-error --max-time 120 -X POST \
    -H @<(printf 'X-Seed-Key: %s\nIdempotency-Key: %s\n' "$key" "$idem") -H 'content-type: application/json' \
    --data-binary @- --write-out '\n%{http_code}' "$api/ops/seed-demo")"
  unset body
  code="${out##*$'\n'}"; resp="${out%$'\n'*}"
  if [[ "$code" != "200" ]]; then
    echo "refused ($code): $(printf '%s' "$resp" | json 'v=>v.message??v.code')" >&2; exit 1
  fi
  printf '%s' "$resp" | json 'v=>`testers ${v.testers?"done":"?"}: ${v.testers?`${v.testers.invited} invited, ${v.testers.skipped} skipped, ${v.testers.removed} revoked`:""}`'
  exit 0
fi

if ((reset)); then
  path="/ops/reset-demo"; body="{\"confirm\":\"$encore_env\"}"
else
  path="/ops/seed-demo"; body='{}'
  if [[ "$world" == review ]]; then body='{"mode":"review"}'; fi
fi
echo "POST $api$path"
out="$(post "$path" "$body")"
code="${out##*$'\n'}"
resp="${out%$'\n'*}"
if [[ "$code" != "200" ]]; then
  # not_found = wrong key, SeedKey unset in Encore, or an environment that refuses seeding.
  echo "refused ($code): $(printf '%s' "$resp" | json 'v=>v.message??v.code')" >&2
  exit 1
fi
run_id="$(printf '%s' "$resp" | json 'v=>v.runId')"
status_path="$(printf '%s' "$resp" | json 'v=>v.statusPath')"
echo "queued run $run_id ($(printf '%s' "$resp" | json 'v=>v.status'))"
if ((!wait_run)); then
  echo "not waiting (--no-wait); follow it with: GET $api$status_path (X-Seed-Key)"
  exit 0
fi

# The run is a chain of short steps; it may take 30+ minutes. Poll every 60 s (the status
# endpoint shares the per-IP rate limit with the trigger, 20 calls per 15 minutes: 15 s and
# 30 s polls both ran into 429s).
deadline=$((SECONDS + 90 * 60))
while ((SECONDS < deadline)); do
  sleep 60
  out="$(get "$status_path")"
  code="${out##*$'\n'}"
  resp="${out%$'\n'*}"
  [[ "$code" == "200" ]] || { echo "status check failed ($code), retrying"; continue; }
  status="$(printf '%s' "$resp" | json 'v=>v.status')"
  echo "  $(date -u +%H:%M:%S) UTC  $status$(printf '%s' "$resp" | json 'v=>v.stepsTotal?`  ${v.stepsDone}/${v.stepsTotal} steps, at ${v.currentStep??"-"}`:""')"
  case "$status" in
    succeeded)
      printf '%s' "$resp" | json 'v=>{const r=v.result,c=r.coverage;
        const lines=[`academies: ${r.tenants.map(t=>`${t.slug} (${t.created?"new":"existing"})`).join(", ")}`,
          `people: ${r.users}, password accounts: ${r.passwordAccounts}`,
          ...(r.purge?[`reset: ${r.purge.deleted} rows of ${r.purge.tenants} academies deleted in ${r.purge.services} services`]:[]),
          ...r.steps.filter(s=>s.name!=="settle").map(s=>`${s.ok?"ok  ":"FAIL"} ${s.name}: ${s.detail}`),
          `coverage: ${c.withRows}/${c.tables} tenant-owned tables have rows`,
          ...c.empty.map(t=>`  empty: ${t}`),...c.unreadable.map(t=>`  unreadable: ${t}`)];
        return lines.join("\n")}'
      exit 0
      ;;
    failed)
      echo "run failed: $(printf '%s' "$resp" | json 'v=>v.error')" >&2
      exit 1
      ;;
  esac
done
echo "gave up waiting after 90 minutes; check run $run_id later: GET $status_path" >&2
exit 1
