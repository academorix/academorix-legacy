// Academorix file contract:
// Purpose: `academorix secrets check-secrets`: secrets check-secrets (runs check-secrets.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["bash", "@repo/packages/academorix/cli/src/core/scripts/secrets/check-secrets.sh"],
    },
  ],
};

export default defineCommand({
  group: "secrets",
  name: "check-secrets",
  summary: "secrets check-secrets (runs check-secrets.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
