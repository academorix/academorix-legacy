// Academorix file contract:
// Purpose: `academorix e2e all`: e2e all (was root script e2e).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/journeys", "e2e"],
    },
  ],
};

export default defineCommand({
  group: "e2e",
  name: "all",
  summary: "e2e all (was root script e2e)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
