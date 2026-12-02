// Academorix file contract:
// Purpose: `academorix gen ai-tool-table`: the generated AI tool table from the manifest, every entry passing the safety lines (--check, ACA-2721).
// Boundary: a thin wrapper that runs the tool as the root script `ai:tool-table` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/ai-tool-table.mjs"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/deploy/ai-tool-table.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "ai-tool-table",
  summary:
    "the generated AI tool table from the manifest, every entry passing the safety lines (--check, ACA-2721)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
