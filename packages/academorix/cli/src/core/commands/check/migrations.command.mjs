// Academorix file contract:
// Purpose: `academorix check migrations`: check migrations (was root script migrations:check): unique numbers, then the migration-order gate (ACA-2851), as development's migrations:check ran them.
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/check/check-migration-numbers.script.mjs",
      ],
    },
    // development's migrations:check ran the order gate after the numbers (ACA-2851; MIGRATION_ORDER_BASE names the
    // base when it is not development), so the box-green gate step that runs this command keeps both
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/check/check-migration-order.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "migrations",
  summary: "check migrations (was root script migrations:check)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
