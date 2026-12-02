// Academorix file contract:
// Purpose: `academorix monitoring reconcile`: the monitoring plan against Better Stack and Sentry, read-only (ADR 0084 section 12.3, ACA-3026).
// Boundary: a thin wrapper over packages/academorix/cli/src/core/scripts/monitoring/reconcile.script.mjs; GET requests only, through a client that refuses any other method before sending.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: [
        "node",
        "--no-warnings",
        "@repo/packages/academorix/cli/src/core/scripts/monitoring/reconcile.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "monitoring",
  name: "reconcile",
  summary:
    "compare the committed monitoring plan with Better Stack and Sentry, read-only (GET only; --env, --json, --fail-on-drift); tokens from the environment, never printed (ADR 0084 section 12.3)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
