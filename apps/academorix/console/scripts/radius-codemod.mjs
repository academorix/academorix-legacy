#!/usr/bin/env node
/*
 * Radius codemod and counter (cbc6fc6270:docs/plans/radius-and-field-unification.md, sections 4 and 5).
 *
 * A screen may write only `rounded-control`, `rounded-surface` and `rounded-full` (and their side
 * forms), plus `rounded-none` and `rounded-inherit`, which pick no value. The bare `rounded-app-tile`
 * (the app tile role, ui.md "Radius roles") is kept and not counted: only the tile component writes
 * it, which `app-tile-corner.test.mjs` holds; a side form of it counts like any other. This script
 *
 *   - renames the hand-typed corner classes by the rules of plan 4.1 (control or container, the mark
 *     rule, the pill review, side forms, arbitrary values listed for a person), and
 *   - counts what is left (`countCorners`), which the ratchet test uses as its ceiling.
 *
 * It reads each JSX opening tag with a small scanner, in the spirit of `check-notices.mjs`, and
 * renames inside the string literals of the `className` attribute (a plain string, a template, or
 * `cn(...)` / `clsx(...)` arguments). What it cannot decide is listed for a person: a class that is
 * not on a JSX element (a constant, a variant map), a class in a slot prop (`classNames`,
 * `triggerClassName` …), a class built with `${...}`, a value in brackets, a pill, a mark, an unknown
 * class.
 *
 *   node scripts/radius-codemod.mjs                         dry run on the console's src
 *   node scripts/radius-codemod.mjs --root ../operator/src  dry run on the Ops console
 *   node scripts/radius-codemod.mjs --summary               only the counts
 *   node scripts/radius-codemod.mjs --write                 rename in place (the sweep, R1-03)
 *
 * Nothing is written without `--write`; `--dry-run` is accepted and is the default.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The console's `src`, the default root. */
export const CONSOLE_SRC = fileURLToPath(new URL("../src", import.meta.url));

/**
 * Files where a corner is content, not interface (plan 4.2). Paths are relative to the console's
 * `src`; an entry ending in `/*` covers the folder. The counter skips them and the codemod leaves
 * them alone. The list may only shrink.
 */
export const ALLOW_LIST = [
  {
    path: "components/onboarding/desktop-welcome.tsx",
    reason: "draws a system alert the way macOS or Windows draws one",
  },
  { path: "components/auth/slides.tsx", reason: "product mock-ups inside the sign-in art" },
  { path: "components/auth/carousel.tsx", reason: "product mock-ups inside the sign-in art" },
  {
    path: "components/dashboard/settings/branding-editor/*",
    reason: "previews of the academy's own look, email included",
  },
  { path: "components/studio/board-canvas.tsx", reason: "pitch tokens and board objects" },
  { path: "components/studio/lineup-builder.tsx", reason: "pitch tokens and board objects" },
  { path: "components/studio/plan-builder.tsx", reason: "pitch tokens and board objects" },
  {
    path: "components/dashboard/marketing/content-editor.tsx",
    reason: "message bubbles with one tight corner",
  },
  {
    path: "components/dashboard/care/message-parts.tsx",
    reason: "message bubbles with one tight corner",
  },
  { path: "components/dashboard/reports/report-charts.tsx", reason: "bar ends in a chart" },
  { path: "components/dashboard/footbar/charts.tsx", reason: "bar ends in a chart" },
];

/**
 * True when `rel` (posix, relative to the console's `src`) is covered by an allow-list entry. An
 * entry is a file path, or a folder written `folder/*` (the star only at the very end); a star
 * anywhere else is not a pattern.
 */
export function isAllowListed(rel, list = ALLOW_LIST) {
  return list.some((e) => {
    const folder = e.path.endsWith("/*") && !e.path.slice(0, -1).includes("*");
    return folder ? rel.startsWith(e.path.slice(0, -1)) : rel === e.path;
  });
}

