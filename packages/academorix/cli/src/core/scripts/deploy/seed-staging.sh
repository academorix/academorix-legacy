#!/usr/bin/env bash
# Staging shortcut for packages/academorix/cli/src/core/scripts/deploy/seed-env.sh (see there):
#   node packages/academorix/cli/bin/academorix.mjs deploy seed-staging            # seed the demo world (idempotent)
#   node packages/academorix/cli/bin/academorix.mjs deploy seed-staging --reset    # FULL wipe of staging, then the demo world
set -euo pipefail
exec bash "$(dirname "$0")/seed-env.sh" staging "$@"
