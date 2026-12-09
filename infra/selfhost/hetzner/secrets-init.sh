#!/usr/bin/env bash
# Academorix file contract:
# Purpose: makes the host secrets file for a self-hosted cell that reads secrets from a file (up.sh
#          SECRETS_SOURCE=file; ACA-4070, owner 9 Dec 2026: production on Hetzner Helsinki). It ADDS each
#          internal key that is missing, generated here with openssl in the format check-secrets.sh
#          enforces, and never changes or shows an existing value. Provider keys and the review
#          password are not made here: the owner types them with secret-set.sh.
# Boundary: writes only SECRETS_FILE (default /etc/academorix/secrets.json, mode 600). Prints names only.
# Usage: sudo infra/selfhost/hetzner/secrets-init.sh [secrets-file]
set -euo pipefail
f=${1:-${SECRETS_FILE:-/etc/academorix/secrets.json}}
command -v jq >/dev/null && command -v openssl >/dev/null || { echo "secrets-init: needs jq and openssl" >&2; exit 1; }
umask 077
mkdir -p -- "$(dirname -- "$f")"
[ -f "$f" ] || printf '{}\n' >"$f"
chmod 600 -- "$f"
keyring() { printf 'k1:%s' "$(openssl rand -base64 32)"; }
hex() { printf "%s" "$(openssl rand -hex "$1")"; } # no trailing newline: a key is compared byte for byte
gen() { # $1 = name, $2 = kind
  case "$2" in
    keyring) keyring ;;
    phone) printf 'k1:%s' "$(hex 24)" ;;
    hex32) hex 32 ;;
  esac
}
added=()
add() { # $1 = name, $2 = kind; only when absent or empty
  if [ -z "$(jq -r --arg k "$1" '.[$k] // empty' "$f")" ]; then
    gen "$1" "$2" | jq -R -s --arg k "$1" --slurpfile cur "$f" '$cur[0] + {($k): .}' >"$f.new"
    chmod 600 -- "$f.new" && mv -f -- "$f.new" "$f"
    added+=("$1")
  fi
}
for n in CalendarTokenEncryptionKey FootbarTokenEncryptionKey MetaAdsTokenEncryptionKey OversightDeviceKeyEncryptionKey \
  ProviderCredentialKey SettingsEnvelopeKey WebhookSecretKeyring ZatcaCredentialKey; do add "$n" keyring; done
add PhoneHashKey phone
for n in CronGatewayKey SeedKey BetterAuthSecret ShortLinkSigningKey LeadUnsubscribeSigningKey PickupCodePepper \
  RecordQrSigningKey DeployGuardToken EdgeWorkerSharedSecret OpsClaimSecret SitesRevalidateToken SitesFormsToken \
  SitesFormSigningKey AssistantApprovalLinkKey InspectionHandshakeSecret VideoWorkerCallbackSecret \
  FootbarWebhookPathToken TelegramAssistantWebhookSecret; do add "$n" hex32; done
echo "secrets-init: $f has $(jq 'length' "$f") names; added ${#added[@]}${added:+: ${added[*]}}"
