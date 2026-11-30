// Academorix file contract:
// Purpose: the one --plan / --apply / --check protocol every `academorix structure <area>` migration follows, so each bulk change is an idempotent, replayable command.
// Boundary: writes only .generated/structure/<area>.json (plan) and whatever the area's apply() writes; a changed plan is refused on --apply unless --replan.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Options every structure command declares. */
export const structureOptions = {
  plan: {
    type: "boolean",
    summary: "write the reviewable map to .generated/structure/<area>.json",
  },
  apply: {
    type: "boolean",
    summary: "apply the committed map (refuses if the tree moved on; add --replan)",
  },
  check: {
    type: "boolean",
    summary: "exit 1 while the tree differs from the committed map or moves are pending",
  },
  replan: {
    type: "boolean",
    summary: "with --apply: rebuild the map from the current tree first (newer base)",
  },
};

/** Stable JSON: keys in insertion order, two-space indent, trailing newline. */
export const toJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

export const planFile = (repoRoot, area) =>
  join(repoRoot, ".generated", "structure", `${area}.json`);

/**
 * @param {import("../../contracts/command.contract.mjs").CommandContext} ctx
 * @param {{ area: string, buildPlan: () => Promise<object> | object, summarize?: (plan: object) => string[], pending: (plan: object) => number, apply: (plan: object) => Promise<void> | void, reportOnCheck?: boolean }} area
 * @returns {Promise<number>} exit code
 */
export async function runStructure(ctx, area) {
  const { plan: wantPlan, apply: wantApply, check, replan } = ctx.options;
  const modes = [wantPlan, wantApply, check].filter(Boolean).length;
  if (modes !== 1) {
    ctx.io.err(`structure ${area.area}: give exactly one of --plan, --apply, --check`);
    return 2;
  }
  const file = planFile(ctx.repoRoot, area.area);
  const fresh = await area.buildPlan();
  const freshJson = toJson(fresh);
  const committed = existsSync(file) ? readFileSync(file, "utf8") : null;
  const say = (plan) => (area.summarize ? area.summarize(plan) : []).forEach((l) => ctx.io.out(l));

  if (wantPlan) {
    mkdirSync(dirname(file), { recursive: true });
    if (committed !== freshJson) writeFileSync(file, freshJson);
    ctx.io.out(`${committed === freshJson ? "plan unchanged" : "plan written"}: ${file}`);
    say(fresh);
    return 0;
  }
  if (check) {
    const stale = committed !== freshJson;
    const pending = area.pending(fresh);
    if (area.reportOnCheck) say(fresh);
    if (stale) ctx.io.err(`${area.area}: committed map differs from the tree (run --plan)`);
    if (pending) ctx.io.err(`${area.area}: ${pending} change(s) still to apply`);
    return stale || pending ? 1 : 0;
  }
  // --apply
  let plan = fresh;
  if (!replan) {
    if (committed === null) {
      ctx.io.err(`${area.area}: no committed map; run --plan first (or --apply --replan)`);
      return 1;
    }
    if (committed !== freshJson && area.pending(JSON.parse(committed)) > 0) {
      ctx.io.err(
        `${area.area}: the tree moved on since the committed map; review with --plan or add --replan`,
      );
      return 1;
    }
    plan = JSON.parse(committed);
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, freshJson);
  }
  if (area.pending(plan) === 0) {
    ctx.io.out(`${area.area}: nothing to apply (already in place)`);
    return 0;
  }
  await area.apply(plan);
  ctx.io.out(`${area.area}: applied`);
  say(plan);
  return 0;
}
