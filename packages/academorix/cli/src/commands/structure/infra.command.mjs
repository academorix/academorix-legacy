// Academorix file contract:
// Purpose: `academorix structure infra`: plans and applies the infra move (modules, stacks, bootstrap; owner-confirmed tree of 29 Nov), and checks that the resource inventory is unchanged.
// Boundary: --plan writes .generated/structure/infra.json; --apply [--phase modules|stacks|bootstrap|rewrite|all] applies it (git mv and text edits only, never a cloud call); --check fails while moves are pending or the inventory (Terraform addresses, CDK stacks, backend files) differs from the plan.
// Runtime: node
// Governing contract: infra/README.md
import { existsSync, readFileSync } from "node:fs";
import { defineCommand } from "../../core/define-command.function.mjs";
import {
  applyInfraMoves,
  rewriteInfraReferences,
  writeInfraReadmes,
} from "../../core/structure/infra-apply.function.mjs";
import {
  buildInfraPlan,
  checkInventory,
  pendingInfra,
} from "../../core/structure/infra-plan.function.mjs";
import { planFile, runStructure, structureOptions } from "../../core/structure-plan.function.mjs";

export default defineCommand({
  group: "structure",
  name: "infra",
  summary: "plan and apply the infra move (modules, stacks, bootstrap) and check the inventory",
  options: {
    ...structureOptions,
    phase: {
      type: "string",
      summary:
        "with --apply: modules | stacks | bootstrap | rewrite | all (default all); commit between phases",
    },
  },
  run: async (ctx) => {
    const file = planFile(ctx.repoRoot, "infra");
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    if (ctx.options.apply && !ctx.options.replan) {
      if (!committed) {
        ctx.io.err("structure infra: no committed plan; run --plan first");
        return 1;
      }
      const phase = ctx.options.phase ?? "all";
      if (!["modules", "stacks", "bootstrap", "rewrite", "all"].includes(phase)) {
        ctx.io.err(`structure infra: unknown phase ${phase}`);
        return 2;
      }
      for (const group of ["modules", "stacks", "bootstrap"])
        if (phase === group || phase === "all")
          ctx.io.out(
            `${group}: ${applyInfraMoves(ctx.repoRoot, committed, { only: group }).length} file(s) moved`,
          );
      if (phase === "rewrite" || phase === "all") {
        const changed = rewriteInfraReferences(ctx.repoRoot, committed);
        ctx.io.out(`rewrite: ${changed.length} file(s) rewritten`);
        for (const u of changed.unmatched) ctx.io.err(`fixup no longer fits: ${u}`);
        ctx.io.out(`readmes: ${writeInfraReadmes(ctx.repoRoot, committed).length} written`);
      }
      return 0;
    }
    return runStructure(ctx, {
      area: "infra",
      buildPlan: () => buildInfraPlan(ctx.repoRoot, committed),
      pending: (plan) => {
        const moves = pendingInfra(ctx.repoRoot, plan);
        // once everything is moved, the inventory proves nothing changed
        if (moves === 0) {
          const problems = checkInventory(ctx.repoRoot, plan);
          for (const p of problems) ctx.io.err(`infra inventory: ${p}`);
          return problems.length;
        }
        return moves;
      },
      apply: () => {},
      summarize: (plan) => [
        `infra files ${plan.summary.files}, moved ${plan.summary.moved}, unplaced ${plan.summary.unplaced}`,
        ...Object.entries(plan.summary.byGroup).map(([g, n]) => `  ${g.padEnd(10)} ${n}`),
        `terraform roots ${Object.keys(plan.inventory.terraform).length}, CDK stacks ${plan.inventory.cdk.length}`,
      ],
    });
  },
});
