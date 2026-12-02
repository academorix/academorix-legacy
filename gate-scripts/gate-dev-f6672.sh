#!/usr/bin/env bash
# First fast gate on the NEW box 1 (KS): development f6672d3da5 vs the previous development 7b72f2ece3, with STARTUP-SMOKE.
# Sets up the worktrees the gate expects (gate-base, the tip worktree), installs from the pnpm store
# (offline first; networked fallback only because f6672d3da5 is landed development, whose lockfile was reviewed at land),
# then runs gates-fast.sh v4h. Output: /work/tmp/lukas/dev-f6672-fast.out
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
H=/work/git/academorix.git; TIP=f6672d3da5d43bfbaf98b99d49b4d79b16c5a9d6; BASE=7b72f2ece3dc26404df03d7ff37c519ae5e4cb06
WT=/work/worktrees/gate-dev-f6672; BW=/work/worktrees/gate-base
mkdir -p /work/worktrees /work/locks /work/cache/lukas /work/cache/lukas-gen /work/tmp/lukas /work/state/lukas-apps-tc
git -C $H config user.name >/dev/null || git -C $H config user.name "Lukas (build box)"
git -C $H config user.email >/dev/null || git -C $H config user.email "lukas@build-box.invalid"
inst() { # <dir>
  (cd "$1" && mise trust -q mise.toml >/dev/null 2>&1; mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts > "$1.install.log" 2>&1) && { echo "install offline ok $1"; return 0; }
  echo "install offline failed $1: $(grep -m1 -iE 'ERR|error' "$1.install.log" | cut -c1-160); networked fallback (landed lockfile)"
  (cd "$1" && mise exec -- pnpm install --frozen-lockfile --ignore-scripts >> "$1.install.log" 2>&1) && echo "install network ok $1" || { echo "install FAILED $1"; return 1; }
}
[ -e $BW ] || git -C $H worktree add -q --detach $BW $BASE || exit 1
[ -e $WT ] || git -C $H worktree add -q --detach $WT $TIP || exit 1
[ "$(git -C $WT rev-parse HEAD)" = $TIP ] || { echo "tip worktree HEAD wrong"; exit 1; }
inst $BW || exit 1
inst $WT || exit 1
bash /work/tmp/lukas/pro-reuse.sh $WT 2>&1 | tail -3
cd $WT && bash /work/tmp/lukas/gates-fast.sh $WT $BASE
echo GATE-DEV-DONE
