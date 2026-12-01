// Academorix file contract:
// Purpose: `academorix gen guides`: gen guides (was root script guides:gen).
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
        "@repo/packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs",
      ],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "guides",
  summary: "gen guides (was root script guides:gen)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
