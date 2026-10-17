#!/usr/bin/env bash
# Purpose: set a demo account's app language (`appearance.locale`) on the LOCAL backend before a
# capture, so the mobile app signs in already in that language. Local dev only (/dev/sign-in).
# Usage: set-locale.sh <email> <en|ar>
# Scope: apps/reels capture. Owner: marketing. Secrets: forbidden (no password; dev sign-in).
set -euo pipefail
API="${ACADEMORIX_API_URL:-http://localhost:4000}"
email="$1" lang="$2"
tok=$(curl -sf -X POST "$API/dev/sign-in" -H 'content-type: application/json' -d "{\"email\":\"$email\"}" |
  python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
auth="authorization: Bearer $tok"
tenant=$(curl -sf "$API/identity/me" -H "$auth" | python3 -c 'import sys,json;print(json.load(sys.stdin)["memberships"][0]["tenant"]["id"])')
curl -sf -X POST "$API/identity/switch-tenant" -H "$auth" -H 'content-type: application/json' \
  -H "idempotency-key: $(uuidgen)" -d "{\"tenantId\":\"$tenant\"}" >/dev/null
curl -sf -X PUT "$API/settings/values" -H "$auth" -H 'content-type: application/json' \
  -H "idempotency-key: $(uuidgen)" -d "{\"scope\":\"user\",\"key\":\"appearance.locale\",\"value\":\"$lang\"}" >/dev/null
echo "$email: appearance.locale=$lang"
