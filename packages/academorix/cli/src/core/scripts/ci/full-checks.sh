#!/usr/bin/env bash
# The full run's checks that no other CI job runs: repository and catalogue checks, every generator's
# --check (the service declarations among them), the tools' own tests, a secret scan and the pilot specs. .github/workflows/full-checks.yml
# runs exactly this script; box 2 runs it locally the same way.
#
#   packages/academorix/cli/src/core/scripts/ci/full-checks.sh                 static checks + tools tests + secret scan
#   packages/academorix/cli/src/core/scripts/ci/full-checks.sh static          the repository, catalogue and generator checks
#   packages/academorix/cli/src/core/scripts/ci/full-checks.sh tools           the tools' own tests
#   packages/academorix/cli/src/core/scripts/ci/full-checks.sh secrets         gitleaks over every train commit, canary first
#                                                (packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh), then the train's own
#                                                history and tree (packages/academorix/cli/src/core/scripts/ci/secret-scan.sh train), both scanners
#                                                and their rules taken from the base (SECRETS_BASE, 40-hex), never
#                                                from the train
#   packages/academorix/cli/src/core/scripts/ci/full-checks.sh pilot           the two pilot specs (apps/e2e/src/__tests__/pilot); needs `encore run`
#                                                seeded on API_URL and ACADEMORIX_DEMO_PASSWORD. Run it as
#                                                full-checks.yml does, clear of e2e's ports and databases:
#                                                `encore run --browser=never --namespace <own> --port 4600`,
#                                                then API_URL=http://localhost:4600
#                                                VITE_API_URL=http://localhost:4600 E2E_CONSOLE_DEV=1
#                                                (the console dev server on 4201)
#
# Every check runs even when an earlier one failed; the summary names each failed one and the exit
# code is 1 when any failed. Needs a workspace install (pnpm install); `gen:check` (its client stage)
# also needs the Encore CLI, `secrets` the gitleaks binary (mise.toml pins the version; GITLEAKS=<absolute path>,
# else the base's pin through mise outside the checkout).
# Not here: format, lint, typecheck, unit tests and builds (ci.yml), the Encore suite (backend.yml),
# the other Playwright projects (e2e.yml).
set -uo pipefail

# The box-green step runs the BASE's copy of this script from a temp folder (a train cannot edit the gate it is judged
# by), with FULL_CHECKS_ROOT naming the checkout and GITLEAKS the installed gitleaks binary (an absolute path outside
# the checkout, never a shim: the scanners never let the checkout's mise config pick it):
#   base=<40-hex>; t="$(mktemp -d)"
#   GIT_NO_REPLACE_OBJECTS=1 git cat-file blob "$base:packages/academorix/cli/src/core/scripts/ci/full-checks.sh" >"$t/full-checks.sh"
#   FULL_CHECKS_ROOT="$PWD" SECRETS_BASE="$base" GITLEAKS=<absolute path to the gitleaks binary> \
#     bash "$t/full-checks.sh" secrets
# Without FULL_CHECKS_ROOT the repository is the one holding this script: git names its top folder, at any depth
# (a fixed climb broke when the script moved; ACA-2958 wb2). Outside a repository the run stops.
root="${FULL_CHECKS_ROOT:-$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)}" || exit 1
[ -n "$root" ] || exit 1
cd "$root" || exit 1

failed=()
passed=0

run() {
  local name="$1"
  shift
  echo "::group::$name"
  if "$@"; then
    passed=$((passed + 1))
    echo "::endgroup::"
    echo "ok    $name"
  else
    echo "::endgroup::"
    echo "FAIL  $name"
    failed+=("$name")
  fi
}

