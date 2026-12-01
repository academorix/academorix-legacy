// Academorix file contract:
// Purpose: `academorix check catalog`: check catalog (was root script catalog:fix).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  variants: {
    "--fix": [
      {
        argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/gen/catalogize.script.mjs"],
      },
    ],
  },
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/gen/catalogize.script.mjs",
        "--check",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "catalog",
  summary: "check catalog (was root script catalog:fix)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
