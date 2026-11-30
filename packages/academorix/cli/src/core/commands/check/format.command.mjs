// Academorix file contract:
// Purpose: `academorix check format`: check format (was root script format:check).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["oxfmt", "--check", "."],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "format",
  summary: "check format (was root script format:check)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
