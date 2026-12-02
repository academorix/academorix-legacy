#!/usr/bin/env bash
# Fast land gate for trains into development (owner rule 1 Dec ~18:45Z: no testing or reviewing, only formatting and
# typecheck). Usage: gates-fast.sh <worktree> <base-sha>
# v4g (2 Dec): apps typecheck compares tip and base with the same built HeroUI Pro. v4f (2 Dec, CTO): step 3c migration numbers above the base max. v4e (2 Dec, CTO): land-gate-waiting flag + gen wrappers cache. v4d (2 Dec, CTO): step 6b builds every affected deployable unit (production build). v4 (1 Dec, CTO audit after the backend-tsc OOM false green): EVERY step holds on a non-zero exit, a crash or an
# empty/missing result line, never only on matching error text. Canaries: /work/tmp/lukas/gates-fast-canary.sh.
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas XDG_CACHE_HOME=/work/cache/lukas PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
WT=${1:?worktree}; BASE=$(git -C "${WT}" rev-parse "${2:?base}") || exit 3
cd "$WT" || exit 3
S=$(git rev-parse HEAD); L=/work/tmp/lukas/fastgate-$(basename "$WT"); C=/work/state/lukas-apps-tc
# Land gate first (CTO 2 Dec): flag this gate as queued; lanes wait in land-gate-wait.sh. Cleared on exit by overwrite
# (never deleted); a stale flag expires after 60 min or when this process is gone.
FLAG=/work/state/land-gate-waiting/$$.flag; mkdir -p /work/state/land-gate-waiting
echo "waiting $(date +%s) $S" > "$FLAG"; trap 'echo "clear $(date +%s)" > "$FLAG"' EXIT
mkdir -p "$C"
echo "head ${S:0:10} base ${BASE:0:10} commits=$(git rev-list --count "$BASE..$S")"
hold=0
bad() { echo "  HOLD: $1"; hold=1; }

# 1. Secrets: gitleaks over the train's commits with the tip's rules. Holds on rc != 0 or no "commits scanned" line.
timeout 300 mise x gitleaks@8.30.1 -- gitleaks git --no-banner --redact --log-opts="$BASE..$S" --config .gitleaks.toml --gitleaks-ignore-path .gitleaksignore . > "$L.sec.log" 2>&1
r=$?; echo "secrets rc=$r $(grep -oE "[0-9]+ commits scanned|no leaks found|leaks found: [0-9]+" "$L.sec.log" | tr '\n' ' ')"
[ $r = 0 ] || bad "secrets rc=$r"; grep -qE "[0-9]+ commits scanned" "$L.sec.log" || bad "secrets: no scan summary"

# 2. New secret declarations (CTO 1 Dec): any new secret("...") name holds; empty output holds.
ns=$(bash /work/tmp/lukas/new-secrets.sh "$BASE" "$S" 2>&1); echo "$ns"
echo "$ns" | grep -q "^new_secrets: " || bad "new-secrets: no result line"
echo "$ns" | grep -qE "^new_secrets: none( \(base [0-9a-f]+, tip [0-9a-f]+\))?$" || bad "new secret declared: check it exists in every target env"  # ACA-3121 suffix allowed (2 Dec)

# 3. Migrations: rc != 0 holds, and both check lines must say ok.
# Layout: Window B trees carry the academorix CLI; pre-WB trees (main until its WB promotion) carry ci/scripts instead.
PREWB=0; [ -f packages/academorix/cli/bin/academorix.mjs ] || { [ -f ci/scripts/check-migration-numbers.mjs ] && PREWB=1; }
if [ $PREWB = 1 ]; then
  echo "layout: pre-WB (no academorix CLI): migrations via ci/scripts/check-migration-numbers.mjs; module-gates n/a"
  timeout 300 mise exec -- node ci/scripts/check-migration-numbers.mjs > "$L.mig.log" 2>&1
  r=$?; echo "migrations(pre-WB) rc=$r $(grep -o "check-migration-numbers: ok[^)]*)" "$L.mig.log" | head -1)"
  [ $r = 0 ] || bad "migrations rc=$r"; grep -q "check-migration-numbers: ok" "$L.mig.log" || bad "migrations: ok line missing"
else
timeout 300 mise exec -- node packages/academorix/cli/bin/academorix.mjs check migrations > "$L.mig.log" 2>&1
r=$?; echo "migrations rc=$r"
[ $r = 0 ] || bad "migrations rc=$r"
grep -q "check-migration-numbers: ok" "$L.mig.log" && grep -q "check-migration-order: ok" "$L.mig.log" || bad "migrations: ok lines missing"
fi

if [ $PREWB = 1 ]; then echo "module_gates: n/a (pre-WB tree; the check arrived with Window B)"; else
# 3c. Migration order = landing order (CTO 2 Dec): every ADDED migration must be numbered above the base's highest in its
# folder, or Encore would skip it. Holds on any MIGRATION-ORDER line or a missing "migration_order ok" line.
mo=$(bash /work/tmp/lukas/migration-above-max.sh "$BASE" "$S" 2>&1); echo "$mo" | head -5
echo "$mo" | grep -q "^migration_order ok" || bad "migration order: an added migration is numbered at or below the base max"

