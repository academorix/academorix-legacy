// Academorix file contract:
// Purpose: `academorix check migration-sweep`: report migration number clashes across a base and the branches or trains on their way (ACA-2851).
// Boundary: a thin wrapper that runs the tool as the root script `migrations:sweep` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/check/migration-sweep.mjs"],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "migration-sweep",
  summary:
    "report migration number clashes across a base and the branches or trains on their way (ACA-2851)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