/**
 * Where the allow-list applies for a `--root`: inside the console's `src` (the whole of it or any
 * folder or file under it) the list applies and paths are read against `src`, so a partial root
 * cannot reach an exempt file. Anywhere else (the Ops console) there is no list.
 */
export function allowScope(root) {
  const r = resolve(root);
  const inside = r === CONSOLE_SRC || r.startsWith(CONSOLE_SRC + sep);
  return inside ? { allow: ALLOW_LIST, base: CONSOLE_SRC } : { allow: [], base: r };
}

// ---------------------------------------------------------------------------------------------
// Reading source

/** `src` with every comment replaced by spaces (newlines kept), so offsets and lines still match. */
export function maskComments(src) {
  return scanSource(src).masked;
}

/**
 * `{ masked, strings }`: `masked` is `src` without comments; `strings` are the `[start, end)` ranges
 * of string literals and of the literal parts of templates (not of their `${}` code), in order.
 */
export function scanSource(src) {
  const out = src.split("");
  const strings = [];
  const blank = (a, b) => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  function code(inBraces) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      const n = src[i + 1];
      if (c === "/" && n === "/" && src[i - 1] !== ":") {
        const s = i;
        while (i < src.length && src[i] !== "\n") i++;
        blank(s, i);
        continue;
      }
      if (c === "/" && n === "*") {
        const s = i;
        const e = src.indexOf("*/", i + 2);
        i = e < 0 ? src.length : e + 2;
        blank(s, i);
        continue;
      }
      if (c === '"' || c === "'") {
        const s = i;
        i++;
        while (i < src.length && src[i] !== c && src[i] !== "\n") {
          if (src[i] === "\\") i++;
          i++;
        }
        if (src[i] === c) i++;
        strings.push([s, i]);
        continue;
      }
      if (c === "`") {
        i++;
        template();
        continue;
      }
      if (inBraces) {
        if (c === "{") depth++;
        else if (c === "}") {
          if (depth === 0) return;
          depth--;
        }
      }
      i++;
    }
  }
  function template() {
    let seg = i;
    while (i < src.length) {
      const c = src[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "`") {
        strings.push([seg, i]);
        i++;
        return;
      }
      if (c === "$" && src[i + 1] === "{") {
        strings.push([seg, i]);
        i += 2;
        code(true);
        i++;
        seg = i;
        continue;
      }
      i++;
    }
    strings.push([seg, i]);
  }
  code(false);
  strings.sort((a, b) => a[0] - b[0]);
  return { masked: out.join(""), strings };
}

/** True when offset `at` lies inside one of the sorted `[start, end)` ranges. */
function inRanges(ranges, at) {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [a, b] = ranges[mid];
    if (at < a) hi = mid - 1;
    else if (at >= b) lo = mid + 1;
    else return true;
  }
  return false;
}

function skipString(s, i) {
  const q = s[i];
  i++;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (q === "`" && c === "$" && s[i + 1] === "{") {
      i = skipBraces(s, i + 1);
      continue;
    }
    if (c === q) return i + 1;
    if (c === "\n" && q !== "`") return i;
    i++;
  }
  return i;
}

function skipBraces(s, i) {
  let depth = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(s, i);
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return i;
}

const isSpace = (c) => c === " " || c === "\n" || c === "\t" || c === "\r";
const KEYWORDS_BEFORE_JSX = new Set([
  "return",
  "yield",
  "await",
  "else",
  "default",
  "case",
  "in",
  "of",
  "typeof",
  "void",
]);

