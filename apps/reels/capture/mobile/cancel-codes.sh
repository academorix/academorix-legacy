#!/usr/bin/env bash
# Purpose: cancel every live pickup code a demo guardian holds on the LOCAL backend, so each take
# starts with an empty "Live codes" list. Local dev only (/dev/sign-in).
# Usage: cancel-codes.sh <guardian email>
# Scope: apps/reels capture. Owner: marketing. Secrets: forbidden.
set -euo pipefail
API="${ACADEMORIX_API_URL:-http://localhost:4000}"
tok=$(curl -sf -X POST "$API/dev/sign-in" -H 'content-type: application/json' -d "{\"email\":\"$1\"}" |
  python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
auth="authorization: Bearer $tok"
tenant=$(curl -sf "$API/identity/me" -H "$auth" | python3 -c 'import sys,json;print(json.load(sys.stdin)["memberships"][0]["tenant"]["id"])')
curl -sf -X POST "$API/identity/switch-tenant" -H "$auth" -H 'content-type: application/json' \
  -H "idempotency-key: $(uuidgen)" -d "{\"tenantId\":\"$tenant\"}" >/dev/null
n=0
for a in $(curl -sf "$API/people/family" -H "$auth" | python3 -c 'import sys,json;print(" ".join(c["athlete"]["id"] for c in json.load(sys.stdin)["children"]))'); do
  for c in $(curl -sf "$API/safety/pickup-overview/$a" -H "$auth" | python3 -c 'import sys,json;print(" ".join(c["codeId"] for c in json.load(sys.stdin)["codes"] if c["state"]=="live"))'); do
    curl -sf -X PUT "$API/safety/pickup-codes/cancel" -H "$auth" -H 'content-type: application/json' \
      -H "idempotency-key: $(uuidgen)" -d "{\"codeId\":\"$c\"}" >/dev/null && n=$((n + 1))
  done
done
echo "$1: cancelled $n live code(s)"
