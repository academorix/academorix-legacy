// Academorix file contract:
// Purpose: `academorix structure apps-replay --base <commit>`: proves the apps restructure is reproducible, by replaying `structure apps --apply` on a scratch clone of the base commit and comparing the result with the committed tree.
// Boundary: reads the repository and writes only the scratch clone (a new folder under the OS temp directory, or --scratch), which it removes unless --keep; exit 0 when the replay equals the tip byte for byte, 1 when it differs or the replay itself fails.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (section 4) and packages/academorix/cli/AGENTS.md (structure commands)
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { replayApps } from "#core/structure/functions/apps-replay.function.mjs";

export default defineCommand({
  group: "structure",
  name: "apps-replay",
  summary:
    "replay `structure apps --apply` on a scratch clone of the base commit and prove it equals the committed tree",
  options: {
    base: { type: "string", summary: "the commit the restructure started from (required)" },
    tip: { type: "string", summary: "the commit to compare with (default HEAD)" },
    scratch: {
      type: "string",
      summary:
        "an absolute, new or empty folder for the clone (default: a new folder under the OS temp directory)",
    },
    keep: { type: "boolean", summary: "keep the scratch clone for a look at the differences" },
  },
  run: (ctx) => {
    const base = ctx.options.base;
    if (typeof base !== "string" || base.length === 0) {
      ctx.io.err("structure apps-replay: name the base commit with --base <commit>");
      return 2;
    }
    const scratch =
      typeof ctx.options.scratch === "string"
        ? ctx.options.scratch
        : mkdtempSync(join(tmpdir(), "apps-replay-"));
    const tip = typeof ctx.options.tip === "string" ? ctx.options.tip : "HEAD";
    const r = replayApps({
      repoRoot: ctx.repoRoot,
      baseRef: base,
      tipRef: tip,
      scratch,
      keep: ctx.options.keep === true,
    });
    ctx.io.out(`replay of ${r.base.slice(0, 10)} against ${r.tip.slice(0, 10)}`);
    if (r.code !== 0) {
      ctx.io.err(
        `structure apps --apply failed on the scratch clone (exit ${r.code}):\n${r.output}`,
      );
      return 1;
    }
    if (r.identical) {
      ctx.io.out("replay equals the committed tree: nothing differs");
      return 0;
    }
    ctx.io.err(`${r.differs.length} file(s) differ between the replay and the committed tree:`);
    for (const f of r.differs.slice(0, 100)) ctx.io.err(`  ${f}`);
    if (r.differs.length > 100) ctx.io.err(`  … ${r.differs.length - 100} more`);
    ctx.io.err("record each as a fixup or a regeneration step in apps-layout.json, or fix the tip");
    return 1;
  },
});
