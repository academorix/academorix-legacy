#!/usr/bin/env node
/*
 * Cursor rule (apps/academorix/help/src/internal/standards/ui.md §4 "Cursors"): the hand means "this does something when
 * clicked". The global stylesheet gives every real control its cursor (HeroUI's own rules plus
 * the theme's cursor block in packages/figentra/theming/assets/css/roles.css), so a screen never hand-writes one. This fails
 * on the two ways a screen breaks that promise:
 *
 *   - `onClick` on a plain element (`<div>`, `<span>`, `<li>` …) with no `role`: a click target
 *     with no keyboard path and no cursor. Use a HeroUI Button / Link (or a <button>), or give it
 *     a role and a keyboard path.
 *   - `cursor-pointer` on a plain element with no `role` and no `onClick`: a hand over something
 *     that does nothing (or that only works because a parent label / button handles it, which
 *     already passes its cursor down).
 *
 *   node scripts/check-cursors.mjs                       (also part of `pnpm lint`)
 *   node ../console/scripts/check-cursors.mjs --root src (another app: its own root, repeatable)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const PLAIN =
  "div|span|p|li|ul|ol|section|article|header|footer|main|aside|nav|img|figure|td|tr|th|dl|dt|dd|h[1-6]|svg";
// An opening JSX tag of a plain element; attribute values may hold strings and nested braces.
const TAG = new RegExp(
  `<(${PLAIN})(?=[\\s/>])((?:[^>"'{}]|"[^"]*"|'[^']*'|\\{(?:[^{}]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*\\})*?)\\/?>`,
  "g",
);

/** Problems (`{ line, why }`) for one source file. */
export function findCursorProblems(src) {
  const problems = [];
  const lineAt = (i) => src.slice(0, i).split("\n").length;
  for (const m of src.matchAll(TAG)) {
    const [, tag, attrs] = m;
    if (/\srole=/.test(attrs)) continue;
    const clicks = /\sonClick=/.test(attrs);
    if (clicks) {
      problems.push({
        line: lineAt(m.index),
        why: `onClick on a <${tag}> with no role — use a Button / Link, or add a role and a keyboard path`,
      });
    } else if (/(?:^|[\s"'`:])cursor-pointer(?=[\s"'`]|$)/.test(attrs)) {
      problems.push({
        line: lineAt(m.index),
        why: `cursor-pointer on a <${tag}> that is not a control — the global Cursors rule sets it on real controls`,
      });
    }
  }
  return problems;
}

const consoleDir = fileURLToPath(new URL("..", import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const rootArgs = args.flatMap((a, i) => (args[i - 1] === "--root" ? [a] : []));
  const here = rootArgs.length ? process.cwd() : consoleDir;
  const roots = (rootArgs.length ? rootArgs : ["src"]).map((r) => join(here, r));
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (name === "node_modules" || name.startsWith(".")) continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".tsx") && !name.includes(".test.")) files.push(p);
    }
  };
  for (const r of roots) walk(r);

  const problems = files.flatMap((f) =>
    findCursorProblems(readFileSync(f, "utf8")).map(
      (p) => `${relative(here, f)}:${p.line}  ${p.why}`,
    ),
  );
  if (problems.length) {
    console.error(`check-cursors: ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error('\nSee apps/academorix/help/src/internal/standards/ui.md §4 "Cursors".');
    process.exit(1);
  }
  console.log(`check-cursors: ok (${files.length} files)`);
}
