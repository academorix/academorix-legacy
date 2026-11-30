#!/bin/bash
# Device QA on an iOS simulator (ACA-75, CTO decision 26 Nov; runbook apps/academorix/docs/src/internal/runbooks/mobile-release.md
# §4d). The automated pass that replaces the device-QA gate:
#   1. every persona (family, coach, athlete, front desk) signed in by Maestro, then every tab
#      screenshotted and put through XCUITest performAccessibilityAudit (device-qa/ios), at the
#      default text size and at the largest accessibility size;
#   2. the tab screenshots diffed against the reviewed baselines (scripts/compare-screenshots.mjs,
#      phone-s / en / light, `--text-size default` and `largest`);
#   3. the Arabic restart check (__tests__/maestro/device-qa/locale-ar-restart.yaml) and its `ar` diff;
#   4. simulated Face ID: unlock turned on, no lock after 5 s away, the lock after 35 s away, a
#      simulated match unlocks it.
# The Maestro persona journeys run before this in the same workflow suite (mobile-e2e.yml).
#
# Usage (the Release simulator build for staging already installed, the DeviceQA UI tests built
# with `xcodebuild build-for-testing … -derivedDataPath <dir>`):
#   apps/academorix/mobile/scripts/device-qa-ios.sh --device <udid> --out <dir> --derived-data <dir>
# Values from the environment (Infisical /ci in CI; never written in a file, never echoed):
#   DEMO_PASSWORD, EMAIL_SARA, EMAIL_LINA, EMAIL_ZAIN, EMAIL_HESSA. An unset e-mail signs the persona
#   in from the development account list instead (dev client + local backend).
# Exit 1 when any part fails; every part runs regardless, and the reports, screenshots, diffs and
# xcresult bundles land under --out. The shared dev simulator is refused.

set -euo pipefail

