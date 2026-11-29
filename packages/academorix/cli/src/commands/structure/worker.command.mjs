// Academorix file contract:
// Purpose: `academorix structure worker`: plans and applies the move of workers/vision/video-analysis to workers/vision/video-analysis with the Python src layout.
// Boundary: --plan writes .generated/structure/worker.json; --apply moves the files (git mv) and rewrites every live reference; --check fails while moves are pending. Never builds an image or runs a cloud call.
// Runtime: node
// Governing contract: workers/vision/video-analysis/README.md
import { existsSync, readFileSync } from "node:fs";
import { defineCommand } from "../../core/define-command.function.mjs";
import { planFile, runStructure, structureOptions } from "../../core/structure-plan.function.mjs";
import {
  applyWorkerMoves,
  buildWorkerPlan,
  pendingWorker,
  rewriteWorkerReferences,
} from "../../core/structure/worker-move.function.mjs";

export default defineCommand({
  group: "structure",
  name: "worker",
  summary: "plan and apply the move of the video analysis worker to workers/vision/ (src layout)",
  options: { ...structureOptions },
  run: async (ctx) => {
    const file = planFile(ctx.repoRoot, "worker");
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    return runStructure(ctx, {
      area: "worker",
      buildPlan: () => buildWorkerPlan(ctx.repoRoot, committed),
      pending: (plan) => pendingWorker(ctx.repoRoot, plan),
      apply: (plan) => {
        ctx.io.out(`moved ${applyWorkerMoves(ctx.repoRoot, plan)} file(s)`);
        const changed = rewriteWorkerReferences(ctx.repoRoot);
        ctx.io.out(`rewrote ${changed.length} file(s)`);
        for (const u of changed.unmatched) ctx.io.err(`fixup no longer fits: ${u}`);
      },
      summarize: (plan) => [`worker files ${plan.summary.files}, moves ${plan.summary.moved}`],
    });
  },
});
