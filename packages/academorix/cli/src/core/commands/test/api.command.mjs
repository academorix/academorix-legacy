// Academorix file contract:
// Purpose: `academorix test api`: run the api tool tests.
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  tests: "api",
};

export default defineCommand({
  group: "test",
  name: "api",
  summary: "run the api tool tests",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
