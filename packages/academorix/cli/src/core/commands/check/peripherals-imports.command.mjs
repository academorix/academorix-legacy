// Academorix file contract:
// Purpose: `academorix check peripherals-imports`: fail on an import that crosses the peripherals boundary.
// Boundary: a thin wrapper that runs the tool as the root script `peripherals:imports:check` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "peripherals-imports",
  summary: "fail on an import that crosses the peripherals boundary",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
