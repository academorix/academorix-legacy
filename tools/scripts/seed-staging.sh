#!/usr/bin/env bash
# Staging shortcut for tools/scripts/seed-env.sh (see there):
#   bash tools/scripts/seed-staging.sh            # seed the demo world (idempotent)
#   bash tools/scripts/seed-staging.sh --reset    # FULL wipe of staging, then the demo world
set -euo pipefail
exec bash "$(dirname "$0")/seed-env.sh" staging "$@"
