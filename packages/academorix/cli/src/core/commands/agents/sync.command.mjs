// Academorix file contract:
// Purpose: `academorix agents sync`: generates .claude/agents, .claude/skills, .claude/settings.json and .claude/launch.json from .agents, and removes generated files whose source is gone.
// Boundary: writes only under .claude; a hand-made file there is reported, never touched.
// Runtime: node
// Governing contract: .agents/README.md
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { apply } from "#core/agents/functions/reconcile.function.mjs";
import { agentsState } from "./functions/agents-state.function.mjs";

export default defineCommand({
  group: "agents",
  name: "sync",
  summary: "generate .claude (agents, skills, settings, launch) from .agents",
  run: ({ repoRoot, io }) => {
    const state = agentsState(repoRoot);
    const { wrote, removed } = apply(repoRoot, state.results, state.stray);
    for (const f of wrote) io.out(`wrote    ${f}`);
    for (const f of removed) io.out(`removed  ${f}`);
    for (const s of state.stray.filter((x) => x.state === "unmanaged"))
      io.err(`kept     ${s.path} (hand-made; move it into .agents or delete it)`);
    for (const r of state.results.filter((x) => x.state === "error"))
      io.err(`error    ${r.path}: ${r.message}`);
    io.out(
      `${wrote.length} written, ${removed.length} removed, ${state.results.length - wrote.length} already in step`,
    );
    return state.results.some((r) => r.state === "error") ||
      state.stray.some((s) => s.state === "unmanaged")
      ? 1
      : 0;
  },
});
