// Academorix file contract:
// Purpose: proves `academorix test ci` (the blocking Repository checks step of ci.yml) runs every test development's step ran: the 88 files of development's `ci:scripts:test` (35ac9f5f30:ci/scripts/*.test.mjs and eleven named tools/scripts tests, 35ac9f5f30: its s2 fold replaced credential-body-sensitive with sensitive-credential-fields), each found at its Window B path (ACA-2958 wb2, gate-files item 3).
// Boundary: reads the CLI's test folder and ci.yml; runs no test.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (CI tools); .github/workflows/ci.yml (Repository checks)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEVELOPMENT_BLOCKING_TESTS } from "../../src/core/commands/test/ci.command.mjs";
import { findTests } from "../../src/core/functions/run-steps.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

/** Development's blocking set at 35ac9f5f30 (the final development Window B carries), by file name. */
const DEVELOPMENT = [
  "api-compat-gate.test.mjs",
  "box-green-split.test.mjs",
  "capability-urls.test.mjs",
  "check-ai-deps.test.mjs",
  "check-backend-closure.test.mjs",
  "check-console-deep-imports.test.mjs",
  "check-glass.test.mjs",
  "check-iam-conditions.test.mjs",
  "check-illustrations.test.mjs",
  "check-lazy-imports.test.mjs",
  "check-links.test.mjs",
  "check-migration-numbers.test.mjs",
  "check-migration-safety.test.mjs",
  "check-peripherals-imports.test.mjs",
  "check-pressables.test.mjs",
  "check-query-keys.test.mjs",
  "check-runway.test.mjs",
  "check-shared-logic.test.mjs",
  "check-state-illustrations.test.mjs",
  "check-tailwind-variants.test.mjs",
  "check-url-credentials.test.mjs",
  "check-worker-size.test.mjs",
  "ci-speed.test.mjs",
  "console-bundle-budget.test.mjs",
  "console-deploy-env.test.mjs",
  "console-hex-check.test.mjs",
  "console-no-fixtures.test.mjs",
  "content-import.test.mjs",
  "sensitive-credential-fields.test.mjs",
  "dependency-scan.test.mjs",
  "deploy-frontends.test.mjs",
  "deploy-plan.test.mjs",
  "e2e-hosted.test.mjs",
  "edge-bindings.test.mjs",
  "edge-domain-check.test.mjs",
  "edge-scripts.test.mjs",
  "encore-affected.test.mjs",
  "figentra-ops-chatwoot.test.mjs",
  "figentra-ops-cloudflare-access.test.mjs",
  "figentra-ops-glitchtip.test.mjs",
  "figentra-ops-root.test.mjs",
  "figentra-ops-twenty.test.mjs",
  "gcp-scan-apply-conditions.test.mjs",
  "gen-client-failure.test.mjs",
  "gitleaks-allowlist.test.mjs",
  "hooks-fail-closed.test.mjs",
  "hooks-wrapper.test.mjs",
  "hosted-minutes.test.mjs",
  "infra-cloudflare-access.test.mjs",
  "infra-cloudflare-browser-run.test.mjs",
  "infra-cloudflare-edge-guard.test.mjs",
  "infra-cloudflare-page-shield.test.mjs",
  "infra-cloudflare.test.mjs",
  "infra-gcp.test.mjs",
  "infra-gcp-vision.test.mjs",
  "last-deployed-sha.test.mjs",
  "lint-budget.test.mjs",
  "machine-fault-retry.test.mjs",
  "migration-deploy-guard.test.mjs",
  "migration-ledger.test.mjs",
  "migration-order.test.mjs",
  "migration-retire.test.mjs",
  "migration-roll-ledger.test.mjs",
  "no-chatwoot-in-code.test.mjs",
  "one-time-links-inventory.test.mjs",
  "oryx-import-rehearsal.test.mjs",
  "oryx-prepare-athletes.test.mjs",
  "oversight-bundle-budget.test.mjs",
  "plumbing-wiring.test.mjs",
  "prod-jobs-hosted.test.mjs",
  "prod-region-guard.test.mjs",
  "production-approval.test.mjs",
  "pr-trigger-branches.test.mjs",
  "runway-derive.test.mjs",
  "runway-explain.test.mjs",
  "runway-lib.test.mjs",
  "runway-matrix.test.mjs",
  "runway-rules.test.mjs",
  "runway-secrets.test.mjs",
  "runway-shadow.test.mjs",
  "scan-train-commits.test.mjs",
  "secret-scan.test.mjs",
  "seed-staging.test.mjs",
  "temporary-debts.test.mjs",
  "venue-recorder-gated.test.mjs",
  "vision-image-pin.test.mjs",
  "wait-for-check.test.mjs",
  "workers-invocation-logs.test.mjs",
];

const runs = [...findTests(root, "ci"), ...DEVELOPMENT_BLOCKING_TESTS.map((p) => join(root, p))];

test("every listed test outside __tests__/ci exists", () => {
  for (const p of DEVELOPMENT_BLOCKING_TESTS) assert.ok(existsSync(join(root, p)), p);
});

test("academorix test ci runs all 88 of development's blocking tests", () => {
  assert.equal(DEVELOPMENT.length, 88);
  const have = new Set(runs.map((p) => basename(p)));
  assert.deepEqual(
    DEVELOPMENT.filter((n) => !have.has(n)),
    [],
    "development's tests the blocking step no longer runs",
  );
});

test("the hooks and scanner tests are among them", () => {
  const have = new Set(runs.map((p) => basename(p)));
  for (const n of [
    "hooks-fail-closed.test.mjs",
    "hooks-wrapper.test.mjs",
    "scan-train-commits.test.mjs",
  ])
    assert.ok(have.has(n), n);
});

test("ci.yml's blocking Repository checks step runs academorix test ci", () => {
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const step = ci.slice(ci.indexOf("- name: Repository checks"));
  const run = /\n\s+run: (.+)\n/.exec(step);
  assert.ok(
    run && run[1].startsWith("pnpm academorix test ci &&"),
    "the first command of the step",
  );
});
