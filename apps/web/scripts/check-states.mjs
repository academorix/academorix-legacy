#!/usr/bin/env node
/**
 * Interaction states guard (docs/standards/ui.md, "Every interactive element has every state").
 *
 * In the 2026-11 tree a plain `<a>`, `<Link>`, `<SmartLink>`, `<button>` or `<summary>` must show
 * hover and keyboard focus. It passes when its `className` (a string literal, or the literals
 * inside `cn(...)`) either
 *   - uses a class of the marketing layer that carries the states in styles/land.css
 *     (STATEFUL below), or
 *   - spells out both `hover:` (or `data-[hovered`) and `focus-visible:`.
 * Kit components (`Cta`, `More`, HeroUI components) carry their own states and are not checked.
 * A deliberate exception takes a comment on the line above: `// states: <reason>` (in JSX, a
 * braces comment with the same words).
 *
 *   node scripts/check-states.mjs [dir …]      (default: components/land)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const STATEFUL =
  /\b(ld-more|ld-feat|ld-fcard|ld-mlink|ld-chip|ld-faq-q|button|ld-menu)\b|buttonVariants\(/;
const roots = process.argv.slice(2).length ? process.argv.slice(2) : ["components/land"];
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".tsx")) files.push(p);
  }
};
roots.forEach(walk);

const problems = [];
for (const file of files) {
  const src = readFileSync(file, "utf8");
  const tag = /<(a|Link|SmartLink|button|summary)\b([^>]|=>|\{[^}]*\})*?>/g;
  let m;
  while ((m = tag.exec(src))) {
    const open = m[0];
    const line = src.slice(0, m.index).split("\n").length;
    const before = src.split("\n")[line - 2] ?? "";
    if (/states:/.test(before)) continue;
    const cls = /className=(?:"([^"]*)"|\{([\s\S]*?)\}\s*(?=[a-zA-Z-]+=|\/?>))/.exec(open);
    const text = cls ? (cls[1] ?? cls[2] ?? "") : "";
    // A link inside a class that styles its children (.ld-fcol a, .ld-legal a, .ld-menu > *).
    const parent = src.slice(Math.max(0, m.index - 600), m.index);
    if (!cls && /className="[^"]*\b(ld-fcol|ld-legal|ld-menu)\b/.test(parent)) continue;
    // Classes that arrive through a variable or spread props are checked where they are written.
    if (/className=\{[A-Za-z_.]+\}/.test(open) || /\{\.\.\.[A-Za-z_.]+\}/.test(open)) continue;
    if (STATEFUL.test(text)) continue;
    const hover = /hover:|data-\[hovered/.test(text);
    const focus = /focus-visible:|data-\[focus-visible/.test(text);
    if (hover && focus) continue;
    problems.push(
      `${relative(process.cwd(), file)}:${line}: <${m[1]}> without ${[!hover && "hover", !focus && "focus-visible"].filter(Boolean).join(" and ")} styles`,
    );
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`check-states: ${problems.length} pressable(s) without every state`);
  process.exit(1);
}
console.error(`check-states: ok (${files.length} files)`);
