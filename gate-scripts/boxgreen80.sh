#!/usr/bin/env bash
# box-green run of one train head. Usage: boxgreen.sh <worktree> <label>
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH
W=$1; L=$2; LOG=/work/state/box-green.log; O=/work/tmp/boxgreen-$L; mkdir -p $O
cd $W; SHA=$(git rev-parse HEAD)
rec(){ echo "$(date -u +%FT%H:%MZ) $L $SHA $1" >> $LOG; }
rec "START (encore all services, typecheck, lint, gitleaks, ci:scripts, api-inventory, illustrations, migrations; console e2e and forms typecheck = CI-only: no HeroUI Pro or uniwind-pro payload on the box)"
run(){ n=$1; shift; nice -n 10 "$@" > $O/$n.log 2>&1; rc=$?; rec "$n rc=$rc $(tail -c 300 $O/$n.log | tr "\n" " " | sed "s/\x1b\[[0-9;]*m//g" | tail -c 160)"; }
run gitleaks mise exec -- bash tools/scripts/full-checks.sh secrets
run ci-scripts mise exec -- pnpm ci:scripts:test
run api-inventory mise exec -- node tools/scripts/api-inventory.mjs --check
run illustrations mise exec -- pnpm illustrations:check
run migrations mise exec -- pnpm migrations:check
run typecheck mise exec -- pnpm turbo run typecheck --filter=!@academorix/forms
run lint mise exec -- pnpm lint
cd $W/services; bak=$(mktemp); cp encore.app $bak; trap "cp $bak $W/services/encore.app" EXIT
sed -i -E "s/\"id\":[[:space:]]*\"[^\"]*\"/\"id\": \"\"/" encore.app
while [ "$(cut -d" " -f1 /proc/loadavg | cut -d. -f1)" -ge 80 ]; do sleep 60; done
run encore-all flock /work/tmp/encore-suite.lock nice -n 19 /usr/local/bin/box-heavy -- mise exec -- encore test --maxWorkers=${ENCORE_MAXW:-8}
grep -E "Test Files|Tests " $O/encore-all.log | tail -2 | sed "s/\x1b\[[0-9;]*m//g" | while read l; do rec "encore-all summary: $l"; done
grep -E "^ FAIL " $O/encore-all.log | sed "s/\x1b\[[0-9;]*m//g" | sort -u | head -20 | while read l; do rec "encore-all FAIL: $l"; done
bash /work/tmp/box-green-verdict.sh $L $SHA $O/encore-all.log >> $LOG 2>&1
rec "DONE"
