// Academorix file contract:
// Purpose: `academorix check docs-check`: the Help Centre drift report: pages whose text the code no longer backs (--strict fails on a broken finding).
// Boundary: a thin wrapper that runs the tool as the root script `docs:check` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["pnpm", "--filter", "@academorix/docs", "docs:check"],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "docs-check",
  summary:
    "the Help Centre drift report: pages whose text the code no longer backs (--strict fails on a broken finding)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
