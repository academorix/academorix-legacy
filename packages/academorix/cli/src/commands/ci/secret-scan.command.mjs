// Academorix file contract:
// Purpose: `academorix ci secret-scan`: ci secret-scan (runs secret-scan.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../core/define-command.function.mjs";
import { runSteps } from "../../core/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/scripts/ci/secret-scan.sh"],
    },
  ],
};

export default defineCommand({
  group: "ci",
  name: "secret-scan",
  summary: "ci secret-scan (runs secret-scan.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
