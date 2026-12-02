#!/usr/bin/env bash
# Which batch 24b merge makes the console i18n chunk 517 kB -> 15 MB (PWA precache limit 2 MiB breaks the build)?
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas XDG_CACHE_HOME=/work/cache/lukas PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false CI=1 NEXT_TELEMETRY_DISABLED=1
H=/work/git/academorix.git; W=/work/worktrees/bisect-b24b
[ -e $W ] || git -C $H worktree add -q --detach $W f6672d3da5 || exit 1
for c in 9d127504ee 4eb56ecf4a 49336c99e4 7ffb0666e4 075a35595c 5c890da3cb 91851a39b3; do
  git -C $W checkout -q --detach $c || exit 1
  (cd $W && mise trust -q mise.toml >/dev/null 2>&1; mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts > /work/tmp/lukas/bisect-install.log 2>&1) || { echo "$c install failed"; continue; }
  bash /work/tmp/lukas/pro-reuse.sh $W >/dev/null 2>&1
  (cd $W/apps/academorix/console && timeout 900 mise exec -- pnpm exec vite build > /work/tmp/lukas/bisect-$c.log 2>&1)
  sz=$(sed 's/\x1b\[[0-9;]*m//g' /work/tmp/lukas/bisect-$c.log | grep -oE 'assets/i18n-[^ ]*\.js +[0-9.,]+ kB' | head -1)
  echo "$c $(git -C $W log -1 --format=%s | cut -c1-60): ${sz:-no i18n line}"
  case "$sz" in *[0-9],[0-9][0-9][0-9].*) echo "FIRST BIG at $c"; break;; esac
done
echo BISECT-DONE
