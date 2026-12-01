// Academorix file contract:
// Purpose: `academorix check docs-lint`: the Help Centre style check against its baseline (--all, --write-baseline).
// Boundary: a thin wrapper that runs the tool as the root script `docs:lint` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/docs", "docs:lint"],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "docs-lint",
  summary: "the Help Centre style check against its baseline (--all, --write-baseline)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
