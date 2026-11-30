// Academorix file contract:
// Purpose: `academorix ci deploy-plan`: ci deploy-plan (runs deploy-plan.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/ci/deploy-plan.script.mjs"],
    },
  ],
};

export default defineCommand({
  group: "ci",
  name: "deploy-plan",
  summary: "ci deploy-plan (runs deploy-plan.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
