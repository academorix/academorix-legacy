#!/usr/bin/env bash
# Check the backend secrets in Infisical (/services/backend) WITHOUT printing any value.
#
# A HUMAN runs this, from the repository root:
#   node packages/academorix/cli/bin/academorix.mjs secrets check-secrets <env> [--live]
#   node packages/academorix/cli/bin/academorix.mjs secrets check-secrets staging        # format checks only
#   node packages/academorix/cli/bin/academorix.mjs secrets check-secrets prod --live    # + one read-only call per provider
#
# Output per name: OK, EMPTY (provider off), WRONG <reason>, MISSING (not in Infisical) or
# LIVE <http status>. Values stay in shell variables, go to curl through stdin (-K -), and are
# never echoed, logged, written to a file or put on a command line.
set -uo pipefail

env_name="${1:?infisical env (staging|prod)}"
live=0
[[ "${2:-}" == "--live" ]] && live=1
vault_path="/services/backend"

root="$(git rev-parse --show-toplevel)"
cd "$root/services" || exit 1
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$root/packages/academorix/cli/src/core/scripts/secrets/lib.sh"
infisical_project_id || exit 1
command -v jq >/dev/null || { echo "jq not found" >&2; exit 1; }

names=$(grep -rhoE 'secret\("[A-Za-z0-9_]+"\)' . --include='*.ts' \
  --exclude-dir=node_modules --exclude-dir=encore.gen | sed -E 's/secret\("(.*)"\)/\1/' | sort -u)
present=" $(infisical secrets --projectId="$INFISICAL_PROJECT_ID" --env="$env_name" --path="$vault_path" --silent -o json 2>/dev/null |
  jq -r '.[].secretKey' | tr '\n' ' ')"

get() { infisical secrets get "$1" --projectId="$INFISICAL_PROJECT_ID" --env="$env_name" --path="$vault_path" --plain --silent 2>/dev/null; }

ok=0; empty=0; wrong=0; missing=0
report() { printf '%-8s %-32s %s\n' "$1" "$2" "${3:-}"; }

