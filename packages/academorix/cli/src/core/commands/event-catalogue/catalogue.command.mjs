// Academorix file contract:
// Purpose: `academorix events catalogue`: events catalogue (was root script events:catalogue).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/event-catalogue/event-catalogue.script.mjs",
      ],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/event-catalogue/event-catalogue.script.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "events",
  name: "catalogue",
  summary: "events catalogue (was root script events:catalogue)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
