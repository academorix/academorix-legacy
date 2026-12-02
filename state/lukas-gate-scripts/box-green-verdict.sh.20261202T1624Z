#!/usr/bin/env bash
# Verdict of one Encore suite against development's known reds (CTO 26 Nov). Usage: box-green-verdict.sh <label> <sha> <encore log>
# Appends "<sha>\t<success|failure>\t<description>\t<label>" to /work/state/box-green-status.tsv; the Mac relay posts it as the box-green commit status.
set -u
L=$1; SHA=$2; LOG=$3; CI=${4:-}; CIKNOWN=/work/state/ci-scripts-known-reds-2026-11-27.txt; KNOWN=/work/state/encore-known-reds-2026-11-26.tsv; OUT=/work/state/box-green-status.tsv
clean=$(sed "s/\x1b\[[0-9;]*m//g" "$LOG")
sum=$(echo "$clean" | grep -E "^ *Test Files " | tail -1 | sed -E "s/^ *//")
if [ -z "$sum" ]; then printf "%s\tfailure\tbox-green: no Encore summary (suite did not finish)\t%s\n" "$SHA" "$L" >> $OUT; exit 0; fi
reds=$(echo "$clean" | grep -E "^ FAIL " | sed -E "s/^ FAIL +//; s/ >.*//; s#^.*/services/##; s/ \[.*//" | sort -u)
known=$(cut -f1 $KNOWN | sort -u)
new=$(comm -23 <(echo "$reds" | grep .) <(echo "$known"))
n=$(echo "$reds" | grep -c .); k=$(( n - $(echo "$new" | grep -c .) ))
cinew=""
if [ -n "$CI" ]; then
  if [ -s "$CI" ]; then cinew=$(comm -23 <(sed "s/\x1b\[[0-9;]*m//g" "$CI" | grep -E "^✖ " | sed "s/ ([0-9.]*ms)//" | sort -u) <(sort -u "$CIKNOWN"))
  else cinew="ci:scripts did not run"; fi
fi
if [ -z "$(echo "$new" | grep .)" ] && [ -z "$cinew" ]; then st=success; d="box-green: $n red file(s), all known reds ($sum)$([ -n "$CI" ] && echo "; ci:scripts known reds only")"
elif [ -z "$(echo "$new" | grep .)" ]; then st=failure; d="box-green: ci:scripts new red: $(echo "$cinew" | head -2 | tr "\n" " ")"
else st=failure; d="box-green: $(echo "$new" | grep -c .) new red file(s): $(echo "$new" | head -3 | tr "\n" " ")"; fi
printf "%s\t%s\t%s\t%s\n" "$SHA" "$st" "$(echo "$d" | cut -c1-138)" "$L" >> $OUT
echo "$L $SHA $st: $d"
