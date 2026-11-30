#!/bin/bash
# Google Play screenshots on three dedicated Android emulators, English + Arabic:
#   store/screenshots/play/{en,ar}/{phone,tablet-7,tablet-10}/0N-name.png
#   phone 1080x1920, tablet-7 1200x1920, tablet-10 1600x2560 (9:16 portrait; each capture is scaled
#   to fit and padded with the brand background PAD_COLOR, never stretched or cropped).
#
# Needs: AVDs academorix-shots-phone (Pixel 8), academorix-shots-tab7 (Nexus 7 2013, 1200x1920),
# academorix-shots-tab10 (Pixel Tablet, 1600x2560 portrait); a staging Release APK at $APK; maestro.
# Run from the repo root, with the demo emails and password exported in your own shell:
#   bash apps/academorix/mobile/scripts/store-screenshots-play.sh            # all three devices
#   ONLY=phone bash apps/academorix/mobile/scripts/store-screenshots-play.sh # one device
#   bash apps/academorix/mobile/scripts/store-screenshots-play.sh --export-only   # redo the resize from .raw-play/
set -euo pipefail

cd "$(dirname "$0")/.."
RAW="$PWD/store/screenshots/.raw-play"
OUT="store/screenshots/play"
APK="${APK:-$PWD/android/app/build/outputs/apk/release/app-release.apk}"
PAD_COLOR="${PAD_COLOR:-F9FBF5}" # light splash background (app.json)
EMU="${ANDROID_HOME:-$HOME/Library/Android/sdk}/emulator/emulator"
ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
MAESTRO="${MAESTRO:-$(command -v maestro || echo "$HOME/.maestro/bin/maestro")}"
# size:avd:port:W:H
DEVICES=(
  "phone:academorix-shots-phone:5580:1080:1920"
  "tablet-7:academorix-shots-tab7:5582:1200:1920"
  "tablet-10:academorix-shots-tab10:5584:1600:2560"
)

# fit <src> <dest> <W> <H>: scale to fit inside WxH keeping the aspect ratio, pad to exactly WxH.
fit() {
  local src=$1 dest=$2 W=$3 H=$4 w h nw nh gw gh
  w=$(sips -g pixelWidth "$src" | awk 'END{print $2}')
  h=$(sips -g pixelHeight "$src" | awk 'END{print $2}')
  read -r nw nh < <(awk -v w="$w" -v h="$h" -v W="$W" -v H="$H" 'BEGIN{
    s=(W/w < H/h) ? W/w : H/h; printf "%d %d\n", int(w*s+0.5), int(h*s+0.5) }')
  sips -s format png -z "$nh" "$nw" "$src" --out "$dest" >/dev/null
  sips --padToHeightWidth "$H" "$W" --padColor "$PAD_COLOR" "$dest" >/dev/null 2>&1
  gw=$(sips -g pixelWidth "$dest" | awk 'END{print $2}')
  gh=$(sips -g pixelHeight "$dest" | awk 'END{print $2}')
  [[ "${gw}x${gh}" == "${W}x${H}" ]] || { echo "ERROR: $dest is ${gw}x${gh}, expected ${W}x${H}" >&2; exit 1; }
}

export_sets() {
  local d size W H loc png
  for d in "${DEVICES[@]}"; do
    IFS=: read -r size _ _ W H <<<"$d"
    for loc in en ar; do
      for png in "$RAW/$loc/$size"/*.png; do
        [[ -f $png ]] || continue
        mkdir -p "$OUT/$loc/$size"
        fit "$png" "$OUT/$loc/$size/$(basename "$png")" "$W" "$H"
      done
    done
  done
}

if [[ "${1:-}" == "--export-only" ]]; then export_sets; echo "Exported to $OUT"; exit 0; fi

for v in EMAIL_SARA EMAIL_LINA EMAIL_ZAIN DEMO_PASSWORD; do
  [[ -n "${!v:-}" ]] || { echo "ERROR: export $v in your shell first (never put it in a file)" >&2; exit 2; }
done
# The password reaches Maestro as MAESTRO_DEMO_PASSWORD (environment), never on a command line.
export MAESTRO_DEMO_PASSWORD="$DEMO_PASSWORD"
[[ -f "$APK" ]] || { echo "ERROR: APK not found at $APK (staging Release build)" >&2; exit 2; }

for d in "${DEVICES[@]}"; do
  IFS=: read -r size avd port _ _ <<<"$d"
  [[ -z "${ONLY:-}" || "$ONLY" == "$size" ]] || continue
  serial="emulator-$port"
  echo "=== $size ($avd) ==="
  "$ADB" devices | grep -q "^$serial" || { "$EMU" -avd "$avd" -port "$port" -no-snapshot -no-boot-anim -no-audio >/dev/null 2>&1 & }
  "$ADB" -s "$serial" wait-for-device
  until [[ "$("$ADB" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; do sleep 2; done
  "$ADB" -s "$serial" shell settings put global window_animation_scale 0
  "$ADB" -s "$serial" shell settings put global transition_animation_scale 0
  "$ADB" -s "$serial" shell settings put global animator_duration_scale 0
  "$ADB" -s "$serial" shell cmd uimode night no >/dev/null
  # Clean status bar: 9:41, full battery and signal, no notifications.
  "$ADB" -s "$serial" shell settings put global sysui_demo_allowed 1
  for c in "clock -e hhmm 0941" "battery -e level 100 -e plugged false" \
    "network -e wifi show -e level 4 -e mobile show -e datatype none -e level 4" "notifications -e visible false"; do
    "$ADB" -s "$serial" shell am broadcast -a com.android.systemui.demo -e command $c >/dev/null
  done
  "$ADB" -s "$serial" install -r "$APK" >/dev/null
  for loc in en ar; do
    run="$RAW/run-$loc-$size"
    rm -rf "$RAW/$loc/$size" "$run"; mkdir -p "$RAW/$loc/$size"
    # Maestro only writes takeScreenshot paths relative to the run folder (<run>/<ts>/<flow>/takeScreenshot/).
    "$MAESTRO" --device "$serial" test __tests__/maestro/store-screenshots-play.yaml --test-output-dir "$run" \
      -e LOCALE="$loc" -e OUT=shots \
      -e EMAIL_SARA="$EMAIL_SARA" -e EMAIL_LINA="$EMAIL_LINA" -e EMAIL_ZAIN="$EMAIL_ZAIN"
    find "$run" -path '*/takeScreenshot/shots/*.png' -exec cp {} "$RAW/$loc/$size/" \;
    n=$(ls "$RAW/$loc/$size"/*.png 2>/dev/null | wc -l | tr -d ' ')
    [[ $n == 6 ]] || { echo "ERROR: $loc/$size has $n shots, expected 6 (see $run)" >&2; exit 1; }
  done
  "$ADB" -s "$serial" emu kill >/dev/null 2>&1 || true
  sleep 5
done

export_sets
echo "Done: $OUT/{en,ar}/{phone,tablet-7,tablet-10}. Raw captures in $RAW (gitignored)."
