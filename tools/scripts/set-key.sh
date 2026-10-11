#!/usr/bin/env bash
# Set one key everywhere it belongs (Infisical vault of record, Encore, the landing Worker, EAS), per
# environment. The value is read silently (or from a file with @path, or generated with `gen`) and piped
# to each store; it is never echoed, logged or written to the repo. Where each key comes from:
# docs/OWNER-ACTIONS.md.
#
#   tools/scripts/set-key.sh --list            # every key, its environments and targets
#   tools/scripts/set-key.sh --status          # which Encore keys are missing for staging / prod
#   tools/scripts/set-key.sh ResendWebhookSecret
#   DRY=1 tools/scripts/set-key.sh StripeSecretKey   # show the targets, write nothing
#
# At each prompt: paste the value · `@/path/file` reads a file (JSON is minified) · `gen` = 64 random
# hex · `gen!` = 64 random hex, shown once so you can paste it into the provider (verify tokens) ·
# `=` reuses the previous environment's value · empty = skip that environment.
#
# Never re-run this for a key marked "keep" (it encrypts or hashes stored data — a new value breaks it).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
export LANG=en_US.UTF-8

# NAME | envs (staging prod) | same value for all envs? | targets | note
#   targets: inf:/path (Infisical, vault of record) · encore · worker-web (landing Worker) · eas-plain · eas-secret
CATALOG='
StripeSecretKey|staging prod|no|inf:/services/backend encore|Stripe → Developers → API keys (sk_test_ staging, sk_live_ prod)
StripeWebhookSecret|staging prod|no|inf:/services/backend encore|Stripe webhook /webhooks/stripe → signing secret
StripeConnectWebhookSecret|staging prod|no|inf:/services/backend encore|Stripe webhook /webhooks/stripe/connect (connected accounts)
StripeBillingWebhookSecret|staging prod|no|inf:/services/backend encore|Stripe webhook /webhooks/stripe/billing
ResendApiKey|staging prod|no|inf:/services/backend encore worker-web|Resend → API keys (sending access, academorix.com)
ResendWebhookSecret|staging prod|no|inf:/services/backend encore|Resend webhook /notifications/webhooks/resend → signing secret
GoogleClientSecret|staging prod|no|inf:/services/backend encore|Google Cloud → OAuth client "Academorix Sign-in"
GoogleCalendarClientSecret|staging prod|no|inf:/services/backend encore|Google Cloud → OAuth client "Academorix Calendar"
MicrosoftClientSecret|staging prod|no|inf:/services/backend encore|Entra ID → app "Academorix Sign-in" → client secret value
MicrosoftCalendarClientSecret|staging prod|no|inf:/services/backend encore|Entra ID → app "Academorix Calendar" → client secret value
AppleClientSecret|staging prod|yes|inf:/services/backend encore|JWT signed with the Sign in with Apple key (≤ 6 months)
FootbarClientSecret|staging prod|no|inf:/services/backend encore|Footbar partner app client secret
IntercomIdentitySecret|staging prod|yes|inf:/services/backend encore|Intercom → Settings → Security → identity verification
TwilioAccountSid|staging prod|yes|inf:/services/backend encore|Twilio console → Account Info
TwilioAuthToken|staging prod|yes|inf:/services/backend encore|Twilio console → Account Info
UnifonicAppSid|staging prod|yes|inf:/services/backend encore|Unifonic console → Applications
UnifonicWebhookSecret|staging prod|no|inf:/services/backend encore|you choose (gen!) and paste into Unifonic delivery webhook
WhatsAppAccessToken|staging prod|yes|inf:/services/backend encore|Meta Business → System user token (whatsapp_business_*)
WhatsAppAppSecret|staging prod|yes|inf:/services/backend encore|Meta app → Settings → Basic → App secret
WhatsAppWebhookVerifyToken|staging prod|no|inf:/services/backend encore|you choose (gen!) and paste into Meta → WhatsApp → Webhook
ExpoAccessToken|staging prod|yes|inf:/services/backend encore|expo.dev → Access tokens (robot user, push)
BedrockApiKey|staging prod|yes|inf:/services/backend encore|AWS eu-west-1 → Bedrock → API keys (after model access)
AnthropicApiKey|staging prod|yes|inf:/services/backend encore|console.anthropic.com → API keys (optional fallback)
ScanAwsAccessKeyId|staging prod|no|inf:/services/backend encore|IAM user academorix-files-scanner → access key id
ScanAwsSecretAccessKey|staging prod|no|inf:/services/backend encore|IAM user academorix-files-scanner → secret access key
RecordQrSigningKey|staging prod|no|inf:/services/backend encore|gen (random); rotating invalidates printed QR codes
SentryDsn|staging prod|no|inf:/services/backend encore|Sentry → project → Client keys (DSN)
SANITY_REVALIDATE_SECRET|staging prod|no|inf:/apps/web worker-web|gen!, paste into the Sanity webhook
BetterAuthSecret|staging prod|no|keep|keep: signs sessions — rotating signs everyone out
SettingsEnvelopeKey|staging prod|no|keep|keep: encrypts stored settings secrets
CalendarTokenEncryptionKey|staging prod|no|keep|keep: encrypts stored calendar tokens
FootbarTokenEncryptionKey|staging prod|no|keep|keep: encrypts stored Footbar tokens
FootbarWebhookPathToken|staging prod|no|keep|keep: registered with Footbar
PickupCodePepper|staging prod|no|keep|keep: hashes pickup codes
ProviderCredentialKey|staging prod|no|keep|keep: encrypts BYO SMS credentials
SeedKey|staging prod|no|keep|keep: seed endpoint key
DemoAccountPassword|staging prod|no|keep|keep: demo account password
'