device=""
out=""
derived=""
while [[ $# -gt 0 ]]; do
  case $1 in
    --device) device="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    --derived-data) derived="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
if [[ -z "$device" || -z "$out" || -z "$derived" ]]; then
  echo "Usage: $0 --device <udid> --out <dir> --derived-data <dir>" >&2
  exit 2
fi
if [[ "$device" == "BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1" ]]; then
  echo "ERROR: shared dev simulator BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1 is refused" >&2
  exit 2
fi
: "${DEMO_PASSWORD:?DEMO_PASSWORD is not set}"

app_id="${APP_ID:-app.academorix.mobile}"
mobile="$(cd "$(dirname "$0")/.." && pwd)"
flows="$mobile/.maestro/device-qa"
allow="$mobile/device-qa/allow.json"
project="$mobile/device-qa/ios/DeviceQA.xcodeproj"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
status=0
failed() {
  echo "::error::device QA: $*"
  status=1
}

# Maestro, with screenshots (takeScreenshot) landing in $shots: run from there, and copy any the
# Maestro version put under its own output folder instead.
shots="$out/shots/misc"
maestro_flow() {
  local name=$1 flow=$2
  shift 2
  local dir="$out/maestro/$name"
  mkdir -p "$dir" "$shots"
  local rc=0
  (cd "$shots" && maestro --device "$device" test -e DEMO_PASSWORD="$DEMO_PASSWORD" "$@" \
    --format junit --output "$dir/report.xml" --test-output-dir "$dir" "$flow") || rc=$?
  find "$dir" -name 'dq-*.png' -exec cp {} "$shots" \; 2>/dev/null || true
  return $rc
}

audit() {
  local persona=$1 size=$2
  TEST_RUNNER_DQ_APP_ID="$app_id" TEST_RUNNER_DQ_LABEL="$persona" \
    TEST_RUNNER_DQ_SHOTS="$out/shots/en-$size" \
    TEST_RUNNER_DQ_REPORT="$out/audit/ios-$persona-$size.json" \
    TEST_RUNNER_DQ_ALLOW="$allow" \
    xcodebuild test-without-building -project "$project" -scheme DeviceQA \
    -destination "id=$device" -derivedDataPath "$derived" \
    -only-testing:DeviceQAUITests/AccessibilityAuditTests \
    -resultBundlePath "$out/xcresult/$persona-$size.xcresult" 2>&1 | tail -n 60
}

compare() {
  node "$mobile/scripts/compare-screenshots.mjs" --device phone-s --theme light "$@"
}

personas=(
  "family|Sara Al Mansoori|${EMAIL_SARA:-}"
  "coach|Lina Park|${EMAIL_LINA:-}"
  "athlete|Zain Rahman|${EMAIL_ZAIN:-}"
  "front-desk|Hessa Al Suwaidi|${EMAIL_HESSA:-}"
)

# A steady simulator: light, English, a fixed status bar (also masked by baselines/masks.json).
xcrun simctl ui "$device" appearance light
xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100 \
  --cellularBars 4 --wifiBars 3 || true
restore() {
  stop_matching 2>/dev/null || true
  xcrun simctl ui "$device" content_size large || true
  xcrun simctl status_bar "$device" clear || true
  xcrun simctl spawn "$device" notifyutil -s com.apple.BiometricKit.enrollmentChanged 0 >/dev/null 2>&1 || true
  xcrun simctl spawn "$device" notifyutil -p com.apple.BiometricKit.enrollmentChanged >/dev/null 2>&1 || true
}
trap restore EXIT

# 1 + 2: personas × text sizes, then the diffs.
for size in default largest; do
  if [[ $size == largest ]]; then
    xcrun simctl ui "$device" content_size accessibility-extra-extra-extra-large
  else
    xcrun simctl ui "$device" content_size large
  fi
  mkdir -p "$out/shots/en-$size" "$out/audit"
  for entry in "${personas[@]}"; do
    IFS='|' read -r persona name email <<<"$entry"
    echo "--- $persona, text size $size"
    if ! maestro_flow "sign-in-$persona-$size" "$flows/persona-signed-in.yaml" \
      -e NAME="$name" -e EMAIL="$email"; then
      failed "$persona ($size text): sign-in"
      continue
    fi
    audit "$persona" "$size" || failed "$persona ($size text): accessibility audit"
  done
  compare --locale en --text-size "$size" --shots "$out/shots/en-$size" \
    --diffs "$out/diffs/en-$size" || failed "screenshots at the $size text size differ from the baselines"
done
xcrun simctl ui "$device" content_size large

# 3: Arabic survives a restart, and its screens match the `ar` baselines.
shots="$out/shots/ar"
if maestro_flow locale-ar "$flows/locale-ar-restart.yaml" -e NAME="Zain Rahman" -e EMAIL="${EMAIL_ZAIN:-}"; then
  compare --locale ar --shots "$out/shots/ar" --diffs "$out/diffs/ar" ||
    failed "Arabic screenshots differ from the baselines"
else
  failed "Arabic restart check"
fi

# 4: simulated Face ID re-auth after 30 s.
shots="$out/shots/face-id"
matcher=""
match_faces() {
  while true; do
    xcrun simctl spawn "$device" notifyutil -p com.apple.BiometricKit_Sim.pearl.match >/dev/null 2>&1 || true
    sleep 2
  done
}
start_matching() {
  match_faces &
  matcher=$!
}
stop_matching() {
  if [[ -n "$matcher" ]]; then kill "$matcher" 2>/dev/null || true; wait "$matcher" 2>/dev/null || true; fi
  matcher=""
}
away() { # seconds: background the app (open Settings), wait, bring it back
  xcrun simctl launch "$device" com.apple.Preferences >/dev/null
  sleep "$1"
  xcrun simctl launch "$device" "$app_id" >/dev/null
}
# Enrol a simulated face (Features → Face ID → Enrolled), then answer the enable prompt with matches.
xcrun simctl spawn "$device" notifyutil -s com.apple.BiometricKit.enrollmentChanged 1 &&
  xcrun simctl spawn "$device" notifyutil -p com.apple.BiometricKit.enrollmentChanged ||
  failed "Face ID: could not enrol a simulated face"
start_matching
if maestro_flow face-id-enable "$flows/face-id-enable.yaml" -e NAME="Sara Al Mansoori" -e EMAIL="${EMAIL_SARA:-}"; then
  stop_matching
  away 5
  maestro_flow face-id-open "$flows/face-id-expect.yaml" -e EXPECT=open ||
    failed "Face ID: the app locked after only 5 s in the background"
  away 35
  if maestro_flow face-id-locked "$flows/face-id-expect.yaml" -e EXPECT=locked; then
    start_matching
    maestro_flow face-id-unlocked "$flows/face-id-expect.yaml" -e EXPECT=unlocked ||
      failed "Face ID: a simulated match did not unlock the app"
    stop_matching
  else
    failed "Face ID: no lock after 35 s in the background"
  fi
else
  stop_matching
  failed "Face ID: could not turn on Face ID unlock"
fi

echo "device QA (iOS): $([[ $status -eq 0 ]] && echo passed || echo FAILED); reports in $out"
exit $status
