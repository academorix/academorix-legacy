// Academorix file contract:
// Purpose: `academorix structure apps`: plans and applies moving every app to the 19 Nov layout (src/{boot,build,components/<name>/,constants,functions,stores,types,styles}, tests in __tests__), framework paths kept.
// Boundary: --plan writes .generated/structure/apps.json (--plan --app <name> --from <base> plans that one app from the base commit's files); --apply [--app <name>] applies the committed plan (idempotent: a second run moves nothing); --check fails while the tree differs from the plan or a move or fixup is pending.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (section 4) and packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineCommand } from "#core/functions/define-command.function.mjs";
import {
  applyApp,
  pendingFixups,
  pendingMoves,
  pendingRegenerations,
} from "#core/structure/functions/apps-apply.function.mjs";
import { buildAppsPlan } from "#core/structure/functions/apps-plan.function.mjs";
import {
  applyProducts,
  pendingProducts,
  placeOf,
  regenerateProductMap,
  readProducts,
} from "#core/structure/functions/apps-products.function.mjs";
import {
  planFile,
  runStructure,
  structureOptions,
} from "#core/functions/structure-plan.function.mjs";

const layoutFile = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../config/structure/apps-layout.json",
);

/** The layout rules per app (src/config/structure/apps-layout.json). */
export const readLayout = () => JSON.parse(readFileSync(layoutFile, "utf8"));

const committedPlan = (repoRoot) => {
  const file = planFile(repoRoot, "apps");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
};

/** The folder of an app after the products pass (`apps/academorix/cms` to `apps/academorix/cms`; `workers/platform/edge` to `workers/platform/edge`). */
export const placedRel = (name, products = readProducts()) =>
  placeOf(`apps/${name}`, products.placements);

/**
 * The folder the refine stage works in: the unit's own folder while it has not been placed (the refine runs before the products
 * pass, where the units still have the tools of the base layout and an installed `node_modules`), its placed folder after.
 */
export const unitRel = (repoRoot, name, products = readProducts()) =>
  existsSync(join(repoRoot, "apps", name, "package.json"))
    ? `apps/${name}`
    : placedRel(name, products);

/** The fixups of the refine stage with their files where the unit is now (a fixup names a file by the unit's old folder). */
export function refineFixups(layoutApp, rel, name, products = readProducts()) {
  const placed = rel !== `apps/${name}`;
  return (layoutApp?.refineFixups ?? []).map((f) =>
    placed ? { ...f, file: placeOf(f.file, products.placements) } : f,
  );
}

/** Moves plus fixups still to apply, for one app or all. */
export function pendingCount(repoRoot, plan, layout, only) {
  let n = 0;
  for (const [name, entry] of Object.entries(plan.apps)) {
    if (only && name !== only) continue;
    if (!existsSync(join(repoRoot, "apps", name))) continue; // placed in its product folder by the products pass
    n += pendingMoves(repoRoot, name, entry.moves).length;
    n += pendingFixups(repoRoot, layout.apps[name]?.fixups).length;
    n += pendingRegenerations(repoRoot, layout.apps[name]?.regenerate).length;
  }
  // the refine stage: src/ folders, kind suffixes and kebab-case names, in the unit's folder (before it is placed, or after)
  const products = readProducts();
  for (const [name, entry] of Object.entries(plan.apps)) {
    if (only && name !== only) continue;
    const rel = unitRel(repoRoot, name, products);
    if (!existsSync(join(repoRoot, rel))) continue;
    n += pendingMoves(repoRoot, name, entry.refine ?? [], rel).length;
    n += pendingFixups(repoRoot, refineFixups(layout.apps[name], rel, name, products)).length;
    n += pendingRegenerations(repoRoot, layout.apps[name]?.refineRegenerate).length;
  }
  // the products pass (apps-products.json): the units go to their product folders after the layout and the refine above
  if (!only) n += pendingProducts(repoRoot);
  return n;
}

