#!/usr/bin/env bash
# Purpose: record f05's two live athlete clips in one language (Zain, signed in and primed).
# Usage: take-athlete.sh <en|ar>   Scope: apps/reels capture. Owner: marketing. Secrets: forbidden.
set -euo pipefail
cd "$(dirname "$0")"
UDID="${SIM_UDID:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1}"
m() { maestro --device "$UDID" test "$@" >/dev/null; }
m athlete-reset.yaml
HOLD=4 ./rec.sh mobile-live-athlete-home "$1" athlete-home.yaml
m athlete-reset.yaml
HOLD=3 ./rec.sh mobile-live-athlete-card "$1" athlete-card-goals.yaml
m athlete-reset.yaml
