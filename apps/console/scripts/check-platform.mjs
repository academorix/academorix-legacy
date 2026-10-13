#!/usr/bin/env node
/*
 * Platform rules for the console (spec 051 D15, plan §98–100), as a ratchet:
 *
 *   table   a hand-built HeroUI `Table` or raw `<table>` outside the shared tables → use
 *           ResourceTable (a list of records) or SummaryTable (read-only figures)
 *   toast   `toast` imported from @heroui/react outside platform/notify → use notify
 *   hex     a hex colour literal in a .tsx file → use theme tokens
 *   fetch   a direct `fetch(` in a screen → use @academorix/api/react hooks
 *
 * Today's offenders are listed in scripts/check-platform.baseline.json and only warn; a NEW
 * offender fails. Fixing one makes the baseline stale: run with --update to shrink it (the
 * update refuses to add entries — new code has to follow the rules).
 *
 *   node scripts/check-platform.mjs            (part of `pnpm lint`)
 *   node scripts/check-platform.mjs --update   (after fixing offenders)
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const src = join(here, "src");
const baselinePath = join(here, "scripts/check-platform.baseline.json");
const update = process.argv.includes("--update");

const allowed = {
  table: [
    "src/components/dashboard/crud/",
    "src/components/platform/summary-table.tsx",
    // Chart companions: the "show as table" data behind a chart, laid out by the chart itself.
    "src/components/dashboard/footbar/charts.tsx",
    "src/components/dashboard/reports/report-charts.tsx",
    "src/components/dashboard/player-card/attribute-radar.tsx",
    // Data entry and switch matrices: the cells are inputs / toggles, not figures.
    "src/components/dashboard/development/performance-view.tsx",
    "src/components/dashboard/notifications/settings-page.tsx",
    "src/components/onboarding/personal-journey.tsx",
  ],
  toast: [
    "src/components/platform/notify.ts",
    "src/components/dashboard/refine/notification-provider.tsx",
  ],
  // Charts, the Studio canvas and theming/branding surfaces show colour values as data: an
  // academy's chosen brand colour, a palette preview, a swatch. That's content, not chrome.
  hex: [
    "src/components/studio/",
    "src/components/dashboard/settings/branding-page.tsx",
    "src/components/dashboard/settings/branding-preview.tsx",
    "src/components/onboarding/academy-journey.tsx",
    // Third-party brand marks (Google's "G"): the provider's own colours, never themed.
    "src/components/auth/social-icons.tsx",
  ],
  fetch: ["src/lib/"],
};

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

const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|mts)$/.test(n) && !/\.test\./.test(n)) files.push(p);
  }
};
walk(src);

const found = {};
for (const file of files) {
  const rel = relative(here, file).split(sep).join("/");
  const text = readFileSync(file, "utf8");
  for (const [rule, test] of Object.entries(rules)) {
    if (rule === "hex" && !rel.endsWith(".tsx")) continue;
    if (allowed[rule].some((a) => rel.startsWith(a))) continue;
    if (test(text)) (found[rule] ??= []).push(rel);
  }
}
for (const k of Object.keys(found)) found[k].sort();

let baseline = {};
try {
  baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
} catch {
  baseline = {};
}

const fresh = [];
const fixed = [];
for (const rule of Object.keys(rules)) {
  const was = new Set(baseline[rule] ?? []);
  const now = new Set(found[rule] ?? []);
  for (const f of now) if (!was.has(f)) fresh.push(`${rule}: ${f}`);
  for (const f of was) if (!now.has(f)) fixed.push(`${rule}: ${f}`);
}

if (update) {
  if (fresh.length && Object.keys(baseline).length) {
    console.error(`check-platform: --update can't add offenders:\n  ${fresh.join("\n  ")}`);
    process.exit(1);
  }
  writeFileSync(baselinePath, `${JSON.stringify(found, null, 2)}\n`);
  const total = Object.values(found).reduce((n, l) => n + l.length, 0);
  console.log(`check-platform: baseline written (${total} known offenders)`);
  process.exit(0);
}

const known = Object.values(baseline).reduce((n, l) => n + l.length, 0) - fixed.length;
if (fixed.length)
  console.log(
    `check-platform: ${fixed.length} offender(s) fixed — run \`node scripts/check-platform.mjs --update\` to shrink the baseline:\n  ${fixed.join("\n  ")}`,
  );
if (fresh.length) {
  console.error(
    `check-platform: ${fresh.length} new offender(s) (spec 051 design.md D15):\n  ${fresh.join("\n  ")}\n` +
      "  table → ResourceTable · toast → notify (@/components/platform) · hex → theme tokens · fetch → @academorix/api/react",
  );
  process.exit(1);
}
console.log(`check-platform: ok (${known} known offender(s) left in the baseline)`);
