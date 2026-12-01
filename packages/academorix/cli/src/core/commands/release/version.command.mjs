// Academorix file contract:
// Purpose: `academorix release version`: release version (was root script version-packages).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["changeset", "version"],
    },
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs",
        "--ratchet",
      ],
    },
  ],
};

export default defineCommand({
  group: "release",
  name: "version",
  summary: "release version (was root script version-packages)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
