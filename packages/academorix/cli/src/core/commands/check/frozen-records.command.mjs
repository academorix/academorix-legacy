// Academorix file contract:
// Purpose: `academorix check frozen-records`: fails on a byte change to, or the removal of, an applied migration or a published legal record file (pinned by SHA-256 in .generated/frozen-records.sha256); new files pass and are pinned with --write (ACA-2958 C4).
// Boundary: reads the tree and the base revision's manifest (read-only git); --write rewrites the manifest, adding new files only (it refuses while a pinned file is changed or missing).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runFrozenRecords } from "../../scripts/check/check-frozen-records.script.mjs";

export default defineCommand({
  group: "check",
  name: "frozen-records",
  summary:
    "fail on a byte change to an applied migration or a published legal record (pinned in .generated/frozen-records.sha256)",
  options: {
    write: {
      type: "boolean",
      summary: "pin the new files (never re-pins a changed or missing one)",
    },
    base: {
      type: "string",
      summary:
        "the revision whose pins must survive (default: $FROZEN_RECORDS_BASE, $MIGRATION_ORDER_BASE, origin/development, development)",
    },
  },
  run: async (ctx) => {
    const r = runFrozenRecords({
      root: ctx.repoRoot,
      write: Boolean(ctx.options.write),
      base: ctx.options.base,
    });
    for (const l of r.lines) (r.code ? ctx.io.err : ctx.io.out)(l);
    return r.code;
  },
});
