// Academorix file contract:
// Purpose: `academorix box encore-login`: box encore-login (runs encore-login).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../core/define-command.function.mjs";
import { runSteps } from "../../core/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/scripts/box/encore-login"],
    },
  ],
};

export default defineCommand({
  group: "box",
  name: "encore-login",
  summary: "box encore-login (runs encore-login)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
