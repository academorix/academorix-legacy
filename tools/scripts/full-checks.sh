#!/usr/bin/env bash
# The full run's checks that no other CI job runs: repository and catalogue checks, every generator's
# --check (the service declarations among them), the tools' own tests, a secret scan and the pilot specs. .github/workflows/full-checks.yml
# runs exactly this script; box 2 runs it locally the same way.
#
#   tools/scripts/full-checks.sh                 static checks + tools tests + secret scan
#   tools/scripts/full-checks.sh static          the repository, catalogue and generator checks
#   tools/scripts/full-checks.sh tools           the tools' own tests
#   tools/scripts/full-checks.sh secrets         gitleaks over the train's own history and tree
#                                                (ci/scripts/secret-scan.sh train, .gitleaks.toml)
#   tools/scripts/full-checks.sh pilot           the two pilot specs (tests/e2e/pilot); needs `encore run`
#                                                seeded on API_URL and ACADEMORIX_DEMO_PASSWORD. Run it as
#                                                full-checks.yml does, clear of e2e's ports and databases:
#                                                `encore run --browser=never --namespace <own> --port 4600`,
#                                                then API_URL=http://localhost:4600
#                                                VITE_API_URL=http://localhost:4600 E2E_CONSOLE_DEV=1
#                                                (the console dev server on 4201)
#
# Every check runs even when an earlier one failed; the summary names each failed one and the exit
# code is 1 when any failed. Needs a workspace install (pnpm install); `gen:client:check` also needs
# the Encore CLI, `secrets` the gitleaks binary (mise.toml pins the version).
# Not here: format, lint, typecheck, unit tests and builds (ci.yml), the Encore suite (backend.yml),
# the other Playwright projects (e2e.yml).
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"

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
  run "catalog:check" pnpm catalog:check
  run "repo:check" pnpm repo:check
  run "structure:check" pnpm structure:check
  run "settings:gen:check" pnpm settings:gen:check
  # Every module of MODULE_FLAGS that ships off somewhere is refused by the server too, not only hidden
  # by the clients (ACA-2583): MODULE_SERVER_GATES against the services' gate calls, both ways.
  run "modules:gates:check" pnpm modules:gates:check
  # Every service.declaration.ts against its generated files and the service's endpoints: an endpoint that is
  # neither generated nor listed under handWritten fails here (ACA-2464: the attendance outbox relay, ACA-197 x
  # ACA-1729, reached a train because nothing ran this).
  run "gen:service:check" pnpm gen:service:check
  run "gen:client:check" pnpm gen:client:check
  run "gen:contract:check" pnpm gen:contract:check
  run "gen:hooks:check" pnpm gen:hooks:check
  run "gen:spec:check (oversight-api)" pnpm --filter @academorix/oversight-api gen:spec:check
  run "api:registry:check" pnpm api:registry:check
  run "api:inventory --check" pnpm api:inventory --check
  run "api:catalogue:check" pnpm api:catalogue:check
  # The MCP manifest (ACA-2719): fresh against the catalogue, and no row the AI safety lines refuse.
  run "api:mcp-manifest:check" pnpm api:mcp-manifest:check
  # The generated AI tool table (ACA-2721): fresh against the manifest, every entry passing the safety lines.
  run "ai:tool-table:check" pnpm ai:tool-table:check
  # No exposed write gated by a role name alone (holdsRole, seesAll, raw role ===): the catalogue's roleGates.
  run "api:role-gates:check" pnpm api:role-gates:check
  run "events:catalogue:check" pnpm events:catalogue:check
  run "events:check" pnpm events:check
  run "queries:check" pnpm queries:check
  run "ids:types:check" pnpm ids:types:check
  run "measures:check" pnpm measures:check
  run "privacy:field-classes:check" pnpm privacy:field-classes:check
  run "addons:facts:check" pnpm addons:facts:check
  run "guides:check" pnpm guides:check
  run "ai-deps:check" pnpm ai-deps:check
  # The legal texts (ACA-2547, CTO ruling on FIG-88): every version matches its SHA256SUMS, the served
  # modules are current, and the frozen v1.0 still renders to the exact modules production served. The
  # hash proof of v1.0 was accepted on the condition that this runs on every train.
  # `pnpm legal:check` is `node tools/scripts/legal-v1.mjs --check`; regen-after-merge's `legal-v1` step
  # (legal:gen) regenerates what it checks, and the drift test sees this line.
  run "legal:check" pnpm legal:check
}

tools_tests() {
  # repo:check:test covers tools/scripts/lib and the repo-check, action- and event-catalogue, mcp-manifest, ai-tool-table,
  # api-compat, measure, id-types, cast-baseline, flag-expiry, addon-facts, addon-manifest and
  # field-classes tests.
  run "repo:check:test" pnpm repo:check:test
  run "structure:test" pnpm structure:test
  run "api:registry:test" pnpm api:registry:test
  run "api:inventory:test" pnpm api:inventory:test
  run "events:test" pnpm events:test
  run "queries:test" pnpm queries:test
  run "guides:test" pnpm guides:test
  run "ai-deps:test" pnpm ai-deps:test
  run "hooks:test" pnpm hooks:test
  # The merge tools' own tests, among them the drift test that every generated-file check above has
  # a regen-after-merge step (platform-foundations, the lead's train 6 finding).
  run "merge:tools:test" pnpm merge:tools:test
}

secret_scan() {
  # The train's OWN history (HEAD's commits on none of origin/development, origin/main) and the tree
  # HEAD tracks, never another branch (ACA-2237: CI's checkout fetches every branch, and one fixture
  # on another lane's branch turned every train red). The every-ref scan is secrets-all-refs.yml,
  # nightly and by hand. Findings name file, line, rule and commit; the value is redacted.
  run "gitleaks (the train's own history and tree)" bash ci/scripts/secret-scan.sh train
  # The scan's own test, with gitleaks required: a scope change that lets another branch in again,
  # or a key inside the range out, fails here.
  if command -v node >/dev/null 2>&1; then
    run "secret-scan test" env SECRET_SCAN_TEST_REQUIRE_GITLEAKS=1 node --test ci/scripts/secret-scan.test.mjs
  else
    echo "::notice::node not on PATH: the secret-scan test runs in ci.yml (pnpm ci:scripts:test)"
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
  echo "usage: tools/scripts/full-checks.sh [all|static|tools|secrets|pilot]" >&2
  exit 2
  ;;
esac

echo
echo "full checks: ${passed} passed, ${#failed[@]} failed"
for name in "${failed[@]}"; do echo "  failed: $name"; done
[ "${#failed[@]}" -eq 0 ]
