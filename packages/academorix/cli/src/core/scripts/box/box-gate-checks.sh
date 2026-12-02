#!/usr/bin/env bash
# box-gate-checks.sh — the checks GitHub-hosted runners no longer run, run on the build box for one commit (CI trim
# t5, owner 1 Dec 2026: "GitHub is for deploying and distribution; all testing is done on our servers"; FIG-88;
# apps/academorix/docs/src/internal/runbooks/ci.md §0 has the full map of every removed job and where it runs now).
#
#   box-gate-checks.sh <absolute worktree path> [step ...]
#   steps: verify security plumbing secrets video-worker infra-platform edge   (default: all of them)
#
# Run the BASE's copy, as the secret scan does (a train cannot edit the gate it is judged by):
#   git cat-file blob "$BASE:packages/academorix/cli/src/core/scripts/box/box-gate-checks.sh" > "$tmp/box-gate-checks.sh"
#   GATE_BASE="$BASE" bash "$tmp/box-gate-checks.sh" /work/worktrees/train-<name>
# Each step is the job it replaces, command for command:
#   verify          ci.yml `verify` (format; lint, typecheck, build; repository checks; test layout; structure;
#                   write permissions; locale ratchet; AI red-team; unit tests) over the workspaces the change
#                   reaches (turbo "...[$BASE]"). The backend's own typecheck needs `encore gen` under the Encore
#                   locks, which train-gates.sh already runs, so turbo skips @academorix/backend here.
#   security        security-scans.yml `dependencies` (OSV-Scanner) and `workflows` (actionlint blocking, zizmor report)
#   plumbing        plumbing-tests.yml (every shell test of the CI plumbing; an orphan fails)
#   secrets         secrets-doctor.yml `manifest` (manifest check, Infisical folders, the secrets and box tests)
#   video-worker    video-worker.yml (the worker's CPU pytest), only when workers/vision/video-analysis changed
#   infra-platform  infra-platform.yml `test` (typecheck, template tests, cdk synth), only when infra/platform changed
#   edge            frontends.yml `edge`'s host table tests, only when workers/platform/edge changed
# Not here: the Encore suite (box-green), the secret scan (full-checks.sh secrets), and the long Encore / browser
# suites (seed coverage, backend memory, e2e, api-e2e, desktop and mobile e2e, the measurements): those run by hand
# on our self-hosted runners (their workflows keep workflow_dispatch, runs-on our labels only).
#
# Writes $STATE/box-gate/checks/<sha>.log: one PASS / FAIL / SKIP line per step, then "RESULT pass" or "RESULT fail".
# box-gate-verdict reads that last line before it writes a success. A missing tool is a FAIL, never a silent pass.
# Known-red bars, as box-green has them: BOX_GATE_KNOWN_REDS names a file of node:test names, one "✖ <name>" per line
# (the format of /work/state/ci-scripts-known-reds-*.txt). A step whose only failing tests are on that list passes as
# "PASS ... (known reds only)"; any other red, or a red that names no test, fails. Unset: every red fails.
# Env: GATE_BASE (default: the hub's development tip), BOX_STATE (default /work/state), BOX_HUB (default
# /work/git/academorix.git). Needs pnpm, node and mise (box 1's PATH, as train-gates.sh sets it).
# SC2016: the single-quoted `bash -c` bodies expand their own $0 and variables on purpose; SC2329: cli and pn run
# through run(), which shellcheck cannot follow.
# shellcheck disable=SC2016,SC2329
set -uo pipefail
WT=${1:?usage: box-gate-checks.sh <absolute worktree path> [step ...]}
shift || true
case "$WT" in /*) ;; *) echo "box-gate-checks: the worktree path must be absolute (got '$WT')" >&2; exit 2 ;; esac
cd "$WT" || { echo "box-gate-checks: no worktree at $WT" >&2; exit 2; }
STATE=${BOX_STATE:-/work/state}
HUB=${BOX_HUB:-/work/git/academorix.git}
SHA=$(git rev-parse HEAD) || exit 2
BASE=${GATE_BASE:-$(git --git-dir="$HUB" rev-parse refs/heads/development)} || exit 2
[[ "$BASE" =~ ^[0-9a-f]{40}$ ]] || BASE=$(git rev-parse "$BASE") || exit 2
STEPS=("$@"); [ "${#STEPS[@]}" -gt 0 ] || STEPS=(verify security plumbing secrets video-worker infra-platform edge)
mkdir -p "$STATE/box-gate/checks"
REC="$STATE/box-gate/checks/$SHA.log"
WORK=$(mktemp -d "${TMPDIR:-/work/tmp}/box-gate-checks.XXXXXX") || exit 2
export PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false TURBO_TELEMETRY_DISABLED=1 SANITY_DISABLED=1
: > "$REC"
failed=0
note() { echo "$*" | tee -a "$REC"; }
# run <name> <command...>: one line in the record; the command's output goes to $WORK/<name>.log.
run() {
  local name="$1" reds unknown; shift
  if "$@" > "$WORK/$name.log" 2>&1; then note "PASS  $name"; return; fi
  if [ -n "${BOX_GATE_KNOWN_REDS:-}" ] && [ -r "$BOX_GATE_KNOWN_REDS" ]; then
    reds=$(grep -E '^[[:space:]]*✖' "$WORK/$name.log" | sed -E 's/^[[:space:]]+//; s/ \([0-9.]+m?s\)$//' | grep -vx '✖ failing tests:' | sort -u)
    unknown=$(comm -23 <(printf '%s\n' "$reds") <(sed -E 's/^[[:space:]]+//' "$BOX_GATE_KNOWN_REDS" | sort -u) | grep . || true)
    if [ -n "$reds" ] && [ -z "$unknown" ]; then
      note "PASS  $name (known reds only: $(printf '%s\n' "$reds" | grep -c .))"; return
    fi
    [ -z "$unknown" ] || printf '%s\n' "$unknown" | head -n 10 | sed 's/^/      new red: /' | tee -a "$REC"
  fi
  note "FAIL  $name (log: $WORK/$name.log)"; tail -n 30 "$WORK/$name.log"; failed=1
}
skip() { note "SKIP  $1 ($2)"; }
need() { command -v "$1" >/dev/null 2>&1 || mise which "$1" >/dev/null 2>&1; }
tool() { if command -v "$1" >/dev/null 2>&1; then "$@"; else mise exec -- "$@"; fi; }
changed() { git diff --name-only "$BASE" "$SHA" -- "$@" | grep -q .; }
cli() { node packages/academorix/cli/bin/academorix.mjs "$@"; }
pn() { pnpm --config.verify-deps-before-run=false "$@"; }

note "box gate checks $SHA (base $BASE) $(date -u +%FT%TZ)"
for step in "${STEPS[@]}"; do
  case "$step" in
    verify)
      run format pn academorix check format
      # As ci.yml: the console's build measures its bundle with the deploy's inert public variables.
      run lint-typecheck-build bash -c 'eval "$(node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --sh)" && pnpm --config.verify-deps-before-run=false turbo run lint typecheck build --concurrency=4 --filter="...[$0]" --filter="!@academorix/backend" --output-logs=errors-only' "$BASE"
      run backend-lint pn --filter @academorix/backend lint
      run repository-checks env MIGRATION_ORDER_BASE="$BASE" bash -c 'pnpm academorix test ci && pnpm recorder:test && pnpm peripherals:imports:check && pnpm academorix check tailwind-variants && pnpm academorix check illustrations && pnpm academorix check glass && pnpm academorix check links && pnpm academorix check migrations && pnpm migrations:order && pnpm academorix check lint-budget'
      run test-layout pn academorix check test-layout
      run structure pn academorix structure check --strict
      run write-permissions bash -c 'node packages/academorix/cli/bin/academorix.mjs api write-permissions --check --base "$0" && node packages/academorix/cli/bin/academorix.mjs api role-gates --check' "$BASE"
      run locale-ratchet node packages/figentra/i18n/scripts/check.mjs --ratchet --base "$BASE"
      run ai-red-team pn ai:red-team
      run unit-tests pn turbo run test --concurrency=4 --filter="...[$BASE]" --filter='!@academorix/backend' --output-logs=errors-only ;;
    security)
      if need osv-scanner; then run osv-scanner env OSV_REPORT="$WORK/osv-report.json" bash -c 'command -v osv-scanner >/dev/null || eval "$(mise env -s bash)"; node packages/academorix/cli/src/core/scripts/check/dependency-scan.mjs'
      else note "FAIL  osv-scanner (not installed: mise install osv-scanner, the version mise.toml pins)"; failed=1; fi
      # -shellcheck= : as on GitHub, whose runner had no shellcheck (the box has one; its notes on today's workflows are old).
      if need actionlint; then run actionlint tool actionlint -no-color -shellcheck=
      else note "FAIL  actionlint (not installed: mise install actionlint)"; failed=1; fi
      # zizmor stays report-only, as it was on GitHub.
      if need zizmor; then tool zizmor --offline --no-progress --format plain .github > "$WORK/zizmor.log" 2>&1; note "PASS  zizmor (report only, exit $?; $WORK/zizmor.log)"
      else note "PASS  zizmor (report only; not installed)"; fi ;;
    plumbing)
      run plumbing bash -c '
        set -u; shopt -s globstar nullglob; failed=()
        picked=$(printf "%s\n" .github/actions/*/__tests__/*.test.sh packages/academorix/cli/**/*.test.sh | sort -u)
        orphans=$(git ls-files -- ".github/actions/*.test.sh" "packages/academorix/cli/*.test.sh" | sort -u | comm -23 - <(echo "$picked"))
        [ -z "$orphans" ] || { echo "shell tests the loop never runs: $orphans"; exit 1; }
        for t in .github/actions/*/__tests__/*.test.sh packages/academorix/cli/**/*.test.sh; do bash "$t" || failed+=("$t"); done
        [ "${#failed[@]}" -eq 0 ] || { echo "failed: ${failed[*]}"; exit 1; }' ;;
    secrets)
      run secrets-manifest cli secrets manifest --check
      run infisical-folders cli check infisical-folders
      run secrets-tests node --test packages/academorix/cli/__tests__/check/check-infisical-folders.test.mjs packages/academorix/cli/__tests__/secrets/*.test.mjs packages/academorix/cli/__tests__/box/*.test.mjs ;;
    video-worker)
      if changed workers/vision/video-analysis; then
        run video-worker bash -c 'python3 -m venv "$0/vw" && "$0/vw/bin/pip" install --disable-pip-version-check -q numpy==2.3.5 pydantic==2.14.3 pytest==8.4.2 && cd workers/vision/video-analysis && "$0/vw/bin/python" -I -m pytest -p no:cacheprovider' "$WORK"
      else skip video-worker "workers/vision/video-analysis unchanged"; fi ;;
    infra-platform)
      if changed infra/platform; then
        run infra-platform bash -c 'p=@academorix/infra-platform; pnpm --filter "$p" typecheck && pnpm --filter "$p" test && pnpm --filter "$p" exec cdk synth --quiet -c alertEmail=alerts@example.invalid -c uploadBuckets.staging=encore-staging-aws-care-files-example -c uploadBuckets.production=encore-production-aws-care-files-example'
      else skip infra-platform "infra/platform unchanged"; fi ;;
    edge)
      if changed workers/platform/edge; then run edge pn --filter @academorix/edge test
      else skip edge "workers/platform/edge unchanged"; fi ;;
    *) note "FAIL  unknown step '$step'"; failed=1 ;;
  esac
done
if [ "$failed" = 0 ]; then note "RESULT pass"; else note "RESULT fail"; fi
echo "record: $REC; logs: $WORK (left for the scratch sweep)"
exit "$failed"
