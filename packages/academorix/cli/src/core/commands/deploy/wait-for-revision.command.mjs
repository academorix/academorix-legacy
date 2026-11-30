// Academorix file contract:
// Purpose: `academorix deploy wait-for-revision`: deploy wait-for-revision (runs wait-for-revision.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/core/scripts/deploy/wait-for-revision.sh"],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "wait-for-revision",
  summary: "deploy wait-for-revision (runs wait-for-revision.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
