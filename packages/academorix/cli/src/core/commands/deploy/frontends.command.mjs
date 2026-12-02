// Academorix file contract:
// Purpose: `academorix deploy frontends`: deploy frontends (runs deploy-frontends.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh"],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "frontends",
  summary: "deploy frontends (runs deploy-frontends.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
