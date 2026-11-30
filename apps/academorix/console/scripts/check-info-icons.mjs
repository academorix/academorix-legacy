#!/usr/bin/env node
/*
 * Inline help rule (apps/academorix/docs/src/internal/standards/ui.md "Inline help"): an info icon that explains a field or
 * a section is rendered only by the platform primitive `InlineHelp` / `LabelWithHelp`
 * (src/components/platform/inline-help.tsx), right after the label. This fails on a CircleInfo
 * used as the face of a button, tooltip trigger or popover trigger anywhere else (console and
 * operator). A CircleInfo that is a status glyph or sits in a note is fine.
 *
 *   node scripts/check-info-icons.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const roots = [join(here, "src"), join(here, "../operator/src")];
const allowed = join(here, "src/components/platform/inline-help.tsx");
// How many lines above the icon an opening trigger may sit.
const WINDOW = 8;

const files = [];
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx|jsx)$/.test(name) && !/\.test\./.test(name)) files.push(p);
  }
};
for (const r of roots) walk(r);

const problems = [];
for (const f of files) {
  if (f === allowed) continue;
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
    // Still inside the trigger: no closing tag between it and the icon.
    if (/<\/(Button|Tooltip\.Trigger|Popover\.Trigger)>/.test(above.slice(start))) return;
    problems.push(`${relative(here, f)}:${i + 1}  info icon on a button / trigger`);
  });
}

if (problems.length) {
  console.error(`check-info-icons: ${problems.length} standalone info icon(s):\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(
    "\nUse InlineHelp / LabelWithHelp from components/platform/inline-help.tsx (apps/academorix/docs/src/internal/standards/ui.md).",
  );
  process.exit(1);
}
console.log(`check-info-icons: ok (${files.length} files)`);
