#!/usr/bin/env bash
# Batch 27 on development 8f4ed9f84c (batch 26, PR #1177): 3113 + the ACA-3034 set (x1 tool tables / x3 events.json
# regenerated once here) + 2997 + 3026. 2793-fwd and 2677 conflict on the contribution baseline -> next train after a re-fwd.
# 27b: ACA-2997 taken as fix/aca-2997-tsc-2026-12-02 429c293ece (public-help worker test TS2345, type-only).
# 3123 sits on 2793; 3133 a5f7b941c0 supersedes a8f3e57d63. 3070 stack not ready (fwd lane running).
# 26b: 3125 (+2793) and 3123 left out: 2793 conflicts with batch 25 (landing ar/ru land/index.ts + package.json) -> 2c forward merge.
# 2816 carries 2986 ae7ed9e612; 3126 carries 2814 1b8c351fa0.
# 25c/d: any branch whose ONLY conflict is in the landing "test" script list: union, no entry lost.
# 25e: ACA-3085 taken as fix/aca-3085-tsc-2026-12-02 3efaee45e9 (its test typed the usage tier as string; TS2322).
# 25b: ACA-3020 (46844d027b) left out: real conflict with ACA-3100 BusyButton (landed in 24c) in mobile season-reel
# [athleteId]/index.tsx and safety/card-photo-consent.tsx; forward merge back to 2c.
# 24b: ACA-2860 (b335bb84ae) left out: its 3 flat mobile.configGate keys x 15 catalogues + 1 desktop menu row = 16 new
# contribution-boundaries findings (baseline only shrinks). Back to 2c for the owning-module declaration.
# 24c: ACA-3070 p2 (4e6242918a) also left out: it makes the console i18n chunk 517 kB -> 15.1 MB (bisected on box 1),
# so vite-plugin-pwa (2 MiB precache limit) fails the console production build.
# Changes vs the lost box: pnpm cache under XDG_CACHE_HOME=/work/cache/lukas (warmed), no seed cache, daemon guard
# before the locks.
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false XDG_CACHE_HOME=/work/cache/lukas
H=/work/git/academorix.git; B=$(git -C $H rev-parse development); WT=/work/worktrees/train-batch27b
[ "$(git -C $H rev-parse --short=10 development)" = 8f4ed9f84c ] || { echo "dev moved"; exit 1; }
[ -e $WT ] && { echo exists; exit 1; }
git -C $H worktree add -q -b train/batch27b $WT $B || exit 1; cd $WT
FLAG=/work/state/land-gate-waiting/$$.flag; echo "waiting $(date +%s) batch27b-build" > $FLAG; trap 'echo "clear $(date +%s)" > $FLAG' EXIT
mise trust -q mise.toml >/dev/null 2>&1; mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts > /work/tmp/lukas/b27b-install.log 2>&1; echo "install rc=$?"; bash /work/tmp/lukas/pro-reuse.sh $WT | tail -1
for p in "ACA-3113 8312927d3b" "ACA-3034-f1 a8d8b4bb45" "ACA-3034-t1 07275d9508" "ACA-3034-t5 3f48cabc0d" "ACA-3034-t7 b25d3ac9d0" "ACA-3034-t8 910c239808" "ACA-2997 429c293ece" "ACA-3026 662a02a4c0"; do set -- $p
  if ! git merge --no-ff -q -m "chore(train): batch 27b, $1 ($2)" $2 >/dev/null 2>&1; then
    u=$(git diff --name-only --diff-filter=U)
    gen=$(echo "$u" | grep -vE '^\.generated/|/internal/api/|/internal/privacy/|inventory\.json$|mcp-manifest\.json$|openapi\.json$|help-corpus\.ts$')
    if [ -z "$gen" ]; then
      echo "$1: generated-only conflicts, taking ours: $(echo $u)"
      for f in $u; do git checkout --ours -- "$f"; git add -- "$f"; done
      git commit -q --no-edit >/dev/null 2>&1 || { echo "COMMIT FAIL $1"; exit 1; }
    elif [ "$(echo $u)" = apps/academorix/landing/package.json ] && python3 /work/tmp/lukas/union-landing-test-list.py; then
      echo "$1: landing test-script list union, no entries lost"
      git add -- apps/academorix/landing/package.json && git commit -q --no-edit >/dev/null 2>&1 || { echo "COMMIT FAIL $1"; exit 1; }
    else echo "MERGE FAIL $1: $(echo $u)"; exit 1; fi
  fi
