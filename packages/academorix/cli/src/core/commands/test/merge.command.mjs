// Academorix file contract:
// Purpose: `academorix test merge`: run the merge tool tests.
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

/**
 * full-checks.sh runs this command for development's `merge:tools:test`. Its tests that Window B filed outside
 * __tests__/merge, at their Window B paths (ACA-2958 wb2: the step must run what development's ran). A missing
 * file fails the run.
 */
export const DEVELOPMENT_MERGE_TESTS = [
  "packages/academorix/cli/__tests__/gen/catalogize.test.mjs",
];

const spec = {
  tests: "merge",
  alsoTests: DEVELOPMENT_MERGE_TESTS,
};

export default defineCommand({
  group: "test",
  name: "merge",
  summary: "run the merge tool tests",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
