#!/usr/bin/env bash
# temporary shim (ACA-2841): remove after box cutover
exec bash "$(dirname "${BASH_SOURCE[0]}")/../../packages/academorix/cli/src/scripts/deploy/deploy-frontends.sh" "$@"
