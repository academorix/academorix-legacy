// Academorix file contract:
// Purpose: `academorix secrets sync-sites-forms-token`: secrets sync-sites-forms-token (runs sync-sites-forms-token.sh).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "bash",
        "@repo/packages/academorix/cli/src/core/scripts/secrets/sync-sites-forms-token.sh",
      ],
    },
  ],
};

export default defineCommand({
  group: "secrets",
  name: "sync-sites-forms-token",
  summary: "secrets sync-sites-forms-token (runs sync-sites-forms-token.sh)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
