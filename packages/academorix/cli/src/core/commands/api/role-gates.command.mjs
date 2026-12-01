// Academorix file contract:
// Purpose: `academorix api role-gates`: api role-gates (was root script api:role-gates:check).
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
        "@repo/packages/academorix/cli/src/core/scripts/api/role-gate-guard.script.mjs",
        "--check",
      ],
    },
  ],
};

export default defineCommand({
  group: "api",
  name: "role-gates",
  summary: "api role-gates (was root script api:role-gates:check)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
