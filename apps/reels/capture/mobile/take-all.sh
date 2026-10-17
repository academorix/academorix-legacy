#!/usr/bin/env bash
# Purpose: shoot every live mobile clip for the reels on the iOS simulator, against the LOCAL
# backend (encore on :4000) and Metro on :8082 (see apps/reels/README.md, Mobile captures).
# Usage: ACADEMORIX_DEMO_PASSWORD=… take-all.sh   (node capture/capture.mjs --mobile runs it)
# Scope: apps/reels capture. Owner: marketing. Secrets: the demo password comes from the shell
# and goes to Maestro as -e only; it is never written or printed.
set -euo pipefail
cd "$(dirname "$0")"
: "${ACADEMORIX_DEMO_PASSWORD:?set ACADEMORIX_DEMO_PASSWORD (Keychain academorix-local-demo)}"
UDID="${SIM_UDID:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1}"
m() { maestro --device "$UDID" test "$@" >/dev/null; }
signin() { m -e NAME="$1" -e DEMO_PASSWORD="$ACADEMORIX_DEMO_PASSWORD" sign-in.yaml; }

# f05 athlete (English only: Arabic large titles render mirrored on iOS 26, see README).
./set-locale.sh zain@student.elite.academy en
signin "Zain Rahman"
m prime.yaml
./take-athlete.sh en
# f10 language switch (English → العربية), same account.
./take-language.sh
./set-locale.sh zain@student.elite.academy en

# f08 family pickup + access log, both languages.
for lang in en ar; do
  ./set-locale.sh sara@elite.academy "$lang"
  signin "Sara Al Mansoori"
  m relaunch.yaml
  ./take-family.sh "$lang"
done
./set-locale.sh sara@elite.academy en
