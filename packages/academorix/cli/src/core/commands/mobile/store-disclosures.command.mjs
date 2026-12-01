// Academorix file contract:
// Purpose: `academorix mobile store-disclosures`: fail when the App Store and Play answers no longer match the build (ACA-2563).
// Boundary: a thin wrapper that runs the tool as the root script `store:disclosures` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/deploy/store-disclosures.mjs"],
    },
  ],
};

export default defineCommand({
  group: "mobile",
  name: "store-disclosures",
  summary: "fail when the App Store and Play answers no longer match the build (ACA-2563)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
