#!/usr/bin/env bash
# Purpose: record the f10 language switch (Zain, signed in): English → العربية. The Arabic reel
# uses the same take (the switch into Arabic is the point), copied to ar/.
# Usage: take-language.sh   Scope: apps/reels capture. Owner: marketing. Secrets: forbidden.
set -euo pipefail
cd "$(dirname "$0")"
UDID="${SIM_UDID:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1}"
./set-locale.sh zain@student.elite.academy en
maestro --device "$UDID" test relaunch.yaml >/dev/null
maestro --device "$UDID" test to-language.yaml >/dev/null
HOLD=2 POSTER=end ./rec.sh mobile-live-language-switch en language-switch.yaml
mkdir -p ../../public/captures/ar
cp ../../public/captures/en/mobile-live-language-switch.mp4 ../../public/captures/en/mobile-live-language-switch.png ../../public/captures/ar/
