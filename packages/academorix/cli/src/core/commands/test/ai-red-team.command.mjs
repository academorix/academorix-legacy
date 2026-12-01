// Academorix file contract:
// Purpose: `academorix test ai-red-team`: run the pure AI red-team evals: threat register, safety-line denylist, corpus, chat agent cases (ACA-2754).
// Boundary: a thin wrapper that runs the tool as the root script `ai:red-team` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/backend", "ai:red-team"],
    },
  ],
};

export default defineCommand({
  group: "test",
  name: "ai-red-team",
  summary:
    "run the pure AI red-team evals: threat register, safety-line denylist, corpus, chat agent cases (ACA-2754)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
