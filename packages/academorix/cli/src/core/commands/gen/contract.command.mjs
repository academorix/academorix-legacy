// Academorix file contract:
// Purpose: `academorix gen contract`: gen contract (was root script gen:contract).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/api", "gen:contract"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: ["pnpm", "--filter", "@academorix/api", "gen:contract:check"],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "contract",
  summary: "gen contract (was root script gen:contract)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
