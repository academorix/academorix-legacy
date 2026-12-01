// Academorix file contract:
// Purpose: `academorix structure services-products`: plans and applies the products pass of the services (services/<domain>/<service> to services/<product>/<service>, services/lib to services/platform/service-kit, the kind suffix of every file in a kind folder, every test in a __tests__/ folder).
// Boundary: --plan writes .generated/structure/services-products.json; --apply [--phase units|renames|reads|tests|stale|all] [--docs] applies the committed plan (idempotent); --check fails while anything is left to apply, a service has no product, or a rename would collide.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (sections 3, 7 and 11), packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, readFileSync } from "node:fs";
import { defineCommand } from "#core/functions/define-command.function.mjs";
import {
  applyProductsPlan,
  buildProductsPlan,
  leftovers,
  mergeProductsPlan,
  pendingCount,
} from "#core/structure/functions/services-products.function.mjs";
import {
  planFile,
  runStructure,
  structureOptions,
} from "#core/functions/structure-plan.function.mjs";

export default defineCommand({
  group: "structure",
  name: "services-products",
  summary:
    "plan and apply the services products pass: services/<product>/<service>, the kind suffix, tests in __tests__/",
  options: {
    ...structureOptions,
    phase: {
      type: "string",
      summary:
        "with --apply: units | renames | reads | tests | stale | all (default all); commit between phases",
    },
    docs: {
      type: "boolean",
      summary: "with --apply: also rewrite the paths in the internal docs (never a frozen record)",
    },
  },
  run: async (ctx) => {
    const { repoRoot: repo } = ctx;
    const file = planFile(repo, "services-products");
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    const phase = ctx.options.phase ?? "all";
    if (
      ctx.options.apply &&
      !["units", "renames", "reads", "tests", "stale", "all"].includes(phase)
    ) {
      ctx.io.err(`structure services-products: unknown phase ${phase}`);
      return 2;
    }
    return runStructure(ctx, {
      area: "services-products",
      reportOnCheck: true,
      buildPlan: () => mergeProductsPlan(repo, buildProductsPlan(repo), committed),
      pending: (plan) =>
        pendingCount(repo, plan) +
        plan.unplaced.length +
        plan.conflicts.length +
        leftovers(repo).length,
      apply: (plan) => {
        const r = applyProductsPlan(repo, plan, { phase, docs: Boolean(ctx.options.docs) });
        for (const [name, batch] of Object.entries(r)) {
          if (Array.isArray(batch)) {
            ctx.io.out(`${name}: ${batch.length} file(s) rewritten`);
            continue;
          }
          if (!batch) {
            ctx.io.out(`${name}: nothing to apply (already in place)`);
            continue;
          }
          ctx.io.out(
            `${name}: ${batch.moved} file(s) moved, ${batch.specifiers} specifier(s) rewritten, ${batch.strings.length} file(s) with path strings rewritten`,
          );
          for (const b of batch.broken) ctx.io.err(`does not resolve: ${b}`);
          if (batch.unformatted)
            ctx.io.err(
              `${batch.unformatted} rewritten file(s) not formatted: run the workspace oxfmt before committing`,
            );
          for (const f of batch.folderReaders) ctx.io.out(`folder reader (check it): ${f}`);
        }
      },
      summarize: (plan) => [
        `units ${plan.summary.units}, renames ${plan.summary.renames}, unplaced ${plan.summary.unplaced}, conflicts ${plan.summary.conflicts}`,
        ...plan.unplaced.map((u) => `  no product: ${u}`),
        ...plan.conflicts.map((c) => `  conflict: ${c}`),
        ...leftovers(repo).map((l) => `  left behind: ${l}`),
      ],
    });
  },
});
