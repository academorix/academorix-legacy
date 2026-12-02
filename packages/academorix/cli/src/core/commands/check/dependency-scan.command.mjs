// Academorix file contract:
// Purpose: `academorix check dependency-scan`: scan every tracked lockfile for known vulnerabilities through OSV-Scanner (--check-ignores, --print).
// Boundary: a thin wrapper that runs the tool as the root script `deps:scan` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/src/core/scripts/check/dependency-scan.mjs"],
    },
  ],
};

export default defineCommand({
  group: "check",
  name: "dependency-scan",
  summary:
    "scan every tracked lockfile for known vulnerabilities through OSV-Scanner (--check-ignores, --print)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
