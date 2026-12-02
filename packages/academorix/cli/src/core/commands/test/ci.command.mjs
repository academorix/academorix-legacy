// Academorix file contract:
// Purpose: `academorix test ci`: run the ci tool tests: every test under __tests__/ci plus the rest of development's blocking
//          `ci:scripts:test` set, which Window B filed under __tests__/{check,deploy,gen,hooks,runway} (ACA-2958 wb2, gate-files item 3).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

/**
 * Development's blocking Repository checks ran `pnpm ci:scripts:test`: every 35ac9f5f30:ci/scripts/*.test.mjs and eleven named
 * tools/scripts tests (hooks-fail-closed, hooks-wrapper, scan-train-commits ...). The ones Window B did not put under
 * __tests__/ci, at their Window B paths. A missing file fails the run (never a silent skip).
 */
export const DEVELOPMENT_BLOCKING_TESTS = [
  "packages/academorix/cli/__tests__/check/check-ai-deps.test.mjs",
  "packages/academorix/cli/__tests__/check/check-console-deep-imports.test.mjs",
  "packages/academorix/cli/__tests__/check/check-glass.test.mjs",
  "packages/academorix/cli/__tests__/check/check-iam-conditions.test.mjs",
  "packages/academorix/cli/__tests__/check/check-illustrations.test.mjs",
  "packages/academorix/cli/__tests__/check/check-lazy-imports.test.mjs",
  "packages/academorix/cli/__tests__/check/check-links.test.mjs",
  "packages/academorix/cli/__tests__/check/check-migration-numbers.test.mjs",
  "packages/academorix/cli/__tests__/check/check-migration-safety.test.mjs",
  "packages/academorix/cli/__tests__/check/check-pressables.test.mjs",
  "packages/academorix/cli/__tests__/check/check-query-keys.test.mjs",
  "packages/academorix/cli/__tests__/check/check-runway.test.mjs",
  "packages/academorix/cli/__tests__/check/check-shared-logic.test.mjs",
  "packages/academorix/cli/__tests__/check/check-state-illustrations.test.mjs",
  "packages/academorix/cli/__tests__/check/check-tailwind-variants.test.mjs",
  "packages/academorix/cli/__tests__/check/console-bundle-budget.test.mjs",
  "packages/academorix/cli/__tests__/check/console-hex-check.test.mjs",
  "packages/academorix/cli/__tests__/check/console-no-fixtures.test.mjs",
  "packages/academorix/cli/__tests__/check/lint-budget.test.mjs",
  "packages/academorix/cli/__tests__/check/oversight-bundle-budget.test.mjs",
  "packages/academorix/cli/__tests__/check/temporary-debts.test.mjs",
  "packages/academorix/cli/__tests__/deploy/check-worker-size.test.mjs",
  "packages/academorix/cli/__tests__/deploy/deploy-frontends.test.mjs",
  "packages/academorix/cli/__tests__/deploy/edge-domain-check.test.mjs",
  "packages/academorix/cli/__tests__/deploy/oryx-import-rehearsal.test.mjs",
  "packages/academorix/cli/__tests__/deploy/oryx-prepare-athletes.test.mjs",
  "packages/academorix/cli/__tests__/deploy/seed-staging.test.mjs",
  "packages/academorix/cli/__tests__/gen/check-backend-closure.test.mjs",
  "packages/academorix/cli/__tests__/gen/check-peripherals-imports.test.mjs",
  "packages/academorix/cli/__tests__/gen/hooks-wrapper.test.mjs",
  "packages/academorix/cli/__tests__/gen/scan-train-commits.test.mjs",
  "packages/academorix/cli/__tests__/hooks/hooks-fail-closed.test.mjs",
  "packages/academorix/cli/__tests__/runway/runway-derive.test.mjs",
  "packages/academorix/cli/__tests__/runway/runway-explain.test.mjs",
  "packages/academorix/cli/__tests__/runway/runway-lib.test.mjs",
  "packages/academorix/cli/__tests__/runway/runway-matrix.test.mjs",
  "packages/academorix/cli/__tests__/runway/runway-rules.test.mjs",
  "packages/academorix/cli/__tests__/runway/runway-secrets.test.mjs",
  "packages/academorix/cli/__tests__/runway/runway-shadow.test.mjs",
];

const spec = {
  tests: "ci",
  alsoTests: DEVELOPMENT_BLOCKING_TESTS,
};

export default defineCommand({
  group: "test",
  name: "ci",
  summary: "run the ci tool tests",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
