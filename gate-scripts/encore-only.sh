#!/usr/bin/env bash
# Encore suite only (the quick checks already ran). Usage: encore-only.sh <worktree> <label>
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH
W=$1; L=$2; LOG=/work/state/box-green.log; O=/work/tmp/boxgreen-$L; mkdir -p $O
cd $W; SHA=$(git rev-parse HEAD); rec(){ echo "$(date -u +%FT%H:%MZ) $L $SHA $1" >> $LOG; }
cd $W/services; bak=$(mktemp); cp encore.app $bak; trap "cp $bak $W/services/encore.app" EXIT
sed -i -E "s/\"id\":[[:space:]]*\"[^\"]*\"/\"id\": \"\"/" encore.app; rec "encore-only START id=$(grep -o "\"id\": *\"[^\"]*\"" encore.app)"
flock /work/tmp/encore-suite.lock nice -n ${ENCORE_NICE:-19} /usr/local/bin/box-heavy -- mise exec -- encore test --maxWorkers=${ENCORE_MAXW:-8} > $O/encore-all.log 2>&1; rc=$?
rec "encore-all rc=$rc $(tail -c 300 $O/encore-all.log | tr "\n" " " | sed "s/\x1b\[[0-9;]*m//g" | tail -c 160)"
grep -E "Test Files|Tests " $O/encore-all.log | tail -2 | sed "s/\x1b\[[0-9;]*m//g" | while read l; do rec "encore-all summary: $l"; done
grep -E "^ FAIL " $O/encore-all.log | sed "s/\x1b\[[0-9;]*m//g" | sort -u | head -20 | while read l; do rec "encore-all FAIL: $l"; done
# CTO 27 Nov: ci:scripts:test is part of box-green (runway and similar drift must not land silently).
cd $W && nice -n ${ENCORE_NICE:-19} mise exec -- pnpm ci:scripts:test > $O/ci-scripts-boxgreen.log 2>&1; rec "ci-scripts rc=$?"
bash /work/tmp/box-green-verdict.sh $L $SHA $O/encore-all.log $O/ci-scripts-boxgreen.log >> $LOG 2>&1
rec "DONE"
