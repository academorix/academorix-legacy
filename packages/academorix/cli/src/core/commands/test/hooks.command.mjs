// Academorix file contract:
// Purpose: `academorix test hooks`: run the hooks tool tests.
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

/**
 * full-checks.sh runs this command for development's `hooks:test`. Its tests that Window B filed outside
 * __tests__/hooks, at their Window B paths (ACA-2958 wb2: the step must run what development's ran). A missing
 * file fails the run.
 */
export const DEVELOPMENT_HOOKS_TESTS = [
  "packages/academorix/cli/__tests__/gen/gen.test.mjs",
  "packages/academorix/cli/__tests__/gen/hooks-generator.test.mjs",
  "packages/academorix/cli/__tests__/gen/hooks-wrapper.test.mjs",
  "packages/academorix/cli/__tests__/gen/scan-train-commits.test.mjs",
];

const spec = {
  tests: "hooks",
  alsoTests: DEVELOPMENT_HOOKS_TESTS,
};

export default defineCommand({
  group: "test",
  name: "hooks",
  summary: "run the hooks tool tests",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
