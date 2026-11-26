#!/usr/bin/env bash
# The full run's checks that no other CI job runs: repository and catalogue checks, every generator's
# --check, the tools' own tests, a secret scan and the pilot specs. .github/workflows/full-checks.yml
# runs exactly this script; box 2 runs it locally the same way.
#
#   tools/scripts/full-checks.sh                 static checks + tools tests + secret scan
#   tools/scripts/full-checks.sh static          the repository, catalogue and generator checks
#   tools/scripts/full-checks.sh tools           the tools' own tests
#   tools/scripts/full-checks.sh secrets         gitleaks over the history of the checked-out ref (.gitleaks.toml):
#                                                what a train carries; a commit on another branch is not scanned
#   tools/scripts/full-checks.sh secrets-all     gitleaks over EVERY fetched ref (nightly and on demand,
#                                                .github/workflows/secrets-all-refs.yml; blocks no train)
#   tools/scripts/full-checks.sh pilot          the two pilot specs (tests/e2e/pilot); needs `encore run`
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
  run "gen:client:check" pnpm gen:client:check
  run "gen:contract:check" pnpm gen:contract:check
  run "gen:hooks:check" pnpm gen:hooks:check
  run "gen:spec:check (oversight-api)" pnpm --filter @academorix/oversight-api gen:spec:check
  run "api:registry:check" pnpm api:registry:check
  run "api:inventory --check" pnpm api:inventory --check
  run "api:catalogue:check" pnpm api:catalogue:check
  run "events:catalogue:check" pnpm events:catalogue:check
  run "events:check" pnpm events:check
  run "queries:check" pnpm queries:check
  run "ids:types:check" pnpm ids:types:check
  run "measures:check" pnpm measures:check
  run "privacy:field-classes:check" pnpm privacy:field-classes:check
  run "addons:facts:check" pnpm addons:facts:check
  run "guides:check" pnpm guides:check
  run "ai-deps:check" pnpm ai-deps:check
}

tools_tests() {
  # repo:check:test covers tools/scripts/lib and the repo-check, action- and event-catalogue,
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
  # The history of the checked-out ref only (`--log-opts=HEAD`): a train is judged by what it carries. Without
  # it gitleaks scans every ref the clone has, and full-checks.yml's fetch-depth: 0 fetches every branch, so a
  # commit on an unrelated branch turned a train red (train 13, 19 Nov). Findings are redacted. A shallow clone
  # scans only what it has: CI fetches the full history.
  # -v prints each finding (file, line, rule, commit) so a red run says what to fix; --redact keeps
  # the matched value out of the log.
  run "gitleaks" gitleaks git --config .gitleaks.toml --redact -v --no-banner --log-opts=HEAD .
}

secret_scan_all_refs() {
  # Every ref the clone has (gitleaks' default): the nightly scan that reports to the lead and blocks no train.
  # SECRETS_REPORT: optional path for a redacted JSON report (the workflow uploads it).
  run "gitleaks (all refs)" gitleaks git --config .gitleaks.toml --redact -v --no-banner \
    ${SECRETS_REPORT:+--report-format json --report-path "$SECRETS_REPORT"} .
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
secrets-all) secret_scan_all_refs ;;
pilot) pilot_specs ;;
*)
  echo "usage: tools/scripts/full-checks.sh [all|static|tools|secrets|secrets-all|pilot]" >&2
  exit 2
  ;;
esac

echo
echo "full checks: ${passed} passed, ${#failed[@]} failed"
for name in "${failed[@]}"; do echo "  failed: $name"; done
[ "${#failed[@]}" -eq 0 ]
