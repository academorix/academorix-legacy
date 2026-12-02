#!/usr/bin/env node
/*
 * Required and optional (ui.md 5g.6): a required field passes `isRequired` (the field keeps
 * `aria-required`) and its label carries no mark, no red asterisk anywhere; an optional field says
 * "(optional)" after its label. HeroUI draws an asterisk after a required label, so the shared C look
 * (packages/figentra/theming/assets/css/controls.css, imported by the console and Ops) takes it off, outside
 * the cascade layers so it outweighs HeroUI's rule. This fails when that rule is gone or when a
 * screen writes an asterisk marker of its own.
 *
 *   node scripts/check-required-marks.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The ways a screen could draw a required mark. */
const MARKS = [
  { re: /content-\[\s*['"]\\?\*['"]\s*\]/g, why: "a Tailwind content-['*'] mark" },
  { re: /content:\s*["']\\?\*["']/g, why: 'a CSS content: "*" mark' },
  { re: />\s*\*\s*</g, why: "an asterisk as element text" },
  { re: /\{\s*(["'`])\s*\*\s*\1\s*\}/g, why: 'an asterisk string rendered in JSX ({"*"})' },
];

/** Problems (`{ line, why }`) for the asterisk marks a source file draws. */
export function findRequiredMarks(src) {
  const lineAt = (i) => src.slice(0, i).split("\n").length;
  const code = src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  return MARKS.flatMap(({ re, why }) =>
    [...code.matchAll(re)].map((m) => ({ line: lineAt(m.index), why })),
  );
}

/** Whether a stylesheet takes HeroUI's required asterisk off, outside any `@layer` block. */
export function takesAsteriskOff(css) {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const rule =
    /\.label--required::after,\s*\[data-required="true"\]\s*>\s*\.label::after\s*\{\s*content:\s*none;\s*\}/.exec(
      code,
    );
  if (!rule) return false;
  let depth = 0;
  for (const ch of code.slice(0, rule.index)) {
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  return depth === 0;
}

const here = fileURLToPath(new URL("..", import.meta.url));
export const CONTROLS_CSS = join(
  here,
  "../../../packages/figentra/theming/assets/css/controls.css",
);

/** Every problem: the missing rule, then each mark in the console's sources (`path:line  why`). */
export function treeProblems(root = here) {
  const problems = [];
  if (!takesAsteriskOff(readFileSync(CONTROLS_CSS, "utf8")))
    problems.push(
      `${relative(root, CONTROLS_CSS)}  the unlayered rule taking HeroUI's required asterisk off is missing`,
    );
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|css)$/.test(name) && !name.includes(".test."))
        for (const m of findRequiredMarks(readFileSync(p, "utf8")))
          problems.push(`${relative(root, p)}:${m.line}  ${m.why}`);
    }
  };
  walk(join(root, "src"));
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problems = treeProblems();
  if (problems.length) {
    console.error(`check-required-marks: ${problems.length} required mark(s):\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error(
      '\nui.md 5g.6: a required field is unmarked (isRequired keeps aria-required); an optional one says "(optional)".',
    );
    process.exit(1);
  }
  console.log("check-required-marks: ok");
}
