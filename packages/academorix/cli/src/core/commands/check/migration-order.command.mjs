// Academorix file contract:
// Purpose: `academorix check migration-order`: fail when a change adds a migration numbered at or below its base's highest, per database (ACA-2851).
// Boundary: a thin wrapper that runs the tool as the root script `migrations:order` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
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
  name: "migration-order",
  summary:
    "fail when a change adds a migration numbered at or below its base's highest, per database (ACA-2851)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