static_checks() {
  run "catalog:check" pnpm academorix check catalog
  run "repo:check" pnpm academorix check repo
  run "structure:check" pnpm academorix check package-shape
  # ACA-2958: every package.json exports target resolves.
  run "package-exports:check" pnpm academorix check package-exports
  # ACA-2696: the docs check, report-only: it prints its findings and never fails this run.
  echo "::group::docs:check (report-only)"
  pnpm --filter @academorix/docs docs:check || echo "docs:check reported findings (report-only, not counted)"
  echo "::endgroup::"
  run "settings:gen:check" pnpm academorix gen settings --check
  # Every module of MODULE_FLAGS that ships off somewhere is refused by the server too, not only hidden
  # by the clients (ACA-2583): MODULE_SERVER_GATES against the services' gate calls, both ways.
  run "modules:gates:check" pnpm academorix check module-gates
  # Every service.declaration.ts against its generated files and the service's endpoints: an endpoint that is
  # neither generated nor listed under handWritten fails here (ACA-2464: the attendance outbox relay, ACA-197 x
  # ACA-1729, reached a train because nothing ran this).
  run "gen:service:check" pnpm academorix gen service --check
  # The API pipeline (packages/academorix/cli/src/core/scripts/deploy/gen.mjs): client, contract, hooks + Refine; names each drifted stage.
  run "gen:check" pnpm gen:check
  run "gen:spec:check (oversight-api)" pnpm --filter @academorix/oversight-api gen:spec:check
  run "api:registry:check" pnpm academorix api registry
  run "api:inventory --check" pnpm academorix api inventory --check
  run "api:catalogue:check" pnpm academorix api catalogue --check
  # The MCP manifest (ACA-2719): fresh against the catalogue, and no row the AI safety lines refuse.
  run "api:mcp-manifest:check" pnpm api:mcp-manifest:check
  # The generated AI tool table (ACA-2721): fresh against the manifest, every entry passing the safety lines.
  run "ai:tool-table:check" pnpm ai:tool-table:check
  # No exposed write gated by a role name alone (holdsRole, seesAll, raw role ===): the catalogue's roleGates.
  run "api:role-gates:check" pnpm academorix api role-gates
  run "events:catalogue:check" pnpm academorix events catalogue --check
  run "events:check" pnpm academorix events versions
  run "queries:check" pnpm academorix check queries
  run "ids:types:check" pnpm academorix gen id-types --check
  run "measures:check" pnpm academorix gen measures --check
  run "privacy:field-classes:check" pnpm academorix gen field-classes --check
  run "addons:facts:check" pnpm academorix gen addon-facts --check
  run "guides:check" pnpm academorix gen guides --check
  run "ai-deps:check" pnpm academorix check ai-deps
  # The legal texts (ACA-2547, CTO ruling on FIG-88): every version matches its SHA256SUMS, the served
  # modules are current, and the frozen v1.0 still renders to the exact modules production served. The
  # hash proof of v1.0 was accepted on the condition that this runs on every train.
  # `pnpm academorix gen legal --check` is `node packages/academorix/cli/bin/academorix.mjs gen legal --check`; regen-after-merge's `legal-v1` step
  # (legal:gen) regenerates what it checks, and the drift test sees this line.
  run "legal:check" pnpm academorix gen legal --check
  # The product-boundaries map (.generated/product-map.json) is generated from the tracked tree and the
  # placement table; a stale map (a deleted module still listed) fails here (ACA-2838). regen-after-merge's
  # `product-map` step regenerates it.
  run "product:map:check" pnpm product:map:check
}

tools_tests() {
  # repo:check:test covers tools/scripts/lib and the repo-check, action- and event-catalogue, mcp-manifest, ai-tool-table,
  # api-compat, measure, id-types, cast-baseline, flag-expiry, addon-facts, addon-manifest and
  # field-classes tests.
  run "repo:check:test" pnpm academorix test check
  run "structure:test" pnpm academorix test structure
  run "api:registry:test" pnpm academorix test api
  run "api:inventory:test" pnpm academorix test api
  run "events:test" pnpm academorix test events
  run "queries:test" pnpm academorix test check
  run "guides:test" pnpm academorix test gen
  run "ai-deps:test" pnpm academorix test check
  run "hooks:test" pnpm academorix test hooks
  # The merge tools' own tests, among them the drift test that every generated-file check above has
  # a regen-after-merge step (platform-foundations, the lead's train 6 finding).
  run "merge:tools:test" pnpm academorix test merge
}

