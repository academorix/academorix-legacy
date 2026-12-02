// Academorix file contract:
// Purpose: `academorix check contribution-boundaries` (ADR 0084 section 7): fails on a NEW contribution-boundary finding or a count above the baseline in .generated/contribution-boundaries-baseline.json (today's central lists, imports and catalogues); reports the ones that went down.
// Boundary: reads the tree; --update-baseline rewrites the baseline from the tree (a person's call, in the commit that lowers a count); nothing else is written.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md (section 7), packages/academorix/cli/AGENTS.md
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BASELINE_PATH,
  collect,
  compareBaseline,
  renderBaseline,
} from "../../check/functions/contribution-boundaries.function.mjs";
import { defineCommand } from "../../functions/define-command.function.mjs";

export default defineCommand({
  group: "check",
  name: "contribution-boundaries",
  summary:
    "fail on a new central-list entry, module-internal import, duplicate id or undeclared catalogue (ADR 0084)",
  options: {
    "update-baseline": {
      type: "boolean",
      summary: "rewrite the baseline from the tree (in the commit that lowers a count)",
    },
  },
  run: async (ctx) => {
    const { repoRoot: repo, io } = ctx;
    const rows = collect(repo);
    const file = join(repo, BASELINE_PATH);
    if (ctx.options["update-baseline"]) {
      writeFileSync(file, renderBaseline(rows));
      io.out(`wrote ${BASELINE_PATH}: ${rows.length} finding(s)`);
      return 0;
    }
    if (!existsSync(file)) {
      io.err(
        `${BASELINE_PATH} is missing: run academorix check contribution-boundaries --update-baseline`,
      );
      return 1;
    }
    const { added, grown, shrunk } = compareBaseline(rows, JSON.parse(readFileSync(file, "utf8")));
    for (const r of shrunk)
      io.out(
        `contribution-boundaries: ${r.rule} ${r.path} ${r.detail}: ${r.was} -> ${r.count}; lower the baseline with --update-baseline`,
      );
    for (const r of added)
      io.err(`new ${r.rule}: ${r.path}${r.line ? `:${r.line}` : ""} ${r.detail}`);
    for (const r of grown)
      io.err(`${r.rule}: ${r.path} ${r.detail}: ${r.count}, the baseline allows ${r.was}`);
    if (added.length || grown.length) {
      io.err(
        `contribution-boundaries: ${added.length + grown.length} new finding(s). Declare the item in its owning module (ADR 0084 section 2); the baseline only shrinks.`,
      );
      return 1;
    }
    io.out(`contribution-boundaries: no new finding (${rows.length} in the baseline)`);
    return 0;
  },
});
