#!/usr/bin/env bash
# Samples the host once a second while a step runs, and says where the time went (item 40):
#   sample-host.sh start LABEL   vmstat 1 into a file (background)
#   sample-host.sh stop  LABEL   ends it and prints "proof:" lines: averages of us / sy / idle / iowait / steal over the sampled
#                                seconds, the busiest second's steal, and the kernel's pressure (PSI) totals, if present
# Read only. Without vmstat it prints a notice and does nothing.
set -uo pipefail
cmd="${1:?usage: sample-host.sh start|stop LABEL}"; label="${2:?label}"
dir="${RUNNER_TEMP:-/tmp}/sample-host"; mkdir -p "$dir"
log="$dir/$label.vmstat"; pidf="$dir/$label.pid"
case "$cmd" in
  start)
    command -v vmstat > /dev/null 2>&1 || { echo "proof: sample $label: vmstat is not installed; no sample"; exit 0; }
    : > "$log"; setsid nohup vmstat 1 > "$log" 2>&1 &
    echo $! > "$pidf"
    for f in cpu io memory; do [ -r "/proc/pressure/$f" ] && cp "/proc/pressure/$f" "$dir/$label.psi.$f.start"; done ;;
  stop)
    [ -f "$pidf" ] && kill "$(cat "$pidf")" 2> /dev/null
    [ -s "$log" ] || { echo "proof: sample $label: no sample"; exit 0; }
    # vmstat columns: r b swpd free buff cache si so bi bo in cs us sy id wa st
    awk -v l="$label" 'NR>2 && $13 ~ /^[0-9]+$/ {us+=$13; sy+=$14; id+=$15; wa+=$16; st+=$17; r+=$1; n++; if ($17>mx) mx=$17}
      END { if (n) printf "proof: sample %s: %d s sampled: us %.1f sy %.1f idle %.1f iowait %.1f steal %.1f (max steal %d) %%, run queue %.1f\n", l, n, us/n, sy/n, id/n, wa/n, st/n, mx, r/n }' "$log"
    for f in cpu io memory; do
      [ -r "/proc/pressure/$f" ] && echo "proof: sample $label: pressure $f (since boot, end): $(head -n 1 "/proc/pressure/$f")"
    done ;;
  *) echo "usage: sample-host.sh start|stop LABEL" >&2; exit 2 ;;
esac
