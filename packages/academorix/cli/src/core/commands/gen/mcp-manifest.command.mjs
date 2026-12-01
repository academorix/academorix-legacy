// Academorix file contract:
// Purpose: `academorix gen mcp-manifest`: the MCP manifest from the API catalogue, no row the AI safety lines refuse (--check, ACA-2719).
// Boundary: a thin wrapper that runs the tool as the root script `api:mcp-manifest` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "mcp-manifest",
  summary:
    "the MCP manifest from the API catalogue, no row the AI safety lines refuse (--check, ACA-2719)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
