// Academorix file contract:
// Purpose: `academorix gen cron-dispatch`: the cron gateway's dispatch table (every CronJob -> its endpoint's client call) from the services' source (--check: fail when a cron is missing or extra, ACA-3137).
// Boundary: a thin wrapper that runs the generator script with the same arguments (ACA-2999: every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/gen/cron-dispatch.script.mjs"],
    },
  ],
  variants: {
    "--check": [
      {
        argv: [
          "node",
          "@repo/packages/academorix/cli/src/core/scripts/gen/cron-dispatch.script.mjs",
          "--check",
        ],
      },
    ],
  },
};

export default defineCommand({
  group: "gen",
  name: "cron-dispatch",
  summary:
    "the cron gateway's dispatch table from every CronJob in services/ (--check: a cron missing or extra, ACA-3137)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
