// Academorix file contract:
// Purpose: `academorix gen tours-seed`: gen tours-seed (was root script tours:seed:gen).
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
        "--no-warnings",
        "--experimental-transform-types",
        "--import",
        "@repo/packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs",
        "@repo/packages/academorix/cli/src/core/scripts/gen/tours-seed-gen.script.ts",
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
          "--import",
          "@repo/packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs",
          "@repo/packages/academorix/cli/src/core/scripts/gen/tours-seed-gen.script.ts",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "tours-seed",
  summary: "gen tours-seed (was root script tours:seed:gen)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