done
git log --oneline -9 | cat
echo "lockfile changed: $(git diff --quiet $B HEAD -- pnpm-lock.yaml && echo no || echo YES)"
git diff --quiet $B HEAD -- pnpm-lock.yaml || git diff $B HEAD -- pnpm-lock.yaml | grep -E '^\+  .?[@a-z][^ ]*@[0-9][^:]*:$' | sed 's/^/NEW-REGISTRY-PKG /' | head
NEWPKG=$(git diff $B HEAD -- pnpm-lock.yaml | grep -cE '^\+  .?[@a-z][^ ]*@[0-9][^:]*:$'); [ "$NEWPKG" -gt 0 ] && { echo "STOP: $NEWPKG new registry packages, lockfile review needed before a networked install"; exit 1; }
git diff --quiet $B HEAD -- pnpm-lock.yaml || { mise exec -- pnpm install --frozen-lockfile --ignore-scripts > /work/tmp/lukas/b27b-install2.log 2>&1; echo "install2 (only if no NEW-REGISTRY-PKG lines above) rc=$?"; }
git diff --name-only --diff-filter=A $B HEAD | grep /migrations/ | sed 's|^|migration: |'
(cd services && timeout 900 mise exec -- pnpm run help-corpus:gen > /work/tmp/lukas/b27b-helpcorpus.log 2>&1; echo "help-corpus:gen rc=$?")
A="mise exec -- node packages/academorix/cli/bin/academorix.mjs"
bash /work/tmp/lukas/ensure-daemon.sh
flock -w 3600 /work/locks/encore-gen.lock flock -s -w 3600 /work/tmp/encore-suite.lock bash -c "
 cd services && env -u XDG_CACHE_HOME \$HOME/.encore/bin/encore gen wrappers > /work/tmp/lukas/b27b-gen.log 2>&1; echo gen rc=\$?; cd ..
 for g in api field-classes mcp-manifest openapi contributions; do timeout 900 $A gen \$g > /work/tmp/lukas/b27b-gen-\$g.log 2>&1; echo \"gen \$g rc=\$?\"; done"
$A check frozen-records --write 2>&1 | tail -1
$A check locale-baseline 2>&1 | tail -1
timeout 600 $A check contribution-boundaries > /work/tmp/lukas/b27b-cb.log 2>&1; echo "contribution-boundaries rc=$? $(tail -1 /work/tmp/lukas/b27b-cb.log | cut -c1-120)"
timeout 600 mise exec -- node packages/academorix/cli/src/core/scripts/check/check-arabic-clitics.mjs > /work/tmp/lukas/b27b-clitics.log 2>&1; echo "arabic-clitics rc=$? $(tail -1 /work/tmp/lukas/b27b-clitics.log | cut -c1-100)"
c=$(git status --short | grep -v '^??'); echo "$c" | head
[ -n "$c" ] && { git add -u && git commit -q -m "chore(train): batch 27b regenerate after merges" && echo committed-regen; }
echo BUILD-DONE $(git rev-parse --short=10 HEAD)
systemd-run --user --unit lukas-gate-b27b --collect nice -n 5 bash -c "bash /work/tmp/lukas/gates-fast.sh $WT $B > /work/tmp/lukas/batch27b-fast.out 2>&1" && echo gate-started
