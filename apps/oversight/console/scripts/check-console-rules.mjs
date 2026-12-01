#!/usr/bin/env node
/*
 * The console's shared UI lints (apps/academorix/help/src/internal/standards/ui.md section 7), run over Oversight's `src`.
 * The console's own scripts are hard-wired to its paths, so this file holds Oversight's walk and
 * its allowed paths, and reuses the console's detectors where they are exported
 * (`findToggleProblems` of check-toggles, `findNoticeStrips` of check-notices). When the console's
 * scripts take `--root` like check-pickers does, this file shrinks to four calls.
 *
 *   info-icons  a CircleInfo as the face of a button or trigger anywhere but the inline help
 *               primitive (InlineHelp) -> use InlineHelp
 *   toggles     a Switch / Checkbox / Radio `X.Control` outside `X.Content` (a dead click target)
 *   notices     a hand-made tinted strip for a tip, warning or error -> use Notice
 *   platform    a hand-built Table / raw <table> outside the shared tables, `toast` from
 *               @heroui/react outside components/notify, a hex colour in a .tsx, a direct `fetch(`
 *
 *   node scripts/check-console-rules.mjs          (part of `pnpm lint`)
 *
 * An allowed path needs a one-line reason below; the lists only ever shrink.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { findNoticeStrips } from "../../../academorix/console/scripts/check-notices.mjs";
import { findToggleProblems } from "../../../academorix/console/scripts/check-toggles.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(app, "src");

/** rule -> [path prefix, why] */
const ALLOWED = {
  "info-icons": [["src/components/kit-console/inline-help.tsx", "the InlineHelp primitive itself"]],
  notices: [
    ["src/components/notice/notice.tsx", "the Notice primitive itself"],
    [
      "src/components/text-block/text-block.tsx",
      "a person's own written words shown as written (a reason, a script), not a message of the product",
    ],
  ],
  table: [
    [
      "src/components/kit-console/summary-table.tsx",
      "SummaryTable, the shared fixed table (HeroUI Table, cards on a phone)",
    ],
    ["src/components/kit-console/resource-table.tsx", "the shared list table"],
    [
      "src/components/print-sheet/print-sheet.tsx",
      "the A4 print page: ink on white, no app chrome (audit 16 Nov, 3a)",
    ],
  ],
  toast: [["src/components/notify/notify.tsx", "the one notify wrapper"]],
  hex: [],
  fetch: [],
};

const files = [];
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    // src/worker/ is the app's Worker (beside src/ before the apps refine), not a screen: it calls the network by design
    if (statSync(p).isDirectory()) {
      if (p !== join(SRC, "worker")) walk(p);
    } else if (/\.(tsx?|mts)$/.test(name) && !/\.test\./.test(name)) files.push(p);
  }
};
walk(SRC);

const rel = (f) => relative(app, f).split(sep).join("/");
const allowed = (rule, path) => (ALLOWED[rule] ?? []).some(([prefix]) => path.startsWith(prefix));
const problems = { "info-icons": [], toggles: [], notices: [], platform: [] };

// info-icons
const WINDOW = 8;
for (const f of files) {
  if (!f.endsWith(".tsx") || allowed("info-icons", rel(f))) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (!/<CircleInfo\b/.test(line)) return;
    const above = lines.slice(Math.max(0, i - WINDOW), i).join("\n");
    const start = Math.max(
      above.lastIndexOf("<Button"),
      above.lastIndexOf("<Tooltip.Trigger"),
      above.lastIndexOf("<Popover.Trigger"),
    );
    if (start < 0) return;
    if (/<\/(Button|Tooltip\.Trigger|Popover\.Trigger)>/.test(above.slice(start))) return;
    problems["info-icons"].push(
      `${rel(f)}:${i + 1}  info icon on a button / trigger: use InlineHelp`,
    );
  });
}

// toggles and notices
for (const f of files) {
  if (!f.endsWith(".tsx")) continue;
  const text = readFileSync(f, "utf8");
  for (const p of findToggleProblems(text)) problems.toggles.push(`${rel(f)}:${p.line}  ${p.why}`);
  if (!allowed("notices", rel(f)))
    for (const p of findNoticeStrips(text)) problems.notices.push(`${rel(f)}:${p.line}  ${p.why}`);
}

// platform
const rules = {
  table: (s) =>
    /import\s*\{[^}]*\bTable\b[^}]*\}\s*from\s*["']@heroui\/react["']/s.test(s) ||
    /<table[\s>]/.test(s),
  toast: (s) => /import\s*\{[^}]*\btoast\b[^}]*\}\s*from\s*["']@heroui\/react["']/s.test(s),
  hex: (s) =>
    /(?<![\w&])#[0-9a-fA-F]{6}\b|(?<![\w&])#[0-9a-fA-F]{3}\b(?![\w-])/.test(
      s.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""),
    ),
  fetch: (s) => /(?<![\w.])fetch\(/.test(s),
};
for (const f of files) {
  const path = rel(f);
  const text = readFileSync(f, "utf8");
  for (const [rule, test] of Object.entries(rules)) {
    if (rule === "hex" && !path.endsWith(".tsx")) continue;
    if (allowed(rule, path)) continue;
    if (test(text)) problems.platform.push(`${rule}: ${path}`);
  }
}

let bad = 0;
const advice = {
  "info-icons": "Use InlineHelp from components/kit-console/inline-help.tsx (ui.md 5a).",
  toggles: "Put X.Control inside X.Content (see scripts/check-toggles.mjs in the console).",
  notices: "Use Notice from @/components/notice.",
  platform:
    "table -> SummaryTable / ResourceTable · toast -> notify (@/components/notify/notify) · hex -> theme tokens · fetch -> hooks of @academorix/oversight-api/react",
};
for (const [rule, list] of Object.entries(problems)) {
  const name = `check-${rule}`;
  if (!list.length) {
    console.log(`${name}: ok (${files.length} files)`);
    continue;
  }
  bad += list.length;
  console.error(
    `${name}: ${list.length} offender(s):\n  ${list.sort().join("\n  ")}\n  ${advice[rule]}`,
  );
}
if (bad) process.exit(1);
