#!/usr/bin/env bash
# quick checks only (no Encore) of one stacked batch. Usage: quick.sh <worktree> <label>
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=12288}"  # 29 Nov: backend/console typecheck OOMs (exit 134) at the default heap
W=$1; L=$2; LOG=/work/state/box-green.log; O=/work/tmp/boxgreen-$L; mkdir -p $O
cd $W; SHA=$(git rev-parse HEAD)
rec(){ echo "$(date -u +%FT%H:%MZ) $L $SHA $1" >> $LOG; }
rec "QUICK START (no encore; typecheck, lint, gitleaks, ci:scripts, api-inventory, illustrations, migrations; console e2e and forms typecheck = CI-only: no HeroUI Pro or uniwind-pro payload on the box)"
run(){ n=$1; shift; nice -n 10 "$@" > $O/$n.log 2>&1; rc=$?; rec "$n rc=$rc $(tail -c 300 $O/$n.log | tr "\n" " " | sed "s/\x1b\[[0-9;]*m//g" | tail -c 160)"; }
# Licensed Pro payloads (owner -> CTO Idris 27 Nov: YES): CI installs @heroui-pro/react, uniwind-pro and heroui-native-pro
# with HEROUI_AUTH_TOKEN / UNIWIND_AUTH_TOKEN; box-secrets injects them for ONE command. Output goes to /dev/null so no
# token or auth URL can reach a log; only the exit code is recorded. Without these, typecheck shows Pro-only noise.
runq(){ n=$1; shift; nice -n 10 "$@" >/dev/null 2>&1; rec "$n rc=$? (output suppressed: licensed payload install)"; }
runq pro-payloads-native mise exec -- box-secrets -- pnpm --filter @academorix/mobile run postinstall
runq pro-payloads-operator mise exec -- box-secrets -- pnpm --filter @academorix/operator run postinstall
runq pro-payloads-web mise exec -- box-secrets -- pnpm --filter @academorix/oversight run postinstall
run gitleaks env SECRETS_BASE="${SECRETS_BASE:-$(git -C /work/git/academorix.git rev-parse development)}" mise exec -- bash tools/scripts/full-checks.sh secrets
run ci-scripts mise exec -- pnpm ci:scripts:test
run api-inventory mise exec -- node tools/scripts/api-inventory.mjs --check
# CTO Idris 27 Nov: package vitest gate. One run per package; FAIL lines ("<package> <test file>") are compared with the known list.
nice -n 10 bash /work/tmp/package-tests.sh $W $O/package-tests > $O/package-tests.fails 2>&1; K=/work/state/package-tests-known-reds-2026-11-27.txt
new=$(sort -u $O/package-tests.fails | comm -23 - <(sort -u $K) | tr "\n" ";"); gone=$(sort -u $K | comm -23 - <(sort -u $O/package-tests.fails) | tr "\n" ";")
rec "package-tests $([ -z "$new" ] && echo SAME || echo NEW) fails=$(grep -c . $O/package-tests.fails) new=[${new}] fixed=[${gone}]"
run service-declarations mise exec -- node tools/scripts/gen-service.mjs --all --check  # not in CI; 11d attendance relay drift (ACA-197 x ACA-1729)
run illustrations mise exec -- pnpm illustrations:check
run migrations mise exec -- pnpm migrations:check
run write-permissions mise exec -- node tools/scripts/write-permissions.mjs --check  # CTO 29 Nov (ACA-2006 gate was CI-only; 22d slipped 30 keys)
run module-gates mise exec -- node tools/scripts/module-gates.mjs --strict  # CTO 29 Nov: production gate (22d had 33 red unseen)
run typecheck mise exec -- pnpm turbo run typecheck --filter=!@academorix/forms --force
run lint mise exec -- pnpm lint
run typecheck-continue mise exec -- pnpm turbo run typecheck --filter=!@academorix/forms --force --continue
run lint-continue mise exec -- pnpm turbo run lint --continue
rec "QUICK DONE"
