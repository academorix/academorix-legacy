// Academorix file contract:
// Purpose: `academorix runway validate`: runway validate (runs check-runway.mjs).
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
        "@repo/packages/academorix/cli/src/core/scripts/check/check-runway.script.mjs",
        "--rules",
        "R1,R2,R3",
      ],
    },
  ],
};

export default defineCommand({
  group: "runway",
  name: "validate",
  summary: "runway validate (runs check-runway.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
