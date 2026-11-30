// Academorix file contract:
// Purpose: `academorix check illustrations`: check illustrations (was root script illustrations:check).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      shell:
        "node packages/academorix/cli/bin/academorix.mjs check illustrations packages/academorix/*/src packages/figentra/*/src packages/oversight/*/src packages/venue/*/src",
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "illustrations",
  summary: "check illustrations (was root script illustrations:check)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
