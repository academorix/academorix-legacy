// Academorix file contract:
// Purpose: `academorix deploy oryx-import-rehearsal`: deploy oryx-import-rehearsal (runs oryx-import-rehearsal.mjs).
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
        "@repo/packages/academorix/cli/src/core/scripts/deploy/oryx-import-rehearsal.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "oryx-import-rehearsal",
  summary: "deploy oryx-import-rehearsal (runs oryx-import-rehearsal.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
