#!/usr/bin/env bash
# Proof of io-pressure.sh: it records once a second, stops, reports a peak and the last samples, and never fails.
#   bash .github/actions/encore-cli/__tests__/io-pressure.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/ip.XXXXXX)
trap 'bash "$here/io-pressure.sh" stop "$work/p.log" >/dev/null 2>&1; rm -rf "$work"' EXIT
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }
if [ ! -r /proc/pressure/io ]; then echo "skip: no PSI on this kernel"; exit 0; fi
out=$(bash "$here/io-pressure.sh" start "$work/p.log" 2>&1); [ $? = 0 ] && echo "$out" | grep -q "recording" && ok "1: start says where it records" || bad "1: $out"
sleep 3.5
bash "$here/io-pressure.sh" stop "$work/p.log"; n=$(wc -l <"$work/p.log")
[ "$n" -ge 3 ] && [ "$n" -le 5 ] && ok "2: about one sample a second ($n in 3.5 s)" || bad "2: $n samples"
sleep 2; n2=$(wc -l <"$work/p.log"); [ "$n2" = "$n" ] && ok "3: stop really stopped it" || bad "3: $n -> $n2"
out=$(bash "$here/io-pressure.sh" report "$work/p.log" 2>&1); rc=$?
[ "$rc" = 0 ] && echo "$out" | grep -q "peak some avg10=" && echo "$out" | grep -q "some avg10=" && ok "4: report prints the peak and the samples, exit 0" || bad "4: rc=$rc $out"
out=$(bash "$here/io-pressure.sh" report "$work/none.log" 2>&1); [ $? = 0 ] && echo "$out" | grep -q "no samples" && ok "5: no file: says so, exit 0" || bad "5: $out"
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
