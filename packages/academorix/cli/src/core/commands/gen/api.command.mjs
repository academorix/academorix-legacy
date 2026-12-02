// Academorix file contract:
// Purpose: `academorix gen api`: the API pipeline: client, contract, hooks + Refine, each drifted stage named (--check).
// Boundary: a thin wrapper that runs the tool as the root script `gen` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/gen.mjs"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/gen.mjs", "--check"],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "api",
  summary: "the API pipeline: client, contract, hooks + Refine, each drifted stage named (--check)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
