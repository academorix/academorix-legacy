// Academorix file contract:
// Purpose: `academorix structure stale`: the live references to a path a move has taken away (the stale-path rule of `structure check --strict`), listed, or rewritten to where each path is now with --write.
// Boundary: edits only through repairStaleReferences (stale-paths.function.mjs), so a path registry, the structure toolbox, an installed skill or a frozen text (an ADR, a policy, a migration) is never touched; --under limits it to the files under the given folders; it formats nothing (run oxfmt on the files it prints).
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 9), ACA-2841 (CTO ruling 30 Nov: the live references are rewritten by repairStaleReferences, the frozen texts stay as written)
import { defineCommand } from "../../functions/define-command.function.mjs";
import { repairStale } from "../../structure/functions/services-products.function.mjs";

/** The folders a run reads: every tracked file, or the comma-separated folders of --under. */
export const underOf = (value) =>
  typeof value === "string" && value.trim()
    ? value
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean)
    : [""];

export default defineCommand({
  group: "structure",
  name: "stale",
  summary:
    "list (or with --write rewrite) every live reference to a path a move has taken away; frozen texts stay as written",
  options: {
    write: { type: "boolean", summary: "rewrite each stale reference to where its path is now" },
    under: {
      type: "string",
      summary: "only the files under these folders (comma-separated repository paths)",
    },
  },
  run: (ctx) => {
    const under = underOf(ctx.options.under);
    const write = ctx.options.write === true;
    const changed = repairStale(ctx.repoRoot, { under, dryRun: !write });
    for (const path of changed) ctx.io.out(path);
    ctx.io.out(
      `structure stale: ${changed.length} file(s) ${write ? "rewritten" : "with a stale reference (run with --write)"}`,
    );
    return write || changed.length === 0 ? 0 : 1;
  },
});
