// Academorix file contract:
// Purpose: `academorix api inventory`: api inventory (was root script api:inventory).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs"],
    },
  ],
};

export default defineCommand({
  group: "api",
  name: "inventory",
  summary: "api inventory (was root script api:inventory)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
