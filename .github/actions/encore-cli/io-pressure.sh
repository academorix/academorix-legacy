#!/usr/bin/env bash
# Record /proc/pressure/io once a second while a step runs, and print it when the step fails, so a red run names its own cause.
#
#   io-pressure.sh start [file]    start the sampler in the background (default file: $RUNNER_TEMP/io-pressure.log)
#   io-pressure.sh stop            stop it
#   io-pressure.sh report [file]   print the peak and the last 40 samples (what the disk was doing around the failure)
#
# /proc/pressure/io (PSI) says how long tasks waited for the disk: "some avg10=3.2 avg60=1.1 avg300=0.4 total=123456"
# ("some" = at least one task stalled, "full" = all non-idle tasks stalled). A kernel without PSI says so once and records
# nothing. Read only; never fails the step.
cmd=${1:-}; file=${2:-${RUNNER_TEMP:-/tmp}/io-pressure.log}; pidfile="${file}.pid"
case "$cmd" in
  start)
    if [ ! -r /proc/pressure/io ]; then echo "io-pressure: /proc/pressure/io is not available on this kernel: nothing recorded"; exit 0; fi
    : >"$file"
    ( while :; do echo "$(date -u +%H:%M:%S) $(tr '\n' ' ' </proc/pressure/io)" >>"$file"; sleep 1; done ) >/dev/null 2>&1 &
    echo $! >"$pidfile"
    disown 2>/dev/null || true
    echo "io-pressure: recording /proc/pressure/io every second to $file" ;;
  stop)
    [ -f "$pidfile" ] && kill "$(cat "$pidfile")" 2>/dev/null
    rm -f "$pidfile"; exit 0 ;;
  report)
    if [ ! -s "$file" ]; then echo "io-pressure: no samples (not recorded)"; exit 0; fi
    echo "== io pressure: peak and the last 40 samples (some/full avg10 in %, the share of time tasks waited for the disk)"
    awk '{ for (i=1;i<=NF;i++) { if ($i ~ /^avg10=/) { v=substr($i,7)+0; if ($(i-1)=="some" && v>ms) ms=v; if ($(i-1)=="full" && v>mf) mf=v } } }
         END { printf "peak some avg10=%.2f full avg10=%.2f over %d samples\n", ms, mf, NR }' "$file"
    tail -n 40 "$file"
    exit 0 ;;
  *) echo "usage: io-pressure.sh start|stop|report [file]" >&2; exit 0 ;;
esac
