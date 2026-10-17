#!/usr/bin/env bash
# Purpose: the real-app stills behind the store screenshots (content/store.json), EN + AR, on the
# iOS simulator against the LOCAL backend. Run after take-all.sh (same sign-in helpers).
# Usage: ACADEMORIX_DEMO_PASSWORD=… take-store.sh
# Scope: apps/reels capture. Owner: marketing. Secrets: the password goes to Maestro as -e only.
set -euo pipefail
cd "$(dirname "$0")"
: "${ACADEMORIX_DEMO_PASSWORD:?set ACADEMORIX_DEMO_PASSWORD (Keychain academorix-local-demo)}"
UDID="${SIM_UDID:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1}"
API="${ACADEMORIX_API_URL:-http://localhost:4000}"
m() { maestro --device "$UDID" test "$@" >/dev/null; }
signin() { m -e NAME="$1" -e DEMO_PASSWORD="$ACADEMORIX_DEMO_PASSWORD" sign-in.yaml; m relaunch.yaml; }

# Zain: the player card (English; Arabic large titles render mirrored, README) and Arabic Home.
./set-locale.sh zain@student.elite.academy en
signin "Zain Rahman"
m prime.yaml
./shot.sh mobile-live-store-athlete-card en store-athlete-card.yaml
./set-locale.sh zain@student.elite.academy ar
m relaunch.yaml
./shot.sh mobile-live-store-home ar store-home.yaml
./set-locale.sh zain@student.elite.academy en

# Sara: family home, safety hub, a pickup code, the access log; Arabic also a child's card.
adam=$(curl -sf -X POST "$API/dev/sign-in" -H 'content-type: application/json' -d '{"email":"sara@elite.academy"}' |
  python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])' | {
    read -r tok
    t=$(curl -sf "$API/identity/me" -H "authorization: Bearer $tok" | python3 -c 'import sys,json;print(json.load(sys.stdin)["memberships"][0]["tenant"]["id"])')
    curl -sf -X POST "$API/identity/switch-tenant" -H "authorization: Bearer $tok" -H 'content-type: application/json' \
      -H "idempotency-key: $(uuidgen)" -d "{\"tenantId\":\"$t\"}" >/dev/null
    curl -sf "$API/people/family" -H "authorization: Bearer $tok" |
      python3 -c 'import sys,json;print([c["athlete"]["id"] for c in json.load(sys.stdin)["children"] if c["athlete"]["firstName"]=="Adam"][0])'
  })
for lang in en ar; do
  ./set-locale.sh sara@elite.academy "$lang"
  signin "Sara Al Mansoori"
  m hide-checklist.yaml
  ./shot.sh mobile-live-store-family-home "$lang" store-home.yaml
  ./shot.sh mobile-live-store-safety-hub "$lang" store-safety-hub.yaml
  ./cancel-codes.sh sara@elite.academy
  ./shot.sh mobile-live-store-pickup-code "$lang" store-pickup-code.yaml
  ./cancel-codes.sh sara@elite.academy
  ./shot.sh mobile-live-store-access-log "$lang" store-access-log.yaml
  ./shot.sh mobile-live-store-child-card "$lang" store-child-card.yaml -e ATHLETE="$adam"
done
./set-locale.sh sara@elite.academy en
