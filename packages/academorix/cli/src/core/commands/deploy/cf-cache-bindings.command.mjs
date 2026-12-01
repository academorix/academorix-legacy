// Academorix file contract:
// Purpose: `academorix deploy cf-cache-bindings`: deploy cf-cache-bindings (runs cf-cache-bindings.mjs).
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
        "@repo/packages/academorix/cli/src/core/scripts/deploy/cf-cache-bindings.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "deploy",
  name: "cf-cache-bindings",
  summary: "deploy cf-cache-bindings (runs cf-cache-bindings.mjs)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
