// Academorix file contract:
// Purpose: `academorix structure replay`: applies a structure replay's record (--record, the m1 record by default) for one area and replay step, so a re-run of the Window B m1 replay needs no person to resolve a recorded spot again; with --onto it carries a development range onto a restructured tree through the move map (three-way per file, the rewriter after, development's side where both changed a line).
// Boundary: record mode writes only the files the record names, in the repository the command runs in (idempotent; --check writes nothing and fails while an edit is pending or no longer fits); --onto writes the work tree of the repository it runs in, which must be clean and at the commit named, and a JSON report (--report); never stages, commits or pushes.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands) and apps/academorix/docs/src/internal/standards/repo-layout.md (section 4)
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineCommand } from "../../functions/define-command.function.mjs";
import {
  DEFAULT_STEP,
  M1_RECORD,
  applyRecord,
  recordSteps,
} from "../../structure/functions/replay-record.function.mjs";

/** Prints a record step's outcome; returns the exit code (1 when an edit no longer fits, or with --check while one is pending). */
function reportRecord(ctx, label, r, check) {
  ctx.io.out(
    `${label}: ${r.applied.length} applied, ${r.already.length} already made, ${r.missed.length} no longer fit, ${r.blocks} conflict block(s) resolved`,
  );
  for (const a of r.applied) ctx.io.out(`  ${check ? "pending" : "applied"}: ${a}`);
  for (const m of r.missed) ctx.io.err(`  no longer fits: ${m}`);
  if (r.missed.length) return 1;
  return check && r.applied.length ? 1 : 0;
}

export default defineCommand({
  group: "structure",
  name: "replay",
  summary:
    "apply a structure replay's record (area, step), or carry a development range onto a restructured tree (--onto)",
  options: {
    record: {
      type: "string",
      summary: `the replay record, repo-relative (default ${M1_RECORD}); with --onto, the record whose "transplant" area holds the edits no move map derives (none by default)`,
    },
    area: {
      type: "string",
      summary: "record mode: the area whose edits to apply (cli, services, packages, apps, docs)",
    },
    step: {
      type: "string",
      summary: `record mode: the replay step of the area (default ${DEFAULT_STEP}); --steps lists them`,
    },
    steps: {
      type: "boolean",
      summary: "record mode: list the replay steps the area's record names",
    },
    check: {
      type: "boolean",
      summary: "record mode: write nothing; exit 1 while an edit is pending or no longer fits",
    },
    onto: {
      type: "string",
      summary: "transplant mode: the restructured commit the work tree is at (the m1 tip)",
    },
    from: {
      type: "string",
      summary: "transplant mode: the development commit the range starts at",
    },
    to: { type: "string", summary: "transplant mode: the development commit the range ends at" },
    map: {
      type: "string",
      summary:
        "transplant mode: the restructured commit whose moves make the map (default --onto; a second run names the first's --onto)",
    },
    report: {
      type: "string",
      summary:
        "transplant mode: write the JSON report (every file, every both-changed spot) to this path",
    },
  },
  run: async (ctx) => {
    const o = ctx.options;
    if (typeof o.onto === "string") {
      for (const k of ["from", "to"])
        if (typeof o[k] !== "string" || o[k] === "") {
          ctx.io.err(`structure replay --onto: name --${k} <commit>`);
          return 2;
        }
      // the transplant loads the move engine (TypeScript): record mode never needs it
      const { transplant } = await import("../../structure/functions/replay-onto.function.mjs");
      const r = transplant({
        repoRoot: ctx.repoRoot,
        onto: o.onto,
        from: o.from,
        to: o.to,
        mapRef: typeof o.map === "string" ? o.map : o.onto,
        record:
          typeof o.record === "string"
            ? JSON.parse(readFileSync(resolve(ctx.repoRoot, o.record), "utf8"))
            : null,
      });
      if (typeof o.report === "string")
        writeFileSync(resolve(o.report), `${JSON.stringify(r, null, 2)}\n`);
      ctx.io.out(
        `carried ${r.summary.files} file(s) of ${o.from.slice(0, 10)}..${o.to.slice(0, 10)}: ${r.summary.written} written, ${r.summary.unchanged} already there, ${r.summary.deleted} deleted, ${r.summary.added} added, ${r.summary.bothChanged} both-changed spot(s) in ${r.summary.bothChangedFiles} file(s), ${r.summary.repointed} path(s) re-pointed before the merge, ${r.summary.rewritten} rewrite(s) after it, ${r.record.applied.length} record edit(s) applied, ${r.record.already.length} already made`,
      );
      for (const m of r.missing) ctx.io.err(`  not carried: ${m}`);
      for (const s of r.stale)
        ctx.io.err(`  stale path on a line the transplant brought: ${s.file}:${s.line}: ${s.spec}`);
      for (const l of r.leftovers)
        ctx.io.err(
          `  removed by development, still in a file the restructure made: ${l.file}:${l.line} (from ${l.path}): ${l.text.slice(0, 100)}`,
        );
      for (const m of r.record.missed) ctx.io.err(`  record edit no longer fits: ${m}`);
      return r.missing.length || r.stale.length || r.leftovers.length || r.record.missed.length
        ? 1
        : 0;
    }
    const area = o.area;
    if (typeof area !== "string" || area === "") {
      ctx.io.err(
        "structure replay: name the area with --area <area> (or carry a range with --onto)",
      );
      return 2;
    }
    const file = typeof o.record === "string" ? o.record : M1_RECORD;
    const record = JSON.parse(readFileSync(resolve(ctx.repoRoot, file), "utf8"));
    if (o.steps === true) {
      for (const s of recordSteps(record, area)) ctx.io.out(s);
      return 0;
    }
    const step = typeof o.step === "string" ? o.step : DEFAULT_STEP;
    const check = o.check === true;
    const r = applyRecord({ repoRoot: ctx.repoRoot, record, area, step, dryRun: check });
    return reportRecord(ctx, `${area} ${step}`, r, check);
  },
});
