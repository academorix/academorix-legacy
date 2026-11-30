// Academorix file contract:
// Purpose: `academorix check i18n`: check i18n (was root script i18n:check).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "packages/figentra/i18n/scripts/check.mjs"],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "i18n",
  summary: "check i18n (was root script i18n:check)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
