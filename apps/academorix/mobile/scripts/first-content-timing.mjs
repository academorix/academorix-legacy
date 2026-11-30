#!/usr/bin/env node
/**
 * First-content timing (spec 050, task 16.14): reads the JUnit reports of the Maestro timing
 * flows (`.maestro/timing/`), writes a table to the CI summary and warns above the budget.
 *
 *   node apps/academorix/mobile/scripts/first-content-timing.mjs <dir-with-report.xml-files> [budgetMs]
 *
 * A flow counts when its name starts with "first content" (e.g. "first content — Today").
 * shortcut: the time is Maestro's per-flow JUnit time, so it includes Maestro's own command
 * overhead (an upper bound on the real launch → content time); measure in-app with a
 * performance mark if the alert fires often while the app feels fast.
 */
import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const BUDGET_MS = 1500;

const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** `{ name, ms, ok }` for every "first content" test case in a JUnit XML string. */
export function parseTimings(xml) {
  const rows = [];
  for (const m of xml.matchAll(/<testcase\b[^>]*?(\/>|>[\s\S]*?<\/testcase>)/g)) {
    const tag = m[0];
    const name = attr(tag, "name") ?? "";
    const seconds = Number(attr(tag, "time"));
    if (!/^first content/i.test(name) || !Number.isFinite(seconds)) continue;
    const failed = /<(failure|error)\b/.test(tag) || /status="(ERROR|FAILURE)"/i.test(tag);
    rows.push({ name, ms: Math.round(seconds * 1000), ok: !failed });
  }
  return rows;
}

/** The summary markdown and the GitHub warning lines for `rows` against `budgetMs`. */
export function summarize(rows, budgetMs = BUDGET_MS) {
  const verdict = (r) => (!r.ok ? "failed" : r.ms > budgetMs ? "over budget" : "ok");
  const lines = [
    `### First content (budget ${(budgetMs / 1000).toFixed(1)} s)`,
    "",
    "| Screen | Time | Result |",
    "| --- | --- | --- |",
    ...rows.map(
      (r) =>
        `| ${r.name.replace(/^first content\W*/i, "")} | ${(r.ms / 1000).toFixed(2)} s | ${verdict(r)} |`,
    ),
  ];
  if (!rows.length) lines.push("| (no timing flows ran) | | |");
  const warnings = rows
    .filter((r) => verdict(r) !== "ok")
    .map((r) =>
      r.ok
        ? `::warning::${r.name} took ${(r.ms / 1000).toFixed(2)} s (budget ${(budgetMs / 1000).toFixed(1)} s)`
        : `::warning::${r.name} did not reach its first content`,
    );
  return { markdown: `${lines.join("\n")}\n`, warnings };
}

function reportsUnder(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) return reportsUnder(p);
    return entry.endsWith(".xml") ? [p] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, budget] = process.argv.slice(2);
  if (!dir) {
    console.error("usage: first-content-timing.mjs <report-dir> [budgetMs]");
    process.exit(2);
  }
  const rows = reportsUnder(dir).flatMap((f) => parseTimings(readFileSync(f, "utf8")));
  const { markdown, warnings } = summarize(rows, budget ? Number(budget) : BUDGET_MS);
  console.log(markdown);
  for (const w of warnings) console.log(w);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
}
