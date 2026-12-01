// Academorix file contract:
// Purpose: `academorix gen legal-v22`: gen legal-v22 (runs legal-v22.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs"],
    },
  ],
};

export default defineCommand({
  group: "gen",
  name: "legal-v22",
  summary: "gen legal-v22 (runs legal-v22.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
