// Academorix file contract:
// Purpose: `academorix deploy edge-host-check`: deploy edge-host-check (runs edge-host-check.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/deploy/edge-host-check.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "edge-host-check",
  summary: "deploy edge-host-check (runs edge-host-check.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
