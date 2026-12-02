#!/usr/bin/env node
/*
 * Selected / current ring (apps/academorix/docs/src/internal/standards/ui.md "Selected / current", owner test 27 Nov 2026): the chosen
 * tab, segment, radio card, toggle, tag, menu item or page shows the accent-soft fill with ONE 1 px inset
 * ring in the accent TINT (`--lit-edge`; a segment's thumb `--segment-lit-edge`), drawn by the shared
 * theme (packages/figentra/theming/assets/css/controls*.css) or spelled with that token. Never the dark readable
 * `--mark` line, never the raw accent, never a bar on one side. This fails on the ways a screen brings
 * the old look back:
 *
 *   - an override of the Segment thumb (`.segment__indicator` / `data-slot=segment-indicator`) that sets
 *     its fill, edge or shadow: the shared thumb draws them;
 *   - a `<Tabs.Indicator>` with its own className: the shared indicator is the lit block, not a bar;
 *   - a selected / current / pressed state variant (`data-[selected=true]:`, `aria-[current=true]:`,
 *     `aria-pressed:` …) that draws an edge (border, ring, inset ring, outline, shadow) in `--mark` or
 *     the raw accent;
 *   - an element that says it is chosen (`aria-current`, `aria-pressed`, `aria-selected`,
 *     `aria-checked`, `isSelected`) and draws an edge in `--mark` or the raw accent anywhere in its own
 *     tag (a hover edge or a translucent halo at 50 % or less is another state and passes);
 *   - a chosen item drawn with the tint and no second, non-colour signal: no strong weight that
 *     actually applies (an important `font-medium!` or a `type-*` role beats a plain chosen weight),
 *     no mark (<SelectedMark>), no 3:1 edge (see "the second signal" below);
 *   - a Tabs, Segment or ToggleButton item whose own weight class beats the shared chosen weight.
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
const CHOSEN_ATTR = /\s(?:aria-current|aria-pressed|aria-selected|aria-checked|isSelected)=/;

// An opening JSX tag; attribute values may hold strings and nested braces (as check-cursors.mjs).
const TAG = new RegExp(
  String.raw`<([A-Za-z][\w.]*)(?=[\s/>])((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)\/?>`,
  "g",
);

/**
 * Every opening tag of a source, `{ whole, tag, attrs, index }` with `index` its offset in `src`,
 * including the tags written inside another tag's attribute expressions (`extra={<button aria-pressed
 * …>}`, `icon={<Mark />}`): one pass of TAG takes the outer tag whole and would never read those.
 * A tag's `attrs` are its own: the nested tags in them are blanked (same length, so offsets hold),
 * so the outer tag never takes a nested tag's `className` or `aria-pressed` as its own.
 */
export function allTags(src, text = src, offset = 0) {
  const out = [];
  for (const m of text.matchAll(new RegExp(TAG.source, "g"))) {
    const [whole, tag, inner] = m;
    const index = offset + m.index;
    const nested = inner.includes("<") ? allTags(src, inner, index + 1 + tag.length) : [];
    let own = inner;
    for (const n of nested) {
      const from = n.index - (index + 1 + tag.length);
      // Only the direct children: a deeper one sits inside a span already blanked.
      if (own.slice(from, from + 1) === "<") {
        own = own.slice(0, from) + " ".repeat(n.whole.length) + own.slice(from + n.whole.length);
      }
    }
    out.push({ whole, tag, attrs: own, index }, ...nested);
  }
  return offset === 0 ? out.sort((a, b) => a.index - b.index) : out;
}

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

  for (const { tag, attrs, index: at } of allTags(src)) {
    if (tag === "Tabs.Indicator" && /\sclassName=/.test(attrs)) {
      report(
        at,
        "<Tabs.Indicator> with its own className — the shared indicator is the lit block (accent-soft + 1 px --lit-edge), never a bar",
      );
    }
    if (!CHOSEN_ATTR.test(attrs)) continue;
    for (const { text, index } of tokens(attrs)) {
      const c = parseClass(text);
      if (!c || c.variants.some((v) => FOCUS_VARIANT.test(v) || HOVER_VARIANT.test(v))) continue;
      if (LOUD_EDGE.test(c.utility) && !isHalo(c.utility)) {
        report(
          at + 1 + tag.length + index,
          `\`${text}\` on a chosen <${tag}> rings it in --mark / the raw accent — use the accent tint (--lit-edge), 1 px`,
        );
      }
    }
  }
  return problems.sort((a, b) => a.line - b.line);
}

