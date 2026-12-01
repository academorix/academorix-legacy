// Academorix file contract:
// Purpose: `academorix agents check`: exits 1 when a generated file differs from a fresh generation, is missing, has no source, or a hand-made file sits in a generated folder.
// Boundary: reads only.
// Runtime: node
// Governing contract: .agents/README.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { agentsState } from "./functions/agents-state.function.mjs";

export default defineCommand({
  group: "agents",
  name: "check",
  summary: "fail when .claude differs from what .agents generates",
  run: ({ repoRoot, io }) => {
    const { failures, results } = agentsState(repoRoot);
    for (const f of failures) io.err(`FAIL ${f}`);
    if (failures.length)
      io.err(
        "Edit the source in .agents and run `pnpm academorix agents sync`; never edit a generated file.",
      );
    else io.out(`agents: ${results.length} generated files in step with .agents`);
    return failures.length ? 1 : 0;
  },
});
