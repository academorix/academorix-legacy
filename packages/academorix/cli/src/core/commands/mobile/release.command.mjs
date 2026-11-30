// Academorix file contract:
// Purpose: `academorix mobile release`: mobile release (was root script mobile:release).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "bash",
        "@repo/packages/academorix/cli/src/core/scripts/mobile/mobile-release.sh",
        "release",
      ],
    },
  ],
};

export default defineCommand({
  group: "mobile",
  name: "release",
  summary: "mobile release (was root script mobile:release)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