// --- the second signal -------------------------------------------------------------------------
//
// The tint is not a contrast edge (`--lit-edge` is never gated: accent-gate.ts), so a chosen item
// drawn with it needs a second, non-colour signal of its own (WCAG 1.4.1 and 1.4.11, ui.md "the
// weight and foreground still mark the choice, so it is never colour alone"):
//
//   - the strong weight: 600 or more when chosen, under 600 at rest, and it must actually apply. A
//     `font-medium!` (or a `type-*` utility, which sets the whole font) beats a plain chosen weight.
//     It may sit on the words inside a chosen `group` (`group-aria-[current=true]:font-semibold`);
//   - a mark only the chosen item shows, inside it: <SelectedMark> (or any `data-selected-mark`, also
//     inside a component the file declares), the radio's dot (<Radio.Control>), the checkbox's tick,
//     or a tick rendered only when chosen;
//   - an edge or fill pinned at 3:1 or more beside every neighbour (the foreground), a size change
//     (`scale-*`) or an underline, present only when chosen.
//
// Every tag is read, also one written inside another tag's attribute (`extra={<button aria-pressed
// …>}`), and a tile whose pressable is an overlay inside it says so with `data-active`.
// A chosen look is read from the element's own className: chosen-state variants
// (`data-[selected=true]:`, `aria-pressed:` …) and the branch of a condition (`on ? "…" : "…"`,
// `on && "…"`, `{ "…": on }`) that holds the tint, with string constants of the file (or a unique one
// of the console) put in place. The shared Tabs, Segment and ToggleButton draw their own chosen weight
// (theming test), so an instance of one may not set a weight that beats it without its own winning
// chosen weight.

/** A chosen look drawn as the accent tint (fill or ring). */
const TINT =
  /^(?:bg-accent-soft(?:\/[\d.]+)?|bg-accent\/[\d.]+|bg-surface-selected|(?:border|ring|inset-ring|outline)-\(--(?:segment-)?lit-edge\)|(?:inset-)?shadow-\[[^\]]*var\(--(?:segment-)?lit-edge\)[^\]]*\])$/;
/** An edge or fill at 3:1 or more beside every neighbour, a size change or an underline. */
const STRONG = /^(?:(?:bg|border|ring|inset-ring|outline)-foreground|scale-\d+|underline)$/;
const WEIGHT_OF = {
  thin: 100,
  extralight: 200,
  light: 300,
  normal: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
};
const WEIGHT = /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/;
/** The type roles set the whole font (styles.css `font: var(--…)`); their weights. */
const TYPE_WEIGHT =
  /^type-(display-xl|display|title|h[1-3]|label|body-lg|body|small|data|caption)$/;
const typeWeight = (role) => (/^(?:display|title|h[1-3]|label)/.test(role) ? 600 : 400);
const HEAVY_WEIGHT = 600;
/** The shared components that draw their own chosen weight (packages/figentra/theming/assets/css). */
const SHARED_WEIGHT_TAGS = new Set(["Tabs.Tab", "Segment.Item", "ToggleButton"]);
/**
 * The strong weight on the words inside a chosen `group`: a descendant class keyed to the group's
 * chosen state (`group-aria-[current=true]:font-semibold`), so the words that carry it change.
 */
