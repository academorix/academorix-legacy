// Academorix file contract:
// Purpose: `academorix codemod theme-bridge`: codemod theme-bridge (runs theme-bridge.mjs).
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
        "@repo/packages/academorix/cli/src/scripts/codemod/stackra-ui/theme-bridge.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "codemod",
  name: "theme-bridge",
  summary: "codemod theme-bridge (runs theme-bridge.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
