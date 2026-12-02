// Academorix file contract:
// Purpose: `academorix mobile dev`: mobile dev (was root script mobile).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["turbo", "run", "dev", "--filter=@academorix/mobile"],
    },
  ],
};

export default defineCommand({
  group: "mobile",
  name: "dev",
  summary: "mobile dev (was root script mobile)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
