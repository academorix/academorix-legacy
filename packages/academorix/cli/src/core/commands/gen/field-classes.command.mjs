// Academorix file contract:
// Purpose: `academorix gen field-classes`: gen field-classes (was root script privacy:field-classes).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "field-classes",
  summary: "gen field-classes (was root script privacy:field-classes)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
