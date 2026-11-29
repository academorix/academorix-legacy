// Academorix file contract:
// Purpose: `academorix structure tools`: plans (and later applies) moving every tool under tools/ into this CLI as commands, with tests under __tests__ and references rewritten.
// Boundary: --plan only writes .generated/structure/tools.json; --apply is refused until the owner has approved the map (ACA-2841 step 5).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { defineCommand } from "../../core/define-command.function.mjs";
import { buildToolsPlan } from "../../core/structure/tools-plan.function.mjs";
import { runStructure, structureOptions } from "../../core/structure-plan.function.mjs";

export default defineCommand({
  group: "structure",
  name: "tools",
  summary: "plan the move of tools/ into the CLI (root scripts become commands)",
  options: structureOptions,
  run: (ctx) => {
    if (ctx.options.apply) {
      ctx.io.err(
        "structure tools --apply: not approved yet. The owner reviews .generated/structure/tools.json first.",
      );
      return 1;
    }
    return runStructure(ctx, {
      area: "tools",
      buildPlan: () => buildToolsPlan(ctx.repoRoot),
      pending: (plan) => Object.keys(plan.files).length,
      apply: () => {},
      summarize: (plan) => [
        `root scripts ${plan.summary.rootScripts} (${plan.summary.kept} kept) -> ${plan.summary.commands} commands`,
        `tool files ${plan.summary.toolFiles}, planned ${plan.summary.planned}, undecided ${plan.summary.undecided}`,
        ...Object.entries(plan.summary.filesByGroup).map(([g, n]) => `  ${g.padEnd(20)} ${n}`),
      ],
    });
  },
});
