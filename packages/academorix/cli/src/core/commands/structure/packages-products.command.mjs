// Academorix file contract:
// Purpose: `academorix structure packages-products`: plans and applies the products pass of the packages (ACA-2841, Window B): packages at packages/<product>/<package>, src holding only config/, contracts/, core/, testing/ and __tests__/, kind suffixes and kind folders, loose tests in __tests__/, the unit files every package carries.
// Boundary: --plan writes .generated/structure/packages-products.json; --apply [--package <path>] applies the committed plan (idempotent); --check fails while the plan is stale or moves are pending. Public specifiers (exports-map keys) never change.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands), apps/academorix/docs/src/internal/standards/repo-layout.md (sections 5, 7 and 11)
import { existsSync, readFileSync } from "node:fs";
import { defineCommand } from "../../functions/define-command.function.mjs";
import { applyProductMoves } from "../../structure/functions/packages-products-apply.function.mjs";
import {
  appliedState,
  buildProductsPlan,
  loadProductsConfig,
  mergePlans,
  onlyPackage,
  pendingAdds,
  pendingProductMoves,
} from "../../structure/functions/packages-products-plan.function.mjs";
import {
  planFile,
  runStructure,
  structureOptions,
} from "../../functions/structure-plan.function.mjs";

export default defineCommand({
  group: "structure",
  name: "packages-products",
  summary:
    "plan and apply the packages products pass (product folders, src/{config,contracts,core,testing}, kind suffixes, loose tests, unit files)",
  options: {
    ...structureOptions,
    package: {
      type: "string",
      summary:
        "only this package, for example packages/figentra/audit: with --apply one package at a time",
    },
  },
  run: async (ctx) => {
    const cfg = loadProductsConfig();
    const file = planFile(ctx.repoRoot, "packages-products");
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    const fresh = buildProductsPlan(ctx.repoRoot, cfg);
    if (fresh.collisions.length) {
      ctx.io.err(`structure packages-products: ${fresh.collisions.length} path collision(s):`);
      for (const c of fresh.collisions) ctx.io.err(`  ${c}`);
      return 1;
    }
    // once some moves are applied the committed plan is the record of what was applied; work that appeared since (a merged branch) is added to it
    const state = committed ? appliedState(ctx.repoRoot, committed) : "none";
    const built = state === "partial" || state === "done" ? mergePlans(committed, fresh) : fresh;
    const scope = (plan) =>
      typeof ctx.options.package === "string" ? onlyPackage(plan, ctx.options.package) : plan;
    return runStructure(ctx, {
      area: "packages-products",
      buildPlan: () => built,
      pending: (plan) =>
        pendingProductMoves(ctx.repoRoot, scope(plan)).length +
        pendingAdds(ctx.repoRoot, scope(plan)).length,
      apply: (plan) => {
        const r = applyProductMoves(ctx.repoRoot, scope(plan), cfg);
        ctx.io.out(
          `moved ${r.moved} file(s), added ${r.added}; ${r.specifiersRewritten ?? 0} specifier(s) rewritten, ${r.tokenFiles.length} file(s) with path strings rewritten`,
        );
        for (const f of r.folderReaders ?? [])
          ctx.io.out(`  reads its own folder, check by hand: ${f}`);
        for (const u of r.unresolvedInMovedFiles ?? [])
          ctx.io.err(`  did not resolve before the move: ${u.file}: ${u.spec}`);
        for (const u of r.fixupsUnmatched ?? []) ctx.io.err(`  fixup no longer fits: ${u}`);
        for (const b of r.broken ?? []) ctx.io.err(`  broken after the move: ${b}`);
        if (r.broken?.length)
          throw new Error(`${r.broken.length} specifier(s) broken after the move`);
      },
      summarize: (plan) => [
        `packages ${plan.summary.packages} (${plan.summary.homes} change product folder), moves ${plan.summary.moves} (layout ${plan.summary.layout}, root ${plan.summary.root}, names ${plan.summary.names}, tests ${plan.summary.tests}, home ${plan.summary.home}), unit files to add ${plan.summary.adds}`,
      ],
    });
  },
});
