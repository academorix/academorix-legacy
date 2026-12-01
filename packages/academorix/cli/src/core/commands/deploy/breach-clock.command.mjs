// Academorix file contract:
// Purpose: `academorix deploy breach-clock`: print the breach procedure deadlines for one aware time (--aware <ISO>, ACA-2559).
// Boundary: a thin wrapper that runs the tool as the root script `breach:clock` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/breach-clock.mjs"],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "breach-clock",
  summary: "print the breach procedure deadlines for one aware time (--aware <ISO>, ACA-2559)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