/** One JSX opening tag starting at `lt` (`m[lt] === "<"`), or null when it is not one. */
export function parseTag(m, lt) {
  let p = lt - 1;
  while (p >= 0 && isSpace(m[p])) p--;
  if (p >= 0 && /[A-Za-z0-9_$)\]]/.test(m[p])) {
    // `Foo<Bar>` and `a<b` (no space) are generics and comparisons. A tag after JSX text
    // (`Hello <b className=…>`, or on the next line) has white space before the `<`.
    const gap = p < lt - 1;
    let w = p;
    while (w >= 0 && /[A-Za-z0-9_$]/.test(m[w])) w--;
    if (!gap && !KEYWORDS_BEFORE_JSX.has(m.slice(w + 1, p + 1))) return null;
  }
  let i = lt + 1;
  const nm = /^[A-Za-z][\w.]*/.exec(m.slice(i, i + 80));
  if (!nm) return null;
  const name = nm[0];
  i += name.length;
  const attrs = [];
  for (;;) {
    while (isSpace(m[i])) i++;
    if (i >= m.length) return null;
    if (m[i] === ">") return { name, attrs, start: lt, end: i + 1 };
    if (m[i] === "/" && m[i + 1] === ">") return { name, attrs, start: lt, end: i + 2 };
    if (m[i] === "{") {
      const e = skipBraces(m, i);
      attrs.push({ name: "...", vs: i, ve: e, kind: "spread" });
      i = e;
      continue;
    }
    const a = /^[A-Za-z_$][\w$:.-]*/.exec(m.slice(i, i + 80));
    if (!a) return null;
    const an = a[0];
    i += an.length;
    let j = i;
    while (isSpace(m[j])) j++;
    if (m[j] !== "=") {
      attrs.push({ name: an, vs: i, ve: i, kind: "bool" });
      continue;
    }
    j++;
    while (isSpace(m[j])) j++;
    const q = m[j];
    if (q === '"' || q === "'") {
      const e = m.indexOf(q, j + 1);
      if (e < 0) return null;
      attrs.push({ name: an, vs: j, ve: e + 1, kind: "string" });
      i = e + 1;
    } else if (q === "{") {
      const e = skipBraces(m, j);
      attrs.push({ name: an, vs: j, ve: e, kind: "expr" });
      i = e;
    } else return null;
  }
}

/** Every JSX opening tag in the masked source. */
export function findTags(m) {
  const tags = [];
  for (let k = m.indexOf("<"); k >= 0; k = m.indexOf("<", k + 1)) {
    if (!/[A-Za-z]/.test(m[k + 1] ?? "")) continue;
    const t = parseTag(m, k);
    if (t) tags.push(t);
  }
  return tags;
}

// ---------------------------------------------------------------------------------------------
// Corner classes

