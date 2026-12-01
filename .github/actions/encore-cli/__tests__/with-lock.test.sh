#!/usr/bin/env bash
# Proof of with-lock.sh: a lock that exists is opened without creating it, an absent one is created (mode 666), one that
# cannot be opened runs the command without it with a warning naming file, owner, mode and user, and two commands
# under one lock do not overlap.
#   bash .github/actions/encore-cli/__tests__/with-lock.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/wl.XXXXXX)
trap 'chmod -R u+rw "$work" 2>/dev/null; rm -rf "$work"' EXIT
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }

# (1) absent: created with mode 666, the command runs, its exit code is kept
out=$(bash "$here/with-lock.sh" "$work/a.lock" 5 bash -c 'echo ran; exit 7' 2>&1); rc=$?
[ "$rc" = 7 ] && echo "$out" | grep -q "^ran" && [ "$(stat -c %a "$work/a.lock")" = 666 ] && ok "1: an absent lock was created (666), the command ran, its exit code (7) was kept" || bad "1: rc=$rc mode=$(stat -c %a "$work/a.lock" 2>/dev/null) $out"
# (2) existing and read-only (what another user's file looks like to us): opened without creating, command runs
: >"$work/ro.lock"; chmod 444 "$work/ro.lock"
out=$(bash "$here/with-lock.sh" "$work/ro.lock" 5 echo ran 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$out" = ran ] && ok "2: a read-only lock was opened without creating it; no warning" || bad "2: rc=$rc $out"
# (3) cannot be opened at all (mode 000): the command runs without the lock, with the facts in a warning
: >"$work/no.lock"; chmod 000 "$work/no.lock"
out=$(bash "$here/with-lock.sh" "$work/no.lock" 5 echo ran 2>&1); rc=$?
[ "$rc" = 0 ] && echo "$out" | grep -q "^::warning::with-lock: cannot open the lock $work/no.lock (owner $(id -un):$(id -gn) mode 0, running as $(id -un))" && echo "$out" | grep -q "^ran" && ok "3: an unopenable lock: warning with file, owner, mode and user, and the command still ran" || bad "3: rc=$rc $out"
chmod 600 "$work/no.lock"
# (4) mutual exclusion: two commands under one lock do not overlap
for n in 1 2; do bash "$here/with-lock.sh" "$work/m.lock" 20 bash -c "echo \$(date +%s.%N) start$n >>$work/ev; sleep 2; echo \$(date +%s.%N) end$n >>$work/ev" & done; wait
s=$(sort -n "$work/ev" | awk '{ if ($2 ~ /^start/) c++; else c--; if (c>m) m=c } END { print m }')
[ "$s" = 1 ] && ok "4: two commands under one lock never overlapped" || bad "4: overlap $s: $(cat "$work/ev")"
# (5) a wait that runs out fails the step with a clear message
( flock -x 9; sleep 6 ) 9>"$work/w.lock" &
sleep 1
out=$(bash "$here/with-lock.sh" "$work/w.lock" 2 echo ran 2>&1); rc=$?
[ "$rc" != 0 ] && echo "$out" | grep -q "no lock $work/w.lock after 2 s" && ! echo "$out" | grep -q "^ran" && ok "5: a lock wait that ran out failed the step; the command did not run" || bad "5: rc=$rc $out"
wait
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
