// Academorix file contract:
// Purpose: `academorix structure window-c`: the re-runnable Window C script (ACA-2975). It generates the old -> new map from the tree it runs on and applies it idempotently.
// Boundary: --plan prints the map and a summary and writes nothing (add --write to commit it to .generated/structure/window-c-map.json); --apply applies the committed map (refused when the tree moved on, unless --replan) and fails if an Encore resource name would change; --check exits 1 while anything is left to apply; --gated also runs the steps held for the Encore pilot.
// Runtime: node
// Governing contract: the Window C ADR (FINAL GROUPING), packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { defineCommand } from "../../functions/define-command.function.mjs";
import { planFile, toJson } from "../../functions/structure-plan.function.mjs";
import {
  AREA,
  PHASES,
  applyWindowCPlan,
  buildWindowCPlan,
  carveOutReport,
  pendingCount,
  treeAfter,
} from "../../structure/functions/window-c.function.mjs";

/** The summary lines of a plan. */
export function summaryLines(plan) {
  const s = plan.summary;
  return [
    `moves: ${s.apps} app(s), ${s.packages} package(s), ${s.services} service(s), ${s.workers} worker(s); ${s.gated} held for the Encore pilot; ${s.leaves} leave the repo`,
    `renames: ${s.encoreRenames} Encore service(s), ${s.packageRenames} package(s)`,
    `unplaced ${s.unplaced}, conflicts ${s.conflicts}`,
    ...plan.unplaced.map((u) => `  no rule: ${u}`),
    ...plan.conflicts.map((c) => `  conflict: ${c}`),
  ];
}

/** The map lines of a plan: every move and rename, one per line. */
export function mapLines(plan) {
  return [
    ...plan.units.map((u) => `${u.kind.padEnd(8)} ${u.from} -> ${u.to}`),
    ...plan.gated.map((u) => `held     ${u.from} -> ${u.to} (${u.gate})`),
    ...plan.leaves.map((l) => `leaves   ${l.from} -> ${l.to}`),
    ...plan.encoreRenames.map(
      (r) => `encore   ${r.from} -> ${r.to} (client ${r.clientFrom} -> ${r.clientTo})`,
    ),
    ...plan.packageRenames.map((r) => `package  ${r.from} -> ${r.to}`),
    ...plan.subscriptions.map(
      (x) => `subscription ${x.subscription} (service ${x.service}): kept, forced ${x.forced}`,
    ),
  ];
}

export default defineCommand({
  group: "structure",
  name: "window-c",
  summary:
    "plan and apply Window C (ACA-2975): services/platform + services/<product>/<area>, apps and packages by product, packages/shared, # imports",
  options: {
    plan: { type: "boolean", summary: "print the map generated from this tree (writes nothing)" },
    write: {
      type: "boolean",
      summary: "with --plan: write the map to .generated/structure/window-c-map.json",
    },
    apply: { type: "boolean", summary: "apply the committed map (idempotent)" },
    check: {
      type: "boolean",
      summary: "exit 1 while the tree differs from the committed map or steps are pending",
    },
    replan: { type: "boolean", summary: "with --apply: rebuild the map from this tree first" },
    gated: {
      type: "boolean",
      summary: "with --apply/--check: also the steps held for the Encore pilot",
    },
    phase: { type: "string", summary: `with --apply: ${PHASES.join(" | ")} | all (default all)` },
    report: {
      type: "boolean",
      summary: "with --plan: also print the carve-out report (import and call graph)",
    },
    template: {
      type: "string",
      summary:
        "with --apply/--check: a Stackra template checkout to copy .oxfmtrc.jsonc and lefthook.yml from (read-only)",
    },
  },
  run: (ctx) => {
    const { repoRoot: repo, options: o } = ctx;
    const modes = [o.plan, o.apply, o.check].filter(Boolean).length;
    if (modes !== 1) {
      ctx.io.err("structure window-c: give exactly one of --plan, --apply, --check");
      return 2;
    }
    const phase = o.phase ?? "all";
    if (phase !== "all" && !PHASES.includes(phase)) {
      ctx.io.err(`structure window-c: unknown phase ${phase}`);
      return 2;
    }
    const file = planFile(repo, AREA);
    const committedText = existsSync(file) ? readFileSync(file, "utf8") : null;
    const committed = committedText ? JSON.parse(committedText) : null;
    const fresh = buildWindowCPlan(repo, committed);
    const freshText = toJson(fresh);
    const includeGated = Boolean(o.gated);
    const template = typeof o.template === "string" && o.template ? o.template : null;

    if (o.plan) {
      for (const l of mapLines(fresh)) ctx.io.out(l);
      for (const l of summaryLines(fresh)) ctx.io.out(l);
      if (o.report) {
        ctx.io.out("tree after (two levels):");
        for (const d of treeAfter(repo, fresh)) ctx.io.out(`  ${d}`);
        ctx.io.out(JSON.stringify(carveOutReport(repo, fresh), null, 2));
      }
      if (o.write) {
        mkdirSync(dirname(file), { recursive: true });
        if (committedText !== freshText) writeFileSync(file, freshText);
        ctx.io.out(`${committedText === freshText ? "map unchanged" : "map written"}: ${file}`);
      }
      return 0;
    }
    if (o.check) {
      const stale = committedText !== freshText;
      const pending = pendingCount(repo, fresh, { includeGated, template });
      if (stale)
        ctx.io.err(`${AREA}: the committed map differs from the tree (run --plan --write)`);
      if (pending) ctx.io.err(`${AREA}: ${pending} step(s) still to apply`);
      return stale || pending ? 1 : 0;
    }
    let plan = committed;
    if (o.replan || !committed) {
      if (!o.replan) {
        ctx.io.err(`${AREA}: no committed map; run --plan --write first (or --apply --replan)`);
        return 1;
      }
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, freshText);
      plan = fresh;
    } else if (committedText !== freshText) {
      // same moves on a newer base: apply the fresh plan, so the resource snapshot is this tree's
      const sameMoves = toJson(committed.units) === toJson(fresh.units);
      if (!sameMoves && pendingCount(repo, committed, { includeGated }) > 0) {
        ctx.io.err(
          `${AREA}: the tree moved on since the committed map; review with --plan or add --replan`,
        );
        return 1;
      }
      if (sameMoves) plan = fresh;
    }
    let result;
    try {
      result = applyWindowCPlan(repo, plan, { phase, includeGated, template });
    } catch (error) {
      ctx.io.err(String(error.message ?? error));
      return 1;
    }
    for (const [name, r] of Object.entries(result)) {
      if (name === "template" && r === null)
        ctx.io.err(
          "template: skipped (pass --template <Stackra template checkout> to copy .oxfmtrc.jsonc and lefthook.yml)",
        );
      else if (r === null || (Array.isArray(r) && !r.length) || r === false)
        ctx.io.out(`${name}: nothing to apply (already in place)`);
      else if (Array.isArray(r)) ctx.io.out(`${name}: ${r.length} file(s)`);
      else if (r === true) ctx.io.out(`${name}: added`);
      else if (name === "units")
        ctx.io.out(`units: ${r.moved} moved, ${r.rewritten.length} file(s) rewritten`);
      else if (name === "imports") {
        ctx.io.out(
          `imports: ${r.manifests.length} manifest(s), ${r.rewritten.length} file(s) rewritten, ${r.unresolved.length} climbing import(s) left`,
        );
        for (const u of r.unresolved) ctx.io.err(`climbing import left: ${u}`);
      }
    }
    ctx.io.out(`${AREA}: applied; Encore resource names unchanged`);
    return 0;
  },
});
