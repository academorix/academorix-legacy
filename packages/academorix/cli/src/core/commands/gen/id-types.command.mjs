// Academorix file contract:
// Purpose: `academorix gen id-types`: gen id-types (was root script ids:types).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/gen/id-types.script.mjs"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/gen/id-types.script.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "id-types",
  summary: "gen id-types (was root script ids:types)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