const GROUP_WEIGHT =
  /(?:^|[\s"'`])group-(?:aria-(?:current|pressed|selected|checked)|aria-\[(?:current|pressed|selected|checked)(?:=[^\]]+)?\]|data-\[(?:selected|current)(?:=[^\]]+)?\]|data-(?:selected|current))(?:\/[\w-]+)?:font-(?:semibold|bold|extrabold|black)!?(?=[\s"'`]|$)/;
/**
 * An element that says it is chosen (or current), by ARIA or a state attribute. `data-active` is the
 * state a tile carries when the pressable that says `aria-pressed` is an overlay inside it (a filter
 * KPI tile): the tile draws the chosen look, so the tile is read.
 */
const SAYS_CHOSEN =
  /\s(?:aria-current|aria-pressed|aria-selected|aria-checked|isSelected|data-selected|data-current|data-active)=/;
/** A mark only the chosen item shows, found inside it. */
const MARKER =
  /data-selected-mark|<SelectedMark\b|<RowMark\b|<Radio\.(?:Control|Indicator)\b|<Checkbox(?:\.Control|\.Indicator|ButtonGroup\.Indicator)?\b|(?:\?|&&)\s*\(?\s*<(?:Check|CircleCheck|CircleCheckFill)\b/;

/** The components a file declares that draw a chosen mark (`data-selected-mark` in their body). */
function localMarkers(src) {
  const decl = /^(?:export\s+)?(?:function\s+([A-Z][\w$]*)|const\s+([A-Z][\w$]*)\s*=)/gm;
  const found = [...src.matchAll(decl)];
  return found
    .filter((m, k) => {
      const end = found[k + 1]?.index ?? src.length;
      return /data-selected-mark/.test(src.slice(m.index, end));
    })
    .map((m) => m[1] ?? m[2]);
}

/** `{ variants, utility, important }` for one class token. */
function readClass(token) {
  const parts = splitVariants(token);
  const last = parts.pop() ?? "";
  const important = last.startsWith("!") || last.endsWith("!");
  const utility = last.replace(/^!/, "").replace(/!$/, "");
  return utility ? { variants: parts, utility, important } : null;
}

/**
 * The offset just past a `//` or `/* … *\/` comment that starts at `i` in code, or -1. A comment in a
 * className (`// The board's .kg-t …`) holds quotes and backticks that are not strings: read as
 * strings, they swallow the rest of the expression and the chosen branch is never seen.
 */
function commentEnd(text, i) {
  if (text[i] !== "/") return -1;
  if (text[i + 1] === "/") {
    const nl = text.indexOf("\n", i + 2);
    return nl < 0 ? text.length : nl + 1;
  }
  if (text[i + 1] === "*") {
    const close = text.indexOf("*/", i + 2);
    return close < 0 ? text.length : close + 2;
  }
  return -1;
}

/** The string literals (and template text) of a JS expression, with their offsets. */
function stringPieces(expr) {
  const out = [];
  let i = 0;
  const template = () => {
    let from = i;
    while (i < expr.length) {
      const ch = expr[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "`") {
        out.push({ text: expr.slice(from, i), start: from, end: i, template: true });
        i += 1;
        return;
      }
      if (ch === "$" && expr[i + 1] === "{") {
        out.push({ text: expr.slice(from, i), start: from, end: i, template: true });
        i += 2;
        code(true);
        from = i;
        continue;
      }
      i += 1;
    }
  };
  const code = (untilBrace) => {
    let depth = 0;
    while (i < expr.length) {
      const ch = expr[i];
      const skip = commentEnd(expr, i);
      if (skip > 0) {
        i = skip;
        continue;
      }
      if (ch === '"' || ch === "'") {
        const from = i;
        i += 1;
        while (i < expr.length && expr[i] !== ch) i += expr[i] === "\\" ? 2 : 1;
        out.push({ text: expr.slice(from + 1, i), start: from, end: i + 1, template: false });
        i += 1;
        continue;
      }
      if (ch === "`") {
        i += 1;
        template();
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        if (depth === 0 && untilBrace) {
          i += 1;
          return;
        }
        depth -= 1;
      }
      i += 1;
    }
  };
  code(false);
  return out;
}

/** The value of `className=` in a tag's attributes: the expression text, or null. */
function classNameValue(attrs) {
  const m = /\sclassName=/.exec(attrs);
  if (!m) return null;
  let i = m.index + m[0].length;
  const open = attrs[i];
  if (open === '"' || open === "'") {
    const end = attrs.indexOf(open, i + 1);
    return end < 0 ? null : attrs.slice(i, end + 1);
  }
  if (open !== "{") return null;
  let depth = 0;
  const from = i;
  for (; i < attrs.length; i += 1) {
    const ch = attrs[i];
    const skip = commentEnd(attrs, i);
    if (skip > 0) {
      i = skip - 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch;
      i += 1;
      while (i < attrs.length && attrs[i] !== q) i += attrs[i] === "\\" ? 2 : 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return attrs.slice(from + 1, i);
    }
  }
  return null;
}

/** `const NAME = <expression>;` of a source whose expression holds a class string and no block. */
export function stringConstants(src) {
  const out = new Map();
  for (const m of src.matchAll(
    /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;{}=]*?(?:"|'|`)[^;{}]*?);/g,
  )) {
    const [, name, rhs] = m;
    if (rhs.length > 600 || /=>|\bawait\b|\bfunction\b/.test(rhs)) continue;
    out.set(name, rhs.trim());
  }
  return out;
}

/** The expression with the identifiers it names (outside strings) replaced by their constants. */
function inlineConstants(expr, constants, depth = 0) {
  if (constants.size === 0 || depth > 2) return expr;
  const strings = stringPieces(expr);
  const inString = (i) => strings.some((p) => i >= p.start && i < p.end);
  return expr.replace(/(?<![\w$.])([A-Za-z_$][\w$]*)(?![\w$])/g, (word, name, at) => {
    if (inString(at) || !constants.has(name)) return word;
    const rhs = constants.get(name) ?? "";
    // A plain literal goes in as it is, so `on && ROW_ON` still reads as a condition.
    if (/^(?:"[^"]*"|'[^']*'|`[^`$]*`)$/.test(rhs)) return rhs;
    return `(${inlineConstants(rhs, constants, depth + 1)})`;
  });
}

/** The text of a condition's else branch, from its `:` up to the end of the argument it sits in. */
function elseBranch(expr, from) {
  let depth = 0;
  let i = expr.indexOf(":", from) + 1;
  const start = i;
  for (; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") {
      if (depth === 0) break;
      depth -= 1;
    } else if (ch === "," && depth === 0) break;
  }
  return expr.slice(start, i);
}

/**
 * The classes of a className expression: `fixed` always apply; each condition is a pair of branches
 * (`yes`, `no`), one of which may be empty.
 */
function classBranches(expr) {
  const pieces = stringPieces(expr);
  const fixed = [];
  const conditions = [];
  const used = new Set();
  pieces.forEach((p, k) => {
    if (used.has(k)) return;
    const before = expr.slice(0, p.start).trimEnd();
    const after = expr.slice(p.end).trimStart();
    if (p.template) {
      fixed.push(p.text);
      return;
    }
    if (/[^?]\?$/.test(before) || before === "?") {
      const next = pieces[k + 1];
      const pairs = after.startsWith(":") && next && expr.slice(p.end, next.start).trim() === ":";
      if (pairs) used.add(k + 1);
      // `a ? "x" : b ? "y" : "z"`: what "x" is set against is another condition; it is not read.
      else if (after.startsWith(":") && /[^?]\?(?![?.])/.test(elseBranch(expr, p.end))) return;
      conditions.push({ yes: p.text, no: pairs ? next.text : "" });
      return;
    }
    if (before.endsWith("&&")) {
      conditions.push({ yes: p.text, no: "" });
      return;
    }
    if (after.startsWith(":") && /[{,]$/.test(before)) {
      // clsx's object form: { "bg-accent-soft": on }
      conditions.push({ yes: p.text, no: "" });
      return;
    }
    if (before.endsWith(":") && !/[{,]\s*[\w$"']+\s*:$/.test(before)) {
      conditions.push({ yes: "", no: p.text });
      return;
    }
    fixed.push(p.text);
  });
  return { fixed: fixed.join(" "), conditions };
}

const classesOf = (text) =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .map(readClass)
    .filter((c) => c !== null);
const isChosenVariant = (v) => CHOSEN_VARIANT.test(v);
/** The classes that apply only in the chosen state (variants stripped), and the plain ones. */
function split(text) {
  const chosen = [];
  const plain = [];
  for (const c of classesOf(text)) {
    if (c.variants.length === 0) plain.push(c);
    else if (c.variants.every(isChosenVariant)) chosen.push({ ...c, variants: [] });
  }
  return { chosen, plain };
}

/**
 * The weight that applies, in a set of classes that apply together, or null when none is set or the
 * cascade cannot say (two weights of the same strength fight on class order).
 */
function effectiveWeight(plain, chosenVariants = []) {
  const pick = (list) => {
    const important = list.filter((c) => c.important);
    const pool = important.length ? important : list;
    const weights = [...new Set(pool.map((c) => c.weight))];
    return pool.length === 0 ? undefined : weights.length === 1 ? weights[0] : null;
  };
  const weights = (list) =>
    list.flatMap((c) => {
      const w = WEIGHT.exec(c.utility);
      if (w) return [{ weight: WEIGHT_OF[w[1]], important: c.important, type: false }];
      const t = TYPE_WEIGHT.exec(c.utility);
      return t ? [{ weight: typeWeight(t[1]), important: c.important, type: true }] : [];
    });
  const base = weights(plain);
  // A type role sets the whole font and beats a plain `font-*` (website-boards.test.mjs).
  const typed = base.some((w) => w.type && !w.important)
    ? base.filter((w) => w.type || w.important)
    : base;
  const chosen = weights(chosenVariants);
  // A chosen-state variant beats every plain class of the same strength (variants sort later).
  const baseImportant = typed.some((w) => w.important);
  const winning = chosen.filter((w) => w.important || !baseImportant);
  const result = winning.length ? pick(winning) : pick(typed);
  return result === undefined ? null : result;
}

/** The look of a set of classes that apply together. */
function look(plain, chosenVariants = []) {
  const all = [...plain, ...chosenVariants];
  return {
    tint: all.some((c) => TINT.test(c.utility)),
    strong: new Set(all.filter((c) => STRONG.test(c.utility)).map((c) => c.utility)),
    weight: effectiveWeight(plain, chosenVariants),
    setsWeight: all.some((c) => WEIGHT.test(c.utility) || TYPE_WEIGHT.test(c.utility)),
  };
}

/** The body of the element whose opening tag ends at `end`: up to its matching close tag. */
function bodyOf(src, tag, end, selfClosing) {
  if (selfClosing) return "";
  const esc = tag.replace(/\./g, "\\.");
  const re = new RegExp(String.raw`<${esc}(?=[\s/>])|<\/${esc}\s*>`, "g");
  re.lastIndex = end;
  let depth = 1;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) return src.slice(end, m.index);
    } else {
      // A copy: `matchAll` starts from the shared TAG's lastIndex, so it is never moved.
      const tagAt = new RegExp(TAG.source, "g");
      tagAt.lastIndex = m.index;
      const open = tagAt.exec(src);
      if (open && open.index === m.index && !open[0].endsWith("/>")) depth += 1;
    }
  }
  return src.slice(end);
}

/**
 * Chosen items drawn with the tint and no second signal (`{ line, why }`), and shared controls whose
 * chosen weight an instance class beats.
 */
export function findTintOnlyProblems(src, sharedConstants = new Map()) {
  const constants = new Map([...sharedConstants, ...stringConstants(src)]);
  const problems = [];
  const ownMarkers = localMarkers(src);
  const lineAt = (i) => src.slice(0, i).split("\n").length;
  for (const { whole, tag, attrs, index: at } of allTags(src)) {
    const value = classNameValue(attrs);
    const shared = SHARED_WEIGHT_TAGS.has(tag);
    if (value === null && !shared) continue;
    const expr = value === null ? "" : inlineConstants(value, constants);
    const { fixed, conditions } = classBranches(expr);
    const base = split(fixed);
    const end = at + whole.length;
    const body = () => bodyOf(src, tag, end, whole.endsWith("/>"));
    const marker = () => {
      const text = body();
      return MARKER.test(text) || ownMarkers.some((name) => new RegExp(`<${name}\\b`).test(text));
    };
    const isGroup = classesOf(fixed).some(
      (c) => c.variants.length === 0 && /^group(?:\/[\w-]+)?$/.test(c.utility),
    );
    const groupWeight = () => isGroup && GROUP_WEIGHT.test(body());

    if (shared) {
      // The shared chosen weight (600) is a components-layer rule: any weight utility beats it.
      const rest = look(base.plain);
      const chosen = look(base.plain, base.chosen);
      if (
        rest.setsWeight &&
        !((chosen.weight ?? 0) >= HEAVY_WEIGHT && (rest.weight ?? 0) < HEAVY_WEIGHT) &&
        !marker()
      ) {
        problems.push({
          line: lineAt(at),
          why: `<${tag}> sets its own weight, which beats the shared chosen weight — give the chosen state a weight that wins (\`data-[selected=true]:font-semibold!\` beside a \`font-*!\`), or leave the weight to the shared control`,
        });
      }
      continue;
    }

    // The chosen look: the chosen-state variants of the fixed classes, or, on an element that says
    // it is chosen, the branch with the tint (a drop target or a drawing is not a choice).
    const looks = [];
    if (base.chosen.some((c) => TINT.test(c.utility))) {
      looks.push({ rest: look(base.plain), chosen: look(base.plain, base.chosen) });
    }
    const says = SAYS_CHOSEN.test(attrs);
    for (const { yes, no } of says ? conditions : []) {
      const y = split(yes);
      const n = split(no);
      const yTint = [...y.plain, ...y.chosen].some((c) => TINT.test(c.utility));
      const nTint = [...n.plain, ...n.chosen].some((c) => TINT.test(c.utility));
      if (yTint === nTint) continue;
      const [on, off] = yTint ? [y, n] : [n, y];
      looks.push({
        rest: look([...base.plain, ...off.plain]),
        chosen: look([...base.plain, ...on.plain], [...base.chosen, ...on.chosen]),
      });
    }
    for (const { rest, chosen } of looks) {
      const weight = (chosen.weight ?? 0) >= HEAVY_WEIGHT && (rest.weight ?? 0) < HEAVY_WEIGHT;
      const strong = [...chosen.strong].some((u) => !rest.strong.has(u));
      if (weight || strong || marker() || groupWeight()) continue;
      problems.push({
        line: lineAt(at),
        why: `a chosen <${tag}> is the tint alone — give it the strong weight (600 when chosen, under 600 at rest, winning over any \`font-*!\` or \`type-*\`; on its words, \`group\` with \`group-aria-[current=true]:font-semibold\`) or its mark (<SelectedMark>)`,
      });
      break;
    }
  }
  return problems.sort((a, b) => a.line - b.line);
}

/** The string constants every console file may import, by name, when only one file declares it. */
function sharedConstantsOf(sources) {
  const seen = new Map();
  const twice = new Set();
  for (const src of sources) {
    for (const [name, rhs] of stringConstants(src)) {
      if (seen.has(name)) twice.add(name);
      else seen.set(name, rhs);
    }
  }
  for (const name of twice) seen.delete(name);
  // Only exported-style class constants (`ROW_ON`, `cardCls`) holding a plain literal cross files: a
  // condition, or a local word like `active`, belongs to the file that wrote it.
  for (const [name, rhs] of seen) {
    const classy = /^[A-Z][A-Z0-9_]+$|(?:Cls|Class|Classes)$/.test(name);
    if (!classy || !/^(?:"[^"]*"|'[^']*'|`[^`$]*`)$/.test(rhs)) seen.delete(name);
  }
  return seen;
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
  const sources = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
  const shared = sharedConstantsOf(sources.values());
  const problems = files.flatMap((f) => {
    const src = sources.get(f) ?? "";
    return [...findSelectedRingProblems(src), ...findTintOnlyProblems(src, shared)].map(
      (p) => `${relative(consoleDir, f)}:${p.line}  ${p.why}`,
    );
  });
  if (problems.length) {
    console.error(`check-selected-ring: ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error('\nSee apps/academorix/docs/src/internal/standards/ui.md "Selected / current".');
    process.exit(1);
  }
  console.log(`check-selected-ring: ok (${files.length} files)`);
}
