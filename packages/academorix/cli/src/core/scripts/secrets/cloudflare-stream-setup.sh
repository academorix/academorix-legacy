#!/usr/bin/env bash
# Build the value of the `CloudflareStream` backend secret (community video, ADR 0034) and put it
# on the clipboard, so a HUMAN can paste it into Infisical (/services/backend) and then run the
# usual sync (packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh).
#
# The value is one line: accountId|customerCode|apiToken|keyId|pemBase64. It is never printed,
# written to a file or put on a command line: the API token is read without echo, the signing
# key comes back from Cloudflare into a shell variable, and the result goes to the clipboard.
#
#   node packages/academorix/cli/bin/academorix.mjs secrets cloudflare-stream-setup
#
# You need: a Cloudflare API token with "Stream: Edit" on the account, the account id, and the
# customer code (Cloudflare dashboard → Stream → any video or live input → the address reads
# customer-<CODE>.cloudflarestream.com).
#
# To keep video OFF in an environment, store the single word  off  (or leave the value empty) as
# `CloudflareStream` there. The secret must EXIST in every environment before this code deploys:
# Encore refuses to provision while a declared secret is undefined.
set -euo pipefail

command -v curl >/dev/null || { echo "curl not found" >&2; exit 1; }
command -v jq >/dev/null || { echo "jq not found" >&2; exit 1; }
clip=""
command -v pbcopy >/dev/null && clip="pbcopy"
[[ -z "$clip" ]] && command -v wl-copy >/dev/null && clip="wl-copy"
[[ -z "$clip" ]] && { echo "no clipboard tool (pbcopy / wl-copy) found" >&2; exit 1; }

read -r -p "Cloudflare account id (32 characters): " account_id
[[ "$account_id" =~ ^[a-f0-9]{32}$ ]] || { echo "that is not an account id" >&2; exit 1; }
read -r -p "Stream customer code (the part after customer- ): " customer_code
[[ "$customer_code" =~ ^[a-z0-9]+$ ]] || { echo "that is not a customer code" >&2; exit 1; }
read -r -s -p "API token with Stream: Edit (typing is hidden): " api_token
echo
[[ -n "$api_token" ]] || { echo "no token given" >&2; exit 1; }

# One signing key for this environment's tokens. Cloudflare returns the private key once.
response="$(curl -sS --fail-with-body -X POST \
  -H "Authorization: Bearer ${api_token}" \
  "https://api.cloudflare.com/client/v4/accounts/${account_id}/stream/keys")" || {
  echo "Cloudflare refused the request. Check the token has Stream: Edit on this account." >&2
  exit 1
}
key_id="$(jq -r '.result.id // empty' <<<"$response")"
pem_b64="$(jq -r '.result.pem // empty' <<<"$response")"
unset response
[[ -n "$key_id" && -n "$pem_b64" ]] || { echo "Cloudflare did not return a signing key" >&2; exit 1; }

printf '%s|%s|%s|%s|%s' "$account_id" "$customer_code" "$api_token" "$key_id" "$pem_b64" | $clip
unset api_token pem_b64

echo "Done. The value is on your clipboard (signing key id: ${key_id})."
echo "1. Open Infisical → project Academorix → the environment → /services/backend."
echo "2. Add or edit the secret named  CloudflareStream  and paste. Save."
echo "3. Run: node packages/academorix/cli/bin/academorix.mjs secrets sync-to-encore <infisical-env> <encore-types> CloudflareStream"
echo "4. Copy something else afterwards so the value leaves your clipboard."
