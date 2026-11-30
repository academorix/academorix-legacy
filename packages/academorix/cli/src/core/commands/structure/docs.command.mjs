// Academorix file contract:
// Purpose: `academorix structure docs`: plans and applies moving every root docs/ folder, the ADRs included, into apps/academorix/docs/src/internal (the collection the public Help Centre build excludes), deleting cbc6fc6270:docs/plans and cbc6fc6270:docs/history, merging duplicates and rewriting every reference, so no root docs/ folder is left.
// Boundary: --plan writes .generated/structure/docs.json; --apply [--only <collection>] applies the committed map (idempotent; also fixes references added after the move); --check fails while a file is left to move or a reference still names an old path.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, readFileSync } from "node:fs";
import { defineCommand } from "../../functions/define-command.function.mjs";
import {
  applyDocs,
  pendingFixups,
  pendingMoves,
  staleReferences,
  tracked,
} from "../../structure/functions/docs-apply.function.mjs";
import { buildDocsPlan } from "../../structure/functions/docs-plan.function.mjs";
import {
  planFile,
  runStructure,
  structureOptions,
} from "../../functions/structure-plan.function.mjs";

export default defineCommand({
  group: "structure",
  name: "docs",
  summary:
    "plan and apply the move of docs/ into apps/academorix/docs/src/internal (ADRs included; plans and history deleted)",
  options: {
    ...structureOptions,
    only: {
      type: "string",
      summary: "with --apply: only this collection (adr, runbooks, …): the pilot",
    },
    notes: {
      type: "boolean",
      summary: "with --apply: print every reference the rewrite could not map",
    },
  },
  run: async (ctx) => {
    const file = planFile(ctx.repoRoot, "docs");
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    const only = ctx.options.only ? String(ctx.options.only) : undefined;
    if (only && !ctx.options.apply) {
      ctx.io.err("structure docs: --only goes with --apply");
      return 2;
    }
    return runStructure(ctx, {
      area: "docs",
      buildPlan: () => buildDocsPlan({ tracked: tracked(ctx.repoRoot), committed }),
      pending: (plan) =>
        pendingMoves(ctx.repoRoot, plan).length +
        staleReferences(ctx.repoRoot, plan).length +
        pendingFixups(ctx.repoRoot).length,
      apply: (plan) => {
        const r = applyDocs(ctx.repoRoot, plan, { only });
        ctx.io.out(
          `docs: ${r.moved} moved, ${r.removed} removed, ${r.rewritten} file(s) rewritten, ${r.fixups} fixup(s); ${r.notes.length} reference(s) left for a person`,
        );
        if (r.unformatted)
          ctx.io.err(
            `structure docs: ${r.unformatted} written file(s) not formatted (no workspace oxfmt, or it failed); run oxfmt before committing`,
          );
        if (ctx.options.notes) for (const n of r.notes) ctx.io.out(`  ${n}`);
      },
      summarize: (plan) => [
        `files ${plan.summary.files}: moved ${plan.summary.moved}, rescued ${plan.summary.rescued}, merged ${plan.summary.merged}, deleted ${plan.summary.deleted}`,
        ...Object.entries(plan.collections).map(
          ([name, c]) =>
            `  ${name.padEnd(16)} ${String(c.files).padStart(4)}  ${c.home ?? "deleted"}`,
        ),
      ],
    });
  },
});