# Format rules. Each prints a reason when the value looks wrong, nothing when it looks right.
check_format() {
  local n="$1" v="$2" len=${#2}
  case "$n" in
    StripeSecretKey)
      if [[ "$env_name" == prod ]]; then [[ "$v" =~ ^(sk|rk)_live_ ]] || echo "production needs a LIVE key (sk_live_ / rk_live_)"
      else [[ "$v" =~ ^(sk|rk)_test_ ]] || echo "staging should use a TEST key (sk_test_ / rk_test_), this one is not"; fi ;;
    StripeTestSecretKey) [[ "$v" =~ ^(sk|rk)_test_ ]] || echo "must start sk_test_ or rk_test_" ;;
    Stripe*WebhookSecret) [[ "$v" =~ ^whsec_ ]] || echo "must start whsec_" ;;
    StripeConnectClientId) [[ "$v" =~ ^ca_ ]] || echo "must start ca_" ;;
    TwilioAccountSid) [[ "$v" =~ ^AC[0-9a-f]{32}$ ]] || echo "must be AC + 32 hex" ;;
    TwilioAuthToken) [[ "$v" =~ ^[0-9a-f]{32}$ ]] || echo "must be 32 hex" ;;
    TwilioApiKeySid) [[ "$v" =~ ^SK[0-9a-f]{32}$ ]] || echo "must be SK + 32 hex" ;;
    TwilioVerifyServiceSid) [[ "$v" =~ ^VA[0-9a-f]{32}$ ]] || echo "must be VA + 32 hex" ;;
    TwilioApiKeySecret) (( len >= 32 )) || echo "too short ($len chars)" ;;
    # Cloudflare Turnstile secret key (the widget's server half, ACA-2430): "0x" then a long token.
    TurnstileSecretKey) [[ "$v" =~ ^0x[A-Za-z0-9_-]{20,}$ ]] || echo "Turnstile secret keys start 0x and are 20+ characters (Cloudflare dashboard, Turnstile, the widget)" ;;
    SanityOpsToken) { [[ "$v" =~ [[:space:]] ]] || (( len < 20 )); } && echo "a Sanity token is one string of 20+ characters, no spaces (Editor role, project 8h1qe8ww)" ;;
    ResendApiKey) [[ "$v" =~ ^re_ ]] || echo "must start re_" ;;
    ResendWebhookSecret) [[ "$v" =~ ^whsec_ ]] || echo "must start whsec_" ;;
    AnthropicApiKey) [[ "$v" =~ ^sk-ant- ]] || echo "must start sk-ant-" ;;
    # Bedrock API key (long-term: IAM service-specific credential, ServiceApiKeyValue). AWS documents
    # no prefix or length for it, so this rule is conservative: one token, no quotes, not tiny. The
    # "ABSK" prefix seen in the wild is third-party knowledge only, so it is not enforced.
    # https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html
    # https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_bedrock_cloudwatchlogs.html
    BedrockApiKey)
      if [[ "$v" =~ [[:space:]] ]]; then echo "contains whitespace (store the key only: no 'Bearer ', no newline)"
      elif [[ "$v" == *[\"\']* ]]; then echo "contains a quote (store the key only)"
      elif (( len < 40 )); then echo "too short ($len chars) for a Bedrock API key"; fi ;;
    GoogleClientSecret|GoogleCalendarClientSecret) [[ "$v" =~ ^GOCSPX- ]] || echo "Google client secrets start GOCSPX-" ;;
    # Self-hosted tools in the UAE (apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md).
    OpsBootstrapOperators) [[ "$v" =~ ^[^@[:space:],]+@[^@[:space:],]+(([[:space:],;]+)[^@[:space:],]+@[^@[:space:],]+){0,4}$ ]] || echo "must be one to five email addresses separated by commas" ;;
    TwentyBaseUrl) [[ "$v" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$ ]] || echo "must be an https origin with no path, like https://crm.academorix.com" ;;
    TwentyApiKey) (( len >= 20 )) || echo "too short ($len chars) for a Twenty API key" ;;
    CalendarTokenEncryptionKey|FootbarTokenEncryptionKey|MetaAdsTokenEncryptionKey|OversightDeviceKeyEncryptionKey|ProviderCredentialKey|SettingsEnvelopeKey|WebhookSecretKeyring|ZatcaCredentialKey)
      [[ "$v" =~ ^[A-Za-z0-9_-]+:[A-Za-z0-9+/_-]{43}=?(,[A-Za-z0-9_-]+:[A-Za-z0-9+/_-]{43}=?)*$ ]] ||
        echo "must be <kid>:<base64 of 32 bytes>[,…]" ;;
    PhoneHashKey)
      [[ "$v" =~ ^[A-Za-z0-9_-]+:[^,:[:space:]]{32,}(,[A-Za-z0-9_-]+:[^,:[:space:]]{32,})*$ ]] ||
        echo "must be <kid>:<32+ random characters>[,…]" ;;
    # The Footbar webhook URL's path segment (ACA-2981 F2): hex only, since a base64 "/" breaks the
    # path and "+" bends it. One value, or <new>,<old> while rotating (flag wearables.webhookAuthV2);
    # each part 32+ hex characters (with the flag on a shorter part counts as unset).
    FootbarWebhookPathToken)
      [[ "$v" =~ ^[0-9a-fA-F]{32,}(,[0-9a-fA-F]{32,})?$ ]] ||
        echo "must be hex, 32+ characters (or <new>,<old> while rotating, each 32+ hex); generate with: openssl rand -hex 32" ;;
    BetterAuthSecret|ShortLinkSigningKey|LeadUnsubscribeSigningKey|PickupCodePepper|RecordQrSigningKey|SeedKey|DeployGuardToken|EdgeWorkerSharedSecret|OpsClaimSecret|SitesRevalidateToken|SitesFormsToken|SitesFormSigningKey|VideoWorkerCallbackSecret)
      (( len >= 32 )) || echo "too short ($len chars); generate with: openssl rand -base64 32" ;;
    # Cloudflare Turnstile (academy site forms): both keys start with a digit and "x" (0x… live, 1x/2x/3x… the test keys).
    TurnstileSiteKey|TurnstileSecretKey)
      [[ "$v" =~ ^[0-9]x[A-Za-z0-9_-]{16,}$ ]] || echo "Turnstile keys look like 0x4AAAAAAA… (copy the widget's site key and secret key from the Cloudflare dashboard)" ;;
  esac
}

