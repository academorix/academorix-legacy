// Academorix file contract:
// Purpose: `academorix agents list`: one line per generated file with its state and source, then strays.
// Boundary: reads only.
// Runtime: node
// Governing contract: .agents/README.md
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { agentsState } from "./functions/agents-state.function.mjs";

export default defineCommand({
  group: "agents",
  name: "list",
  summary: "list every generated .claude file with its state and source",
  run: ({ repoRoot, io }) => {
    const { results, stray } = agentsState(repoRoot);
    for (const r of results)
      io.out(
        `${r.state.padEnd(8)} ${r.path}  <-  ${r.output.source}${r.message ? `  (${r.message})` : ""}`,
      );
    for (const s of stray) io.out(`${s.state.padEnd(8)} ${s.path}`);
    return 0;
  },
});
