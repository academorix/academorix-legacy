#!/usr/bin/env bash
# Purpose: record one live mobile clip: xcrun simctl recordVideo while a Maestro flow paces the app,
# then cut the still stretches (cut.py: freezedetect) and encode H.264 for the reels.
# Usage: rec.sh <clip-id> <en|ar> <flow.yaml> [maestro -e args...]
#   writes ../../public/captures/<lang>/<clip-id>.mp4 (+ .png poster; POSTER=end for the last frame)
#   HOLD: still seconds kept at each end (1.2); MAX_STILL: longest still kept mid-clip (2.0)
# Scope: apps/reels capture. Owner: marketing. Secrets: forbidden (pass DEMO_PASSWORD via -e from the shell).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
UDID="${SIM_UDID:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1}"
FF="${FFMPEG:-/opt/homebrew/bin/ffmpeg}"
id="$1" lang="$2" flow="$3"; shift 3
out="$here/../../public/captures/$lang"; mkdir -p "$out"
tmp=$(mktemp -d); raw="$tmp/raw.mp4"
xcrun simctl io "$UDID" recordVideo --codec=h264 --force "$raw" >/dev/null 2>&1 &
rec=$!
sleep 2
maestro --device "$UDID" test "$@" "$here/$flow" >"$tmp/maestro.log" 2>&1 || { cat "$tmp/maestro.log" | tail -20; kill -INT $rec; wait $rec || true; exit 1; }
sleep 1
kill -INT $rec; wait $rec || true
python3 "$here/cut.py" "$raw" "$out/$id.mp4" "${HOLD:-1.2}" "${MAX_STILL:-2.0}"
mid=$("${FFPROBE:-/opt/homebrew/bin/ffprobe}" -v error -show_entries format=duration -of csv=p=0 "$out/$id.mp4" | python3 -c "import sys;print(float(sys.stdin.read())/2)")
# The poster: the middle frame, or the last with POSTER=end.
if [ "${POSTER:-}" = end ]; then seek=(-sseof -0.3); else seek=(-ss "$mid"); fi
"$FF" -loglevel error -y "${seek[@]}" -i "$out/$id.mp4" -frames:v 1 -update 1 "$out/$id.png"
ls -l "$out/$id.mp4" | awk '{printf "%s: %.1f MB\n", $NF, $5/1e6}'
[ -n "${KEEP_RAW:-}" ] && cp "$raw" "$KEEP_RAW"
rm -rf "$tmp"
