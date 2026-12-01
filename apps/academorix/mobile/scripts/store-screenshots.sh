#!/bin/bash
# Capture App Store / Play Console screenshots with Maestro.
# Syntax-checked; never boots, installs, or runs against the shared dev simulator.
#
# Usage:
#   ./store-screenshots.sh --platform ios|android --device <udid|emulator-id> \\
#       --size <size> --locale en|ar
#
# Sizes (portrait, w × h):
#   iphone-6.9:     1320x2868 (or 1290x2796)
#   iphone-6.5:     1284x2778 (or 1242x2688)
#   ipad-13:        2064x2752 (or 2048x2732)
#   android-phone:  1080x1920
#   android-tablet-7:
#   android-tablet-10:  9:16 ratio between 1080–7680 px on long side
#
# Environment variables (must be set in the calling shell):
#   EMAIL_SARA, EMAIL_LINA, DEMO_PASSWORD
#
# Optional: SHOTS_ROOT (default store/screenshots) is where <locale>/<size>/ is written; store-screenshots-all.sh
# points it at a scratch folder and exports the store sets from there.
#
# The shared dev simulator UDID BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1 is refused (exit 2).
# The script never builds, installs, starts Metro, or boots a device.

set -euo pipefail

# === Parse arguments ===
platform=""
device=""
size=""
locale=""

while [[ $# -gt 0 ]]; do
  case $1 in
    --platform)
      platform="$2"
      shift 2
      ;;
    --device)
      device="$2"
      shift 2
      ;;
    --size)
      size="$2"
      shift 2
      ;;
    --locale)
      locale="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

# === Validation ===
# Refuse the shared dev simulator
if [[ -z "$device" ]]; then
  echo "ERROR: --device is required" >&2
  exit 2
fi

if [[ "$device" == "BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1" ]]; then
  echo "ERROR: shared dev simulator UDID BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1 is refused" >&2
  echo "       Use a dedicated simulator/emulator for store screenshots." >&2
  exit 2
fi

# Check required environment variables
missing=()
for var in EMAIL_SARA EMAIL_LINA DEMO_PASSWORD; do
  if [[ -z "${!var:-}" ]]; then
    missing+=("$var")
  fi
done

if [[ ${#missing[@]} -gt 0 ]]; then
  echo "ERROR: missing required environment variables: ${missing[*]}" >&2
  exit 2
fi

# Validate locale
if [[ "$locale" != "en" && "$locale" != "ar" ]]; then
  echo "ERROR: --locale must be 'en' or 'ar'" >&2
  exit 2
fi

# Map locale to folder name
locale_folder="en-US"
if [[ "$locale" == "ar" ]]; then
  locale_folder="ar-SA"
fi

# Validate size
valid_sizes="iphone-6.9 iphone-6.5 ipad-13 android-phone android-tablet-7 android-tablet-10"
if ! echo "$valid_sizes" | grep -qw "$size"; then
  echo "ERROR: --size must be one of: $valid_sizes" >&2
  exit 2
fi

# === Prepare output directory ===
cd "$(dirname "$0")/.."
out_dir="${SHOTS_ROOT:-store/screenshots}/$locale_folder/$size"
mkdir -p "$out_dir"

echo "Capturing screenshots to: $out_dir"
echo "Locale: $locale_folder (language: $locale)"
echo "Device: $device"
echo "Size: $size"
echo "Platform: $platform"
echo

# === Run Maestro ===
maestro --device "$device" test __tests__/maestro/store-screenshots.yaml \
  -e LOCALE="$locale" \
  -e OUT="$out_dir" \
  -e EMAIL_SARA="$EMAIL_SARA" \
  -e EMAIL_LINA="$EMAIL_LINA" \
  -e DEMO_PASSWORD="$DEMO_PASSWORD"

# === Verify PNG sizes ===
echo
echo "Verifying screenshot sizes..."

# A case, not `declare -A`: macOS ships bash 3.2, which has no associative arrays.
expected_sizes() {
  case "$1" in
    iphone-6.9) echo "1320x2868 1290x2796" ;;
    iphone-6.5) echo "1284x2778 1242x2688" ;;
    ipad-13) echo "2064x2752 2048x2732" ;;
    android-phone) echo "1080x1920" ;;
  esac
}

errors=()
for png in "$out_dir"/*.png; do
  if [[ -f "$png" ]]; then
    w=$(sips -g pixelWidth "$png" 2>/dev/null | tail -1 | awk '{print $2}')
    h=$(sips -g pixelHeight "$png" 2>/dev/null | tail -1 | awk '{print $2}')
    actual="${w}x${h}"

    # Determine expected values
    expected=""
    if [[ "$size" == "android-tablet-7" || "$size" == "android-tablet-10" ]]; then
      # Check 9:16 ratio (within 0.01 tolerance)
      if [[ -n "$w" && -n "$h" ]]; then
        ratio=$(echo "scale=4; $h / $w" | bc)
        target=1.7778  # 16/9
        delta=$(echo "scale=4; $ratio - $target" | bc | sed 's/^-//')
        threshold=0.01
        if (( $(echo "$delta > $threshold" | bc -l) )); then
          errors+=("$(basename "$png"): $actual (expected 9:16 ratio, got ${ratio})")
        fi
      fi
    elif [[ -n "$(expected_sizes "$size")" ]]; then
      # Check against specific sizes
      found_match=0
      for exp in $(expected_sizes "$size"); do
        if [[ "$actual" == "$exp" ]]; then
          found_match=1
          break
        fi
      done
      if [[ $found_match -eq 0 ]]; then
        errors+=("$(basename "$png"): $actual (expected $(expected_sizes "$size"))")
      fi
    fi
  fi
done

if [[ ${#errors[@]} -gt 0 ]]; then
  echo "ERROR: size mismatches:" >&2
  for err in "${errors[@]}"; do
    echo "  $err" >&2
  done
  exit 1
fi

echo "✓ All screenshots match expected sizes."
echo "Upload them to App Store Connect and Play Console."
{}{}