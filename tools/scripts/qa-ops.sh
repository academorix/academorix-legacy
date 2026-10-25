#!/usr/bin/env bash
# QA helpers for the non-production environments (owner decision 2026-10-25). Production refuses
# both endpoints in code (services/lib/seed/policy.ts); this script refuses it too.
#
#   bash tools/scripts/qa-ops.sh <dev|staging> outbox <address> [count]
#       The latest email(s) sent to a QA address (`*@qa.academorix.test`, `*@resend.dev`):
#       subject, time, every link, then the text body. `GET /ops/outbox`
#       (services/platform/notifications/qa-outbox.ts). `--links` after the address prints only
#       the newest email's links, one per line (for scripts: `... outbox a@qa.academorix.test --links | head -1`).
#   bash tools/scripts/qa-ops.sh <dev|staging> operator
#       Create / refresh the QA operator `qa.operator@elite.academy` (DemoAccountPassword), enrol
#       its TOTP from Infisical `QaOperatorTotpSecret` and put it on the operator roster.
#       `POST /ops/qa-operator` (services/platform/identity/qa-operator.ts).
#
# Secrets: SeedKey and QaOperatorTotpSecret are read from Infisical (/services/backend; dev uses
# the `dev` values) into shell variables and handed to curl on stdin — never echoed, never on a
# command line, never in a file. QaOperatorTotpSecret is set by the owner (16+ random characters);
# an authenticator's key is base32 of that value (6 digits, 30 s).
set -euo pipefail
set +x

usage() { echo "usage: $0 <dev|staging> outbox <address> [count|--links] | operator" >&2; exit 2; }
env_name="${1:-}"; cmd="${2:-}"
case "$env_name" in
  staging) infisical_env="staging"; default_url="https://staging.api.academorix.com" ;;
  dev) infisical_env="dev"; default_url="https://dev-academorix-xt52.encr.app" ;;
  prod|production) echo "production has no QA outbox or QA operator." >&2; exit 1 ;;
  *) usage ;;
esac
api="${QA_API_URL:-$default_url}"
for c in infisical curl node; do command -v "$c" >/dev/null || { echo "$c not found" >&2; exit 1; }; done

read_secret() {
  infisical secrets get "$1" --env="$infisical_env" --path=/services/backend --plain --silent 2>/dev/null || true
}
key="$(read_secret SeedKey)"
[[ -n "$key" ]] || { echo "SeedKey is missing in Infisical ($infisical_env, /services/backend)." >&2; exit 1; }
trap 'unset key totp' EXIT

case "$cmd" in
  outbox)
    addr="${3:-}"; [[ -n "$addr" ]] || usage
    mode="${4:-1}"; count=1; links_only=0
    if [[ "$mode" == "--links" ]]; then links_only=1; else count="$mode"; fi
    q="$(node -e 'console.log(new URLSearchParams({email:process.argv[1],limit:process.argv[2]}).toString())' "$addr" "$count")"
    out="$(printf 'X-Seed-Key: %s\n' "$key" |
      curl --silent --show-error --max-time 30 -H @- --write-out '\n%{http_code}' "$api/ops/outbox?$q")"
    code="${out##*$'\n'}"; body="${out%$'\n'*}"
    [[ "$code" == "200" ]] || { echo "refused ($code)" >&2; exit 1; }
    printf '%s' "$body" | LINKS_ONLY="$links_only" node -e '
      let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
        const {emails}=JSON.parse(s);
        if(!emails.length){console.error("no email yet");process.exit(3)}
        if(process.env.LINKS_ONLY==="1"){for(const l of emails[0].links)console.log(l);return}
        for(const e of emails){console.log(`${e.sentAt}  ${e.subject}`);for(const l of e.links)console.log(`  ${l}`);console.log(`\n${e.text}\n---`)}
      })'
    ;;
  operator)
    totp="$(read_secret QaOperatorTotpSecret)"
    [[ -n "$totp" ]] || { echo "QaOperatorTotpSecret is missing in Infisical ($infisical_env, /services/backend) — the owner sets it." >&2; exit 1; }
    # The key goes in through a /dev/fd pipe (-H @<(…)), the body on stdin: neither touches disk.
    out="$(TOTP="$totp" node -e 'process.stdout.write(JSON.stringify({totpSecret:process.env.TOTP}))' |
      curl --silent --show-error --max-time 60 -X POST -H @<(printf 'X-Seed-Key: %s\n' "$key") \
        -H 'content-type: application/json' --data-binary @- \
        --write-out '\n%{http_code}' "$api/ops/qa-operator" 2>&1)" || true
    code="${out##*$'\n'}"
    [[ "$code" == "200" ]] || { echo "refused ($code)" >&2; exit 1; }
    echo "QA operator ready: qa.operator@elite.academy (DemoAccountPassword + TOTP), roster: support, verification_review, releases"
    ;;
  *) usage ;;
esac
