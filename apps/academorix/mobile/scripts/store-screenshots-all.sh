#!/bin/bash
# Captures the full store screenshot sets (en + ar) on two DEDICATED simulators and writes
#   store/screenshots/appstore/{en,ar}/{iphone-6.9,ipad-13}/*.png         (App Store sizes, as captured)
#   store/screenshots/play/{en,ar}/{phone,tablet-7,tablet-10}/*.png        (Google Play sizes, padded)
#
# Run from the repo root, with EMAIL_SARA, EMAIL_LINA and DEMO_PASSWORD exported in your own shell:
#   ~/.local/bin/exclusive.sh "academorix screenshots" bash apps/academorix/mobile/scripts/store-screenshots-all.sh
#
# Needs: the simulators `academorix-shots-phone` (iPhone 17 Pro Max) and `academorix-shots-ipad`
# (iPad Pro 13" M5) with the staging e2e build installed; this script reinstalls the build from
# $APP (default ~/.cache/academorix/Academorix.app) before each language so the stored in-app
# language and the signed-in state start clean. Override UDIDs with PHONE_UDID / PAD_UDID.
# Re-export only (no simulators): store-screenshots-all.sh --export-only
#
# Google Play sizes (portrait 9:16, each side 320-3840 px, >= 1080 px for promotion): each capture is
# scaled to fit and padded with white (sips), never stretched or cropped:
#   phone 1080x1920 (from the iPhone), tablet-7 1200x1920 and tablet-10 1600x2560 (from the iPad).
set -euo pipefail

SHARED_DEV_UDID="BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1"
cd "$(dirname "$0")/.."
RAW="store/screenshots/.raw"
OUTROOT="store/screenshots"
APP="${APP:-$HOME/.cache/academorix/Academorix.app}"
PAD_COLOR="${PAD_COLOR:-FFFFFF}"

# fit <src> <dest> <W> <H>: scale to fit inside WxH keeping the aspect ratio, then pad to exactly WxH.
fit() {
  local src=$1 dest=$2 W=$3 H=$4 w h nw nh
  w=$(sips -g pixelWidth "$src" | awk 'END{print $2}')
  h=$(sips -g pixelHeight "$src" | awk 'END{print $2}')
  read -r nw nh < <(awk -v w="$w" -v h="$h" -v W="$W" -v H="$H" 'BEGIN{
    s=(W/w < H/h) ? W/w : H/h; printf "%d %d\n", int(w*s+0.5), int(h*s+0.5) }')
  sips -z "$nh" "$nw" "$src" --out "$dest" >/dev/null
  sips --padToHeightWidth "$H" "$W" --padColor "$PAD_COLOR" "$dest" >/dev/null 2>&1
  local gw gh
  gw=$(sips -g pixelWidth "$dest" | awk 'END{print $2}')
  gh=$(sips -g pixelHeight "$dest" | awk 'END{print $2}')
  [[ "${gw}x${gh}" == "${W}x${H}" ]] || { echo "ERROR: $dest is ${gw}x${gh}, expected ${W}x${H}" >&2; exit 1; }
}

# export_sets <raw-root> <out-root>: raw/<en-US|ar-SA>/<iphone-6.9|ipad-13>/*.png -> appstore + play
export_sets() {
  local raw=$1 out=$2 pair loc folder png name
  for pair in en:en-US ar:ar-SA; do
    loc=${pair%%:*}; folder=${pair##*:}
    for png in "$raw/$folder/iphone-6.9"/*.png; do
      [[ -f $png ]] || continue
      name=$(basename "$png")
      mkdir -p "$out/appstore/$loc/iphone-6.9" "$out/play/$loc/phone"
      cp "$png" "$out/appstore/$loc/iphone-6.9/$name"
      fit "$png" "$out/play/$loc/phone/$name" 1080 1920
    done
    for png in "$raw/$folder/ipad-13"/*.png; do
      [[ -f $png ]] || continue
      name=$(basename "$png")
      mkdir -p "$out/appstore/$loc/ipad-13" "$out/play/$loc/tablet-7" "$out/play/$loc/tablet-10"
      cp "$png" "$out/appstore/$loc/ipad-13/$name"
      fit "$png" "$out/play/$loc/tablet-7/$name" 1200 1920
      fit "$png" "$out/play/$loc/tablet-10/$name" 1600 2560
    done
  done
}

if [[ "${1:-}" == "--export-only" ]]; then
  export_sets "${RAW_ROOT:-$RAW}" "${OUT_ROOT:-$OUTROOT}"
  echo "Exported to ${OUT_ROOT:-$OUTROOT}/{appstore,play}"
  exit 0
fi

for v in EMAIL_SARA EMAIL_LINA DEMO_PASSWORD; do
  [[ -n "${!v:-}" ]] || { echo "ERROR: export $v in your shell first (never put it in a file)" >&2; exit 2; }
done
[[ -d "$APP" ]] || { echo "ERROR: build not found at $APP (the staging e2e build 9ad80ddb, Academorix.app)" >&2; exit 2; }

udid_of() { xcrun simctl list devices | grep -F "$1 (" | grep -oE '[0-9A-F]{8}-([0-9A-F]{4}-){3}[0-9A-F]{12}' | head -1; }
PHONE="${PHONE_UDID:-$(udid_of academorix-shots-phone)}"
PAD="${PAD_UDID:-$(udid_of academorix-shots-ipad)}"
for d in "$PHONE" "$PAD"; do
  [[ -n "$d" ]] || { echo "ERROR: dedicated simulator missing (academorix-shots-phone / academorix-shots-ipad)" >&2; exit 2; }
  [[ "$d" != "$SHARED_DEV_UDID" ]] || { echo "ERROR: refusing the shared dev simulator" >&2; exit 2; }
done

rm -rf "$RAW"
for loc in en ar; do
  for entry in "$PHONE:iphone-6.9" "$PAD:ipad-13"; do
    dev=${entry%%:*}; size=${entry##*:}
    echo "=== $loc / $size ==="
    xcrun simctl bootstatus "$dev" -b >/dev/null
    xcrun simctl status_bar "$dev" override --time 9:41 --batteryState charged --batteryLevel 100 \
      --cellularBars 4 --wifiBars 3 >/dev/null 2>&1 || true
    xcrun simctl uninstall "$dev" app.academorix.mobile >/dev/null 2>&1 || true
    xcrun simctl install "$dev" "$APP"
    SHOTS_ROOT="$RAW" bash scripts/store-screenshots.sh --platform ios --device "$dev" --size "$size" --locale "$loc"
    xcrun simctl shutdown "$dev"
  done
done

export_sets "$RAW" "$OUTROOT"
echo "Done: $OUTROOT/appstore and $OUTROOT/play (en, ar). Raw captures kept in $RAW (gitignored)."
