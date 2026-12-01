// Academorix file contract:
// Purpose: `academorix structure packages`: plans and applies the packages layout (ACA-2841): src grouped by concern, tests beside their subject in __tests__/, test kits in testing/, nothing flat at the src root.
// Boundary: --plan writes .generated/structure/packages.json; --apply [--package <path>] applies the committed plan (idempotent, one package at a time if asked); --check fails while the plan is stale or moves are pending. Public specifiers and exports maps never change: the files they name are pinned.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { applyPackageMoves } from "#core/structure/functions/packages-apply.function.mjs";
import { verifyPublicSpecifiers } from "#core/structure/functions/packages-verify.function.mjs";
import {
  appliedState,
  buildPackagesPlan,
  onlyPackage,
  pendingMoves,
  replacePackage,
  withPackageTests,
} from "#core/structure/functions/packages-plan.function.mjs";
import {
  planFile,
  runStructure,
  structureOptions,
} from "#core/functions/structure-plan.function.mjs";
import { existsSync, readFileSync } from "node:fs";

export default defineCommand({
  group: "structure",
  name: "packages",
  summary:
    "plan and apply the packages layout (src grouped by concern, tests beside their subject, test kits in testing/)",
  options: {
    ...structureOptions,
    verify: {
      type: "boolean",
      summary:
        "prove no public specifier changed: every exports map equals the one at --base and every specifier resolves",
    },
    base: { type: "string", summary: "with --verify: the git ref whose exports maps must be kept" },
    package: {
      type: "string",
      summary:
        "only this package, for example packages/figentra/audit: with --apply a pilot, with --plan a re-plan of that package alone",
    },
  },
  run: async (ctx) => {
    if (ctx.options.verify) {
      const r = verifyPublicSpecifiers(ctx.repoRoot, { base: ctx.options.base });
      ctx.io.out(
        `public specifiers: ${r.packages} packages, ${r.specifiers} resolved, ${r.exportsChanged.length} exports map(s) changed, ${r.unresolved.length} unresolved, ${r.skipped.length} build output skipped`,
      );
      for (const p of r.exportsChanged) ctx.io.err(`  exports map changed: ${p}`);
      for (const u of r.unresolved) ctx.io.err(`  does not resolve: ${u}`);
      return r.exportsChanged.length || r.unresolved.length ? 1 : 0;
    }
    const file = planFile(ctx.repoRoot, "packages");
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    const state = committed ? appliedState(ctx.repoRoot, committed) : "none";
    // Once some moves are applied (and the tree still matches the plan) the committed plan is the record of what was applied.
    const record = state === "partial" || state === "done";
    // a package-level test still loose (outside src) is added to the record
    const built = record
      ? withPackageTests(committed, ctx.repoRoot)
      : buildPackagesPlan(ctx.repoRoot);
    // --plan --package <path>: re-plan one package while the others stay as they were applied
    const fresh =
      ctx.options.plan && typeof ctx.options.package === "string" && committed
        ? replacePackage(committed, buildPackagesPlan(ctx.repoRoot), ctx.options.package)
        : built;
    if (fresh.undecided.length) {
      ctx.io.err(`structure packages: ${fresh.undecided.length} file(s) have no concern:`);
      for (const f of fresh.undecided) ctx.io.err(`  ${f}`);
      return 1;
    }
    const scope = (plan) =>
      typeof ctx.options.package === "string" ? onlyPackage(plan, ctx.options.package) : plan;
    return runStructure(ctx, {
      area: "packages",
      buildPlan: () => fresh,
      pending: (plan) => pendingMoves(ctx.repoRoot, scope(plan)).length,
      apply: (plan) => {
        const r = applyPackageMoves(ctx.repoRoot, scope(plan));
        ctx.io.out(
          `moved ${r.moved} file(s); ${r.specifiersRewritten} specifier(s), ${r.literalsRewritten} path literal(s), ${r.stringFilesRewritten} file(s) with path strings rewritten`,
        );
        for (const f of r.folderReaders) ctx.io.out(`  reads its own folder, check by hand: ${f}`);
        for (const u of r.unresolvedInMovedFiles)
          ctx.io.err(`  did not resolve before the move: ${u.file}: ${u.spec}`);
        for (const u of r.fixupsUnmatched) ctx.io.err(`  fixup no longer fits: ${u}`);
        for (const b of r.broken) ctx.io.err(`  broken after the move: ${b}`);
        if (r.broken.length)
          throw new Error(`${r.broken.length} specifier(s) broken after the move`);
      },
      summarize: (plan) => [
        `packages ${plan.summary.packages}, moves ${plan.summary.moves} (source ${plan.summary.source}, tests ${plan.summary.tests}, test kits ${plan.summary.testKits}), pinned ${plan.summary.pinned}, undecided ${plan.summary.undecided}`,
      ],
    });
  },
});
