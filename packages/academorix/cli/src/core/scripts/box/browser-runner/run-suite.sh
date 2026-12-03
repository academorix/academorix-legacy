#!/usr/bin/env bash
# run-suite.sh <spec.json> <out dir> [slot]: one "playwright-suite" browser-job (the nightly e2e, CTO spec 30 Nov, rebuilt
# 3 Dec). drain.sh starts it inside a runner slot, under setsid + timeout (spec.timeoutSec, at most 60 min), so it
# never runs as a free browser. Spec:
#   { "kind": "playwright-suite", "name": "nightly-e2e",
#     "worktree": "/work/worktrees/nightly-e2e",          a clean checkout at the sha under test, deps installed
#     "projects": ["smoke", "smoke-phone"],               apps/e2e Playwright projects (smoke-setup runs as their dependency)
#     "envFile": "/work/state/nightly-e2e/staging.env",   SMOKE_* names (URLs + the staging smoke accounts), mode 600,
#                                                         placed by the owner; this script never prints a value
#     "tests": ["src/__tests__/smoke/web.test.ts:12"],    optional: only these (the alone re-run of the reds)
#     "workers": 2, "timeoutSec": 3600, "sha": "<40 hex>" }
# Output in <out dir>: results.json (Playwright json reporter), list.log (list reporter), test-results/ (traces only on
# failure, the sign-in setup's traces removed), failing.txt (file:line per failed test), summary.txt (one line),
# verdict.json. Retries 0, per-test timeout 60 s. Staging URLs only: a URL outside the staging hosts stops the run.
set -uo pipefail
SPEC=${1:?spec}; OUT=${2:?out dir}; SLOT=${3:-1}
R=/work/browser-runner
export PATH=$HOME/.local/share/mise/shims:$PATH MISE_NODE_VERSION=24.22.0 PLAYWRIGHT_BROWSERS_PATH=$R/browsers
mkdir -p "$OUT"; chmod 700 "$OUT"
J() { node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const v=s[process.argv[2]];process.stdout.write(Array.isArray(v)?v.join("\n"):(v==null?"":String(v)))' "$SPEC" "$1"; }
id=$(basename "$OUT")
verdict() { # verdict <green|red|error> <reason>
  node -e '
    const fs=require("fs"); const [out,id,v,reason,sha]=process.argv.slice(1);
    let st={}; try { st=JSON.parse(fs.readFileSync(out+"/stats.json","utf8")); } catch {}
    fs.writeFileSync(out+"/verdict.json", JSON.stringify({id, kind:"playwright-suite", verdict:v, reason, sha, ...st}, null, 1)+"\n");' \
    "$OUT" "$id" "$1" "$2" "$(J sha)"
  echo "verdict $1: $2"
}
W=$(J worktree); EF=$(J envFile)
case "$W" in /work/worktrees/?*) ;; *) verdict error "worktree must be under /work/worktrees/"; exit 2;; esac
[ -d "$W/apps/e2e" ] || { verdict error "no apps/e2e in $W"; exit 2; }
[ -n "$(git -C "$W" status --porcelain --untracked-files=no)" ] && { verdict error "worktree $W is not clean"; exit 2; }

# The staging smoke environment: names only in any message, never a value.
[ -f "$EF" ] || { verdict error "not configured: $EF is missing (the owner places it; names in README)"; exit 3; }
[ "$(stat -c %a "$EF")" = 600 ] && [ "$(stat -c %U "$EF")" = "$(id -un)" ] || { verdict error "$EF must be mode 600 and owned by $(id -un)"; exit 3; }
set -a; . "$EF"; set +a
missing=""; for k in SMOKE_WEB_URL SMOKE_CONSOLE_URL SMOKE_API_URL SMOKE_USER_EMAIL SMOKE_USER_PASSWORD SMOKE_COACH_EMAIL SMOKE_COACH_PASSWORD; do [ -n "${!k:-}" ] || missing="$missing $k"; done
[ -z "$missing" ] || { verdict error "not configured: missing$missing"; exit 3; }
for k in SMOKE_WEB_URL SMOKE_CONSOLE_URL SMOKE_API_URL; do
  host=$(printf '%s' "${!k}" | sed -E 's|^https://([^/:]+).*|\1|')
  case "$host" in *.academorix.online|staging*.academorix.com|*-staging.academorix.com|*.staging.academorix.com) ;;
    *) verdict error "$k is not a staging host ($host); the nightly e2e runs against staging only"; exit 3;; esac
