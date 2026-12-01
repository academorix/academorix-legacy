// Academorix file contract:
// Purpose: `academorix test recorder`: run the venue recorder's node --test suite and its tsc (workers/venue-recorder, ACA-2832).
// Boundary: a thin wrapper that runs the tool as the root script `recorder:test` ran it (ACA-2999: no root scripts; every repo task is a command).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      shell:
        "node --test workers/venue-recorder/__tests__/*.test.ts && services/node_modules/.bin/tsc -p workers/venue-recorder",
    },
  ],
};

export default defineCommand({
  group: "test",
  name: "recorder",
  summary:
    "run the venue recorder's node --test suite and its tsc (workers/venue-recorder, ACA-2832)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
