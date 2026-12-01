// Academorix file contract:
// Purpose: `academorix ci wait-for-check`: ci wait-for-check (runs wait-for-check.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/core/scripts/ci/wait-for-check.sh"],
    },
  ],
};

export default defineCommand({
  group: "ci",
  name: "wait-for-check",
  summary: "ci wait-for-check (runs wait-for-check.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
