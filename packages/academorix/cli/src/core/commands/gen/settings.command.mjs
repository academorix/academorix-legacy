// Academorix file contract:
// Purpose: `academorix gen settings`: gen settings (was root script settings:gen).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/backend", "settings:gen"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: ["pnpm", "--filter", "@academorix/backend", "settings:gen:check"],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "settings",
  summary: "gen settings (was root script settings:gen)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
