#!/usr/bin/env node
/*
 * Selected / current ring (docs/standards/ui.md "Selected / current", owner test 27 Nov 2026): the chosen
 * tab, segment, radio card, toggle, tag, menu item or page shows the accent-soft fill with ONE 1 px inset
 * ring in the accent TINT (`--lit-edge`; a segment's thumb `--segment-lit-edge`), drawn by the shared
 * theme (packages/figentra/theming/css/controls*.css) or spelled with that token. Never the dark readable
 * `--mark` line, never the raw accent, never a bar on one side. This fails on the ways a screen brings
 * the old look back:
 *
 *   - an override of the Segment thumb (`.segment__indicator` / `data-slot=segment-indicator`) that sets
 *     its fill, edge or shadow: the shared thumb draws them;
 *   - a `<Tabs.Indicator>` with its own className: the shared indicator is the lit block, not a bar;
 *   - a selected / current / pressed state variant (`data-[selected=true]:`, `aria-[current=true]:`,
 *     `aria-pressed:` …) that draws an edge (border, ring, inset ring, outline, shadow) in `--mark` or
 *     the raw accent;
 *   - an element that says it is chosen (`aria-current`, `aria-pressed`, `aria-selected`, `isSelected`)
 *     and draws an edge in `--mark` or the raw accent anywhere in its own tag (a hover edge or a
 *     translucent halo at 50 % or less is another state and passes).
 *
 * The keyboard focus ring (K1) is separate and stronger: `focus` / `focus-visible` variants are not read.
 * No allowlist: a screen that needs a chosen look spells it with the tint.
 *
 *   node scripts/check-selected-ring.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** `--mark` or the raw accent as a colour value, in every Tailwind v4 spelling. */
const LOUD = String.raw`(?:mark|accent|\(--(?:mark|accent)\)|\[var\(--(?:mark|accent)\)\])`;
/** A class (variants already removed) that draws an edge in `--mark` or the raw accent. */
const LOUD_EDGE = new RegExp(
  String.raw`^-?(?:border(?:-[xysetblr])?|ring|inset-ring|outline|divide(?:-[xy])?)-${LOUD}(?:\/[\d.]+)?!?$|^-?(?:inset-)?shadow-\[[^\]]*var\(--(?:mark|accent)\)[^\]]*\]!?$`,
);
/** A state variant that means "this is the chosen one". */
const CHOSEN_VARIANT =
  /^(?:group-|peer-)?(?:data-\[(?:selected|current)(?:=(?:true|"true"|page|step))?\]|data-(?:selected|current)|aria-\[(?:current|pressed|selected|checked)(?:=[^\]]+)?\]|aria-(?:current|pressed|selected|checked))(?:\/\w+)?$/;
/** Variants that are the keyboard focus ring (K1), never the selected ring. */
const FOCUS_VARIANT =
  /^(?:group-|peer-)?(?:focus|focus-visible|focus-within|data-\[focus(?:-visible)?(?:=true)?\]|data-focus(?:-visible)?)$/;
/** Hover is its own state (ui.md: selected never looks like hover), not the chosen ring. */
const HOVER_VARIANT = /^(?:group-|peer-)?hover$/;
/**
 * A translucent halo (`ring-accent/40`: hover, drag or "lit from the list" on an element that also has a
 * chosen state) is not the selected ring. Only the element rule lets it pass; a chosen-state variant
 * never does, at any strength.
 */
const isHalo = (utility) => {
  const m = /\/([\d.]+)!?$/.exec(utility);
  return m !== null && Number(m[1]) <= 50;
};
/** A variant that reaches into the Segment thumb. */
const THUMB_VARIANT = /segment__indicator|segment-indicator/;
/** What the shared thumb owns: fill, edge, shadow. */
const THUMB_PAINT = /^-?(?:bg|border|ring|inset-ring|outline|shadow|inset-shadow)(?:-|$)/;
/** An element that says it is chosen. */
const CHOSEN_ATTR = /\s(?:aria-current|aria-pressed|aria-selected|isSelected)=/;

