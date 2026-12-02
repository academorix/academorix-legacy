#!/usr/bin/env bash
# Weekly clean-up of the machine's pnpm store (the store of .github/actions/setup, "One pnpm store per machine"), with the
# disk figure before and after, for the machine's own weekly clean-up job to call:
#
#   packages/academorix/cli/src/core/scripts/ci/ci-pnpm-store-prune.sh [store folder]      (default: PNPM_CI_STORE, else $HOME/.pnpm-ci-store)
#
# `pnpm store prune` removes the packages no project on the machine references. A job's node_modules is emptied with the
# job, so almost every package is unreferenced between jobs: a prune empties the store and the next install downloads the
# tree once. That is the point (the store stays bounded) and the reason to run it when no job is installing, once a week,
# not in a job. Prints: the store, its size, the free space of its filesystem, the prune's own output, the size and the free
# space after; exit 1 when pnpm fails. Environment: PNPM (pnpm).
set -uo pipefail
store=${1:-${PNPM_CI_STORE:-$HOME/.pnpm-ci-store}}
pnpm=${PNPM:-pnpm}
[ -d "$store" ] || { echo "ci-pnpm-store-prune: no store folder at $store: nothing to prune"; exit 0; }
fig() { echo "ci-pnpm-store-prune: $1: store $(du -sh "$store" 2>/dev/null | cut -f1), filesystem free $(df -h --output=avail "$store" 2>/dev/null | tail -n 1 | tr -d ' ')"; }
fig before
PNPM_CONFIG_STORE_DIR="$store" "$pnpm" store prune; rc=$?
fig after
[ "$rc" = 0 ] || echo "ci-pnpm-store-prune: pnpm store prune failed (exit $rc)"
exit "$rc"
