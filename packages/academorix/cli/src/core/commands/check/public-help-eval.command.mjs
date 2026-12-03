// Academorix file contract:
// Purpose: `academorix check public-help-eval`: fail with the one eval command when the public help corpus moved too far from what the last retrieval eval measured (ACA-2994).
// Boundary: a thin wrapper that runs the worker's check (workers/platform/public-help/scripts/eval-due.ts) with node directly, as its `eval:due` script does; no network, no secret.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "--no-warnings",
        "--experimental-transform-types",
        "--import",
        "@repo/packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs",
        "@repo/workers/platform/public-help/scripts/eval-due.ts",
      ],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "public-help-eval",
  summary:
    "fail with the one eval command when the public help corpus moved too far from what the last retrieval eval measured (ACA-2994)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
