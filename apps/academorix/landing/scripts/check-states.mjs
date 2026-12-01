#!/usr/bin/env node
/**
 * Interaction states guard (apps/academorix/help/src/internal/standards/ui.md, "Every interactive element has every state").
 *
 * In the 2026-11 tree a plain `<a>`, `<Link>`, `<SmartLink>`, `<button>` or `<summary>` must show
 * hover and keyboard focus. It passes when its `className` (a string literal, or the literals
 * inside `cn(...)`) either
 *   - uses a class of the marketing layer that carries the states in src/styles/land.css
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
const roots = process.argv.slice(2).length ? process.argv.slice(2) : ["src/components/land"];
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".tsx")) files.push(p);
  }
};
roots.forEach(walk);

// Which classes of the marketing layer carry a hover and a keyboard-focus rule in styles/land*.css.
// A rule counts for every class in its selector, so `:is(.a, .b):hover` and `.a:hover > .b` both do.
const cssHover = new Set();
const cssFocus = new Set();
const cssFiles = ["src/styles/land.css"];
try {
  for (const n of readdirSync("src/styles/land")) {
    if (n.endsWith(".css") && n !== "live-shots.css") cssFiles.push(join("src/styles/land", n));
  }
} catch {}
for (const f of cssFiles) {
  let css = "";
  try {
    css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  } catch {
    continue;
  }
  for (const m of css.matchAll(/([^{}]+)\{/g)) {
    const prelude = m[1];
    if (prelude.trim().startsWith("@")) continue;
    const hover = /:hover|data-hovered/.test(prelude);
    const focus = /:focus-visible|data-focus-visible|:focus-within/.test(prelude);
    if (!hover && !focus) continue;
    for (const c of prelude.match(/\.[A-Za-z_][\w-]*/g) ?? []) {
      if (hover) cssHover.add(c.slice(1));
      if (focus) cssFocus.add(c.slice(1));
    }
  }
}

/** The end of the JSX opening tag that starts at `start`: `>` outside strings and braces. */
const tagEnd = (src, start) => {
  let depth = 0;
  let quote = "";
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0 && src[i - 1] !== "=") return i + 1;
  }
  return -1;
};

/** The string literals of an expression (a className, or a helper the className calls). */
const literals = (text) =>
  [...text.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)].map((x) => x[1] ?? x[2] ?? x[3] ?? "");

/** The class text of `className=…`: literals in place, plus those of a same-file helper it names. */
const classText = (src, open) => {
  const at = open.search(/\bclassName=/);
  if (at === -1) return null;
  const rest = open.slice(at + "className=".length);
  let expr = rest;
  if (rest[0] === "{") {
    let depth = 0;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "{") depth++;
      else if (rest[i] === "}" && --depth === 0) {
        expr = rest.slice(1, i);
        break;
      }
    }
  } else if (rest[0] === '"') expr = rest.slice(0, rest.indexOf('"', 1) + 1);
  let text = literals(expr).join(" ");
  let raw = expr;
  for (const id of expr.match(/\b[A-Za-z_]\w*(?=\s*[(,)]|\s*$)/g) ?? []) {
    const def = new RegExp(`(?:const|function)\\s+${id}\\b`).exec(src);
    if (def) {
      const body = src.slice(def.index, def.index + 900);
      text += " " + literals(body).join(" ");
      raw += " " + body;
    }
  }
  return { text, raw };
};

const problems = [];
for (const file of files) {
  const original = readFileSync(file, "utf8");
  const lines = original.split("\n");
  // Comments are blanked (same length) so a `<a>` in a doc comment is not read as a link.
  const src = original
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/(^|[ \t])\/\/[^\n]*/g, (c, lead) => lead + " ".repeat(c.length - lead.length));
  const tag = /<(a|Link|SmartLink|button|summary)\b/g;
  let m;
  while ((m = tag.exec(src))) {
    const end = tagEnd(src, m.index);
    if (end === -1) continue;
    const open = src.slice(m.index, end);
    const line = src.slice(0, m.index).split("\n").length;
    if (/states:/.test(lines[line - 2] ?? "")) continue;
    const found = classText(src, open);
    const text = found && found.text;
    const raw = found ? found.raw : "";
    // A link inside a class that styles its children (.ld-fcol a, .ld-legal a, .ld-menu > *).
    const parent = src.slice(Math.max(0, m.index - 600), m.index);
    if (!found && /className="[^"]*\b(ld-fcol|ld-legal|ld-menu)\b/.test(parent)) continue;
    // Classes that arrive through a variable or spread props are checked where they are written.
    if (/className=\{[A-Za-z_.]+\}/.test(open) || /\{\.\.\.[A-Za-z_.]+\}/.test(open)) continue;
    const t = text || "";
    if (STATEFUL.test(t) || STATEFUL.test(raw)) continue;
    const names = t.match(/[A-Za-z_][\w-]*/g) ?? [];
    const hover = /hover:|data-\[hovered/.test(t) || names.some((c) => cssHover.has(c));
    const focus =
      /focus-visible:|data-\[focus-visible/.test(t) || names.some((c) => cssFocus.has(c));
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
