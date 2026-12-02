#!/usr/bin/env bash
# apps-build.sh <worktree at tip> <base sha>: the "affected apps build" gate step (CTO 2 Dec, gates-fast v4d).
# For every deployable unit (runway kind cloudflare-worker with a build) whose lockfile workspace closure the train
# touches, run its production build. A build is a deploy-readiness check, not a test. HOLD on a non-zero exit, unless
# the same unit also fails on the base with the SAME error set (pre-existing: BASE-RED, reported, not held); any
# error the tip adds over the base's set HOLDS (CTO 2 Dec). Prints one line per unit and a
# summary "apps_build affected=N built=N failed=N base_red=N held=N". Never deploys; edge uses wrangler --dry-run.
set -u
export LC_ALL=C
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
export NEXT_TELEMETRY_DISABLED=1 SANITY_DISABLED=1 RESEND_API_KEY= NEXT_PUBLIC_CONSOLE_URL=http://localhost:4200 CI=1
W=${1:?worktree}; BASE=$(git -C "$W" rev-parse "${2:?base}"); S=$(git -C "$W" rev-parse HEAD); L=/work/tmp/lukas/appsbuild-$(basename "$W")
C=/work/state/lukas-apps-build; mkdir -p "$C" "$L"
# unit dir | build command (run in the unit dir). The console builds DEPLOY-LIKE (CTO 2 Dec): console-deploy-env.json's
# inert stand-ins (.invalid hosts, fake ids; never a real key) are exported first, as its budget check requires.
UNITS="apps/academorix/landing|pnpm exec next build
apps/academorix/console|eval "$(node ../../../packages/academorix/cli/src/core/scripts/ci/console-deploy-env.script.mjs --sh)" && pnpm run build
apps/academorix/ops|pnpm run build
apps/academorix/venue|pnpm run build
apps/academorix/docs|pnpm run build
apps/academorix/pitch|pnpm run build
apps/oversight/oversight|VITE_OVERSIGHT_MODE=production pnpm run build
apps/sites/sites|pnpm run build
workers/platform/edge|pnpm exec wrangler deploy --dry-run --outdir $L/edge-dry"
changed=$(git -C "$W" diff --name-only "$BASE"..."$S")
# Root-wide changes affect every unit; since WB the shared base tsconfig is packages/academorix/typescript-config/*.
rootwide=$(echo "$changed" | grep -cE '^(pnpm-lock\.yaml|package\.json|pnpm-workspace\.yaml|tsconfig\.base\.json|\.npmrc|turbo\.jsonc?|packages/academorix/typescript-config/.*)$')
errset() { # <log> -> normalised, sorted error lines (CTO 2 Dec: BASE-RED must not hide new breakage)
  sed -E 's/\x1b\[[0-9;]*m//g' "$1" | sed -E 's#/work/worktrees/[^/ ]+/##g' | awk '
    / -> \.next\// { sub(/^ +/, ""); split($0, a, " -> "); print "public-build leak: " a[1]; next }
    /Module not found|Can.t resolve|[Ee]rror( TS[0-9]+)?:|ERROR|Failed to compile|Build error|Tsconfig not found|threw an error|Over budget|> .*budget/ { print }' \
    | sed -E 's/[0-9]+:[0-9]+/L:C/g; s/[0-9a-f]{8,}/<h>/g; s/[0-9]+(\.[0-9]+)? ?(m?s|KiB|kB|MB)\b/<n>/g; s/^ +//' | sort -u; }
known_ok() { # <unit> <tip log> <new-error lines>: true when every new line is an over-budget line covered by a
  # known-on-main ceiling (/work/state/lukas-apps-build/known-on-main.tsv) and the measured value is at or under it.
  local u=$1 log=$2 rest
  rest=$(echo "$3" | grep -vE '^(Over budget:|- (initial load|total) gzip <n> > <n>)$' | grep -c .)
  [ "$rest" = 0 ] || return 1
  sed -E 's/\x1b\[[0-9;]*m//g' "$log" | grep -E '^ *- (initial load gzip|total gzip) [0-9.]+ KiB > ' | sed -E 's/^ *- //' | while read -r line; do
    m=$(echo "$line" | sed -E 's/ [0-9.]+ KiB > .*//'); v=$(echo "$line" | grep -oE '[0-9.]+ KiB >' | grep -oE '[0-9.]+')
    c=$(awk -F'\t' -v u="$u" -v m="$m" '$1==u && $2==m {print $3}' /work/state/lukas-apps-build/known-on-main.tsv)
    [ -n "$c" ] && awk -v v="$v" -v c="$c" 'BEGIN{exit !(v<=c)}' || { echo "known_ok: $u $m $v KiB over ceiling ${c:-none}" >&2; echo BAD; }
  done | grep -q BAD && return 1; return 0; }
build_unit() { # <worktree> <dir> <cmd> <log> -> rc
  ( cd "$1/$2" && timeout 1500 nice -n 10 mise exec -- bash -c "$3" ) > "$4" 2>&1; }
ensure_base_wt() {
  B=/work/worktrees/gate-base-build
  [ -e "$B" ] || git -C /work/git/academorix.git worktree add -q --detach "$B" "$BASE" || return 1
  git -C "$B" checkout -q --force --detach "$BASE" || return 1
  (cd "$B" && mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts >"$L/base-install.log" 2>&1) || return 1
  bash /work/tmp/lukas/pro-reuse.sh "$B" >>"$L/base-install.log" 2>&1 || return 1
}
bash /work/tmp/lukas/pro-reuse.sh "$W" > "$L/pro-reuse.log" 2>&1 || { echo "apps_build HOLD: heroui-pro reuse failed (see $L/pro-reuse.log)"; echo "apps_build affected=? built=0 failed=? base_red=0 held=1"; exit 0; }
aff=0 built=0 failed=0 basered=0 held=0
while IFS='|' read -r dir cmd; do
  [ -d "$W/$dir" ] || continue
  clos=$(git -C "$W" show "$S:pnpm-lock.yaml" | python3 /work/tmp/landing-closure.py "$dir" 2>/dev/null)
  [ -n "$clos" ] || clos="$dir"
  hit=0; [ "$rootwide" -gt 0 ] && hit=1
  if [ $hit = 0 ]; then for d in $clos; do echo "$changed" | grep -q "^$d/" && { hit=1; break; }; done; fi
  [ $hit = 1 ] || continue
  aff=$((aff+1)); n=$(echo "$dir" | tr / _); t0=$(date +%s)
  build_unit "$W" "$dir" "$cmd" "$L/$n.tip.log"; rc=$?
  built=$((built+1))
  if [ $rc = 0 ]; then echo "build $dir PASS $(( $(date +%s)-t0 ))s"; continue; fi
  failed=$((failed+1))
  key="$C/$BASE.$n.rc"
  if [ ! -f "$key" ]; then
    if ensure_base_wt; then build_unit /work/worktrees/gate-base-build "$dir" "$cmd" "$L/$n.base.log"; echo $? > "$key"; errset "$L/$n.base.log" > "$C/$BASE.$n.errs"; else echo 99 > "$key"; fi
  fi
  brc=$(cat "$key")
  first=$(grep -m1 -E "Error|error|Can't resolve|failed" "$L/$n.tip.log" | cut -c1-140)
  errset "$L/$n.tip.log" > "$L/$n.tip.errs"
  newerr=$(comm -23 <(sort -u "$L/$n.tip.errs") <(sort -u "$C/$BASE.$n.errs") 2>/dev/null | head -3)
  if [ "$dir" = apps/academorix/docs ]; then held=$((held+1)); echo "build $dir FAIL rc=$rc (docs public build is a hard step since batch 20, no BASE-RED) $first"; echo "  HOLD: docs production build or check-public-build fails"
  elif [ "$brc" != 0 ] && [ "$brc" != 99 ] && [ -s "$C/$BASE.$n.errs" ] && [ -z "$newerr" ]; then basered=$((basered+1)); echo "build $dir BASE-RED (tip rc=$rc, base rc=$brc, no new errors) $first"
  elif [ "$brc" != 0 ] && [ "$brc" != 99 ] && [ -n "$newerr" ] && known_ok "$dir" "$L/$n.tip.log" "$(comm -23 <(sort -u "$L/$n.tip.errs") <(sort -u "$C/$BASE.$n.errs"))"; then basered=$((basered+1)); echo "build $dir KNOWN-ON-MAIN (bundle budget within the measured ceiling) $first"
  elif [ "$brc" != 0 ] && [ "$brc" != 99 ]; then held=$((held+1)); echo "build $dir FAIL rc=$rc: NEW errors over the base-red set: $(echo "$newerr" | head -1 | cut -c1-140)"; echo "  HOLD: $dir has build errors the base does not have"
  else held=$((held+1)); echo "build $dir FAIL rc=$rc (base rc=$brc) $first"; echo "  HOLD: $dir production build fails on the tip"; fi
done <<< "$UNITS"
echo "apps_build affected=$aff built=$built failed=$failed base_red=$basered held=$held"
