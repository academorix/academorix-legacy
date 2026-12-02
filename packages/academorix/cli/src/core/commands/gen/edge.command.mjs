// Academorix file contract:
// Purpose: `academorix gen edge [--check]`: the edge's tables, routes and attach plan, generated from every unit's runway.yaml `edge:` block (ADR 0084 section 9, ACA-3024).
// Boundary: a thin wrapper over packages/academorix/cli/src/core/scripts/gen/edge.script.mjs; reads runway files only, never calls Cloudflare, needs no credential.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const script = "@repo/packages/academorix/cli/src/core/scripts/gen/edge.script.mjs";

const spec = {
  default: [{ argv: ["node", "--no-warnings", script] }],
  variants: {
    "--check": [{ argv: ["node", "--no-warnings", script, "--check"] }],
  },
};

export default defineCommand({
  group: "gen",
  name: "edge",
  summary:
    "generate .generated/edge/ (host table, routes, bindings, attach plan) from the units' runway.yaml edge: blocks; --check fails on drift or a hand edit (ADR 0084 section 9)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
