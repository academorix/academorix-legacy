#!/bin/sh
# Box 2 lane clone setup (ACA-2974): git hooks + a seeded offline pnpm cache, in two guarded steps.
#
#   sh packages/academorix/cli/src/core/scripts/box/lane-clone-setup.sh <lane-key> <worktree> [--dry-run]
#
#   <lane-key>   the lane's name, e.g. kept-w6-w15 (its pnpm cache-dir is /work/cache/<lane-key>/pnpm)
#   <worktree>   the lane's ONE worktree of the bare lane clone (/work/lanes/academorix.git), on current development
#   --dry-run    print what would happen and change nothing
#
# What it fixes (both found by the ACA-2972 / ACA-2973 lanes on box 2, 1 Dec):
#   1. No git hooks. A bare lane clone's worktrees share one hooks folder, and plain `pnpm hooks:install` skips every
#      bare hub (ACA-2864), so the clone kept only git's sample hooks and oxfmt, oxlint, gitleaks and commitlint never
#      ran on commit. Step 1 runs `git-hooks.script.mjs install-lane`, which writes the fail-closed lefthook wrapper
#      into the clone's hooks folder. It refuses the box-1 shared hub (/work/git/academorix.git) and a non-bare clone.
#   2. No offline pnpm metadata. A fresh lane cache-dir is empty, so an offline frozen install dies
#      ERR_PNPM_NO_OFFLINE_META. Step 2 seeds the lane's cache-dir from /work/cache/seed-box1/pnpm (a copy of box 1's
#      working metadata cache) ONCE, only when the lane's cache-dir is empty. The seed is never deleted or modified,
#      and two lanes never share a cache-dir.
#
# What it never does: install dependencies (run the offline frozen --ignore-scripts install it prints), run lefthook
# install or a prepare script, delete anything, touch a gate file (.github/**, lefthook.yml, .gitleaks*), or reach the
# network. Re-running is safe: step 1 rewrites the same wrapper, step 2 does nothing once the cache-dir has files.
# After the install, `pnpm hooks:check` (or `node .../git-hooks.script.mjs check --root <worktree>`) must print "hooks: ok".
# Test: packages/academorix/cli/__tests__/hooks/git-hooks.test.mjs (install-lane) and
#       packages/academorix/cli/__tests__/box/lane-clone-setup.test.mjs.
# Runtime: POSIX sh, node.
set -eu

usage() {
  echo "usage: lane-clone-setup.sh <lane-key> <worktree> [--dry-run]" >&2
  exit 2
}

[ "$#" -ge 2 ] || usage
LANE="$1"
WORKTREE="$2"
DRY=0
if [ "$#" -ge 3 ]; then
  [ "$3" = "--dry-run" ] || usage
  DRY=1
fi

# The lane key becomes a folder name: letters, digits, dot, dash, underscore only; never empty, never a path.
case "$LANE" in
  "" | *[!A-Za-z0-9._-]* | .*)
    echo "lane-clone-setup: lane key '$LANE' must be letters, digits, '.', '-' or '_' and not start with '.'" >&2
    exit 2
    ;;
esac

CACHE_ROOT="${LANE_CACHE_ROOT:-/work/cache}"
SEED="${LANE_CACHE_SEED:-$CACHE_ROOT/seed-box1/pnpm}"
CACHE="$CACHE_ROOT/$LANE/pnpm"
HOOKS_SCRIPT="$WORKTREE/packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs"

[ -d "$WORKTREE" ] || {
  echo "lane-clone-setup: worktree '$WORKTREE' is not a folder" >&2
  exit 2
}
[ -f "$HOOKS_SCRIPT" ] || {
  echo "lane-clone-setup: '$WORKTREE' has no $HOOKS_SCRIPT; check out current development in the worktree first" >&2
  exit 2
}

echo "lane-clone-setup: lane $LANE, worktree $WORKTREE"

# Step 1: hooks.
if [ "$DRY" = 1 ]; then
  echo "lane-clone-setup: [dry-run] would run: node $HOOKS_SCRIPT install-lane --root $WORKTREE"
else
  node "$HOOKS_SCRIPT" install-lane --root "$WORKTREE"
fi

# Step 2: seed the lane's pnpm cache-dir, once, only when it is empty.
if [ -d "$CACHE" ] && [ -n "$(ls -A "$CACHE" 2>/dev/null)" ]; then
  echo "lane-clone-setup: pnpm cache-dir $CACHE already has files; not seeding"
elif [ ! -d "$SEED" ] || [ -z "$(ls -A "$SEED" 2>/dev/null)" ]; then
  echo "lane-clone-setup: seed $SEED is missing or empty; cannot seed $CACHE." >&2
  echo "lane-clone-setup: append the worktree, package and a UTC time to /work/state/idris-box/need-networked-install.txt and report it" >&2
  exit 1
elif [ "$DRY" = 1 ]; then
  echo "lane-clone-setup: [dry-run] would seed $CACHE from $SEED"
else
  mkdir -p "${CACHE:?}"
  cp -a "$SEED/." "${CACHE:?}/"
  echo "lane-clone-setup: seeded $CACHE from $SEED"
fi

cat <<EOF
lane-clone-setup: done. Next, in $WORKTREE (never networked, never a lifecycle script):
  PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false pnpm install --frozen-lockfile --offline --ignore-scripts \\
    --store-dir=/work/.pnpm-store --config.cache-dir=$CACHE
If it still fails ERR_PNPM_NO_OFFLINE_META or ERR_PNPM_NO_OFFLINE_TARBALL: log the worktree, package and UTC time in
/work/state/idris-box/need-networked-install.txt; Lukas warms the store (neednet.sh) and you re-run the install.
EOF
