// Academorix file contract:
// Purpose: `academorix check locale-baseline`: locale coverage only goes down: the i18n check in ratchet mode (--write lowers the baseline, never adds an error).
// Boundary: a thin wrapper that runs the tool as the root script `locales:baseline` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/figentra/i18n/scripts/check.mjs", "--ratchet"],
    },
  ],
  variants: {
    "--write": [
      {
        argv: ["node", "@repo/packages/figentra/i18n/scripts/check.mjs", "--ratchet", "--write"],
      },
    ],
  },
};

export default defineCommand({
  group: "check",
  name: "locale-baseline",
  summary:
    "locale coverage only goes down: the i18n check in ratchet mode (--write lowers the baseline, never adds an error)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
