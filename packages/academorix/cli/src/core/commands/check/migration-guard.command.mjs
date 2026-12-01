// Academorix file contract:
// Purpose: `academorix check migration-guard`: deploy-time guard: refuse a release whose unapplied migrations sit below what the environment applied (ACA-2851).
// Boundary: a thin wrapper that runs the tool as the root script `migrations:guard` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "migration-guard",
  summary:
    "deploy-time guard: refuse a release whose unapplied migrations sit below what the environment applied (ACA-2851)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
