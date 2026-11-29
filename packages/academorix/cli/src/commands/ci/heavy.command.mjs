// Academorix file contract:
// Purpose: `academorix ci heavy`: ci heavy (runs heavy.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../core/define-command.function.mjs";
import { runSteps } from "../../core/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/scripts/ci/heavy.sh"],
    },
  ],
};

export default defineCommand({
  group: "ci",
  name: "heavy",
  summary: "ci heavy (runs heavy.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
