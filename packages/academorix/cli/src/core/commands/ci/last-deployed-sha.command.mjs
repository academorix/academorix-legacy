// Academorix file contract:
// Purpose: `academorix ci last-deployed-sha`: ci last-deployed-sha (runs last-deployed-sha.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/ci/last-deployed-sha.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "ci",
  name: "last-deployed-sha",
  summary: "ci last-deployed-sha (runs last-deployed-sha.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