# Read-only provider calls; prints the HTTP status only. Credentials go to curl on stdin.
http() { # $1 = curl config lines, $2 = url
  printf '%s\n' "$1" | curl -s -o /dev/null -w '%{http_code}' --max-time 15 -K - "$2"
}
live_checks() {
  local sk acct tok keysid keysec va rk ak bk
  sk="$(get StripeSecretKey)"
  [[ -n "$sk" ]] && report LIVE StripeSecretKey "$(http "user = \"$sk:\"" https://api.stripe.com/v1/balance) (200 = valid)"
  acct="$(get TwilioAccountSid)"; tok="$(get TwilioAuthToken)"
  keysid="$(get TwilioApiKeySid)"; keysec="$(get TwilioApiKeySecret)"; va="$(get TwilioVerifyServiceSid)"
  if [[ -n "$acct" && -n "$tok" ]]; then
    report LIVE TwilioAuthToken "$(http "user = \"$acct:$tok\"" "https://api.twilio.com/2010-04-01/Accounts/$acct.json") (200 = valid)"
    [[ -n "$va" ]] && report LIVE TwilioVerifyServiceSid "$(http "user = \"$acct:$tok\"" "https://verify.twilio.com/v2/Services/$va") (200 = valid)"
  fi
  [[ -n "$acct" && -n "$keysid" && -n "$keysec" ]] &&
    report LIVE TwilioApiKeySecret "$(http "user = \"$keysid:$keysec\"" "https://api.twilio.com/2010-04-01/Accounts/$acct/Messages.json?PageSize=1") (200 = valid)"
  rk="$(get ResendApiKey)"
  [[ -n "$rk" ]] && report LIVE ResendApiKey "$(http "header = \"Authorization: Bearer $rk\"" https://api.resend.com/api-keys) (200 = full key; 401 may mean a sending-only key, which is fine)"
  ak="$(get AnthropicApiKey)"
  [[ -n "$ak" ]] && report LIVE AnthropicApiKey "$(http "header = \"x-api-key: $ak\"
header = \"anthropic-version: 2023-06-01\"" https://api.anthropic.com/v1/models) (200 = valid)"
  # ListFoundationModels: free and read-only. Bedrock API keys cover all "Amazon Bedrock" (control
  # plane) and "Amazon Bedrock Runtime" actions as `Authorization: Bearer`, and the default
  # AmazonBedrockLimitedAccess policy allows bedrock:List*, so no model call is needed.
  # https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys-use.html
  bk="$(get BedrockApiKey)"
  [[ -n "$bk" ]] && report LIVE BedrockApiKey "$(http "header = \"Authorization: Bearer $bk\"" https://bedrock.eu-north-1.amazonaws.com/foundation-models) (200 = valid; 403 can also mean the key's IAM user lacks bedrock:ListFoundationModels)"
  # Twenty CRM: a read of one person with the API key (marketing crm-twenty.ts uses the same API).
  local tw twk
  tw="$(get TwentyBaseUrl)"; twk="$(get TwentyApiKey)"
  [[ -n "$tw" && -n "$twk" ]] && report LIVE TwentyApiKey "$(http "header = \"Authorization: Bearer $twk\"" "${tw%/}/rest/people?limit=1") (200 = valid)"
  unset sk acct tok keysid keysec va rk ak bk tw twk
}

echo "Checking Infisical $env_name:$vault_path (no values are shown)"
for name in $names; do
  if [[ "$present" != *" $name "* ]]; then report MISSING "$name"; missing=$((missing + 1)); continue; fi
  value="$(get "$name")"
  if [[ -z "$value" ]]; then report EMPTY "$name" "(provider off)"; empty=$((empty + 1)); unset value; continue; fi
  reason="$(check_format "$name" "$value")"
  unset value
  if [[ -n "$reason" ]]; then report WRONG "$name" "$reason"; wrong=$((wrong + 1))
  else report OK "$name"; ok=$((ok + 1)); fi
done
echo "summary: $ok ok, $empty empty, $wrong wrong, $missing missing in Infisical $env_name"
(( live )) && { echo "live checks (read-only):"; live_checks; }
exit 0
