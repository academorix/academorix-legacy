// Academorix file contract:
// Purpose: `academorix ci pnpm-store-prune`: ci pnpm-store-prune (runs ci-pnpm-store-prune.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/core/scripts/ci/ci-pnpm-store-prune.sh"],
    },
  ],
};

export default defineCommand({
  group: "ci",
  name: "pnpm-store-prune",
  summary: "ci pnpm-store-prune (runs ci-pnpm-store-prune.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