# The base's copy of a scanner (git cat-file blob <base>:<path>, replace refs ignored) into <dest>; fails (and says why)
# when <base> is not one 40-hex sha or has no such file.
base_copy() {
  local base="$1" path="$2" dest="$3"
  if [ "${#base}" -ne 40 ] || [ -n "${base//[0-9a-f]/}" ]; then
    echo "secrets: SECRETS_BASE must start with the base's 40-hex commit sha (got '${base}'): the scanners are run from the base, never the train" >&2
    return 1
  fi
  if ! GIT_NO_REPLACE_OBJECTS=1 git cat-file -e "$base:$path" 2>/dev/null; then
    echo "secrets: the base $base has no $path: the first train that brings it is the owner's call (read it, then run it by hand)" >&2
    return 1
  fi
  GIT_NO_REPLACE_OBJECTS=1 git cat-file blob "$base:$path" >"$dest"
}

secret_scan() {
  # Every train commit on its own, canary first (CTO hook ruling 28 Nov, ACA-2654; never skipped): a token made at run
  # time must be flagged, else the scanner is broken and this fails; then each commit HEAD has on none of the bases
  # is scanned with gitleaks, patch and message, with the first base's .gitleaks.toml and .gitleaksignore. The bases
  # come ONLY from SECRETS_BASE, as immutable 40-hex shas (a branch ref can be moved to the tip, emptying the range):
  # without it this step fails, so the box-green step passes the base's sha and full-checks.yml resolves it from the
  # fresh checkout. Both scanners run as the FIRST base has them (git cat-file blob <base>:<path> into a temp folder),
  # never the train's copy, so a train that edits a scanner is still judged by the base's; and a train's change to a
  # rule, scanner, hook or gate file is printed as REVIEW and exits 4 until the owner lists its sha in
  # SECRETS_REVIEW_OK. The box-green gate runs this function, so a commit whose hook was bypassed is caught here while
  # GitHub Actions is skipped. Output names shas and rule ids only.
  local base="" work
  read -r base _ <<<"${SECRETS_BASE:-}"
  work="$(mktemp -d "${TMPDIR:-/tmp}/full-checks-secrets.XXXXXX")" || exit 1
  if base_copy "$base" packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh "$work/scan-train-commits.sh"; then
    run "gitleaks per train commit (canary first; the base's scanner)" bash "$work/scan-train-commits.sh"
  else
    echo "FAIL  gitleaks per train commit (canary first; the base's scanner)"
    failed+=("gitleaks per train commit (canary first; the base's scanner)")
  fi
  # The train's OWN history (HEAD's commits on none of the bases) and the tree HEAD tracks, never another branch
  # (ACA-2237: CI's checkout fetches every branch, and one fixture on another lane's branch turned every train red).
  # The every-ref scan is secrets-all-refs.yml, nightly and by hand. Findings name file, line, rule and commit; the
  # value is redacted.
  if base_copy "$base" packages/academorix/cli/src/core/scripts/ci/secret-scan.sh "$work/secret-scan.sh"; then
    run "gitleaks (the train's own history and tree; the base's scanner)" bash "$work/secret-scan.sh" train
  else
    echo "FAIL  gitleaks (the train's own history and tree; the base's scanner)"
    failed+=("gitleaks (the train's own history and tree; the base's scanner)")
  fi
  rm -rf "$work"
  # The scan's own test, with gitleaks required: a scope change that lets another branch in again,
  # or a key inside the range out, fails here.
  if command -v node >/dev/null 2>&1; then
    run "secret-scan test" env SECRET_SCAN_TEST_REQUIRE_GITLEAKS=1 node --test packages/academorix/cli/__tests__/ci/secret-scan.test.mjs
  else
    echo "::notice::node not on PATH: the secret-scan test runs in ci.yml (pnpm academorix test ci)"
  fi
}

pilot_specs() {
  # The import spec drives the console (a fresh build on :4200, started by the config); the family
  # billing spec reads the API without a browser.
  run "pilot specs" pnpm --filter @academorix/e2e test:pilot --workers=2
}

case "${1:-all}" in
all)
  static_checks
  tools_tests
  secret_scan
  ;;
static) static_checks ;;
tools) tools_tests ;;
secrets) secret_scan ;;
pilot) pilot_specs ;;
*)
  echo "usage: packages/academorix/cli/src/core/scripts/ci/full-checks.sh [all|static|tools|secrets|pilot]" >&2
  exit 2
  ;;
esac

echo
echo "full checks: ${passed} passed, ${#failed[@]} failed"
for name in "${failed[@]}"; do echo "  failed: $name"; done
[ "${#failed[@]}" -eq 0 ]
