#!/usr/bin/env bash
# backend-startup-smoke.sh <full sha>
#
# Deploy gate: catches an Encore.ts backend that cannot START in production because a runtime
# import is missing from the production dependency closure (e.g. 85e4a381: ERR_MODULE_NOT_FOUND
# "@academorix/ui" imported from .encore/build/combined/main.mjs).
#
# Steps
#   1. Export <sha> (git archive; see note below) to /work/worktrees/startup-smoke-<sha10>-<pid>/src,
#      `pnpm install --frozen-lockfile`, then `encore build docker --skip-config --base node:22-slim`
#      in services/ -- the same compile Encore uses for a Node image. It writes the bundle to
#      services/.encore/build/combined/combined/main.mjs (image entrypoint:
#      node /workspace/.encore/build/combined/combined/main.mjs, WorkingDir /workspace = services/).
#      The local docker image it also saves is removed at the end.
#   2. `pnpm --filter @academorix/backend deploy --prod <closure>`: production deps only, workspace
#      packages injected as copies, no root hoisting, no dev deps.
#   3. Copies the bundle into <closure>/.encore/build/combined/combined/ (same relative layout as the
#      image) and runs, in a throwaway node:22-slim container (Encore Cloud runs Node 22) with
#      --network none, no env, closure mounted read-only:
#        a. a resolve pass: import.meta.resolve() of every bare specifier in the bundle, from the
#           bundle's own URL (static imports -> FAIL if unresolvable; literal dynamic import() ->
#           warning only, those fail at request time, not at start);
#        b. the start pass: `await import(main.mjs)` under `timeout 60`.
#   4. Prints "STARTUP-SMOKE <sha10> PASS|FAIL <reason>", exit 0/1 (2 = the smoke itself broke).
#      Log: /work/tmp/startup-smoke-<sha10>.log
#
# How resolution failures are told apart from "needs runtime config":
#   An ES module graph is resolved and LINKED in full before any module body runs. A missing package,
#   an unexported subpath or a missing named export throws ERR_MODULE_NOT_FOUND /
#   ERR_PACKAGE_PATH_NOT_EXPORTED / SyntaxError during linking, i.e. before encore.dev or any app code
#   executes. Once linking succeeds, the first thing that runs is encore.dev's runtime bootstrap,
#   which fails without ENCORE_RUNTIME_LIB / runtime config (we give it none). So:
#     FAIL  output contains a module-resolution / link error (list below), or a CommonJS
#           "Cannot find module" (a dependency's require() during start), or the resolve pass found
#           an unresolvable static import;
#     PASS  import completed, or failed only with a runtime-config error (encore runtime lib /
#           config / secret / env / database / connection), or was still running at the timeout;
#     FAIL  (conservative) any other error at start, reason "unclassified".
#
# Note: a `git worktree` checkout is not used for the build because `encore build docker` (v1.58.8)
#   spins forever stat()ing a worktree's `.git` *file*; a plain `git archive` export of the same tree
#   builds in ~10 s.
#
# Box rules: kills nothing but its own node via `timeout`; never runs tests / encore run; never commits;
#   removes only its own /work/worktrees/startup-smoke-<sha10>-<pid> dir and its own image tag.
set -uo pipefail

