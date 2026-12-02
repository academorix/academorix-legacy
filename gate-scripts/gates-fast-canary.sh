#!/usr/bin/env bash
# Canaries for gates-fast.sh v4: one planted fault per step; each step's exact command + decision rule must catch it.
# No commits are made with hooks skipped (standing rule): faults are uncommitted files in a throwaway worktree, a hookless
# temp repo for the secret scan, a known historic commit for new-secrets, and an unknown sha for the startup smoke.
# Usage: gates-fast-canary.sh <development-sha>
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas XDG_CACHE_HOME=/work/cache/lukas PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
H=/work/git/academorix.git; D=$(git -C $H rev-parse "${1:?dev sha}"); WT=/work/worktrees/gate-canary; L=/work/tmp/lukas/canary
[ -e $WT ] || git -C $H worktree add -q --detach $WT $D || exit 3
cd $WT && git checkout -q --detach $D && mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts > /dev/null 2>&1
res() { [ "$2" = caught ] && echo "CANARY $1: caught" || echo "CANARY $1: MISSED ($3)"; }

# 1 secrets: hookless temp repo with a random token; the gate's gitleaks command + the worktree's rules must exit 1 with a summary.
T=$(mktemp -d /work/tmp/lukas/canary-repo.XXXX); git -C $T init -q; R=$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 36)
printf 'export const t = "ghp_%s";\n' "$R" > $T/a.ts; git -C $T add a.ts; git -C $T -c user.name=c -c user.email=c@c.invalid commit -q -m c
(cd $T && timeout 300 mise x gitleaks@8.30.1 -- gitleaks git --no-banner --redact --config $WT/.gitleaks.toml --gitleaks-ignore-path $WT/.gitleaksignore . > $L.sec.log 2>&1); r=$?
[ $r != 0 ] && grep -qE "[0-9]+ commits scanned" $L.sec.log && res secrets caught || res secrets missed "rc=$r"

# 2 new-secrets: ACA-8's 3e29b4e84b declares three new secrets over its base.
ns=$(bash /work/tmp/lukas/new-secrets.sh 4f4f37405c $(git -C $H rev-parse 3e29b4e84b))
echo "$ns" | grep -q "^new_secrets: " && ! echo "$ns" | grep -q "^new_secrets: none$" && res new-secrets caught || res new-secrets missed "$ns"

# 3 migrations: a duplicate tenancy migration number (uncommitted).
d=services/platform/tenancy/src/database/migrations; n=$(ls $d | grep -oE "^[0-9]+" | sort -n | tail -1); printf 'select 1;\n' > $d/${n}_canary_duplicate.up.sql
timeout 300 mise exec -- node packages/academorix/cli/bin/academorix.mjs check migrations > $L.mig.log 2>&1; r=$?
{ [ $r != 0 ] || ! { grep -q "check-migration-numbers: ok" $L.mig.log && grep -q "check-migration-order: ok" $L.mig.log; }; } && res migrations caught || res migrations missed "rc=$r"
rm -f $d/${n}_canary_duplicate.up.sql

# 4 format: a badly formatted file.
f=services/platform/service-kit/canary-format.ts; printf 'export   const   badlyFormatted={a:1,b:2}\n' > $f
timeout 300 mise exec -- pnpm -s exec oxfmt --check $f > $L.fmt.log 2>&1; r=$?
[ $r != 0 ] && ! grep -q "Expected at least one target file" $L.fmt.log && res format caught || res format missed "rc=$r"
rm -f $f

# 5 backend typecheck: a type error in services (gen + 16 GB tsc, as the gate runs it).
f=services/platform/service-kit/canary-typeerror.ts; printf 'export const typeError: number = "not a number";\n' > $f
(cd services && flock -w 1800 /work/locks/encore-gen.lock flock -s -w 1800 /work/tmp/encore-suite.lock env -u XDG_CACHE_HOME "$HOME/.encore/bin/encore" gen wrappers > $L.be-gen.log 2>&1)
(cd services && NODE_OPTIONS=--max-old-space-size=16384 timeout 1800 nice -n 5 mise exec -- npx tsc --noEmit > $L.be-tc.log 2>&1); r=$?
[ $r != 0 ] && grep -q "canary-typeerror.ts.*error TS" $L.be-tc.log && res backend-tsc caught || res backend-tsc missed "rc=$r"
rm -f $f

# 6 apps typecheck: a type error in a console file; it must surface in turbo's output with a Tasks summary present.
f=$(git ls-files "apps/academorix/console/src/**/*.tsx" | head -1); cp "$f" $L.apps-orig; printf '\nexport const canaryAppsTypeError: number = "x";\n' >> "$f"
(NODE_OPTIONS=--max-old-space-size=8192 timeout 2400 nice -n 5 mise exec -- pnpm turbo run typecheck --continue --concurrency=4 --filter=@academorix/console --output-logs=errors-only > $L.apps.log 2>&1)
grep -q "canaryAppsTypeError\|$(basename "$f").*error TS" $L.apps.log && sed 's/\x1b\[[0-9;]*m//g' $L.apps.log | grep -qE "Tasks: +[0-9]+ successful, [0-9]+ total" && res apps-tsc caught || res apps-tsc missed "see $L.apps.log"
cp $L.apps-orig "$f"

# 7 startup smoke: an unknown sha must not read as PASS.
sm=$(timeout 600 bash /work/tmp/backend-startup-smoke.sh 0000000000000000000000000000000000000000 2>&1 | tail -1 | cut -c1-100)
! echo "$sm" | grep -q "^STARTUP-SMOKE [0-9a-f]* PASS " && res startup-smoke caught || res startup-smoke missed "$sm"

echo "worktree clean after canaries: $(git -C $WT status --short | grep -cv '^??' ) tracked changes"
