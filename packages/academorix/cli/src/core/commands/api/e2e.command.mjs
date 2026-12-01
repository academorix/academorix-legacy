// Academorix file contract:
// Purpose: `academorix api e2e`: api e2e (was root script api:e2e).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/journeys", "api:e2e"],
    },
  ],
};

export default defineCommand({
  group: "api",
  name: "e2e",
  summary: "api e2e (was root script api:e2e)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
