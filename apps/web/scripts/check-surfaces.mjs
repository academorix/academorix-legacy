#!/usr/bin/env node
/**
 * The surface ladder guard (docs/standards/ui.md "Surfaces", "On the landing"; owner, 19 and 28 Nov
 * 2026: "why is each not in a card or container with a white background? Scan all sections and
 * components"). It fails, in every hand-written landing stylesheet and component:
 *
 *   grey-token   a grey fill token used anywhere (`var(--surface-secondary)`, `var(--surface-tertiary)`,
 *                `var(--default)`; the classes `bg-surface-secondary`, `bg-surface-tertiary`,
 *                `bg-default`): a cell, band, picture ground or hover inside a surface is the tint
 *                (`--ld-tint`, `--ld-tint-strong`, `--ld-hover`, `--ld-pressed`), never grey;
 *                The hover and soft steps of those tokens (`--default-hover`, `--surface-secondary-hover`)
 *                are grey too;
 *   grey-hover   a hover, pressed, active, selected, current or open fill mixed from the text colour
 *                (`color-mix(... var(--foreground) N%, transparent)`, `hover:bg-foreground/N`): hover is the
 *                surface tint (`--ld-hover`), selected the accent tint with its ring, never grey;
 *   grey-overlay a fill laid over a part as an inset shadow of 100 px or more (`inset 0 0 0 999px`) mixed
 *                from `currentColor` or the text colour: the hover step is the tint, never a grey wash;
 *   tray-bezel   a product frame's `fr-tray` that draws a ring of the ground (a box-shadow spread of 2 px
 *                or more) or pads its holder: the tray draws nothing extra;
 *   ground-rule  a group framed top and bottom by hairlines (`border-block: 1px solid var(--separator |
 *                --border)`) with no surface fill: a content group ruled on the page's ground is a
 *                `ListGroup` / `Surface` instead;
 *   ruled-list   statement columns ruled on the ground: a list laid out in two or more columns (any grid
 *                of two or more tracks: `repeat(3, …)`, `1fr 1fr`, `auto-fill`; or CSS columns), in any
 *                media context, whose items (`.x > li` or `.x li`) carry a top or bottom hairline and no
 *                surface fill (`.x li { border-top: 1px solid var(--separator) }`): each statement is a
 *                surface instead;
 *   separator-edge a surface (`background: var(--surface)`) whose edge is the hairline (`box-shadow: 0 0 0
 *                1px var(--separator)`, `border: 1px solid var(--separator)`, `border-color:
 *                var(--separator)`): a surface has ONE `border` edge, the hairline divides rows inside it.
 *                Read through the cascade: the fill may come from another rule for the same element (the
 *                same selector, or a rule whose last compound is part of the edge's own, such as `.cap`
 *                for `.hero .cap` or `.callout` for `[dir="rtl"] .callout`), in any hand-written sheet;
 *   bare-points  (components) a list of points, each with a heading, on the page's ground: a `<ul>` or
 *                `<ol>` styled by utility classes alone whose rows hold a heading and are no surface
 *                either; it is a `ListGroup` (or each point a `Surface`) instead. A list styled by its
 *                own stylesheet class is judged by the stylesheet rules above;
 *   brand-band   a `data-ld-lime-slab` written outside the kit's `BrandBand`: the one full-bleed colour
 *                band is recognised by its shared component.
 *
 * Declaring a theme token (`--surface-secondary: oklch(...)`) is not a use. Generated captures (a file
 * that starts with the `GENERATED` banner) are the app's own screens inside a frame and keep the app's
 * colours. There is no allow list.
 *
 *   node scripts/check-surfaces.mjs            (from apps/web: styles, components, app)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { parse } from "postcss";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** A file written by a generator, never by hand. */
export const isGenerated = (text) => /^\s*(\/\*|\/\/)\s*GENERATED\b/.test(text);

const GREY_VAR =
  /var\(\s*--(surface-secondary|surface-tertiary|default)(-hover|-soft|-pressed)?\s*[,)]/;
/** A theme token's own declaration (`--surface-secondary: …`, `--default-hover: …`) is not a use. */
const THEME_DECL = /^--(surface-|default(-|$))/;
const GREY_MIX =
  /color-mix\(\s*in\s+ok\w+\s*,\s*var\(--(foreground|ink|muted|chalk)\)\s*\d+(\.\d+)?%\s*,\s*transparent\s*\)/;
