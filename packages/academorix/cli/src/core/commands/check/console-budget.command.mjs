// Academorix file contract:
// Purpose: `academorix check console-budget`: check console-budget (was root script budget:console).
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
        "@repo/packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "console-budget",
  summary: "check console-budget (was root script budget:console)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
