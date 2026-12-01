// Academorix file contract:
// Purpose: `academorix bots register-sh`: bots register-sh (runs register.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/core/scripts/bots/register.sh"],
    },
  ],
};

export default defineCommand({
  group: "bots",
  name: "register-sh",
  summary: "bots register-sh (runs register.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
