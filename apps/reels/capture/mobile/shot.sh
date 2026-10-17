#!/usr/bin/env bash
# Purpose: one store still: run a Maestro flow to reach a screen, then take a full-resolution
# simulator screenshot (clean 9:41 status bar) into ../../public/captures/<lang>/<id>.png.
# Usage: shot.sh <id> <en|ar> <flow.yaml> [maestro -e args...]
# Scope: apps/reels capture. Owner: marketing. Secrets: forbidden.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
UDID="${SIM_UDID:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1}"
id="$1" lang="$2" flow="$3"; shift 3
out="$here/../../public/captures/$lang"; mkdir -p "$out"
xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 \
  --cellularMode active --cellularBars 4 --wifiBars 3 --dataNetwork wifi
maestro --device "$UDID" test "$@" "$here/$flow" >/dev/null
sleep 1
xcrun simctl io "$UDID" screenshot --type=png "$out/$id.png" >/dev/null 2>&1
xcrun simctl status_bar "$UDID" clear
echo "$lang/$id.png"
