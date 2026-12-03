#!/usr/bin/env bash
# Drain the browser-job queue with at most N jobs at once (one flock slot each; 2 normally, 4 during ACA-3164). Exits when the queue is empty.
set -uo pipefail
R=/work/browser-runner; Q=/work/state/browser-jobs; RUNS=/work/state/browser-runs
export PLAYWRIGHT_BROWSERS_PATH=$R/browsers
export PATH=$HOME/.local/share/mise/shims:$PATH MISE_NODE_VERSION=24.22.0   # rebuilt box: no global node in mise
for slot in ${BROWSER_SLOTS:-1 2 3 4}; do   # 4 for the ACA-3164 rendered pass (CTO 2 Dec); back to "1 2" after
  (
    exec 9>"$Q/slot$slot.lock"
    flock -n 9 || exit 0
    while :; do
      job=$(ls "$Q/queue" 2>/dev/null | sort | head -1); [ -z "$job" ] && break
      mv "$Q/queue/$job" "$Q/running/$job" 2>/dev/null || continue   # another slot took it
      id=${job%.json}; mkdir -p "$RUNS/$id"
      # Hard limits: 10 minutes for a page job; a "playwright-suite" job (nightly e2e) gets its spec's timeoutSec, at most
      # 60 minutes. The runner (not the agent) ends an over-time job and everything it started (setsid + timeout).
      kind=$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(s.kind||"pages"))' "$Q/running/$job" 2>/dev/null || echo pages)
      if [ "$kind" = playwright-suite ]; then
        lim=$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(Math.min(3600,Math.max(60,Number(s.timeoutSec)||3600))))' "$Q/running/$job")
        timeout --kill-after=30s "$lim" setsid bash "$R/run-suite.sh" "$Q/running/$job" "$RUNS/$id" "$slot" >"$RUNS/$id/runner.log" 2>&1
      else
        lim=600
        timeout --kill-after=15s 600 setsid node "$R/run-job.mjs" "$Q/running/$job" "$RUNS/$id" "$slot" >"$RUNS/$id/runner.log" 2>&1
      fi
      rc=$?
      [ -e "$RUNS/$id/verdict.json" ] || printf '{"id":"%s","verdict":"error","reason":"runner exit %s%s"}\n' "$id" "$rc" "$([ $rc = 124 ] && echo " ($lim s timeout)")" >"$RUNS/$id/verdict.json"
      mv "$Q/running/$job" "$Q/done/$job"
    done
  ) &
done
wait