const STATE_SELECTOR =
  /:hover|:active|\[data-hovered|\[data-pressed|\[data-hover|\[data-selected|\[data-open|\[aria-selected|\[aria-current|\[aria-pressed|\[aria-expanded|\.is-on(?![\w-])|\.on(?![\w-])/;
const GREY_OVERLAY =
  /inset\s+0\s+0\s+0\s+\d{3,}px\s+color-mix\(\s*in\s+ok\w+\s*,\s*(currentColor|var\(--(foreground|ink|muted|chalk)\))/i;
const HAIRLINE = /^1px\s+solid\s+var\(--(separator|border)\)$/;
const SURFACE_FILL = /var\(--(surface|ld-frame-ground)\)/;
const ROW_RULE = /^border-(top|bottom|block-start|block-end)$/;
const SEPARATOR_RING = /(^|,)\s*(inset\s+)?0\s+0\s+0\s+[\d.]+px\s+var\(--separator\)/;
const SEPARATOR_BORDER = /^[\d.]+px\s+solid\s+var\(--separator\)$/;

/** The top-level parts of a CSS value, split on whitespace outside parentheses. */
const topLevel = (value) => {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const c of value) {
    if (c === "(") depth++;
    else if (c === ")") depth--;
    if (depth === 0 && /\s/.test(c)) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
};

/**
 * Whether a list's layout lays its items out in two or more columns: a grid of two or more tracks
 * (`repeat(2, …)`, `repeat(auto-fill, …)`, `1fr 1fr`, `minmax(0, 7fr) minmax(0, 5fr)`) or CSS columns.
 */
export function multiColumn(layout) {
  const count = Number.parseInt(layout["column-count"] ?? "", 10);
  if (count >= 2) return true;
  if (topLevel(layout.columns ?? "").some((p) => /^\d+$/.test(p) && Number(p) >= 2)) return true;
  const cols = (layout["grid-template-columns"] ?? "").replace(/\[[^\]]*\]/g, " ").trim();
  if (!cols || /^(none|subgrid|masonry|inherit|initial|unset)$/.test(cols)) return false;
  let tracks = 0;
  for (const part of topLevel(cols)) {
    const rep = /^repeat\(\s*([^,]+?)\s*,(.*)\)$/s.exec(part);
    if (!rep) {
      tracks += 1;
      continue;
    }
    if (/^auto-(fill|fit)$/.test(rep[1])) return true;
    tracks += (Number.parseInt(rep[1], 10) || 0) * Math.max(1, topLevel(rep[2].trim()).length);
  }
  return tracks >= 2;
}

/** A selector split into what comes before its last compound and the last compound's simple parts. */
const LAST_COMPOUND = (selector) => {
  const s = selector.replace(/\s+/g, " ").trim();
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && (c === " " || c === ">" || c === "+" || c === "~")) from = i + 1;
  }
  const last = s.slice(from).trim();
  const simple =
    last.match(/::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?|\[[^\]]*\]|[.#]?[\w-]+|\*/g) ?? [];
  return {
    anc: s
      .slice(0, from)
      .replace(/[\s>+~]+$/, "")
      .trim(),
    simple,
  };
};

/**
 * The selectors that give an element the surface fill, in one or more stylesheets: `{ anc, simple }`
 * per selector of a rule that sets `background: var(--surface)` (keyframes left out).
 * @param {string[]} sheets
 */
export function surfaceFills(sheets) {
  const out = [];
  for (const css of sheets) {
    if (isGenerated(css)) continue;
    parse(css).walkRules((r) => {
      if (inKeyframes(r) || !filled(declsOf(r))) return;
      for (const sel of r.selectors) out.push(LAST_COMPOUND(sel));
    });
  }
  return out;
}

/**
 * The classes written together on one element in the components: class → the classes beside it (a
 * name built in a template, `ig-logo-${size}`, is the pattern `ig-logo-*`).
 * @param {string[]} texts component sources
 */
export function classesTogether(texts) {
  const out = new Map();
  for (const text of texts) {
    for (const m of text.matchAll(/className=/g)) {
      const i = m.index + m[0].length;
      let expr = "";
      if (text[i] === '"') expr = text.slice(i, text.indexOf('"', i + 1) + 1);
      else if (text[i] === "{") {
        let depth = 0;
        for (let j = i; j < text.length; j++) {
          if (text[j] === "{") depth++;
          else if (text[j] === "}" && --depth === 0) {
            expr = text.slice(i, j + 1);
            break;
          }
        }
      }
      const names = [...expr.replace(/\$\{[^}]*\}/g, "*").matchAll(/(["'`])([^"'`]*)\1/g)]
        .flatMap((q) => q[2].split(/\s+/))
        .filter((n) => /^-?[A-Za-z_][\w*-]*$/.test(n));
      for (const n of names) {
        if (n.includes("*")) continue;
        const beside = out.get(n) ?? new Set();
        for (const o of names) if (o !== n) beside.add(o);
        out.set(n, beside);
      }
    }
  }
  return out;
}

/** Whether class `c` is written beside class `k` on some element (`k` may match a `name-*` pattern). */
const besides = (together, c, k) => {
  const set = together.get(c);
  if (!set) return false;
  if (set.has(k)) return true;
  return [...set].some((p) => p.endsWith("*") && k.startsWith(p.slice(0, -1)));
};

/**
 * Whether a fill rule reaches an element: its last compound is part of the element's (a class of it
 * may instead be one the components write beside one of the element's classes), and its ancestors
 * are none or the element's own.
 */
const fillReaches = (fill, sel, together) => {
  const el = LAST_COMPOUND(sel);
  const classes = el.simple.filter((x) => x.startsWith("."));
  return (
    fill.simple.some((x) => x.startsWith(".")) &&
    fill.simple.every(
      (x) =>
        el.simple.includes(x) ||
        (x.startsWith(".") && classes.some((k) => besides(together, x.slice(1), k.slice(1)))),
    ) &&
    (fill.anc === "" || fill.anc === el.anc)
  );
};

/** One side's border (`border-bottom`, `border-inline-start` …): a row rule, not an edge. */
const ONE_SIDE = /^border-(top|bottom|left|right|block|inline)(-(start|end))?$/;

/** The declarations of a rule, by property (the last one wins, as in the cascade). */
const declsOf = (rule) =>
  Object.fromEntries(
    rule.nodes.filter((n) => n.type === "decl").map((n) => [n.prop, n.value.trim()]),
  );
const filled = (decls) =>
  SURFACE_FILL.test(decls.background ?? "") || SURFACE_FILL.test(decls["background-color"] ?? "");
/** A rule inside a `@keyframes` block is a frame, not a part. */
const inKeyframes = (node) => {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "atrule" && p.name.endsWith("keyframes")) return true;
  }
  return false;
};

/**
 * Problems in one stylesheet's text: `{ rule, line, selector, text }`. `fills` are the surface fills of
 * the other hand-written sheets (`surfaceFills`), so a fill set in another sheet is read too.
 * @param {string} css
 * `together` the classes the components write on one element (`classesTogether`).
 * @param {{ fills?: { anc: string, simple: string[] }[], together?: Map<string, Set<string>> }} [options]
 */
export function checkCss(css, { fills = [], together = new Map() } = {}) {
  if (isGenerated(css)) return [];
  const out = [];
  const root = parse(css);
  const allFills = [...surfaceFills([css]), ...fills];
  root.walkDecls((d) => {
    const rule = d.parent && d.parent.type === "rule" ? d.parent : null;
    const selector = rule ? rule.selector : "";
    const line = d.source?.start?.line ?? 0;
    const hit = (name) => out.push({ rule: name, line, selector, text: `${d.prop}: ${d.value}` });
    if (!THEME_DECL.test(d.prop) && GREY_VAR.test(d.value)) hit("grey-token");
    if (
      /^background(-color)?$/.test(d.prop) &&
      STATE_SELECTOR.test(selector) &&
      GREY_MIX.test(d.value)
    ) {
      hit("grey-hover");
    }
    if (d.prop === "box-shadow" && GREY_OVERLAY.test(d.value)) hit("grey-overlay");
    if (selector.includes("fr-tray")) {
      const ring = d.prop === "box-shadow" && /\b0 0 0 ([2-9]|\d{2,})px\b/.test(d.value);
      const pad = d.prop.startsWith("padding") && selector.includes(":has(.fr-tray)");
      if (ring || pad) hit("tray-bezel");
    }
    if (!rule || inKeyframes(rule)) return;
    const own = declsOf(rule);
    if (d.prop === "border-block" && HAIRLINE.test(d.value.trim()) && !filled(own)) {
      hit("ground-rule");
    }
    const sideOnly =
      Object.keys(own).some((p) => ONE_SIDE.test(p)) &&
      !["border", "border-width", "border-style"].some((p) => p in own);
    const edge =
      (d.prop === "box-shadow" && SEPARATOR_RING.test(d.value.trim())) ||
      (d.prop === "border" && SEPARATOR_BORDER.test(d.value.trim())) ||
      (d.prop === "border-color" && /var\(--separator\)/.test(d.value) && !sideOnly);
    // the rule's own fill wins over another rule's (a tinted tray on a surface class is no surface)
    const ownFill = own.background ?? own["background-color"];
    const surface =
      filled(own) ||
      (ownFill === undefined &&
        rule.selectors.some((sel) => allFills.some((f) => fillReaches(f, sel, together))));
    if (edge && surface) hit("separator-edge");
  });
  out.push(...ruledLists(root));
  return out;
}

/** The media (and supports) conditions a rule applies under; `@layer` changes no applicability. */
const contextOf = (node) => {
  const at = [];
  for (let p = node.parent; p && p.type !== "root"; p = p.parent) {
    if (p.type === "atrule" && p.name !== "layer") at.unshift(`@${p.name} ${p.params}`);
  }
  return at.join(" ");
};

/**
 * Statement columns ruled on the ground, read through the cascade: per selector and media context
 * the declarations merge in order (a later rule that drops the hairline or adds a surface wins), and
 * a list's own layout in that context overlays its layout without a media condition.
 */
function ruledLists(root) {
  /** selector → context → { decls, lines } */
  const merged = new Map();
  root.walkRules((r) => {
    if (inKeyframes(r)) return;
    const ctx = contextOf(r);
    for (const sel of r.selectors) {
      const key = sel.replace(/\s+/g, " ").trim();
      const byCtx = merged.get(key) ?? new Map();
      const cur = byCtx.get(ctx) ?? { decls: {}, lines: {}, selector: r.selector };
      for (const n of r.nodes) {
        if (n.type !== "decl") continue;
        cur.decls[n.prop] = n.value.trim();
        cur.lines[n.prop] = n.source?.start?.line ?? 0;
      }
      byCtx.set(ctx, cur);
      merged.set(key, byCtx);
    }
  });
  const out = [];
  const seen = new Set();
  for (const [key, byCtx] of merged) {
    // the list's items: `.x > li` or `.x li` (a sibling rule `li + li` is not an item's own rule)
    const list = /^(.*?\S)\s*(?:>\s*)?li(?::[\w-]+(?:\([^)]*\))?)*$/.exec(key)?.[1];
    if (!list || /[+~]$/.test(list)) continue;
    const lists = merged.get(list);
    if (!lists) continue;
    const base = byCtx.get("")?.decls ?? {};
    for (const [ctx, item] of byCtx) {
      // a rule without a media condition applies in every context the list has; one under a
      // condition applies in that context only
      const contexts = ctx === "" ? [...lists.keys()] : [ctx];
      for (const at of contexts) {
        const decls = { ...base, ...(ctx === "" ? byCtx.get(at)?.decls : item.decls) };
        if (filled(decls)) continue;
        const prop = Object.keys(item.decls).find(
          (p) => ROW_RULE.test(p) && HAIRLINE.test(decls[p] ?? ""),
        );
        if (!prop) continue;
        const layout = { ...lists.get("")?.decls, ...lists.get(at)?.decls };
        if (!multiColumn(layout) || filled(layout)) continue;
        const id = `${item.selector}:${item.lines[prop]}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
          rule: "ruled-list",
          line: item.lines[prop],
          selector: item.selector,
          text: `${prop}: ${item.decls[prop]}`,
        });
      }
    }
  }
  return out;
}

const GREY_CLASS =
  /(?<![\w-])(?:[\w-]+:)*bg-(surface-secondary|surface-tertiary|default)(-hover|-soft)?(?![\w-])/;
const GREY_HOVER_CLASS =
  /(?<![\w-])(?:hover|active|data-\[hovered\]|data-\[pressed\]|data-\[selected\]|aria-selected|aria-\[current\]):bg-foreground\/\d+/;
const GREY_STRING = /var\(--(surface-secondary|surface-tertiary|default-hover)\)/;
/** A list element's opening tag, its rows and its own class names. */
const LIST_OPEN = /<(ul|ol)\b([^>]*)>/g;
/** The kit's surface classes, by constant or by name, and the surface utility. */
const ON_SURFACE =
  /\b(LIST_GROUP|SURFACE)\b|(?<![\w-])(ld-surface|ld-list-group|bg-surface)(?![\w-])/;
const HEADING = /<(h[2-6]|H)\b/;

/**
 * The class names of a tag's `className`, when they are all written out (`"…"`, `{"…"}`, `{cn("…",
 * "…")}`); `null` when a name comes from an expression the guard cannot read.
 * @param {string} attrs
 */
function classNames(attrs) {
  const m = /className=(?:"([^"]*)"|\{([^}]*)\})/.exec(attrs);
  if (!m) return /className=/.test(attrs) ? null : [];
  if (m[1] !== undefined) return m[1].split(/\s+/).filter(Boolean);
  const expr = m[2].replace(/^\s*cn\(|\)\s*$/g, "");
  const parts = expr
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.every((p) => /^"[^"]*"$/.test(p))) return null;
  return parts.flatMap((p) => p.slice(1, -1).split(/\s+/)).filter(Boolean);
}

/**
 * Bare point lists in a component: a `<ul>`/`<ol>` and its first row, both styled by utilities alone
 * (no class a landing stylesheet defines, no surface), whose row holds a heading.
 * @param {string} text
 * @param {Set<string>} classes the class names the landing stylesheets define
 */
function barePoints(text, classes) {
  const out = [];
  for (const m of text.matchAll(LIST_OPEN)) {
    const own = (attrs) => {
      if (ON_SURFACE.test(attrs)) return true;
      const names = classNames(attrs);
      return names === null || names.some((n) => classes.has(n));
    };
    if (own(m[2])) continue;
    const from = m.index + m[0].length;
    const body = text.slice(from, text.indexOf(`</${m[1]}>`, from));
    const li = /<li\b([^>]*)>/.exec(body);
    if (!li || own(li[1])) continue;
    const row = body.slice(li.index, body.indexOf("</li>", li.index));
    if (!HEADING.test(row)) continue;
    const line = text.slice(0, m.index).split("\n").length;
    out.push({ rule: "bare-points", line, selector: "", text: m[0].trim() });
  }
  return out;
}

/**
 * Problems in one component's text. `file` is the path relative to apps/web; `classes` the class
 * names the landing stylesheets define (a list styled by one is judged by the stylesheet rules).
 * @param {string} text
 * @param {string} file
 * @param {Set<string>} [classes]
 */
export function checkTsx(text, file, classes = new Set()) {
  if (isGenerated(text)) return [];
  const out = [];
  const lines = text.split("\n");
  lines.forEach((l, i) => {
    const line = i + 1;
    if (GREY_CLASS.test(l) || GREY_STRING.test(l)) {
      out.push({ rule: "grey-token", line, selector: "", text: l.trim() });
    }
    if (GREY_HOVER_CLASS.test(l))
      out.push({ rule: "grey-hover", line, selector: "", text: l.trim() });
    if (
      /data-ld-lime-slab=/.test(l) &&
      file.split(sep).join("/") !== "components/land/kit/brand-band.tsx"
    ) {
      out.push({ rule: "brand-band", line, selector: "", text: l.trim() });
    }
  });
  if (file.endsWith(".tsx")) out.push(...barePoints(text, classes));
  return out;
}

/**
 * The class names a set of hand-written stylesheets define (every `.name` in a selector). A generated
 * capture's classes style the app's screens inside a frame, not the page.
 */
export function classesOf(sheets) {
  const out = new Set();
  for (const css of sheets) {
    if (isGenerated(css)) continue;
    parse(css).walkRules((r) => {
      for (const m of r.selector.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) out.add(m[1]);
    });
  }
  return out;
}

function walk(dir, exts, files = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, files);
    else if (exts.some((e) => name.endsWith(e))) files.push(p);
  }
  return files;
}

/** Every problem under apps/web (styles, components, app). */
export function scan(web = WEB) {
  const out = [];
  const sheets = walk(join(web, "styles"), [".css"]).map((f) => [f, readFileSync(f, "utf8")]);
  const fills = surfaceFills(sheets.map(([, css]) => css));
  const components = ["components", "app"].flatMap((top) =>
    walk(join(web, top), [".tsx", ".ts"]).map((f) => [f, readFileSync(f, "utf8")]),
  );
  const together = classesTogether(components.map(([, text]) => text));
  for (const [f, css] of sheets) {
    for (const p of checkCss(css, { fills, together })) out.push({ file: relative(web, f), ...p });
  }
  const classes = classesOf(sheets.map(([, css]) => css));
  for (const [f, text] of components) {
    const rel = relative(web, f);
    for (const p of checkTsx(text, rel, classes)) out.push({ file: rel, ...p });
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = scan();
  if (problems.length) {
    for (const p of problems) {
      console.error(
        `${p.file}:${p.line}  ${p.rule}  ${p.selector ? `${p.selector}  ` : ""}${p.text}`,
      );
    }
    console.error(
      `\ncheck-surfaces: ${problems.length} problem(s). The surface ladder (docs/standards/ui.md "Surfaces"): content groups on the surface (kit/surface.tsx) with one border edge, statements and points on a surface, the tint inside a surface (--ld-tint, --ld-hover), no grey fill, hover or wash, no tray bezel, the lime band through BrandBand.`,
    );
    process.exit(1);
  }
  console.log("check-surfaces: ok");
}
