// Academorix file contract:
// Purpose: `academorix gen openapi`: the public OpenAPI 3.1 document from the public-marked actions, no internal, operator or sensitive row (--check, ACA-2743).
// Boundary: a thin wrapper that runs the tool as the root script `api:openapi` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/openapi.mjs"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/deploy/openapi.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "openapi",
  summary:
    "the public OpenAPI 3.1 document from the public-marked actions, no internal, operator or sensitive row (--check, ACA-2743)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
