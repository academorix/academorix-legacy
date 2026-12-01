// Academorix file contract:
// Purpose: `academorix check console-hex-check`: check console-hex-check (runs console-hex-check.mjs).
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
        "@repo/packages/academorix/cli/src/core/scripts/check/console-hex-check.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "console-hex-check",
  summary: "check console-hex-check (runs console-hex-check.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
