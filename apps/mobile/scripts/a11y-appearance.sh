#!/bin/bash
# Run a command (usually a Maestro journey) on an iOS simulator in dark mode and/or at the
# largest accessibility text size, then put the simulator back (spec 050, task 9.3).
#
# Usage:
#   ./a11y-appearance.sh --device <udid> [--dark] [--xxl] -- maestro --device <udid> test .maestro/journeys
#
# --dark  xcrun simctl ui <udid> appearance dark
# --xxl   xcrun simctl ui <udid> content_size accessibility-extra-extra-extra-large
# The previous appearance and content size are restored on exit, even when the command fails.
# The shared dev simulator BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1 is refused (exit 2). Never boots,
# builds or installs anything.

set -euo pipefail

device=""
dark=0
xxl=0
while [[ $# -gt 0 ]]; do
  case $1 in
    --device) device="$2"; shift 2 ;;
    --dark) dark=1; shift ;;
    --xxl) xxl=1; shift ;;
    --) shift; break ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$device" || $# -eq 0 ]]; then
  echo "Usage: $0 --device <udid> [--dark] [--xxl] -- <command…>" >&2
  exit 2
fi
if [[ "$device" == "BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1" ]]; then
  echo "ERROR: shared dev simulator BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1 is refused" >&2
  exit 2
fi
if [[ $dark -eq 0 && $xxl -eq 0 ]]; then
  echo "ERROR: pass --dark and/or --xxl" >&2
  exit 2
fi

prev_appearance=$(xcrun simctl ui "$device" appearance)
prev_size=$(xcrun simctl ui "$device" content_size)
restore() {
  xcrun simctl ui "$device" appearance "$prev_appearance" || true
  xcrun simctl ui "$device" content_size "$prev_size" || true
}
trap restore EXIT

if [[ $dark -eq 1 ]]; then xcrun simctl ui "$device" appearance dark; fi
if [[ $xxl -eq 1 ]]; then xcrun simctl ui "$device" content_size accessibility-extra-extra-extra-large; fi

"$@"
