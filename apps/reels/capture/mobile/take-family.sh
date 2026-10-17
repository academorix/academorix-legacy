#!/usr/bin/env bash
# Purpose: record f08's live family clips (Sara, signed in) in one language: safe pickup with a
# one-time code + QR, and "Who viewed my child's data". Live codes are cancelled before and after.
# Usage: take-family.sh <en|ar>   Scope: apps/reels capture. Owner: marketing. Secrets: forbidden.
set -euo pipefail
cd "$(dirname "$0")"
UDID="${SIM_UDID:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1}"
m() { maestro --device "$UDID" test "$@" >/dev/null; }
./cancel-codes.sh sara@elite.academy
m family-to-safety.yaml
HOLD=2.5 POSTER=end ./rec.sh mobile-live-family-pickup "$1" family-pickup.yaml
./cancel-codes.sh sara@elite.academy
m family-to-safety.yaml
HOLD=2.5 ./rec.sh mobile-live-family-access-log "$1" family-access-log.yaml
