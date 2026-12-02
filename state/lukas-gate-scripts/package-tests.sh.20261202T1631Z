#!/usr/bin/env bash
# Package vitest gate (CTO Idris 27 Nov: YES). Runs every packages/** "test" script one package at a time (pnpm -r stops
# starting dependents after a failure), then prints one line per failing test file: "<package dir> <test file>".
# Usage: package-tests.sh <worktree> <out dir>. Exit 0 always; the caller compares the FAIL lines with the known list.
set -u
W=$1; O=$2; mkdir -p $O/pkg; cd $W
# Apps import the workspace packages built output (dist): build them once first, or app tests fail for the box, not the code.
mise exec -- pnpm turbo run build --filter="./packages/**" --output-logs=errors-only > $O/build-packages.log 2>&1 || echo "(packages build rc=$?: see $O/build-packages.log)"
for p in $(ls -d packages/*/*/ apps/*/ | sed "s#/\$##"); do   # apps/* added (CTO 27 Nov): unit "test" scripts only; none starts a browser or server
  [ -f $p/package.json ] || continue
  node -e "process.exit(require(\"./$p/package.json\").scripts?.test ? 0 : 1)" 2>/dev/null || continue
  n=$(echo $p | tr / _)
  (cd $p && timeout 900 mise exec -- pnpm run test) > $O/pkg/$n.log 2>&1; rc=$?
  { sed "s/\x1b\[[0-9;]*m//g" $O/pkg/$n.log | grep -E "^ *FAIL " | sed -E "s/^ *FAIL +//; s/ > .*//; s/ +\[.*//"
    # node --test: a failing test prints "test at <abs path>:<line>:<col>"; keep the file, relative to the package
    sed "s/\x1b\[[0-9;]*m//g" $O/pkg/$n.log | grep -oE "test at [^ ]+:[0-9]+:[0-9]+" | sed -E "s/^test at //; s/:[0-9]+:[0-9]+$//; s#^(file://)?$W/$p/##"
  } 2>/dev/null | sort -u | sed "s#^#$p #"
  [ $rc -ne 0 ] && ! sed "s/\x1b\[[0-9;]*m//g" $O/pkg/$n.log 2>/dev/null | grep -qE "^ *FAIL |test at " && echo "$p (exit $rc, no test FAIL line: setup/compile error)"
done
exit 0
