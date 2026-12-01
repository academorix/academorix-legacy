// Academorix file contract:
// Purpose: `academorix structure services`: plans and applies the services layout (root = encore.service.ts, AGENTS.md, README.md, src/; src/infra, src/database, src/modules/<module>/<kind>, src/__tests__) for every Encore service.
// Boundary: --plan writes .generated/structure/services.json (a closed record once the services products pass has its plan); --apply [--phase moves|alias|all] [--service <domain/name,…>] applies the committed plan (idempotent); --check fails while anything is left to apply; --resources before|after writes the resource-name inventory (keyed by service name, so it survives a move between folders) that proves no resource name changed.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 3), packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineCommand } from "../../functions/define-command.function.mjs";
import {
  applyLibAlias,
  pendingLibAlias,
} from "../../structure/functions/services-lib-alias.function.mjs";
import {
  applyServicesMove,
  moveTable,
  pendingServiceMoves,
  rewritePathStrings,
} from "../../structure/functions/services-apply.function.mjs";
import {
  applyDatabaseSplit,
  databaseForm,
  pendingDatabaseSplit,
} from "../../structure/functions/services-infra.function.mjs";
import {
  applyInfraExtraction,
  pendingInfraExtraction,
} from "../../structure/functions/services-infra-extract.function.mjs";
import {
  buildServicesPlan,
  flatServices,
} from "../../structure/functions/services-plan.function.mjs";
import {
  resourceInventory,
  toJsonText,
} from "../../structure/functions/services-resources.function.mjs";
import {
  planFile,
  runStructure,
  structureOptions,
} from "../../functions/structure-plan.function.mjs";

/** The fresh plan plus the moves of the committed plan that are already applied, so a partly applied tree keeps its record. */
export function mergeApplied(repo, fresh, committed) {
  if (!committed) return fresh;
  const byService = new Map(fresh.services.map((s) => [s.service, s]));
  for (const old of committed.services) {
    const done = old.moves.filter(
      ([from, to]) =>
        !existsSync(join(repo, "services", old.service, from)) &&
        existsSync(join(repo, "services", old.service, to)),
    );
    const cur = byService.get(old.service);
    if (!cur) {
      byService.set(old.service, { ...old, moves: done });
      continue;
    }
    const have = new Set(cur.moves.map(([f]) => f));
    cur.moves = [...done.filter(([f]) => !have.has(f)), ...cur.moves].sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    cur.modules = old.modules;
    cur.notes = old.notes;
  }
  const services = [...byService.values()].sort((a, b) => a.service.localeCompare(b.service));
  return {
    ...fresh,
    summary: { ...fresh.summary, moves: services.reduce((n, s) => n + s.moves.length, 0) },
    services,
  };
}

export default defineCommand({
  group: "structure",
  name: "services",
  summary:
    "plan and apply the services layout: src/infra, src/database, src/modules/<module>/<kind>, src/__tests__",
  options: {
    ...structureOptions,
    phase: {
      type: "string",
      summary:
        "with --apply: moves | alias | strings | infra | all (default all); commit between phases",
    },
    service: {
      type: "string",
      summary: "with --apply: only these services, comma separated (domain/name)",
    },
    resources: {
      type: "string",
      summary: "before | after: write .generated/structure/services-resources.<which>.json",
    },
  },
  run: async (ctx) => {
    const { repoRoot: repo } = ctx;
    if (ctx.options.resources) {
      const which = ctx.options.resources;
      if (!["before", "after"].includes(which)) {
        ctx.io.err("structure services: --resources takes before or after");
        return 2;
      }
      const file = join(repo, ".generated/structure", `services-resources.${which}.json`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, toJsonText(resourceInventory(repo, { byName: true })));
      ctx.io.out(`resource inventory written: ${file}`);
      return 0;
    }
    const file = planFile(repo, "services");
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    if (ctx.options.apply && !ctx.options.replan) {
      if (!committed) {
        ctx.io.err("structure services: no committed plan; run --plan first");
        return 1;
      }
      const phase = ctx.options.phase ?? "all";
      if (!["moves", "alias", "strings", "infra", "all"].includes(phase)) {
        ctx.io.err(`structure services: unknown phase ${phase}`);
        return 2;
      }
      const only = ctx.options.service ? String(ctx.options.service).split(",") : undefined;
      if (phase === "moves" || phase === "all") {
        const left = pendingServiceMoves(repo, committed).filter(
          (m) => !only || only.includes(m.service),
        );
        if (left.length) {
          const r = applyServicesMove(repo, committed, only);
          ctx.io.out(
            `moves: ${r.summary.moved} file(s) moved, ${r.summary.specifiersRewritten} specifier(s) rewritten`,
          );
          ctx.io.out(`path strings: ${r.strings.length} file(s) outside services rewritten`);
          for (const b of r.broken) ctx.io.err(`does not resolve: ${b}`);
          for (const f of r.folderReaders) ctx.io.out(`folder reader (check it): ${f}`);
        } else ctx.io.out("moves: nothing to apply (already in place)");
      }
      if (phase === "strings" || phase === "all") {
        const changed = rewritePathStrings(repo, moveTable(committed, only));
        ctx.io.out(`strings: ${changed.length} file(s) rewritten`);
        for (const f of changed) ctx.io.out(`  ${f}`);
      }
      if (phase === "infra" || phase === "all") {
        const changed = applyDatabaseSplit(repo);
        ctx.io.out(
          `infra: ${changed.length} database declaration(s) moved beside their migrations`,
        );
        const gathered = applyInfraExtraction(repo);
        ctx.io.out(
          `infra: cron jobs, buckets and secrets gathered in src/infra for ${gathered.length} service(s)`,
        );
      }
      if (phase === "alias" || phase === "all") {
        const changed = applyLibAlias(repo);
        ctx.io.out(`alias: ${changed.length} file(s) rewritten to #lib/*`);
      }
      return 0;
    }
    return runStructure(ctx, {
      area: "services",
      reportOnCheck: true,
      // once the products pass has its committed plan, the layout plan is a closed record (its keys are the folders before the products pass)
      buildPlan: () =>
        committed && existsSync(planFile(repo, "services-products"))
          ? committed
          : mergeApplied(repo, buildServicesPlan(repo), committed),
      pending: (plan) =>
        pendingServiceMoves(repo, plan).length +
        pendingLibAlias(repo) +
        pendingDatabaseSplit(repo) +
        pendingInfraExtraction(repo) +
        databaseForm(repo).length +
        flatServices(repo).length,
      apply: () => {},
      summarize: (plan) => {
        const flat = flatServices(repo);
        const form = databaseForm(repo);
        return [
          `services ${plan.summary.services}, moves ${plan.summary.moves}, undecided ${plan.summary.undecided}`,
          `flat: ${flat.length} of ${plan.summary.services}${flat.length ? ` (${flat.map((f) => f.service).join(", ")})` : ""}`,
          `database form: ${form.length} finding(s)`,
          ...form.slice(0, 20).map((f) => `  ${f.path}: ${f.message}`),
        ];
      },
    });
  },
});
