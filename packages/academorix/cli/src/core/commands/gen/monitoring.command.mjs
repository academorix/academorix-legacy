// Academorix file contract:
// Purpose: `academorix gen monitoring [--check]`: the monitoring plan (Better Stack monitors and heartbeats, Sentry projects, opt-outs), generated from every unit's runway.yaml `monitoring:` block (ADR 0084 section 12, ACA-3026).
// Boundary: a thin wrapper over packages/academorix/cli/src/core/scripts/gen/monitoring.script.mjs; reads runway files and the units' code only, never calls Better Stack or Sentry, needs no credential.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const script = "@repo/packages/academorix/cli/src/core/scripts/gen/monitoring.script.mjs";

const spec = {
  default: [{ argv: ["node", "--no-warnings", script] }],
  variants: {
    "--check": [{ argv: ["node", "--no-warnings", script, "--check"] }],
  },
};

export default defineCommand({
  group: "gen",
  name: "monitoring",
  summary:
    "generate .generated/monitoring/ (Better Stack monitors and heartbeats, Sentry projects, opt-outs) from the units' runway.yaml monitoring: blocks; --check fails on drift or a hand edit (ADR 0084 section 12)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
