// Academorix file contract:
// Purpose: `academorix check url-credentials`: fail on a credential carried in a URL, outside the reviewed allow-list.
// Boundary: a thin wrapper that runs the tool as the root script `url-credentials:check` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/check/check-url-credentials.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "url-credentials",
  summary: "fail on a credential carried in a URL, outside the reviewed allow-list",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
