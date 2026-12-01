// Academorix file contract:
// Purpose: `academorix api idem-sweep`: api idem-sweep (runs idem-sweep.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/api/idem-sweep.script.mjs"],
    },
  ],
};

export default defineCommand({
  group: "api",
  name: "idem-sweep",
  summary: "api idem-sweep (runs idem-sweep.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
