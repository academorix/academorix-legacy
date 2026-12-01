// Academorix file contract:
// Purpose: `academorix deploy cf-host-routes`: deploy cf-host-routes (runs cf-host-routes.mjs).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/src/core/scripts/deploy/cf-host-routes.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "cf-host-routes",
  summary: "deploy cf-host-routes (runs cf-host-routes.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
