// Academorix file contract:
// Purpose: `academorix deploy cost-gate`: deploy cost-gate (runs cost-gate.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/core/scripts/deploy/cost-gate.sh"],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "cost-gate",
  summary: "deploy cost-gate (runs cost-gate.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
