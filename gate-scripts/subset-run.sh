#!/usr/bin/env bash
# Targeted Encore re-run of the .ts paths named in one or more rerun-list files (paths relative to services/).
# Same pattern as encore-only.sh: blank app id, suite lock, box-heavy, 8 workers, nice 5. Usage: subset-run.sh <worktree> <label> <list>...
set -u
export PATH=$HOME/.encore/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH TMPDIR=/work/tmp/lukas
W=$1; L=$2; shift 2; LOG=/work/state/box-green.log; O=/work/tmp/boxgreen-$L; mkdir -p $O
cd $W || exit 9; SHA=$(git rev-parse HEAD); rec(){ echo "$(date -u +%FT%H:%MZ) $L $SHA $1" >> $LOG; }
cat "$@" | sed 's/#.*//' | grep -oE '[][A-Za-z0-9_./-]+\.test\.(ts|mjs)' | grep -E '^services/|^[a-z]+/[a-z]' | grep -vE '^(apps|packages)/' | sed 's#^services/##' | awk '!s[$0]++' > $O/files.txt
miss=$(while read f; do [ -f services/$f ] || echo $f; done < $O/files.txt); [ -n "$miss" ] && rec "subset MISSING files: $(echo $miss | tr '\n' ' ')"
n=$(grep -c . $O/files.txt); [ "$n" -gt 0 ] || { rec "subset ABORT no files parsed"; exit 3; }; rec "subset START files=$n"
cd $W/services; bak=$(mktemp); cp encore.app $bak; trap "cp $bak $W/services/encore.app" EXIT
sed -i -E "s/\"id\":[[:space:]]*\"[^\"]*\"/\"id\": \"\"/" encore.app
# Settle + pre-flight under both locks (CTO 1 Dec): wait 90 s, then one small DB-backed test file, up to 3 tries with a
# 60 s backoff; only the cache or DB refusing (infra log patterns) counts as "infra": no suite verdict.
PF=${PREFLIGHT_FILE:-id/identity/src/modules/identity/__tests__/api-keys.test.ts}
cat > $O/run.sh <<RUN
set -u
# Locks (CTO 1 Dec, (d)): the gen lock is held only for the settle + pre-flight, then released; the suite
# lock is held (exclusive) for the whole run. Taken in the lanes' order (gen, then suite) so a lane that
# holds gen and waits for the suite can never deadlock with this run.
# Land gate first (CTO 2 Dec): wait while a land gate is queued (flag expires after 60 min), take the locks, then
# check AGAIN: a gate that queued while this run waited for the locks wins, so release both and wait (no race).
bash /work/tmp/lukas/ensure-daemon.sh  # daemon outside the locks (2 Dec deadlock)
while :; do
  bash /work/tmp/lukas/land-gate-wait.sh 3600
  exec 8>/work/locks/encore-gen.lock; flock 8
  exec 9>/work/tmp/encore-suite.lock; flock 9
  bash /work/tmp/lukas/land-gate-wait.sh 0 2>/dev/null; if bash -c 'for f in /work/state/land-gate-waiting/*.flag; do [ -f "\$f" ] || continue; read -r st ep _ < "\$f"; [ "\$st" = waiting ] && [ \$(( \$(date +%s) - ep )) -lt 3600 ] && kill -0 \$(basename "\$f" .flag) 2>/dev/null && exit 0; done; exit 1'; then
    flock -u 9; exec 9>&-; flock -u 8; exec 8>&-; sleep 20; continue; fi
  break
done
sleep 90; ok=0
for i in 1 2 3; do
  nice -n ${ENCORE_NICE:-5} /usr/local/bin/box-heavy -- mise exec -- encore test --maxWorkers=2 $PF > $O/preflight.log 2>&1
  # infra = infra log patterns only (CTO 1 Dec): a red test in the pre-flight file is not infra
  grep -qE "Connection refused|timeout establishing connection|could not find cluster|cluster not found|invalid connection string|error reading from server: EOF" $O/preflight.log || { ok=1; break; }
  sleep 60
done
[ \$ok = 1 ] || { echo PREFLIGHT-INFRA > $O/subset.log; exit 97; }
flock -u 8; exec 8>&-
nice -n ${ENCORE_NICE:-5} /usr/local/bin/box-heavy -- mise exec -- encore test --maxWorkers=${ENCORE_MAXW:-8} ${SUBSET_T:+-t "$SUBSET_T"} \$(while read f; do [ -f \$f ] && echo \$f; done < $O/files.txt) > $O/subset.log 2>&1
RUN
bash $O/run.sh; rc=$?
[ $rc = 97 ] && rec "subset INFRA preflight failed 3x (no verdict)"
sed "s/\x1b\[[0-9;]*m//g" $O/subset.log > $O/subset.txt
sum=$(grep -E "Test Files" $O/subset.txt | tail -1); tests=$(grep -E "^ +Tests " $O/subset.txt | tail -1)
grep -E "^ FAIL " $O/subset.txt | awk '{print $2}' | sort -u > $O/subset.fails
rec "subset rc=$rc $sum |$tests"
rec "subset DONE fails=$(grep -c . $O/subset.fails)"
