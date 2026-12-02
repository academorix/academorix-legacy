// Academorix file contract:
// Purpose: `academorix test check`: run the check tool tests.
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

/**
 * full-checks.sh runs this command for development's `repo:check:test`. Its tests that Window B filed outside
 * __tests__/check, at their Window B paths (ACA-2958 wb2: the step must run what development's ran). A missing
 * file fails the run.
 */
export const DEVELOPMENT_CHECK_TESTS = [
  "packages/academorix/cli/__tests__/api/action-catalogue.test.mjs",
  "packages/academorix/cli/__tests__/api/api-compat.test.mjs",
  "packages/academorix/cli/__tests__/api/declaration-facts.test.mjs",
  "packages/academorix/cli/__tests__/api/encore-client-split.test.mjs",
  "packages/academorix/cli/__tests__/api/encore-databases.test.mjs",
  "packages/academorix/cli/__tests__/api/org-guard-facts.test.mjs",
  "packages/academorix/cli/__tests__/api/role-gate-guard.test.mjs",
  "packages/academorix/cli/__tests__/api/write-permissions.test.mjs",
  "packages/academorix/cli/__tests__/core/agents/roles.test.mjs",
  "packages/academorix/cli/__tests__/deploy/sites-routes.test.mjs",
  "packages/academorix/cli/__tests__/events/event-catalogue.test.mjs",
  "packages/academorix/cli/__tests__/gen/addon-facts.test.mjs",
  "packages/academorix/cli/__tests__/gen/addon-manifest.test.mjs",
  "packages/academorix/cli/__tests__/gen/ai-tool-table.test.mjs",
  "packages/academorix/cli/__tests__/gen/breach-clock.test.mjs",
  "packages/academorix/cli/__tests__/gen/cron-dispatch.test.mjs",
  "packages/academorix/cli/__tests__/gen/field-classes.test.mjs",
  "packages/academorix/cli/__tests__/gen/id-types.test.mjs",
  "packages/academorix/cli/__tests__/gen/locale-coverage-baseline.test.mjs",
  "packages/academorix/cli/__tests__/gen/mcp-manifest.test.mjs",
  "packages/academorix/cli/__tests__/gen/openapi.test.mjs",
  "packages/academorix/cli/__tests__/gen/measure.test.mjs",
  "packages/academorix/cli/__tests__/gen/store-disclosures.test.mjs",
  "packages/academorix/cli/__tests__/gen/stripe-test-set.test.mjs",
  "packages/academorix/cli/__tests__/merge/regen-landing.test.mjs",
  "packages/academorix/cli/__tests__/structure/apps-rule.test.mjs",
  "packages/academorix/cli/__tests__/structure/messaging-facts.test.mjs",
  "packages/academorix/cli/__tests__/structure/move-engine.test.mjs",
  "packages/academorix/cli/__tests__/structure/move-proof.test.mjs",
  "packages/academorix/cli/__tests__/structure/move-tool.test.mjs",
  "packages/academorix/cli/__tests__/structure/product-map.test.mjs",
  "packages/academorix/cli/__tests__/structure/product-window.test.mjs",
  "packages/academorix/cli/__tests__/structure/repo-layout-check.test.mjs",
];

const spec = {
  tests: "check",
  alsoTests: DEVELOPMENT_CHECK_TESTS,
};

export default defineCommand({
  group: "test",
  name: "check",
  summary: "run the check tool tests",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
