// Academorix file contract:
// Purpose: `academorix check lazy-imports`: check lazy-imports (runs check-lazy-imports.mjs).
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
        "@repo/packages/academorix/cli/src/scripts/check/check-lazy-imports.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "lazy-imports",
  summary: "check lazy-imports (runs check-lazy-imports.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
