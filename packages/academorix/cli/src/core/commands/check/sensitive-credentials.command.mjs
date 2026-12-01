// Academorix file contract:
// Purpose: `academorix check sensitive-credentials`: fail on a sensitive credential field outside the reviewed allow-list.
// Boundary: a thin wrapper that runs the tool as the root script `sensitive-credentials:check` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/check/check-sensitive-credential-fields.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "sensitive-credentials",
  summary: "fail on a sensitive credential field outside the reviewed allow-list",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