const CORNER = /(?<![A-Za-z0-9_-])rounded(?:-(?:[a-z0-9]+|\[[^\]\s"'`]+\]))*(?![A-Za-z0-9_-])/g;
const DYNAMIC = /(?<![A-Za-z0-9_-])rounded(?:-[a-z0-9]+)*-?(?=\$\{)/g;
const SIDE = /^rounded(?:-(s|e|t|b|l|r|ss|se|ee|es|tl|tr|bl|br)(?=-|$))?(?:-(.+))?$/;

/** `rounded-t-lg` becomes `{ side: "t", size: "lg" }`; a bare `rounded` has no size. */
export function parseCorner(token) {
  const m = SIDE.exec(token);
  return m ? { side: m[1], size: m[2] } : { side: undefined, size: undefined };
}

/** Sizes that pick no value or are the three roles: never counted as hand-typed. */
const ALLOWED_SIZES = new Set(["control", "surface", "full", "none", "inherit"]);

/** The app tile role (ui.md "Radius roles"): kept only bare, never as a side form. */
const APP_TILE = "app-tile";

/** True when the token is a corner class that picks a value other than the three roles. */
export function isOtherCorner(token) {
  const { side, size } = parseCorner(token);
  if (size === APP_TILE) return side !== undefined;
  return !(size !== undefined && ALLOWED_SIZES.has(size));
}

/** The corner tokens `{ token, at, end }` in masked source: real classes only. */
export function findCornerTokens(m, strings) {
  const out = [];
  for (const x of m.matchAll(CORNER)) {
    const token = x[0];
    const at = x.index;
    // A bare `rounded` is also an English word and a variable name: a class only inside a string
    // (a literal or the literal part of a template, on one line or many).
    if (token === "rounded" && !inRanges(strings, at)) continue;
    out.push({ token, at, end: at + token.length });
  }
  return out;
}

/** The counts of plan 5 for one source file. */
export function countCorners(src) {
  const { masked: m, strings } = scanSource(src);
  let other = 0;
  let full = 0;
  let arbitrary = 0;
  for (const { token } of findCornerTokens(m, strings)) {
    const { size } = parseCorner(token);
    if (size === "full") full++;
    else if (isOtherCorner(token)) {
      other++;
      if (size?.startsWith("[")) arbitrary++;
    }
  }
  return { other, full, arbitrary };
}

// ---------------------------------------------------------------------------------------------
// Element kind and size (plan 4.1)

const CONTROL_TAGS = new Set(["button", "a", "input", "textarea", "summary", "label"]);
const CONTROL_ROLES = new Set([
  "button",
  "tab",
  "menuitem",
  "option",
  "switch",
  "checkbox",
  "radio",
]);
/**
 * Beyond plan 4.1, which names HTML tags only: a component draws a control when its last name
 * segment is one of these (`Tooltip.Trigger`, `Disclosure.Trigger`, `CheckboxButtonGroup.Item`,
 * `<Button>`), or ends in `Button` or `Link` (`CopyButton`, `SubmitButton`, `NavLink`). A group
 * (`CheckboxGroup`) is a container.
 */
export const CONTROL_COMPONENTS = new Set([
  "Button",
  "IconButton",
  "Link",
  "NavLink",
  "Input",
  "TextArea",
  "Textarea",
  "Tab",
  "Trigger",
  "Item",
  "Radio",
  "Checkbox",
  "Switch",
]);

/** True when a JSX tag name (`Tooltip.Trigger`, `CopyButton`) is a component that draws a control. */
export function isControlComponent(name) {
  const last = name.split(".").pop();
  return CONTROL_COMPONENTS.has(last) || /(?:Button|Link)$/.test(last);
}

/** Control or container, and why. `code` is the masked source the tag was read from. */
export function elementKind(tag, code) {
  const text = (a) => code.slice(a.vs, a.ve);
  if (CONTROL_TAGS.has(tag.name)) return { control: true, why: `<${tag.name}>` };
  if (isControlComponent(tag.name)) return { control: true, why: `<${tag.name}>` };
  for (const a of tag.attrs) {
    if (a.name === "role") {
      const v = /["']([a-z]+)["']/.exec(text(a))?.[1];
      if (v && CONTROL_ROLES.has(v)) return { control: true, why: `<${tag.name} role="${v}">` };
    }
    if (a.name === "onClick" || a.name === "onPress")
      return { control: true, why: `<${tag.name} ${a.name}>` };
  }
  return { control: false, why: `<${tag.name}>` };
}

const SIZE_CLASS = /(?<![\w:[\]-])(size|h|w)-(\d+(?:\.\d+)?|px|\[\d+(?:\.\d+)?px\])(?![\w\-/.])/g;

/** The size classes of one `className` text, e.g. `["size-8"]` or `["h-1.5", "w-6"]`. */
export function sizeClasses(text) {
  return [...text.matchAll(SIZE_CLASS)].map((x) => x[0]);
}

/** True when a size class is 24 px or smaller (`size-1` to `size-6`, `[24px]`, `px`). */
export function isMarkSized(text) {
  return sizeClasses(text).some((c) => {
    const v = c.slice(c.indexOf("-") + 1);
    if (v === "px") return true;
    if (v.startsWith("[")) return parseFloat(v.slice(1)) <= 24;
    return parseFloat(v) <= 6;
  });
}

// ---------------------------------------------------------------------------------------------
// The mapping (pure)

const LARGE = new Set(["2xl", "3xl"]);

/**
 * What to do with one corner class on one element.
 * `{ action: "rename" | "keep" | "list", to?, rule, look? }`: `rule` names the table row of plan 4.1,
 * `look` adds a "decide by eye" line to a rename. `el` is `{ control, mark, skeleton }`: `mark` is true when
 * the element is 24 px or smaller on one side, `skeleton` when it is a `Skeleton` (the theme gives it
 * the mark corner, so its class is removed by hand, not renamed).
 */
export function mapCorner(token, el) {
  const { side, size } = parseCorner(token);
  const to = (sz) => `rounded${side ? `-${side}` : ""}-${sz}`;
  if (size === "none" || size === "inherit" || size === "control" || size === "surface")
    return { action: "keep", rule: "kept" };
  if (size === APP_TILE && side === undefined) return { action: "keep", rule: "kept" };
  if (size === "full") return { action: "list", rule: "pill", note: "pill review" };
  if (size?.startsWith("["))
    return { action: "list", rule: "arbitrary", note: "value in brackets" };
  if (size === "toolbar") {
    return el.control
      ? { action: "rename", to: to("control"), rule: "toolbar" }
      : { action: "list", rule: "toolbar-on-container", note: "`rounded-toolbar` on a container" };
  }
  const small = size === undefined || size === "sm" || size === "xs";
  const known =
    small || size === "md" || size === "lg" || size === "xl" || size === "field" || LARGE.has(size);
  if (!known) return { action: "list", rule: "unknown", note: `unknown corner class ${token}` };
  if (el.skeleton)
    return {
      action: "list",
      rule: "skeleton",
      note: "remove the class: the theme sets the skeleton's corner",
    };
  if (el.control) {
    if (LARGE.has(size) || size === "xs")
      return { action: "rename", to: to("control"), rule: "control-look", look: true };
    return { action: "rename", to: to("control"), rule: "control" };
  }
  if (size === "field")
    return { action: "list", rule: "container-field", note: "`rounded-field` on a container" };
  if (small) {
    return el.mark
      ? { action: "list", rule: "mark", note: "a mark drawn by hand: use the shared part" }
      : { action: "rename", to: to("control"), rule: "container-small" };
  }
  return { action: "rename", to: to("surface"), rule: "container-surface" };
}

// ---------------------------------------------------------------------------------------------
// Planning one file

/**
 * The plan for one source file: `{ renames, decide, kept, edits }`. A rename is
 * `{ line, from, to, rule, element }`, a line for a person is `{ line, token, kind, element, size,
 * note }`, `edits` are `{ at, end, to }` offsets in the source.
 */
export function planSource(src) {
  const { masked: m, strings } = scanSource(src);
  const tags = findTags(m);
  const lineOf = (at) => {
    let n = 1;
    for (let k = m.indexOf("\n"); k >= 0 && k < at; k = m.indexOf("\n", k + 1)) n++;
    return n;
  };
  const owner = (at) => {
    let best = null;
    for (const t of tags) {
      if (t.start > at) break;
      if (t.end <= at) continue;
      const a = t.attrs.find((x) => x.vs <= at && at < x.ve);
      if (a && (!best || t.start > best.tag.start)) best = { tag: t, attr: a };
    }
    return best;
  };
  const plan = { renames: [], decide: [], kept: 0, edits: [] };

  for (const { token, at, end } of findCornerTokens(m, strings)) {
    const line = lineOf(at);
    const own = owner(at);
    if (!own) {
      plan.decide.push({
        line,
        token,
        kind: "outside-tag",
        element: "(not on a JSX element)",
        size: "",
        note: "a constant, helper or variant map: the element is unknown",
      });
      continue;
    }
    const { tag, attr } = own;
    const kind = elementKind(tag, m);
    const cls = tag.attrs.find((a) => a.name === "className" || a.name === "class");
    const clsText = cls ? m.slice(cls.vs, cls.ve) : "";
    const size = sizeClasses(clsText).join(" ");
    const element = `${kind.why} ${kind.control ? "control" : "container"}`;
    if (attr.name !== "className" && attr.name !== "class") {
      plan.decide.push({
        line,
        token,
        kind: "slot",
        element,
        size,
        note: `in the \`${attr.name}\` prop: the part it styles is not known`,
      });
      continue;
    }
    const r = mapCorner(token, {
      control: kind.control,
      mark: isMarkSized(clsText),
      skeleton: tag.name.split(".").pop() === "Skeleton",
    });
    if (r.action === "keep") plan.kept++;
    else if (r.action === "list")
      plan.decide.push({ line, token, kind: r.rule, element, size, note: r.note });
    else {
      plan.renames.push({ line, from: token, to: r.to, rule: r.rule, element });
      plan.edits.push({ at, end, to: r.to });
      if (r.look)
        plan.decide.push({
          line,
          token,
          kind: "look",
          element,
          size,
          note: `renamed to ${r.to}: look at it, it was ${token}`,
        });
    }
  }
  for (const x of m.matchAll(DYNAMIC)) {
    const own = owner(x.index);
    plan.decide.push({
      line: lineOf(x.index),
      token: `${x[0]}\${…}`,
      kind: "dynamic",
      element: own ? `<${own.tag.name}>` : "(not on a JSX element)",
      size: "",
      note: "a class built from a value: cannot be renamed",
    });
  }
  return plan;
}

/** `src` with the plan's renames applied. */
export function applyEdits(src, edits) {
  let out = src;
  for (const e of [...edits].sort((a, b) => b.at - a.at))
    out = out.slice(0, e.at) + e.to + out.slice(e.end);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The tree

/** Source files under `root`: `.ts` and `.tsx`, not tests, not declarations. */
export function sourceFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === "node_modules") continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts"))
        out.push(p);
    }
  };
  if (statSync(root).isFile()) return [root];
  walk(root);
  return out;
}

/**
 * Counts of plan 5 for a whole tree: `{ other, full, arbitrary, files, skipped }`. `allow` entries
 * are read against `base` (the console's `src`; the root itself when not given).
 */
export function countTree(root, allow = [], base = root) {
  let other = 0;
  let full = 0;
  let arbitrary = 0;
  let skipped = 0;
  let files = 0;
  for (const file of sourceFiles(root)) {
    const rel = relative(base, file).split(sep).join("/");
    if (isAllowListed(rel, allow)) {
      skipped++;
      continue;
    }
    files++;
    const c = countCorners(readFileSync(file, "utf8"));
    other += c.other;
    full += c.full;
    arbitrary += c.arbitrary;
  }
  return { other, full, arbitrary, files, skipped };
}

/** Plans for a whole tree: `[{ rel, file, plan }]`, allow-listed files left out. */
export function planTree(root, allow = [], base = root) {
  const out = [];
  let skipped = 0;
  for (const file of sourceFiles(root)) {
    const rel = relative(base, file).split(sep).join("/");
    if (isAllowListed(rel, allow)) {
      skipped++;
      continue;
    }
    const plan = planSource(readFileSync(file, "utf8"));
    if (plan.renames.length || plan.decide.length || plan.kept) out.push({ rel, file, plan });
  }
  return { files: out, skipped };
}

const RULE_TEXT = {
  control: "control: rounded, sm, md, lg, xl, field -> control",
  "control-look": "control: 2xl, 3xl, xs -> control (and listed for a look)",
  toolbar: "control: rounded-toolbar -> control",
  "container-surface": "container: md, lg, xl, 2xl, 3xl -> surface",
  "container-small": "container: rounded, sm, xs, not a mark -> control",
};
const LIST_TEXT = {
  pill: "rounded-full: pill review (kept)",
  mark: "mark rule: a mark drawn by hand (kept)",
  skeleton: "corner class on a Skeleton: delete it, the theme sets the corner",
  arbitrary: "value in brackets (kept)",
  look: "renamed, look at it (2xl, 3xl, xs on a control)",
  "outside-tag": "class not on a JSX element: constant, helper or variant map",
  slot: "class in a slot prop (classNames, triggerClassName ...)",
  dynamic: "class built with ${...}",
  unknown: "unknown corner class",
  "container-field": "rounded-field on a container",
  "toolbar-on-container": "rounded-toolbar on a container",
};

/** Counts by rule: `{ renamed: Map, listed: Map, kept, total }` for `planTree`'s files. */
export function summarize(files) {
  const renamed = new Map();
  const listed = new Map();
  let kept = 0;
  let people = 0;
  for (const { plan } of files) {
    kept += plan.kept;
    for (const r of plan.renames) renamed.set(r.rule, (renamed.get(r.rule) ?? 0) + 1);
    for (const d of plan.decide) {
      listed.set(d.kind, (listed.get(d.kind) ?? 0) + 1);
      if (d.kind !== "look") people++;
    }
  }
  const total = [...renamed.values()].reduce((a, b) => a + b, 0);
  return { renamed, listed, kept, renames: total, forAPerson: people };
}

function formatSummary(s, root, skipped) {
  const lines = [`radius-codemod: ${root}`, `files skipped by the allow-list: ${skipped}`, ""];
  lines.push(`renames by rule (${s.renames} in all):`);
  for (const [k, text] of Object.entries(RULE_TEXT))
    lines.push(`  ${String(s.renamed.get(k) ?? 0).padStart(5)}  ${text}`);
  lines.push("", `left for a person (${s.forAPerson} lines, plus the renames marked "look"):`);
  for (const [k, text] of Object.entries(LIST_TEXT))
    lines.push(`  ${String(s.listed.get(k) ?? 0).padStart(5)}  ${text}`);
  lines.push(
    "",
    `kept as they are (rounded-none, rounded-inherit, rounded-control, rounded-surface, rounded-app-tile): ${s.kept}`,
  );
  return lines.join("\n");
}

function formatPlan(files) {
  const out = [];
  out.push("== Renames ==");
  for (const { rel, plan } of files) {
    if (!plan.renames.length) continue;
    out.push(rel);
    for (const r of plan.renames)
      out.push(`  L${r.line}  ${r.from} -> ${r.to}  [${r.rule}]  ${r.element}`);
  }
  out.push("", "== For a person ==");
  for (const { rel, plan } of files) {
    if (!plan.decide.length) continue;
    out.push(rel);
    for (const d of plan.decide)
      out.push(
        `  L${d.line}  ${d.token}  [${d.kind}]  ${d.element}${d.size ? `  size ${d.size}` : ""}  ${d.note}`,
      );
  }
  return out.join("\n");
}

const USAGE =
  "usage: node scripts/radius-codemod.mjs [--root <dir>] [--dry-run | --write] [--summary]";

function main(argv) {
  const usage = (why) => {
    console.error(`radius-codemod: ${why}\n${USAGE}`);
    process.exit(2);
  };
  const known = new Set(["--root", "--dry-run", "--write", "--summary"]);
  for (let k = 0; k < argv.length; k++) {
    if (argv[k] === "--root") k++;
    else if (!known.has(argv[k])) usage(`unknown argument ${argv[k]}`);
  }
  const at = argv.indexOf("--root");
  if (at >= 0 && (argv[at + 1] === undefined || argv[at + 1].startsWith("--")))
    usage("--root needs a directory");
  if (argv.includes("--write") && argv.includes("--dry-run"))
    usage("use --write or --dry-run, not both");
  const root = resolve(at >= 0 ? argv[at + 1] : CONSOLE_SRC);
  const { allow, base } = allowScope(root);
  const { files, skipped } = planTree(root, allow, base);
  const summary = summarize(files);
  if (argv.includes("--write")) {
    let changed = 0;
    for (const { file, plan } of files) {
      if (!plan.edits.length) continue;
      writeFileSync(file, applyEdits(readFileSync(file, "utf8"), plan.edits));
      changed++;
    }
    console.log(`radius-codemod: renamed ${summary.renames} classes in ${changed} files`);
    console.log(formatSummary(summary, root, skipped));
    return;
  }
  if (!argv.includes("--summary")) console.log(`${formatPlan(files)}\n`);
  console.log(formatSummary(summary, root, skipped));
  const c = countTree(root, allow, base);
  console.log(
    `\nceilings today: other corner classes ${c.other}, rounded-full ${c.full}, arbitrary ${c.arbitrary}`,
  );
  if (!argv.includes("--summary"))
    console.log("(dry run: nothing written; --write renames in place)");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
