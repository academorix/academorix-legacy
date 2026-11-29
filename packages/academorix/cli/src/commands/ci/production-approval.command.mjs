// Academorix file contract:
// Purpose: `academorix ci production-approval`: ci production-approval (runs production-approval.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../core/define-command.function.mjs";
import { runSteps } from "../../core/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/scripts/ci/production-approval.script.mjs"],
    },
  ],
};

export default defineCommand({
  group: "ci",
  name: "production-approval",
  summary: "ci production-approval (runs production-approval.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
