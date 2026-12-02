#!/usr/bin/env bash
# The first gate on the new box held console + oversight with "base rc=99": the base build worktree could not install
# offline (the gate's XDG_CACHE_HOME=/work/cache/lukas pnpm metadata cache is empty on a fresh box). Warm that cache
# with one networked install of the landed base lockfile (no scripts), set up gate-base-build, move the cached
# rc=99 keys aside (renamed, not deleted), and rerun apps-build for the tip so each failing unit is compared to its base.
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas XDG_CACHE_HOME=/work/cache/lukas PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
H=/work/git/academorix.git; BASE=7b72f2ece3dc26404df03d7ff37c519ae5e4cb06; WT=/work/worktrees/gate-dev-f6672; B=/work/worktrees/gate-base-build
[ -e $B ] || git -C $H worktree add -q --detach $B $BASE || exit 1
git -C $B checkout -q --detach $BASE || exit 1
(cd $B && mise trust -q mise.toml >/dev/null 2>&1; mise exec -- pnpm install --frozen-lockfile --ignore-scripts > /work/tmp/lukas/gate-base-build.install.log 2>&1) && echo "base install (network, warms cache) ok" || { echo "base install FAILED"; tail -3 /work/tmp/lukas/gate-base-build.install.log; exit 1; }
(cd $WT && mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts > /work/tmp/lukas/gate-dev-offline-check.log 2>&1) && echo "offline install now works from the warmed cache" || echo "offline install still fails: $(grep -m1 ERR_ /work/tmp/lukas/gate-dev-offline-check.log | cut -c1-160)"
bash /work/tmp/lukas/pro-reuse.sh $B | tail -2
for k in /work/state/lukas-apps-build/$BASE.*.rc; do [ -f "$k" ] && [ "$(cat "$k")" = 99 ] && mv -- "$k" "$k.stale-$(date -u +%H%MZ)" && echo "moved aside $(basename $k)"; done
cd $WT && bash /work/tmp/lukas/apps-build.sh $WT $BASE 2>&1 | grep -E "^(build |  HOLD|apps_build)" | cut -c1-220
echo FIX-BASE-DONE
