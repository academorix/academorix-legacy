// Academorix file contract:
// Purpose: `academorix gen hooks`: gen hooks (was root script gen:hooks).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/api", "gen:hooks"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: ["pnpm", "--filter", "@academorix/api", "gen:hooks:check"],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "hooks",
  summary: "gen hooks (was root script gen:hooks)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