/** What a move could not settle: each line is a fixup to add to apps-layout.json (or a file to read by hand). */
function reportLists(ctx, r) {
  const lists = [
    ["unresolved import in a moved file", r.unresolved],
    ["import that could not be rewritten", r.blocked],
    ["broken import after the move", r.broken],
    ["relative reference with no target", r.missing],
    ["moved file that reads its own folder (check by hand)", r.folderReaders],
    ["names a folder that is gone (add a fixup)", r.staleDirs],
    ["fixup that no longer fits", r.unmatchedFixups],
  ];
  for (const [label, items] of lists) for (const i of items) ctx.io.err(`  ${label}: ${i}`);
}

export default defineCommand({
  group: "structure",
  name: "apps",
  summary:
    "plan and apply the move of every app to the 19 Nov layout (src/<kind>/, tests in __tests__)",
  options: {
    ...structureOptions,
    app: { type: "string", summary: "with --apply: only this app (apps/<name>)" },
    from: {
      type: "string",
      summary:
        "with --plan and --app: plan that app from the files of this commit (the base the restructure started from), replacing its recorded moves",
    },
  },
  run: async (ctx) => {
    const layout = readLayout();
    const only = typeof ctx.options.app === "string" ? ctx.options.app : undefined;
    if (only && !layout.apps[only]) {
      ctx.io.err(`structure apps: no layout for apps/${only}`);
      return 2;
    }
    const from = typeof ctx.options.from === "string" ? ctx.options.from : null;
    if (from !== null && (!only || ctx.options.plan !== true)) {
      ctx.io.err("structure apps: --from needs --plan and --app <name>");
      return 2;
    }
    return runStructure(ctx, {
      area: "apps",
      buildPlan: () =>
        buildAppsPlan(ctx.repoRoot, layout, committedPlan(ctx.repoRoot), {
          from,
          only,
          place: (dir) => unitRel(ctx.repoRoot, dir.slice("apps/".length)),
        }),
      pending: (plan) => pendingCount(ctx.repoRoot, plan, layout, only),
      apply: (plan) => {
        const products = readProducts();
        for (const [name, entry] of Object.entries(plan.apps)) {
          if (only && name !== only) continue;
          if (existsSync(join(ctx.repoRoot, "apps", name))) {
            const r = applyApp({
              repoRoot: ctx.repoRoot,
              name,
              config: layout.apps[name],
              moves: entry.moves,
            });
            ctx.io.out(
              `apps/${name}: ${r.moved} moved, ${r.specifiers} imports, ${r.urls} URLs, ${r.css} CSS paths, ${r.strings} string paths, ${r.fixups} fixups, ${r.regenerated} regenerated`,
            );
            reportLists(ctx, r);
          }
          // the refine stage, right after the layout of the unit: src/ folders (owner rule b), kind suffixes, kebab-case names
          const rel = unitRel(ctx.repoRoot, name, products);
          if (!existsSync(join(ctx.repoRoot, rel))) continue;
          const r = applyApp({
            repoRoot: ctx.repoRoot,
            name,
            rel,
            config: {
              ...layout.apps[name],
              fixups: refineFixups(layout.apps[name], rel, name, products),
              regenerate: layout.apps[name].refineRegenerate ?? [],
            },
            moves: entry.refine ?? [],
            runs: true,
          });
          ctx.io.out(
            `${rel} (refine): ${r.moved} moved, ${r.specifiers} imports, ${r.urls} URLs, ${r.css} CSS paths, ${r.strings} string paths, ${r.fixups} fixups`,
          );
          reportLists(ctx, r);
        }
        // the products pass (apps-products.json): every unit moves to its product folder after the layout and the refine above
        if (!only) {
          const p = applyProducts(ctx.repoRoot);
          ctx.io.out(`products pass: ${p.moved} unit(s) placed, ${p.fixups} fixup(s)`);
          for (const i of p.unmatchedFixups) ctx.io.err(`  fixup that no longer fits: ${i}`);
        }
        // the refine stage moved files: the product map counts them
        regenerateProductMap(ctx.repoRoot);
      },
      summarize: (plan) =>
        Object.entries(plan.apps).map(
          ([name, a]) => `  apps/${name.padEnd(18)} ${String(a.moves.length).padStart(5)} move(s)`,
        ),
    });
  },
});