rows() { echo "$CATALOG" | awk 'NF'; }

if [[ "${1:-}" == "--list" || -z "${1:-}" ]]; then
  rows | awk -F'|' '{printf "%-30s %-13s same:%-3s -> %-45s %s\n",$1,$2,$3,$4,$5}'; exit 0
fi

if [[ "${1:-}" == "--status" ]]; then
  # `encore secret list` columns: key · Production · Development · Local · Preview · Specific Envs
  LIST=$(cd services && encore secret list 2>/dev/null)
  printf "%-30s %-8s %-8s %s\n" KEY staging prod NOTE
  rows | while IFS='|' read -r name envs _ targets note; do
    [[ $targets == *encore* || $targets == keep ]] || continue
    line=$(echo "$LIST" | awk -v n="$name" '$1==n')
    p=$(echo "$line" | awk '{print $2}'); [[ $p == ✓ ]] || p=MISSING
    s=$(echo "$line" | grep -qw staging && echo ✓ || echo MISSING)
    printf "%-30s %-8s %-8s %s\n" "$name" "$s" "$p" "$note"
  done
  echo; echo "✓ = a value exists (Encore can't tell a real value from a placeholder — see docs/OWNER-ACTIONS.md)."
  exit 0
fi

NAME=$1
ROW=$(rows | awk -F'|' -v n="$NAME" '$1==n') || true
[[ -n "$ROW" ]] || { echo "Unknown key $NAME (see --list)"; exit 1; }
IFS='|' read -r _ ENVS SAME TARGETS NOTE <<<"$ROW"
[[ $TARGETS == keep ]] && { echo "$NAME is marked keep: $NOTE. Rotate it only with a migration plan."; exit 1; }
echo "$NAME — $NOTE"

# .infisical.json is gitignored: read it from the main checkout (works from a worktree too).
INF_FILE="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)/.infisical.json"
INF_PROJECT=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["workspaceId"])' "$INF_FILE" 2>/dev/null || true)
[[ -n "$INF_PROJECT" ]] || echo "  (no .infisical.json — Infisical targets will be skipped)"
inf_env() { [[ $1 == prod ]] && echo prod || echo staging; }
eas_env() { [[ $1 == prod ]] && echo production || echo preview; }
umask 077
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT

write() { # env target value
  local env=$1 t=$2 v=$3
  if [[ -n "${DRY:-}" ]]; then echo "  would set $NAME -> $t ($env)"; return; fi
  case $t in
    inf:*) [[ -n "$INF_PROJECT" ]] || { echo "  - skip $t (no Infisical project)"; return; }
           printf '%s=%s\n' "$NAME" "$v" >"$TMP"
           if infisical secrets set --projectId "$INF_PROJECT" --env "$(inf_env "$env")" --path "${t#inf:}" \
                --file "$TMP" --silent >/dev/null 2>&1; then echo "  ✓ $t ($env)"; else echo "  ✗ $t ($env) — check infisical login"; fi
           : >"$TMP"; return ;;
    encore)
      if [[ $env == prod ]]; then printf '%s' "$v" | (cd services && encore secret set --type prod "$NAME" >/dev/null)
      else printf '%s' "$v" | (cd services && encore secret set --env staging "$NAME" >/dev/null); fi ;;
    worker-web)
      if [[ $env == prod ]]; then printf '%s' "$v" | (cd apps/web && pnpm --silent exec wrangler secret put "$NAME" >/dev/null)
      else printf '%s' "$v" | (cd apps/web && pnpm --silent exec wrangler secret put "$NAME" --env staging >/dev/null); fi ;;
    eas-plain|eas-secret)
      local vis=plaintext; [[ $t == eas-secret ]] && vis=secret
      (cd apps/mobile && eas env:create --environment "$(eas_env "$env")" --name "$NAME" --value "$v" \
        --visibility "$vis" --force --non-interactive >/dev/null) ;;
  esac
  echo "  ✓ $t ($env)"
}

PREV=""
for env in $ENVS; do
  if [[ $SAME == yes && -n "$PREV" ]]; then V=$PREV; else
    read -rsp "$NAME for $env (paste · @file · gen · gen! · = · empty skips): " V; echo
    case $V in
      "") echo "  skipped $env"; continue ;;
      =) [[ -n "$PREV" ]] || { echo "  nothing to reuse"; continue; }; V=$PREV ;;
      gen) V=$(openssl rand -hex 32) ;;
      'gen!') V=$(openssl rand -hex 32); echo "  value for the provider ($env), copy it now: $V" ;;
      @*) F=${V#@}; V=$(if [[ $F == *.json ]]; then python3 -c 'import json,sys;print(json.dumps(json.load(open(sys.argv[1])),separators=(",",":")))' "$F"; else cat "$F"; fi) ;;
    esac
  fi
  PREV=$V
  for t in $TARGETS; do write "$env" "$t" "$V"; done
done
echo "Done. New values take effect on the next deploy of each target."
