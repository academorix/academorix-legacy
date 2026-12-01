#!/bin/bash
# Device QA on an Android emulator (ACA-75, CTO decision 26 Nov; runbook apps/academorix/docs/src/internal/runbooks/mobile-release.md
# §4d). The Android half of the automated pass that replaces the device-QA gate:
#   1. every persona (family, coach, athlete, front desk) signed in by Maestro, then every bottom
#      tab screenshotted and checked by Google's Accessibility Test Framework (device-qa/android,
#      an instrumentation test inside the Release build), at font scale 1.0 and at 2.0 (the largest);
#   2. the Arabic restart check (__tests__/maestro/device-qa/locale-ar-restart.yaml).
# Face ID is an iOS check (scripts/device-qa-ios.sh).
#
# Usage (an emulator booted; both APKs from a prebuild with ACADEMORIX_DEVICE_QA=1,
# `./gradlew :app:assembleRelease :app:assembleReleaseAndroidTest`):
#   apps/academorix/mobile/scripts/device-qa-android.sh --serial emulator-5554 --out <dir> \
#     --apk <app-release.apk> --test-apk <app-release-androidTest.apk>
# Values from the environment (Infisical /ci in CI; never written in a file, never echoed):
#   DEMO_PASSWORD, EMAIL_SARA, EMAIL_LINA, EMAIL_ZAIN, EMAIL_HESSA.
# Exit 1 when any part fails; every part runs regardless. Screenshots, the ATF findings
# (<persona>-<size>-audit.json), the instrumentation output and the DeviceQA log land under --out.

set -euo pipefail

serial=""
out=""
apk=""
test_apk=""
while [[ $# -gt 0 ]]; do
  case $1 in
    --serial) serial="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    --apk) apk="$2"; shift 2 ;;
    --test-apk) test_apk="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
if [[ -z "$serial" || -z "$out" || -z "$apk" || -z "$test_apk" ]]; then
  echo "Usage: $0 --serial <serial> --out <dir> --apk <apk> --test-apk <apk>" >&2
  exit 2
fi
: "${DEMO_PASSWORD:?DEMO_PASSWORD is not set}"

app_id="${APP_ID:-app.academorix.mobile}"
runner="$app_id.test/androidx.test.runner.AndroidJUnitRunner"
mobile="$(cd "$(dirname "$0")/.." && pwd)"
flows="$mobile/.maestro/device-qa"
mkdir -p "$out/android" "$out/maestro"
out="$(cd "$out" && pwd)"
status=0
failed() {
  echo "::error::device QA (Android): $*"
  status=1
}
adb_() { adb -s "$serial" "$@"; }

maestro_flow() {
  local name=$1 flow=$2
  shift 2
  local dir="$out/maestro/$name"
  mkdir -p "$dir"
  (cd "$dir" && maestro --device "$serial" test -e DEMO_PASSWORD="$DEMO_PASSWORD" "$@" \
    --format junit --output "$dir/report.xml" --test-output-dir "$dir" "$flow")
}

audit() {
  local label=$1 log="$out/android/$1-instrument.txt"
  adb_ shell am instrument -w -r -e label "$label" \
    -e class app.academorix.mobile.deviceqa.AccessibilityAuditTest "$runner" >"$log" 2>&1 || true
  tail -n 40 "$log"
  grep -q "OK (1 test)" "$log" && ! grep -q "FAILURES!!!" "$log"
}

personas=(
  "family|Sara Al Mansoori|${EMAIL_SARA:-}"
  "coach|Lina Park|${EMAIL_LINA:-}"
  "athlete|Zain Rahman|${EMAIL_ZAIN:-}"
  "front-desk|Hessa Al Suwaidi|${EMAIL_HESSA:-}"
)

adb_ wait-for-device
adb_ install -r -g "$apk"
adb_ install -r "$test_apk"
adb_ shell rm -rf /data/local/tmp/device-qa
adb_ shell mkdir -p /data/local/tmp/device-qa
adb_ push "$mobile/device-qa/allow.json" /data/local/tmp/device-qa/allow.json >/dev/null
adb_ logcat -c || true
restore() { adb_ shell settings put system font_scale 1.0 || true; }
trap restore EXIT

# 1: personas × font scales.
for scale in 1.0 2.0; do
  size=$([[ $scale == 1.0 ]] && echo default || echo largest)
  adb_ shell settings put system font_scale "$scale"
  for entry in "${personas[@]}"; do
    IFS='|' read -r persona name email <<<"$entry"
    echo "--- $persona, font scale $scale"
    if ! maestro_flow "sign-in-$persona-$size" "$flows/persona-signed-in.yaml" \
      -e NAME="$name" -e EMAIL="$email"; then
      failed "$persona (font scale $scale): sign-in"
      continue
    fi
    audit "$persona-$size" || failed "$persona (font scale $scale): accessibility checks"
  done
done
adb_ shell settings put system font_scale 1.0

# 2: Arabic survives a restart.
maestro_flow locale-ar "$flows/locale-ar-restart.yaml" -e NAME="Zain Rahman" -e EMAIL="${EMAIL_ZAIN:-}" ||
  failed "Arabic restart check"

adb_ pull /data/local/tmp/device-qa "$out/android/" >/dev/null || failed "could not pull the screenshots and findings"
adb_ logcat -d -s DeviceQA:I >"$out/android/device-qa-log.txt" || true

echo "device QA (Android): $([[ $status -eq 0 ]] && echo passed || echo FAILED); reports in $out"
exit $status
