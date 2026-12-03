#!/usr/bin/env bash
# nightly-e2e.sh: the nightly e2e on box 2 (CTO spec 30 Nov, rebuilt 3 Dec after the runner rebuild lost it).
#  1. Checks out the box-2 hub's development tip in /work/worktrees/nightly-e2e (detached, clean) and installs its
#     dependencies offline (frozen lockfile, no scripts).
#  2. Submits ONE "playwright-suite" job to the browser runner (browser-job): apps/e2e projects smoke + smoke-phone
#     against the STAGING URLs in /work/state/nightly-e2e/staging.env. Retries 0, per-test timeout 60 s, at most 2
#     workers, hard limit 60 min. Results in /work/state/browser-runs/<id>/ (json + list reporter, traces only on failure).
#  3. Reds go through an alone re-run (one worker, only the failed tests) before Triage, as in the full pass:
#     alone.txt names each red as FAILS-ALONE (a Triage candidate) or PASSES-ALONE (flaky under load).
#  4. Prints one summary line and appends it to /work/state/nightly-e2e/history.tsv.
# Never starts a browser itself, never prints a value from the env file. Usage: nightly-e2e.sh [sha]
set -uo pipefail
export PATH=$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH MISE_NODE_VERSION=24.22.0 TMPDIR=/work/tmp
R=/work/browser-runner; H=/work/git/academorix.git; W=/work/worktrees/nightly-e2e; ST=/work/state/nightly-e2e
RUNS=/work/state/browser-runs; mkdir -p "$ST"
exec 8>"$ST/run.lock"; flock -n 8 || { echo "nightly-e2e: another run is going"; exit 3; }
SHA=${1:-$(git -C $H rev-parse refs/heads/development)}
SHA=$(git -C $H rev-parse "$SHA^{commit}") || { echo "nightly-e2e: unknown sha"; exit 2; }
log() { echo "$(date -u +%FT%TZ) $*"; }

# 1. checkout + offline install
if [ -e "$W" ]; then
  [ -z "$(git -C "$W" status --porcelain --untracked-files=no)" ] || { log "STOP: $W has local changes"; exit 2; }
  git -C "$W" checkout -q --detach "$SHA" || exit 2
else
  git -C $H worktree add -q --detach "$W" "$SHA" || exit 2
fi
cd "$W" && mise trust -q mise.toml >/dev/null 2>&1
# Own pnpm cache-dir, seeded once from box 1's metadata copy (as lane-clone-setup.sh does for lanes); the shared store.
CACHE=/work/cache/nightly-e2e/pnpm; mkdir -p "$CACHE"
if [ -z "$(ls -A "$CACHE")" ]; then
  for SEED in ${NIGHTLY_CACHE_SEED:-/work/cache/seed-box1/pnpm /work/cache/seed-box1-20261202/pnpm}; do
    [ -n "$(ls -A "$SEED" 2>/dev/null)" ] && { cp -a "$SEED/." "${CACHE:?}/"; log "seeded $CACHE from $SEED"; break; }
  done
fi
ACADEMORIX_SKIP_HOOK_INSTALL=1 mise exec -- pnpm install --frozen-lockfile --offline --ignore-scripts \
  --store-dir=/work/.pnpm-store --config.cache-dir="$CACHE" > "$ST/install.log" 2>&1 \
  || { log "STOP: offline install failed at ${SHA:0:10} (see $ST/install.log; a missing package goes to need-networked-install.txt)"; exit 4; }

# 2. one suite job through the runner
wait_for() { # wait_for <id> <seconds>
  local id=$1 end=$(( $(date +%s) + $2 )); while [ "$(date +%s)" -lt "$end" ]; do [ -e "$RUNS/$id/verdict.json" ] && return 0; sleep 15; done; return 1; }
spec=$(mktemp "$ST/spec.XXXXXX.json")
cat > "$spec" <<JSON
{ "kind": "playwright-suite", "name": "nightly-e2e", "worktree": "$W", "projects": ["smoke", "smoke-phone"],
  "envFile": "$ST/staging.env", "workers": 2, "timeoutSec": 3600, "sha": "$SHA" }
JSON
id=$("$R/browser-job" submit "$spec") || { log "STOP: submit failed"; exit 5; }; rm -f -- "$spec"
log "nightly-e2e ${SHA:0:10} job $id"
wait_for "$id" 3900 || { log "STOP: no verdict for $id after 65 min"; exit 6; }
v=$(node -e 'const v=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(v.verdict+"\t"+(v.reason||""))' "$RUNS/$id/verdict.json")

# 3. alone re-run of the reds
alone=""
if [ "${v%%	*}" = red ] && [ -s "$RUNS/$id/failing.txt" ]; then
  spec=$(mktemp "$ST/spec.XXXXXX.json")
  node -e '
    const fs=require("fs"); const [spec,w,ef,sha,failing]=process.argv.slice(1);
    const tests=fs.readFileSync(failing,"utf8").split("\n").filter(Boolean);
    fs.writeFileSync(spec, JSON.stringify({kind:"playwright-suite", name:"nightly-e2e-alone", worktree:w,
      projects:["smoke","smoke-phone"], envFile:ef, tests, workers:1, timeoutSec:1800, sha}));' \
    "$spec" "$W" "$ST/staging.env" "$SHA" "$RUNS/$id/failing.txt"
  aid=$("$R/browser-job" submit "$spec"); rm -f -- "$spec"
  if [ -n "$aid" ] && wait_for "$aid" 1950; then
    while read -r t; do grep -qxF "$t" "$RUNS/$aid/failing.txt" 2>/dev/null && echo "FAILS-ALONE $t" || echo "PASSES-ALONE $t"; done < "$RUNS/$id/failing.txt" > "$RUNS/$id/alone.txt"
    alone=" alone: $(grep -c '^FAILS-ALONE' "$RUNS/$id/alone.txt") fail alone, $(grep -c '^PASSES-ALONE' "$RUNS/$id/alone.txt") pass alone (job $aid)"
  else alone=" alone re-run: no verdict"; fi
fi

# 4. one line
line="NIGHTLY-E2E ${SHA:0:10} ${v%%	*} ${v#*	}$alone run=$id"
printf '%s\t%s\n' "$(date -u +%FT%TZ)" "$line" >> "$ST/history.tsv"
echo "$line"
