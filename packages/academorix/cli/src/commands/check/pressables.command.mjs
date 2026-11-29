// Academorix file contract:
// Purpose: `academorix check pressables`: check pressables (was root script check:pressables).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../core/define-command.function.mjs";
import { runSteps } from "../../core/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/scripts/check/check-pressables.script.mjs",
        "apps/console/src",
        "apps/ops/src",
        "apps/landing/app",
        "apps/landing/src/components",
        "apps/sites/app",
        "apps/sites/src/components",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "pressables",
  summary: "check pressables (was root script check:pressables)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
