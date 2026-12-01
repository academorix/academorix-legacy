// Academorix file contract:
// Purpose: `academorix gen residency-list`: gen residency-list (was root script residency:list).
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
        "--no-warnings",
        "--experimental-transform-types",
        "@repo/packages/academorix/cli/src/core/scripts/gen/residency-list.script.mjs",
      ],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "--no-warnings",
          "--experimental-transform-types",
          "@repo/packages/academorix/cli/src/core/scripts/gen/residency-list.script.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "residency-list",
  summary: "gen residency-list (was root script residency:list)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
