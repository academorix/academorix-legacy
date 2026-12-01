// Academorix file contract:
// Purpose: `academorix gen client`: gen client (was root script gen:client).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["turbo", "run", "gen:client", "--filter=@academorix/backend"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: ["turbo", "run", "gen:client:check", "--filter=@academorix/backend"],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "client",
  summary: "gen client (was root script gen:client)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
