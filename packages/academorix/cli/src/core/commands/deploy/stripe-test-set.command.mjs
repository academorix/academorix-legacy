// Academorix file contract:
// Purpose: `academorix deploy stripe-test-set`: run the Stripe test-mode transaction set and write its record (ACA-2560).
// Boundary: a thin wrapper that runs the tool as the root script `stripe:test-set` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/stripe-test-set.mjs"],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "stripe-test-set",
  summary: "run the Stripe test-mode transaction set and write its record (ACA-2560)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
