#!/usr/bin/env node
/*
 * Platform rules for the console (spec 051 D15, plan §98–100), as a gate:
 *
 *   table   a hand-built HeroUI `Table` or raw `<table>` outside the shared tables → use
 *           ResourceTable (a list of records) or SummaryTable (read-only figures)
 *   toast   `toast` imported from @heroui/react outside platform/notify → use notify
 *   hex     a hex colour literal in a .tsx file → use theme tokens
 *   fetch   a direct `fetch(` in a screen → use @academorix/api/react hooks
 *
 * The only exceptions are the allowed paths listed below, and the data-entry tables of
 * apps/academorix/docs/src/internal/standards/ui.md 5g.7 (ACA-776 follow-up, CTO 30 Nov): a file listed in `dataEntry` may use
 * the HeroUI `Table` only between a begin and an end data-entry marker (block comments reading
 * `check-platform: data-entry-table begin` / `… end`, written `{/* … *\/}` inside JSX). Everywhere
 * else in that file the table rule still holds: a HeroUI `Table` outside the marked region, a raw
 * `<table>` anywhere, a renamed `Table` import or an unpaired marker fails, and a marker in any
 * other file fails too, so the exemption stays the size of the one table. Any offender fails
 * `pnpm --filter @academorix/console lint`.
 *
 *   node scripts/check-platform.mjs            (part of `pnpm lint`)
 *
 * `findPlatformProblems` is the whole check for one file, exported for scripts/check-platform.test.mjs.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const allowed = {
  // table: shared table components and chart companions
  table: [
    // why: resource tables (ResourceTable)
    "src/components/dashboard/crud/",
    // why: summary/aggregate tables (SummaryTable)
    "src/components/platform/summary-table.tsx",
    // Chart companions: the "show as table" data behind a chart, laid out by the chart itself.
    "src/components/dashboard/footbar/charts.tsx",
    "src/components/dashboard/reports/report-charts.tsx",
    "src/components/dashboard/player-card/attribute-radar.tsx",
    // Data entry and switch matrices: the cells are inputs / toggles, not figures.
    // The test-results grid is still a raw <table> with no 5g.7 key handling; it can't take the
    // data-entry marker (5g.7 never allows a raw table) until it moves to the HeroUI Table pattern.
    "src/components/dashboard/development/performance-view.tsx",
    "src/components/dashboard/notifications/settings-page.tsx",
    "src/components/dashboard/my-notifications-view.tsx",
    // Branch rows that expand into a teams sub-table (#59); neither shared table expands rows.
    "src/components/dashboard/structure-view.tsx",
  ],
  // toast: notification provider layer
  toast: [
    // why: platform notification primitive
    "src/components/platform/notify.ts",
    // why: Refine integration layer
    "src/components/dashboard/refine/notification-provider.tsx",
  ],
  // Charts, the Studio canvas and theming/branding surfaces show colour values as data: an
  // academy's chosen brand colour, a palette preview, a swatch. That's content, not chrome.
  // hex: colour values as data/content
  hex: [
    // why: the Studio canvas draws pitch, kit and paint colours as content (board, surface,
    // paint swatches); the rest of the Studio chrome uses tokens like every other screen.
    "src/components/studio/board-canvas.tsx",
    "src/components/studio/board-toolbar.tsx",
    "src/components/studio/surface-svg.tsx",
    // why: branding/theming settings
    "src/components/dashboard/settings/branding-page.tsx",
    "src/components/dashboard/settings/branding-editor/",
    "src/components/onboarding/academy-journey.tsx",
    // Third-party brand marks (Google's "G"): the provider's own colours, never themed.
    // why: third-party social auth icons with fixed brand colours
    "src/components/auth/social-icons.tsx",
  ],
  // fetch: API client layer
  fetch: [
    // why: low-level API client infrastructure
    "src/functions/",
  ],
};

/**
 * Files whose data-entry table (apps/academorix/docs/src/internal/standards/ui.md 5g.7) sits between data-entry markers. Only
 * the marked region is exempt from the table rule; exact paths, never a folder.
 */
export const dataEntry = [
  // The Shop's stocktake count sheet (ACA-776).
  "src/components/dashboard/inventory/stocktakes-view.tsx",
];