# 3b. Module gates (CTO 1 Dec: every land runs gates-fast v4 + module-gates). The check exits 1 on the known findings,
# so the verdict is its summary line: present, tip total <= base total, and 0 blocking.
mg() { (cd "$1" && timeout 900 mise exec -- node packages/academorix/cli/bin/academorix.mjs check module-gates > "$2" 2>&1); sed 's/\x1b\[[0-9;]*m//g' "$2" | grep -oE "total [0-9]+: .*[0-9]+ blocking" | tail -1; }
if [ -s "$C/$BASE.mg" ]; then mg_base=$(cat "$C/$BASE.mg"); else
  mg_base=$(flock /work/tmp/lukas/gate-base.lock bash -c "git -C /work/worktrees/gate-base checkout -q --detach '$BASE' && $(declare -f mg); mg /work/worktrees/gate-base $L.mg-base.log")
  [ -n "$mg_base" ] && echo "$mg_base" > "$C/$BASE.mg"; fi
mg_tip=$(mg "$WT" "$L.mg.log")
echo "module_gates tip=[$mg_tip] base=[$mg_base]"
tt=$(echo "$mg_tip" | grep -oE "^total [0-9]+" | grep -oE "[0-9]+"); bt=$(echo "$mg_base" | grep -oE "^total [0-9]+" | grep -oE "[0-9]+"); tb=$(echo "$mg_tip" | grep -oE "[0-9]+ blocking" | grep -oE "[0-9]+")
[ -n "$tt" ] || bad "module-gates: no summary on tip"; [ -n "$bt" ] || bad "module-gates: no summary on base"
[ -n "$tt" ] && [ -n "$bt" ] && [ "$tt" -gt "$bt" ] && bad "module-gates: findings $tt > base $bt"
[ "${tb:-1}" = 0 ] || bad "module-gates: blocking=${tb:-?}"
fi

# 4. Format of the changed files. oxfmt rc 2 + "Expected at least one target file" = every file is format-ignored (n/a).
git diff --name-only --diff-filter=ACMR "$BASE" "$S" | grep -E '\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|jsonc|md|css|yml|yaml)$' > "$L.changed.txt"
if [ -s "$L.changed.txt" ]; then
  timeout 300 mise exec -- pnpm -s exec oxfmt --check $(cat "$L.changed.txt") > "$L.fmt.log" 2>&1
  r=$?
  if [ $r = 2 ] && grep -q "Expected at least one target file" "$L.fmt.log"; then echo "format: n/a (all $(wc -l < "$L.changed.txt") changed files are format-ignored)"
  else echo "format rc=$r files=$(wc -l < "$L.changed.txt")"; [ $r = 0 ] || bad "format rc=$r"; fi
else echo "format: no formattable files changed"; fi

# 5. Backend typecheck: encore gen wrappers (both locks) + tsc at a 16 GB heap. rc, OOM and any error hold.
# Gen cache (CTO 2 Dec): services/encore.gen is keyed by lockfile hash + tracked services tree + encore version. A hit is
# restored only into a worktree that has no encore.gen yet (nothing is overwritten or deleted); a miss runs the gen
# under both locks and stores the result.
GK=$(printf '%s %s %s' "$(sha256sum pnpm-lock.yaml | cut -c1-64)" "$(git rev-parse HEAD:services)" "$("$HOME/.encore/bin/encore" version 2>/dev/null | head -1)" | sha256sum | cut -c1-40)
GC=/work/cache/lukas-gen/$GK.tar
if [ -s "$GC" ] && [ ! -e services/encore.gen ] && tar -C services -xf "$GC" 2>"$L.be-gen.log"; then gr=0; echo "gen: cache hit ${GK:0:12}" > "$L.be-gen.log"
else
  bash /work/tmp/lukas/ensure-daemon.sh  # never let a daemon be born inside the locks (2 Dec)
  (cd services && flock -w 1800 /work/locks/encore-gen.lock flock -s -w 1800 /work/tmp/encore-suite.lock env -u XDG_CACHE_HOME "$HOME/.encore/bin/encore" gen wrappers > "$L.be-gen.log" 2>&1); gr=$?
  [ "$gr" = 0 ] && [ -d services/encore.gen ] && tar -C services -cf "$GC.tmp.$$" encore.gen && mv "$GC.tmp.$$" "$GC"
fi
(cd services && NODE_OPTIONS=--max-old-space-size=16384 timeout 1800 nice -n 5 mise exec -- npx tsc --noEmit > "$L.be-tc.log" 2>&1); tr=$?
be=$(grep -c "error TS" "$L.be-tc.log"); oom=$(grep -c "heap out of memory" "$L.be-tc.log")
echo "backend_tc gen=$(head -c 22 "$L.be-gen.log" | grep -q "cache hit" && echo cached || echo ran) gen_rc=$gr tsc_rc=$tr errors=$be oom=$oom"
[ "$gr" = 0 ] || bad "backend gen rc=$gr"; [ "$tr" = 0 ] || bad "backend tsc rc=$tr"; [ "$be" = 0 ] || bad "backend errors=$be"; [ "$oom" = 0 ] || bad "backend tsc OOM"

