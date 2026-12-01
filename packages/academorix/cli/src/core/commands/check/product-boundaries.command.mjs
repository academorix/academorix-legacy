// Academorix file contract:
// Purpose: `academorix check product-boundaries`: fails on a NEW cross-product import (the existing ones are the baseline in .generated/product-boundaries-baseline.json).
// Boundary: reads the tree through the product map; --write rewrites the baseline from the tree (a person's call: it accepts every crossing that exists); nothing else is written.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (section 11), packages/academorix/cli/AGENTS.md
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineCommand } from "#core/functions/define-command.function.mjs";
import {
  BASELINE_PATH,
  boundaryRows,
  compareBoundaries,
  renderBaseline,
} from "#core/structure/functions/product-boundaries.function.mjs";
import { buildMap } from "#core/structure/functions/product-map.function.mjs";

export default defineCommand({
  group: "check",
  name: "product-boundaries",
  summary: "fail on a new cross-product import; the existing ones are the baseline in .generated/",
  options: {
    write: {
      type: "boolean",
      summary: "rewrite the baseline from the tree (accepts every crossing that exists today)",
    },
  },
  run: async (ctx) => {
    const { repoRoot: repo } = ctx;
    const rows = boundaryRows(buildMap(repo).edges);
    const file = join(repo, BASELINE_PATH);
    if (ctx.options.write) {
      writeFileSync(file, renderBaseline(rows));
      ctx.io.out(`wrote ${BASELINE_PATH}: ${rows.length} crossing(s)`);
      return 0;
    }
    const baseline = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    if (!baseline) {
      ctx.io.err(`${BASELINE_PATH} is missing: run academorix check product-boundaries --write`);
      return 1;
    }
    const { added, removed } = compareBoundaries(rows, baseline);
    if (removed.length)
      ctx.io.out(
        `product-boundaries: ${removed.length} baseline crossing(s) no longer exist; run --write to shrink the baseline`,
      );
    if (!added.length) {
      ctx.io.out(
        `product-boundaries: no new cross-product import (${rows.length} in the baseline)`,
      );
      return 0;
    }
    for (const r of added)
      ctx.io.err(
        `new cross-product import: ${r.path}:${r.line} (${r.fromProduct ?? "unplaced"} reaches ${r.toProduct ?? "unplaced"})`,
      );
    ctx.io.err(
      `product-boundaries: ${added.length} new cross-product import(s). Call the other product through its API or an event; if the crossing is intended, a person runs --write.`,
    );
    return 1;
  },
});
