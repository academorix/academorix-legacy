#!/usr/bin/env node
/*
 * Oversight pressables (apps/academorix/help/src/internal/standards/ui.md "Every interactive element has every state").
 * Whatever a person presses is a HeroUI or HeroUI Pro component, or the shared pressable
 * (`src/components/pressable/pressable.tsx`): those carry hover, pressed, focus visible, selected,
 * disabled and loading. So a screen may not write:
 *
 *   1. a raw `<button>` or `<a>`;
 *   2. an `onClick` (HeroUI and the shared pressable take `onPress`; a click handler on a `div`,
 *      `span`, `li`, `tr` or `td` is a clickable non-control);
 *   3. `role="button"` or `role="link"`, or a `tabIndex` of 0 or more, on an element of its own
 *      (a named `role="region"` that scrolls may take focus: the keyboard scrolls it);
 *   4. the router's `<Link>` or `<NavLink>` (a link is the shared pressable, so it has the states).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const findings = [];

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const RULES = [
  [/<button\b/g, "a raw <button>: use a HeroUI Button or the shared Pressable"],
  [/<a(\s|>)/g, "a raw <a>: use the shared Pressable or ActionLink with `href`"],
  [/\bonClick\s*=/g, "an onClick: a pressable takes onPress (HeroUI, or the shared Pressable)"],
  [
    /\brole=["'{]+(button|link)\b/g,
    "a hand-made role: use a HeroUI component or the shared Pressable",
  ],
  [
    /\btabIndex=\{?["']?(?!-)\d/g,
    "a tabIndex on a non-control: use a HeroUI component or the shared Pressable",
  ],
  [
    /<(Link|NavLink)\b[^>]*\bto=/g,
    "the router's link: use the shared Pressable or ActionLink with `href`",
  ],
];

for (const file of files(join(app, "src"))) {
  const rel = relative(app, file);
  const source = readFileSync(file, "utf8");
  // Comments keep their length, so a finding's line number is right.
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, (m) => m.replace(/[^\n]/g, " "));
  const lineOf = (index) => code.slice(0, index).split("\n").length;
  for (const [pattern, message] of RULES)
    for (const m of code.matchAll(pattern)) {
      // A box that scrolls takes focus so the keyboard can scroll it (axe scrollable-region-focusable):
      // a `tabIndex={0}` on an element that is a named `role="region"` is that, not a pressable.
      if (/tabIndex/.test(m[0])) {
        const open = code.lastIndexOf("<", m.index);
        if (/\brole="region"/.test(code.slice(open, m.index + m[0].length + 200))) continue;
      }
      findings.push(`${rel}:${lineOf(m.index)}: ${message}`);
    }
}

if (findings.length) {
  console.error(`check-pressables: ${findings.length} finding(s)`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log("check-pressables: ok");