done
export SMOKE_ALLOW_WRITES=${SMOKE_ALLOW_WRITES:-0}   # the staging smoke tenant only, and only when the env file says 1
unset CI

projects=(); while read -r p; do [ -n "$p" ] && projects+=(--project="$p"); done < <(J projects)
tests=(); while read -r t; do [ -n "$t" ] && tests+=("$t"); done < <(J tests)
workers=$(J workers); workers=${workers:-2}; [ "$workers" -gt 2 ] && workers=2
lim=$(J timeoutSec); lim=${lim:-3600}; gt=$(( (lim - 120) * 1000 ))

cd "$W/apps/e2e" || exit 2
pwv=$(mise exec -- pnpm exec playwright --version 2>/dev/null | awk '{print $2}')
echo "playwright $pwv, browsers $PLAYWRIGHT_BROWSERS_PATH ($(ls "$PLAYWRIGHT_BROWSERS_PATH" | tr '\n' ' '))"
t0=$(date +%s)
E2E_ONLY=smoke PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/results.json" \
  mise exec -- pnpm exec playwright test "${projects[@]}" "${tests[@]}" \
    --retries=0 --timeout=60000 --workers="$workers" --trace=retain-on-failure \
    --reporter=list,json --output="$OUT/test-results" --global-timeout="$gt" > "$OUT/list.log" 2>&1
rc=$?
# Nothing that can sign in survives the job: the saved smoke sessions and the sign-in setup's traces (they record the form).
rm -f -- "$W/apps/e2e/.cache/smoke/user.json" "$W/apps/e2e/.cache/smoke/coach.json"
[ -d "$OUT/test-results" ] && find "$OUT/test-results" -mindepth 1 -maxdepth 1 -type d -name '*smoke-setup*' -exec rm -rf -- {} +
echo "playwright rc=$rc in $(( $(date +%s) - t0 )) s"

if grep -q "Executable doesn't exist" "$OUT/list.log"; then
  verdict error "the runner has no browser build for playwright $pwv (runner browsers: $(ls "$PLAYWRIGHT_BROWSERS_PATH" | tr '\n' ' '))"; exit 4
fi
[ -s "$OUT/results.json" ] || { verdict error "no results.json (playwright rc=$rc; see list.log)"; exit 4; }
node -e '
  const fs=require("fs"); const out=process.argv[1];
  const r=JSON.parse(fs.readFileSync(out+"/results.json","utf8"));
  let pass=0, fail=0, skip=0, flaky=0; const bySpec={}, failing=[];
  const walk=(s)=>{ for (const c of s.suites||[]) walk(c); for (const sp of s.specs||[]) for (const t of sp.tests||[]) {
    if (t.projectName==="smoke-setup") { if (t.status==="unexpected") { fail++; failing.push(sp.file+":"+sp.line); bySpec[sp.file]=(bySpec[sp.file]||0)+1; } continue; }
    if (t.status==="expected") pass++; else if (t.status==="skipped") skip++; else if (t.status==="flaky") flaky++;
    else { fail++; failing.push(sp.file+":"+sp.line); bySpec[sp.file]=(bySpec[sp.file]||0)+1; } } };
  for (const s of r.suites||[]) walk(s);
  const total=pass+fail+skip+flaky;
  fs.writeFileSync(out+"/stats.json", JSON.stringify({total, pass, fail, skip, flaky, failBySpec:bySpec}));
  fs.writeFileSync(out+"/failing.txt", [...new Set(failing)].map(f=>"src/__tests__/"+f).join("\n")+(failing.length?"\n":""));
  fs.writeFileSync(out+"/summary.txt", `total ${total} / pass ${pass} / fail ${fail} / skip ${skip}`+(flaky?` / flaky ${flaky}`:"")+"\n");
' "$OUT" || { verdict error "could not read results.json"; exit 4; }
cat "$OUT/summary.txt"
if [ -s "$OUT/failing.txt" ]; then verdict red "$(cat "$OUT/summary.txt")"; else verdict green "$(cat "$OUT/summary.txt")"; fi
exit 0