SHA="${1:-}"
if [[ ! "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "usage: $0 <full 40-char sha>" >&2
  exit 2
fi
SHA10="${SHA:0:10}"
HUB=/work/git/academorix.git
BASE=/work/worktrees/startup-smoke-${SHA10}-$$
SRC=$BASE/src
CLOSURE=$BASE/closure
LOG=/work/tmp/startup-smoke-${SHA10}.log
IMG=startup-smoke:${SHA10}-$$
NODE_IMG=node:22-slim
START_TIMEOUT=60
export PATH="$HOME/.encore/bin:$PATH"

: >"$LOG"
log() { printf '%s %s\n' "$(date -u +%H:%M:%SZ)" "$*" >>"$LOG"; }
T0=$(date +%s)

cleanup() {
  docker image rm -f "$IMG" >/dev/null 2>&1 || true
  case "$BASE" in /work/worktrees/startup-smoke-*) rm -rf -- "$BASE" ;; esac
}
trap cleanup EXIT

result() { # status reason
  local secs=$(($(date +%s) - T0))
  log "RESULT $1 $2 (${secs}s)"
  echo "STARTUP-SMOKE $SHA10 $1 $2"
  [ "$1" = PASS ] && exit 0
  exit 1
}
broken() { # the smoke itself could not run: not a verdict on the sha
  log "SMOKE-ERROR $*"
  echo "STARTUP-SMOKE $SHA10 FAIL smoke-error: $*"
  exit 2
}

log "sha $SHA -> $BASE"
git -C "$HUB" cat-file -e "${SHA}^{commit}" 2>>"$LOG" || broken "commit not in hub"
mkdir -p "$SRC" "$CLOSURE" || broken "mkdir"
git -C "$HUB" archive "$SHA" | tar -x -C "$SRC" 2>>"$LOG" || broken "git archive"

cd "$SRC" || broken "cd src"
mise trust -q "$SRC/mise.toml" >>"$LOG" 2>&1 || true

log "== pnpm install --frozen-lockfile"
timeout 900 mise x -- pnpm install --frozen-lockfile >>"$LOG" 2>&1 || broken "pnpm install failed (see log)"

log "== encore build docker"
(cd "$SRC/services" && timeout 900 mise x -- encore build docker --skip-config --base "$NODE_IMG" "$IMG" </dev/null) >>"$LOG" 2>&1 ||
  broken "encore build docker failed (see log)"
BUNDLE_DIR="$SRC/services/.encore/build/combined/combined"
[ -s "$BUNDLE_DIR/main.mjs" ] || broken "no bundle at services/.encore/build/combined/combined/main.mjs"
ENTRY=$(docker image inspect "$IMG" --format '{{json .Config.Entrypoint}}' 2>/dev/null)
log "image entrypoint: $ENTRY"

log "== pnpm deploy --prod"
timeout 900 mise x -- pnpm --filter @academorix/backend deploy --prod "$CLOSURE" >>"$LOG" 2>&1 || broken "pnpm deploy --prod failed (see log)"
mkdir -p "$CLOSURE/.encore/build/combined/combined"
cp "$BUNDLE_DIR"/main.mjs "$CLOSURE/.encore/build/combined/combined/" || broken "copy bundle"

cat >"$CLOSURE/.startup-smoke-resolve.mjs" <<'EOF'
// Resolve every bare specifier of the bundle from the bundle's own location.
import { readFileSync } from "node:fs";
const url = "file:///workspace/.encore/build/combined/combined/main.mjs";
const src = readFileSync(new URL(url), "utf8");
const bare = (s) => !/^(node:|\.|\/|file:|data:)/.test(s) && !/[\s${}+`]/.test(s) && s.length < 200;
const stat = new Set(), dyn = new Set();
for (const m of src.matchAll(/(?:^|[;\n}])\s*(?:import|export)\s*(?:[\w*${}\s,]*?from\s*)?["']([^"'\n]+)["']/g)) if (bare(m[1])) stat.add(m[1]);
for (const m of src.matchAll(/\bimport\(\s*["']([^"'\n]+)["']\s*\)/g)) if (bare(m[1]) && !stat.has(m[1])) dyn.add(m[1]);
const bad = (set) => [...set].sort().flatMap((s) => {
  try { resolveFrom(s); return []; }
  catch (e) { return [`${s} (${e.code ?? e.name})`]; }
});
function resolveFrom(s) {
  // import.meta.resolve resolves relative to THIS file; it sits in /workspace, the bundle's package root,
  // so node_modules lookup is the same as from .encore/build/combined/combined/ (no node_modules below).
  return import.meta.resolve(s);
}
const badStatic = bad(stat), badDyn = bad(dyn);
console.log(`RESOLVE static=${stat.size} dynamic=${dyn.size}`);
for (const b of badStatic) console.log(`RESOLVE-STATIC-MISSING ${b}`);
for (const b of badDyn) console.log(`RESOLVE-DYNAMIC-MISSING ${b}`);
EOF

run_node() { # args...  (hard outer limit, CTO 29 Nov: a hung docker run is "smoke broke", never an endless wait)
  local out rc t0=$SECONDS
  out=$(timeout --kill-after=15 $((START_TIMEOUT + 120)) docker run --rm --stop-timeout 5 --network none --read-only --tmpfs /tmp \
    -v "$CLOSURE:/workspace:ro" -w /workspace --entrypoint timeout \
    "$NODE_IMG" "$START_TIMEOUT" node "$@" 2>&1); rc=$?
  printf '%s\n' "$out"
  # the inner `timeout` (node) also exits 124, so judge the OUTER limit by elapsed time
  if [ $((SECONDS - t0)) -ge $((START_TIMEOUT + 120)) ]; then echo "SMOKE-DOCKER-TIMEOUT rc=$rc"; fi
  return $rc
}

log "== resolve pass"
ROUT=$(run_node /workspace/.startup-smoke-resolve.mjs)
log "$ROUT"
STATIC_MISSING=$(printf '%s\n' "$ROUT" | sed -n 's/^RESOLVE-STATIC-MISSING //p' | tr '\n' ' ' | sed 's/ $//')
DYN_MISSING=$(printf '%s\n' "$ROUT" | sed -n 's/^RESOLVE-DYNAMIC-MISSING //p' | tr '\n' ' ' | sed 's/ $//')
printf '%s\n' "$ROUT" | grep -q '^SMOKE-DOCKER-TIMEOUT' && broken "resolve pass: docker run hit the hard timeout"
printf '%s\n' "$ROUT" | grep -q '^RESOLVE static=' || broken "resolve pass did not run: $(printf '%s' "$ROUT" | head -c 300)"

log "== start pass (import main.mjs, timeout ${START_TIMEOUT}s, no env, no network)"
OUT=$(run_node --enable-source-maps --input-type=module -e 'await import("file:///workspace/.encore/build/combined/combined/main.mjs"); console.log("STARTUP-SMOKE-IMPORTED");')
RC=$?
log "start rc=$RC"
printf '%s\n' "$OUT" | grep -q '^SMOKE-DOCKER-TIMEOUT' && broken "start pass: docker run hit the hard timeout"
log "$OUT"

first() { printf '%s\n' "$OUT" | grep -m1 -E "$1" | sed 's/^[[:space:]]*//' | cut -c1-240; }
WARN=""
[ -n "$DYN_MISSING" ] && WARN=" (warn: lazy import unresolvable: $DYN_MISSING)"

LINK_RE='ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED|ERR_PACKAGE_IMPORT_NOT_DEFINED|ERR_UNSUPPORTED_DIR_IMPORT|ERR_UNKNOWN_FILE_EXTENSION|ERR_REQUIRE_ESM|ERR_REQUIRE_ASYNC_MODULE|does not provide an export named|SyntaxError|Cannot find module|MODULE_NOT_FOUND'
if printf '%s\n' "$OUT" | grep -qE "$LINK_RE"; then
  MSG=$(first 'Cannot find (package|module)|does not provide an export named|Package subpath|Directory import|^[[:space:]]*(SyntaxError|Error \[ERR_)')
  [ -n "$MSG" ] || MSG=$(first "$LINK_RE")
  result FAIL "module resolution at start: $MSG"
fi
if [ -n "$STATIC_MISSING" ]; then
  result FAIL "unresolvable static import(s) in production closure: $STATIC_MISSING"
fi
if [ "$RC" -eq 0 ] && printf '%s\n' "$OUT" | grep -q STARTUP-SMOKE-IMPORTED; then
  result PASS "bundle imported cleanly against the prod closure$WARN"
fi
if [ "$RC" -eq 124 ]; then
  result PASS "all modules linked; still running after ${START_TIMEOUT}s (timed out, no resolution error)$WARN"
fi
RUNTIME_RE='ENCORE_RUNTIME|encore-runtime|runtime config|RUNTIME_CONFIG|[Ss]ecret|environment variable|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|getaddrinfo|database|DATABASE_URL|connect '
if printf '%s\n' "$OUT" | grep -qE "$RUNTIME_RE"; then
  result PASS "all modules linked; stopped at runtime config as expected: $(first "$RUNTIME_RE")$WARN"
fi
result FAIL "unclassified start error (rc=$RC): $(printf '%s\n' "$OUT" | grep -m1 -E 'Error|error' | sed 's/^[[:space:]]*//' | cut -c1-240)"
