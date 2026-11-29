// Academorix file contract:
// Purpose: `academorix structure tools`: plans and applies moving every tool under tools/ into this CLI as commands, with tests under __tests__ and every reference rewritten.
// Boundary: --plan writes .generated/structure/tools.json; --apply [--phase moves|registry|rewrite|all] applies the committed plan (idempotent); --check fails while anything is left to apply.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { defineCommand } from "../../core/define-command.function.mjs";
import {
  applyMoves,
  applyRegistry,
  applyShims,
  pendingMoves,
  rewriteReferences,
} from "../../core/structure/tools-apply.function.mjs";
import { buildToolsPlan } from "../../core/structure/tools-plan.function.mjs";
import { planFile, runStructure, structureOptions } from "../../core/structure-plan.function.mjs";
import { existsSync, readFileSync } from "node:fs";

export default defineCommand({
  group: "structure",
  name: "tools",
  summary: "plan and apply the move of tools/ into the CLI (root scripts become commands)",
  options: {
    ...structureOptions,
    phase: {
      type: "string",
      summary:
        "with --apply: moves | registry | rewrite | shims | all (default all); commit between phases",
    },
    group: { type: "string", summary: "with --apply --phase moves: only this tool group" },
  },
  run: async (ctx) => {
    const committed = (() => {
      const file = planFile(ctx.repoRoot, "tools");
      return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    })();
    if (ctx.options.apply && !ctx.options.replan) {
      if (!committed) {
        ctx.io.err("structure tools: no committed plan; run --plan first");
        return 1;
      }
      const phase = ctx.options.phase ?? "all";
      if (!["moves", "registry", "rewrite", "shims", "all"].includes(phase)) {
        ctx.io.err(`structure tools: unknown phase ${phase}`);
        return 2;
      }
      if (phase === "moves" || phase === "all")
        ctx.io.out(
          `moves: ${applyMoves(ctx.repoRoot, committed, { only: ctx.options.group }).length} file(s) moved`,
        );
      if (phase === "registry" || phase === "all") {
        const r = applyRegistry(ctx.repoRoot, committed);
        ctx.io.out(`registry: ${r.written} wrapper(s) written, ${r.commands} commands`);
      }
      if (phase === "rewrite" || phase === "all") {
        const changed = rewriteReferences(ctx.repoRoot, committed);
        ctx.io.out(`rewrite: ${changed.length} file(s) rewritten`);
        for (const u of changed.unmatched) ctx.io.err(`fixup no longer fits: ${u}`);
      }
      if (phase === "shims" || phase === "all")
        ctx.io.out(`shims: ${applyShims(ctx.repoRoot, committed).length} written`);
      return 0;
    }
    return runStructure(ctx, {
      area: "tools",
      // once tools/ is empty the committed plan is the record of what was applied
      buildPlan: () => {
        const fresh = buildToolsPlan(ctx.repoRoot);
        return fresh.summary.toolFiles === 0 && committed ? committed : fresh;
      },
      pending: (plan) => pendingMoves(ctx.repoRoot, plan).length,
      apply: () => {},
      summarize: (plan) => [
        `root scripts ${plan.summary.rootScripts} (${plan.summary.kept} kept) -> ${plan.summary.commands} commands`,
        `tool files ${plan.summary.toolFiles}, planned ${plan.summary.planned}, undecided ${plan.summary.undecided}`,
        ...Object.entries(plan.summary.filesByGroup).map(([g, n]) => `  ${g.padEnd(20)} ${n}`),
      ],
    });
  },
});