// An opening JSX tag; attribute values may hold strings and nested braces (as check-cursors.mjs).
const TAG = new RegExp(
  String.raw`<([A-Za-z][\w.]*)(?=[\s/>])((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)\/?>`,
  "g",
);

/** Split `a:[&_.x]:b-[c:d]` into `["a", "[&_.x]", "b-[c:d]"]`: colons inside brackets or parens stay. */
function splitVariants(token) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of token) {
    if (ch === "[" || ch === "(") depth += 1;
    else if (ch === "]" || ch === ")") depth = Math.max(0, depth - 1);
    if (ch === ":" && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

/** `{ variants, utility }` for one class token, or null when it is not class-like. */
function parseClass(token) {
  const parts = splitVariants(token);
  const utility = parts.pop() ?? "";
  if (!utility) return null;
  return { variants: parts, utility: utility.replace(/^!/, "") };
}

/** Class-like tokens with their offsets (whitespace, quotes and backticks separate them). */
function tokens(src) {
  return [...src.matchAll(/[^\s"'`]+/g)].map((m) => ({ text: m[0], index: m.index }));
}

/** Problems (`{ line, why }`) for one source file. */
export function findSelectedRingProblems(src) {
  const problems = [];
  const seen = new Set();
  const lineAt = (i) => src.slice(0, i).split("\n").length;
  const report = (index, why) => {
    const line = lineAt(index);
    const key = `${line}:${why}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ line, why });
  };

  for (const { text, index } of tokens(src)) {
    const c = parseClass(text);
    if (!c || c.variants.length === 0) continue;
    if (c.variants.some((v) => THUMB_VARIANT.test(v)) && THUMB_PAINT.test(c.utility)) {
      report(
        index,
        `\`${text}\` paints the Segment thumb — the shared thumb draws its fill and its 1 px --segment-lit-edge ring`,
      );
      continue;
    }
    if (c.variants.some((v) => FOCUS_VARIANT.test(v))) continue;
    if (c.variants.some((v) => CHOSEN_VARIANT.test(v)) && LOUD_EDGE.test(c.utility)) {
      report(
        index,
        `\`${text}\` rings the chosen item in --mark / the raw accent — use the accent tint (--lit-edge), 1 px`,
      );
    }
  }

  for (const m of src.matchAll(TAG)) {
    const [, tag, attrs] = m;
    if (tag === "Tabs.Indicator" && /\sclassName=/.test(attrs)) {
      report(
        m.index,
        "<Tabs.Indicator> with its own className — the shared indicator is the lit block (accent-soft + 1 px --lit-edge), never a bar",
      );
    }
    if (!CHOSEN_ATTR.test(attrs)) continue;
    for (const { text, index } of tokens(attrs)) {
      const c = parseClass(text);
      if (!c || c.variants.some((v) => FOCUS_VARIANT.test(v) || HOVER_VARIANT.test(v))) continue;
      if (LOUD_EDGE.test(c.utility) && !isHalo(c.utility)) {
        report(
          m.index + 1 + tag.length + index,
          `\`${text}\` on a chosen <${tag}> rings it in --mark / the raw accent — use the accent tint (--lit-edge), 1 px`,
        );
      }
    }
  }
  return problems.sort((a, b) => a.line - b.line);
}

const consoleDir = fileURLToPath(new URL("..", import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(consoleDir, "src");
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (name === "node_modules" || name.startsWith(".")) continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !name.includes(".test.")) files.push(p);
    }
  };
  walk(root);
  const problems = files.flatMap((f) =>
    findSelectedRingProblems(readFileSync(f, "utf8")).map(
      (p) => `${relative(consoleDir, f)}:${p.line}  ${p.why}`,
    ),
  );
  if (problems.length) {
    console.error(`check-selected-ring: ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error('\nSee docs/standards/ui.md "Selected / current".');
    process.exit(1);
  }
  console.log(`check-selected-ring: ok (${files.length} files)`);
}
