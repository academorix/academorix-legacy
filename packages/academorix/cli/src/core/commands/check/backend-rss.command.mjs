// Academorix file contract:
// Purpose: `academorix check backend-rss`: check backend-rss (was root script backend:rss).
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
        "@repo/packages/academorix/cli/src/core/scripts/check/check-backend-rss.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "backend-rss",
  summary: "check backend-rss (was root script backend:rss)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
