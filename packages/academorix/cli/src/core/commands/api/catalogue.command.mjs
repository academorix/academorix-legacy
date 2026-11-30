// Academorix file contract:
// Purpose: `academorix api catalogue`: api catalogue (was root script api:catalogue).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs",
      ],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "api",
  name: "catalogue",
  summary: "api catalogue (was root script api:catalogue)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
