// Academorix file contract:
// Purpose: `academorix monitoring apply`: the separate, explicit write that makes Better Stack match the monitoring plan (ADR 0084 section 12.3, ACA-3026).
// Boundary: a thin wrapper over packages/academorix/cli/src/core/scripts/monitoring/apply.script.mjs; a person runs it (staging after the CTO's go, production with the owner's word), never CI or a lane.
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
        "@repo/packages/academorix/cli/src/core/scripts/monitoring/apply.script.mjs",
      ],
    },
  ],
};

export default defineCommand({
  group: "monitoring",
  name: "apply",
  summary:
    "make Better Stack match the committed monitoring plan for one environment (--env; dry run unless --yes; production also needs --owner-approved); never deletes; never run by CI (ADR 0084 section 12.3)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