# 6. Apps typecheck vs the base's error count. Turbo exits non-zero on the known reds, so the run must also print its
# "Tasks:" summary with the same task total as the base, and no OOM; a crashed run can't read as fewer errors.
apps_tc() { # $1 worktree, $2 log; prints "<errors> <tasks-total>"
  (cd "$1" && NODE_OPTIONS=--max-old-space-size=8192 timeout 2400 nice -n 5 mise exec -- pnpm turbo run typecheck --continue --concurrency=4 --filter="!@academorix/backend" --output-logs=errors-only > "$2" 2>&1)
  t=$(sed 's/\x1b\[[0-9;]*m//g' "$2" | grep -oE "Tasks: +[0-9]+ successful, [0-9]+ total" | grep -oE "[0-9]+ total" | grep -oE "[0-9]+" | tail -1)
  echo "$(grep -c "error TS" "$2") ${t:-0}"; }
# v4g (2 Dec): tip and base typecheck against the SAME HeroUI Pro state (the built copy, via pro-reuse.sh), or the
# stub's ~660 type errors make the counts incomparable; base counts cache under .v5 (Pro built), never .v4 (stub).
bash /work/tmp/lukas/pro-reuse.sh "$WT" > "$L.pro-tip.log" 2>&1 || bad "apps: heroui-pro reuse failed on the tip"
if [ -s "$C/$BASE.v5" ]; then read -r base_apps base_tasks < "$C/$BASE.v5"; else
  BW=/work/worktrees/gate-base; flock /work/tmp/lukas/gate-base.lock bash -c "git -C '$BW' checkout -q --detach '$BASE' && cd '$BW' && mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts > /dev/null 2>&1 && bash /work/tmp/lukas/pro-reuse.sh '$BW' >/dev/null 2>&1"
  read -r base_apps base_tasks <<< "$(flock /work/tmp/lukas/gate-base.lock bash -c "$(declare -f apps_tc); apps_tc /work/worktrees/gate-base $L.apps-base.log")"
  [ "${base_tasks:-0}" -gt 0 ] && echo "$base_apps $base_tasks" > "$C/$BASE.v5"; fi
read -r tip_apps tip_tasks <<< "$(apps_tc "$WT" "$L.apps-tc.log")"
aoom=$(grep -c "heap out of memory" "$L.apps-tc.log")
echo "apps_tc errors=$tip_apps base=$base_apps tasks=$tip_tasks base_tasks=$base_tasks oom=$aoom"
[ "${base_tasks:-0}" -gt 0 ] || bad "apps: base run has no Tasks summary"
[ "${tip_tasks:-0}" -gt 0 ] || bad "apps: tip run has no Tasks summary (crash?)"
[ "${tip_tasks:-0}" -ge "${base_tasks:-1}" ] || bad "apps: fewer tasks than base ($tip_tasks < $base_tasks)"
[ "$aoom" = 0 ] || bad "apps typecheck OOM"
[ "$tip_apps" -le "$base_apps" ] || bad "apps errors $tip_apps > base $base_apps"

# 6b. Affected apps production build (CTO 2 Dec, v4d): a build is a deploy-readiness check, not a test. Every deployable
# unit whose lockfile workspace closure the train touches is built (next/vite; edge wrangler --dry-run). Holds on a
# failing build, on any error the base doesn't have, or a missing summary. BASE-RED with the same error set is reported.
ab=$(bash /work/tmp/lukas/apps-build.sh "$WT" "$BASE" 2>&1); echo "$ab" | grep -E "^(build |  HOLD|apps_build)" | cut -c1-200
echo "$ab" | grep -qE "^apps_build affected=[0-9]+ built=[0-9]+ failed=[0-9]+ base_red=[0-9]+ held=0$" || bad "apps build: a unit failed or no summary"
# 7. STARTUP-SMOKE: green only on PASS. A 10-minute timeout is reported, not held (CTO 1 Dec); anything else holds.
sm=$(timeout 600 bash /work/tmp/backend-startup-smoke.sh "$S" 2>&1 | tail -1 | cut -c1-100); r=$?
# v4h (2 Dec): one retry on the known flake "no bundle" (encore build docker exits at compile under the gate unit);
# any other failure still holds, and the retry's own result is what counts.
if echo "$sm" | grep -q "no bundle at"; then echo "STARTUP-SMOKE first run: no-bundle flake, retrying once"; sm=$(timeout 600 bash /work/tmp/backend-startup-smoke.sh "$S" 2>&1 | tail -1 | cut -c1-100); fi
if [ -z "$sm" ]; then sm="STARTUP-SMOKE TIMEOUT at 10 min (reported, not held)"; echo "$sm"
elif echo "$sm" | grep -q "^STARTUP-SMOKE [0-9a-f]* PASS "; then echo "$sm"
else echo "$sm"; bad "startup smoke not PASS"; fi

[ $hold = 0 ] && echo "FASTGATE GREEN ${S}" || echo "FASTGATE HOLD ${S}"