const MARKER = /\/\*\s*check-platform:\s*data-entry-table\s+(begin|end)\s*\*\//g;
const HEROUI_TABLE_IMPORT = /import\s*\{[^}]*\bTable\b[^}]*\}\s*from\s*["']@heroui\/react["']/s;
const RENAMED_TABLE_IMPORT =
  /import\s*\{[^}]*\bTable\s+as\s+\w+[^}]*\}\s*from\s*["']@heroui\/react["']/s;
const RAW_TABLE = /<table[\s>]/;
const HEROUI_TABLE_USE = /<\/?Table[\s.>/]|(?<![\w.])Table\.[A-Z]/;

const rules = {
  table: (s) => HEROUI_TABLE_IMPORT.test(s) || RAW_TABLE.test(s),
  toast: (s) => /import\s*\{[^}]*\btoast\b[^}]*\}\s*from\s*["']@heroui\/react["']/s.test(s),
  hex: (s) =>
    /(?<![\w&])#[0-9a-fA-F]{6}\b|(?<![\w&])#[0-9a-fA-F]{3}\b(?![\w-])/.test(
      s.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""),
    ),
  fetch: (s) => /(?<![\w.])fetch\(/.test(s),
};

/**
 * Splits a file into its marked data-entry regions and the text outside them.
 *
 * @param text - The file's source.
 * @returns `inside` (each marked region's text), `outside` (the rest, markers removed) and
 *   `errors` (an unpaired or nested marker; when there is one, the whole file counts as outside).
 */
export function splitDataEntryRegions(text) {
  const inside = [];
  const outside = [];
  const errors = [];
  let from = 0;
  let open = -1;
  for (const m of text.matchAll(MARKER)) {
    if (m[1] === "begin") {
      if (open >= 0) errors.push("a data-entry-table begin marker inside another region");
      else {
        outside.push(text.slice(from, m.index));
        open = m.index + m[0].length;
      }
    } else if (open < 0) errors.push("a data-entry-table end marker without a begin");
    else {
      inside.push(text.slice(open, m.index));
      from = m.index + m[0].length;
      open = -1;
    }
  }
  if (open >= 0) errors.push("a data-entry-table begin marker without an end");
  if (errors.length) return { inside: [], outside: text, errors };
  outside.push(text.slice(from));
  return { inside, outside: outside.join("\n"), errors };
}

/** Table-rule problems for a file listed in `dataEntry` (only its marked region is exempt). */
function dataEntryTableProblems(text) {
  const { inside, outside, errors } = splitDataEntryRegions(text);
  if (errors.length) return errors;
  if (!inside.length) return rules.table(text) ? ["a table with no data-entry-table region"] : [];
  const problems = [];
  if (RAW_TABLE.test(text))
    problems.push("a raw <table> (a data-entry table is the HeroUI Table, ui.md 5g.7)");
  if (RENAMED_TABLE_IMPORT.test(text))
    problems.push("the HeroUI Table imported under another name");
  if (HEROUI_TABLE_USE.test(outside))
    problems.push("a HeroUI Table outside the marked data-entry-table region");
  return problems;
}

/**
 * Every platform-rule problem in one console source file.
 *
 * @param rel - The file's path from the console app root, with forward slashes (`src/…`).
 * @param text - The file's source.
 * @returns One `{ rule, why }` per broken rule; empty when the file passes.
 */
export function findPlatformProblems(rel, text) {
  const problems = [];
  for (const [rule, test] of Object.entries(rules)) {
    if (rule === "hex" && !rel.endsWith(".tsx")) continue;
    if (rule === "table") {
      const listed = dataEntry.includes(rel);
      if (!listed && text.match(MARKER))
        problems.push({ rule, why: "a data-entry-table marker in a file not listed in dataEntry" });
      if (allowed.table.some((a) => rel.startsWith(a))) continue;
      if (listed) {
        for (const why of dataEntryTableProblems(text)) problems.push({ rule, why });
        continue;
      }
    } else if (allowed[rule].some((a) => rel.startsWith(a))) continue;
    if (test(text)) problems.push({ rule, why: "" });
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const here = fileURLToPath(new URL("..", import.meta.url));
  const files = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|mts)$/.test(n) && !/\.test\./.test(n)) files.push(p);
    }
  };
  walk(join(here, "src"));

  const offenders = [];
  for (const file of files) {
    const rel = relative(here, file).split(sep).join("/");
    for (const p of findPlatformProblems(rel, readFileSync(file, "utf8")))
      offenders.push(`${p.rule}: ${rel}${p.why ? ` (${p.why})` : ""}`);
  }
  offenders.sort();

  if (offenders.length) {
    console.error(
      `check-platform: ${offenders.length} offender(s) (spec 051 design.md D15):\n  ${offenders.join("\n  ")}\n` +
        "  table → ResourceTable · toast → notify (@/components/platform) · hex → theme tokens · fetch → @academorix/api/react",
    );
    process.exit(1);
  }
  console.log("check-platform: ok");

  // Settings section titles are sentence case and never missing (backlog E3). Chained here so it
  // runs under the existing `lint` script without a new entry in package.json.
  const { checkSettingsTitles } = await import("./check-settings-titles.mjs");
  await checkSettingsTitles();
}
