// Academorix file contract:
// Purpose: `academorix api inventory-order`: api inventory-order (runs api-inventory-order.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../core/define-command.function.mjs";
import { runSteps } from "../../core/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/scripts/api/api-inventory-order.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "api",
  name: "inventory-order",
  summary: "api inventory-order (runs api-inventory-order.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
