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
 * The only exceptions are the allowed paths listed below. Any offender outside those
 * paths fails `pnpm --filter @academorix/console lint`.
 *
 *   node scripts/check-platform.mjs            (part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const src = join(here, "src");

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
    "src/components/dashboard/development/performance-view.tsx",
    "src/components/dashboard/notifications/settings-page.tsx",
    "src/components/onboarding/personal-journey.tsx",
    "src/components/dashboard/my-notifications-view.tsx",
    // Branch rows that expand into a teams sub-table (#59); neither shared table expands rows.
    "src/components/dashboard/structure-view.tsx",
    // The widget keys (canvas EmbedKeys): a key's "seen on a site not on its list" note is a
    // full-width row right under that key; neither shared table renders a spanning row.
    "src/components/website/widgets/keys-tab.tsx",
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
    "src/lib/",
  ],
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

const offenders = [];
for (const rule of Object.keys(found)) {
  for (const f of found[rule]) offenders.push(`${rule}: ${f}`);
}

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
