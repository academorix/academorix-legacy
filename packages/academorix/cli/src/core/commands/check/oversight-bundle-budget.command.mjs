// Academorix file contract:
// Purpose: `academorix check oversight-bundle-budget`: check oversight-bundle-budget (runs oversight-bundle-budget.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/check/oversight-bundle-budget.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "oversight-bundle-budget",
  summary: "check oversight-bundle-budget (runs oversight-bundle-budget.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
