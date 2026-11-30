#!/usr/bin/env node
/**
 * Cascade proof for stylesheet sweeps (merging duplicate rules, moving rules between files).
 *
 *   node scripts/css-cascade-proof.mjs <before> <after> [--entry globals.css] [--json]
 *   node scripts/css-cascade-proof.mjs --merge-candidates [<dir-or-ref>] [--list] [--min-decls 3]
 *
 * `<before>` / `<after>` is a folder of stylesheets (read in the order of its `globals.css` @import
 * graph, or every .css file in path order when there is none) or a git ref (the files of
 * `apps/academorix/landing/src/styles` at that ref, read the same way). The marketing styles are one cascade in
 * `globals.css` import order, so source position is the order of the rules.
 *
 * Every rule is expanded to entries (layer, conditions, selector, property, value, important,
 * position), one per selector of a selector list. An entry that exists on both sides is matched by
 * its key; the proof fails when
 *   - an entry exists on one side only (a value, a selector or a declaration changed: this tool is
 *     for moves and merges, not for edits), or
 *   - two entries that could win over each other swapped order: same property family (a shorthand
 *     and its longhands count as one), same layer, same importance, different value, EQUAL
 *     specificity (a higher specificity wins whatever the order), and subjects that could match one
 *     element. Pairs are classified by how sure the overlap is:
 *       altered   one subject's simple selectors contain the other's (the same element matches both),
 *                 or they share a class, id or attribute, or one is a bare element type: an order change
 *                 here can change the winning value;
 *       unproven  different class names only: markup decides if one element carries both (this tool
 *                 does not read markup), so it is reported, never silently passed.
 *     Provably disjoint pairs (different element types or ids, `[lang="ar"]` against
 *     `[lang="en"]`, `:not(.a)` against `.a`, different pseudo-elements) never count.
 * The cascade layer order must be the same on both sides, and skipped at-rule content (keyframes,
 * font faces, `@theme`, `@utility` ...) must be equal.
 *
 * Exit 0: nothing changed that can matter. 1: altered, edited, or layer order changed. 2: only
 * unproven pairs (a human decides). Conservative on purpose: when unsure, "unproven".
 *
 * `--merge-candidates`: lists groups of rules (3 or more declarations, same layer and conditions)
 * with identical declaration lists, and says for each whether moving the later members up to the
 * first member's position (the merge into one selector list) is cascade safe by the same test:
 * `safe`, `unproven` (only different-class pairs in the way) or `clash`. Generated live-shots.css is
 * left out. The summary also prints the older heuristic count (members of equal specificity, no
 * shared-token clash) used by the sweep plan, as a sanity check.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const postcss = createRequire(import.meta.url)("postcss");

/* ------------------------------------------------------------------------------- selectors */

/** Splits on commas outside parentheses, brackets and quotes. */
export function splitList(s) {
  const out = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === "\\") cur += s[++i] ?? "";
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "\\") {
      cur += c + (s[++i] ?? "");
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Splits a complex selector into compounds and combinators (` `, `>`, `+`, `~`). */
export function parseComplex(sel) {
  const parts = [];
  let cur = "";
  let comb = "";
  let depth = 0;
  let quote = "";
  const flush = () => {
    if (cur) parts.push({ comb, compound: cur });
    cur = "";
    comb = "";
  };
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (quote) {
      cur += c;
      if (c === "\\") cur += sel[++i] ?? "";
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "\\") {
      cur += c + (sel[++i] ?? "");
      continue;
    }
    if (depth === 0 && (/\s/.test(c) || c === ">" || c === "+" || c === "~")) {
      flush();
      if (c === ">" || c === "+" || c === "~") comb = c;
      else if (!comb) comb = " ";
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    cur += c;
  }
  flush();
  return parts;
}

export const canonicalSelector = (sel) =>
  parseComplex(sel.trim())
    .map(
      (p, i) =>
        (i === 0
          ? p.comb && p.comb !== " "
            ? p.comb + " "
            : ""
          : p.comb === " "
            ? " "
            : ` ${p.comb} `) + p.compound,
    )
    .join("");

const identEnd = (s, i) => {
  while (i < s.length) {
    if (s[i] === "\\") i += 2;
    else if (/[\w-]/.test(s[i]) || s.charCodeAt(i) > 127) i++;
    else break;
  }
  return i;
};

const balanced = (s, i, open, close) => {
  let depth = 0;
  let quote = "";
  for (; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return s.length;
};

/** One compound selector: type, ids, classes, attributes, pseudo-classes and pseudo-elements. */
export function parseCompound(s) {
  const o = { type: "", ids: [], classes: [], attrs: [], pseudos: [], elements: [], nots: [] };
  let i = 0;
  if (s[i] === "*") {
    o.type = "*";
    i++;
  } else if (/[A-Za-z_]|\\|[\u0080-￿]/.test(s[i] ?? "")) {
    const e = identEnd(s, i);
    o.type = s.slice(i, e).toLowerCase();
    i = e;
  }
  while (i < s.length) {
    const c = s[i];
    if (c === "." || c === "#") {
      const e = identEnd(s, i + 1);
      (c === "." ? o.classes : o.ids).push(s.slice(i + 1, e));
      i = e;
    } else if (c === "[") {
      const e = balanced(s, i, "[", "]");
      const raw = s.slice(i + 1, e - 1).trim();
      const m = /^([^\s~|^$*=\]]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+)))?/.exec(
        raw,
      );
      o.attrs.push({
        raw,
        name: m?.[1] ?? raw,
        op: m?.[2] ?? "",
        val: m?.[3] ?? m?.[4] ?? m?.[5] ?? "",
      });
      i = e;
    } else if (c === ":") {
      const dbl = s[i + 1] === ":";
      const start = i + (dbl ? 2 : 1);
      const e = identEnd(s, start);
      const name = s.slice(start, e).toLowerCase();
      let args = null;
      i = e;
      if (s[i] === "(") {
        const close = balanced(s, i, "(", ")");
        args = s.slice(i + 1, close - 1);
        i = close;
      }
      // Legacy single-colon pseudo-elements.
      if (dbl || ["before", "after", "first-line", "first-letter"].includes(name))
        o.elements.push(name);
      else o.pseudos.push({ name, args });
      if (name === "not" && args !== null) for (const a of splitList(args)) o.nots.push(a.trim());
    } else i++;
  }
  return o;
}

const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const maxSpec = (list) => list.reduce((m, s) => (cmp(s, m) > 0 ? s : m), [0, 0, 0]);

/** Specificity [ids, classes, elements] of a complex selector (`:is`, `:not`, `:has` take their worst argument). */
export function specificity(sel) {
  const total = [0, 0, 0];
  for (const { compound } of parseComplex(sel)) {
    const c = parseCompound(compound);
    total[0] += c.ids.length;
    total[1] += c.classes.length + c.attrs.length;
    if (c.type && c.type !== "*") total[2]++;
    total[2] += c.elements.length;
    for (const p of c.pseudos) {
      if (p.name === "where") continue;
      if (["is", "not", "has", "matches"].includes(p.name) && p.args !== null) {
        const w = maxSpec(splitList(p.args).map(specificity));
        total[0] += w[0];
        total[1] += w[1];
        total[2] += w[2];
      } else if (p.name === "nth-child" || p.name === "nth-last-child") {
        total[1]++;
        const of = / of (.+)$/.exec(p.args ?? "");
        if (of) {
          const w = maxSpec(splitList(of[1]).map(specificity));
          total[0] += w[0];
          total[1] += w[1];
          total[2] += w[2];
        }
      } else total[1]++;
    }
  }
  return total;
}

/** The compound selector the rule styles (the last one) and its simple-selector tokens. */
export function subjectOf(sel) {
  const parts = parseComplex(sel);
  const compound = parts.length ? parts[parts.length - 1].compound : "";
  const c = parseCompound(compound);
  const keyTokens = [
    ...c.classes.map((x) => `.${x}`),
    ...c.ids.map((x) => `#${x}`),
    ...c.attrs.map((a) => `[${a.raw}]`),
  ];
  const tokens = new Set([
    ...keyTokens,
    ...c.pseudos.map((p) => `:${p.name}${p.args !== null ? `(${p.args})` : ""}`),
  ]);
  return { c, keyTokens, tokens };
}

/** True when two subjects can never match the same element (or target different boxes). */
export function disjoint(x, y) {
  const a = x.c;
  const b = y.c;
  if ([...a.elements].sort().join() !== [...b.elements].sort().join()) return true;
  if (a.type && b.type && a.type !== "*" && b.type !== "*" && a.type !== b.type) return true;
  if (a.ids.length && b.ids.length && !a.ids.some((i) => b.ids.includes(i))) return true;
  for (const p of a.attrs) {
    for (const q of b.attrs) {
      if (p.name === q.name && p.op === "=" && q.op === "=" && p.val !== q.val) return true;
    }
  }
  const negates = (n, other) =>
    other.classes.some((k) => n === `.${k}`) ||
    other.ids.some((k) => n === `#${k}`) ||
    (other.type && other.type !== "*" && n.toLowerCase() === other.type) ||
    other.attrs.some((k) => n === `[${k.raw}]`);
  if (a.nots.some((n) => negates(n, b)) || b.nots.some((n) => negates(n, a))) return true;
  return false;
}

/** How sure it is that two (non disjoint) subjects match one element: "altered" or "unproven". */
export function overlapLevel(x, y) {
  const subset = (p, q) => p.tokens.size > 0 && [...p.tokens].every((t) => q.tokens.has(t));
  if (subset(x, y) || subset(y, x)) return "altered";
  const bare = (z) => !z.keyTokens.length && z.c.type && z.c.type !== "*";
  if (bare(x) || bare(y)) return "altered";
  if (!x.keyTokens.length || !y.keyTokens.length) return "unproven"; // a bare `*` or pseudo-only subject
  if (x.keyTokens.some((t) => y.keyTokens.includes(t))) return "altered";
  return "unproven";
}

/* ------------------------------------------------------------------------------- properties */

const FAMILIES = [
  [/^margin(-|$)/, "margin"],
  [/^padding(-|$)/, "padding"],
  [
    /^(border-radius$|border-(top|bottom|start|end)-(left|right|start|end)-radius$)/,
    "border-radius",
  ],
  [/^border(-|$)/, "border"],
  [/^(background|backdrop)(-|$)/, "background"],
  [/^(font|line-height$)/, "font"],
  [/^(flex|order$)/, "flex"],
  [/^(gap|row-gap|column-gap|grid-gap|grid-row-gap|grid-column-gap)$/, "gap"],
  [/^grid/, "grid"],
  [/^(inset|top|right|bottom|left)(-|$)/, "inset"],
  [/^overflow(-|$)/, "overflow"],
  [/^(place|align|justify)-/, "alignment"],
  [/^(columns|column-)/, "columns"],
  [/^text-decoration/, "text-decoration"],
  [/^(list-style)(-|$)/, "list-style"],
  [/^(mask)(-|$)/, "mask"],
  [/^(outline)(-|$)/, "outline"],
  [/^(transition)(-|$)/, "transition"],
  [/^(animation)(-|$)/, "animation"],
  [/^scroll-margin/, "scroll-margin"],
  [/^scroll-padding/, "scroll-padding"],
];

/** Properties that can override each other share a family (a shorthand and its longhands). */
export function familyOf(prop) {
  if (prop.startsWith("--")) return prop;
  const p = prop.replace(/^-(webkit|moz|ms|o)-/, "");
  for (const [re, name] of FAMILIES) if (re.test(p)) return name;
  return p;
}

/* ------------------------------------------------------------------------------- reading */

const DESCEND = new Set([
  "media",
  "supports",
  "container",
  "layer",
  "scope",
  "starting-style",
  "document",
]);
const norm = (s) => s.replace(/\s+/g, " ").trim();

/**
 * Reads a stylesheet set into rules and entries. `files` is the list of absolute paths in cascade
 * order; `root` only shortens the positions shown.
 */
export function readSheets(files, root) {
  const rules = [];
  const entries = [];
  const layerOrder = [];
  const skipped = [];
  let anon = 0;

  const noteLayer = (path) => {
    if (path && !layerOrder.includes(path)) layerOrder.push(path);
  };

  const walk = (container, state, file) => {
    container.each((node) => {
      if (node.type === "comment") return;
      if (node.type === "atrule") {
        const name = node.name.toLowerCase();
        if (name === "layer") {
          if (!node.nodes) {
            for (const n of node.params.split(",")) noteLayer([...state.layer, n.trim()].join("."));
            return;
          }
          const n = node.params.trim() || `<anon${++anon}>`;
          const layer = [...state.layer, n];
          noteLayer(layer.join("."));
          walk(node, { ...state, layer }, file);
        } else if (DESCEND.has(name) && node.nodes) {
          const cond = `@${name} ${norm(node.params)}`;
          walk(node, { ...state, cond: [...state.cond, cond] }, file);
        } else if (
          name !== "import" &&
          name !== "charset" &&
          name !== "source" &&
          name !== "apply"
        ) {
          skipped.push(
            `${basename(file)}: @${name} ${norm(node.params)} ${norm(node.toString()).length}:${norm(node.toString())}`,
          );
        }
        return;
      }
      if (node.type !== "rule") return;
      const selectors = splitList(node.selector).flatMap((s) =>
        state.parents
          ? state.parents.map((p) => (s.includes("&") ? s.replaceAll("&", p) : `${p} ${s}`))
          : [s],
      );
      const rule = {
        idx: rules.length,
        file: relative(root, file),
        line: node.source?.start?.line ?? 0,
        layer: state.layer.join("."),
        cond: state.cond.join(" > "),
        selectors: selectors.map(canonicalSelector),
        decls: [],
      };
      rules.push(rule);
      let di = 0;
      node.each((d) => {
        if (d.type === "decl") {
          rule.decls.push({
            prop: d.prop.toLowerCase(),
            value: norm(d.value),
            important: !!d.important,
            di: di++,
          });
        } else if (d.type === "rule") {
          // Nested rules are read after this rule's own declarations, like the browser does.
        }
      });
      for (const sel of rule.selectors) {
        const spec = specificity(sel);
        const subject = subjectOf(sel);
        for (const d of rule.decls) {
          entries.push({
            rule,
            sel,
            spec,
            subject,
            ...d,
            family: familyOf(d.prop),
            pos: rule.idx * 100000 + d.di,
            key: [rule.layer, rule.cond, sel, d.prop, d.value, d.important].join("\u0001"),
          });
        }
      }
      if (node.some((n) => n.type === "rule")) walk(node, { ...state, parents: selectors }, file);
    });
  };

  for (const file of files) {
    const css = readFileSync(file, "utf8");
    walk(postcss.parse(css, { from: file }), { layer: [], cond: [], parents: null }, file);
  }
  return { rules, entries, layerOrder, skipped };
}

/** The stylesheet files of a folder in cascade order (the @import graph of the entry, or path order). */
export function cascadeFiles(dir, entryName = "globals.css") {
  const entry = join(dir, entryName);
  if (!existsSync(entry)) {
    const all = [];
    const visit = (d) => {
      for (const f of readdirSync(d).sort()) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) visit(p);
        else if (f.endsWith(".css")) all.push(p);
      }
    };
    visit(dir);
    return all;
  }
  // Imports are inlined where they stand: the file's own rules come between its imports and the rest.
  const files = [];
  const seen = new Set();
  const expand = (file) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) =>
      m.replace(/[^\n]/g, " "),
    );
    const imports = [...src.matchAll(/@import\s+(?:url\()?["'](\.[^"']+)["']\)?[^;]*;/g)];
    // The file's own rules count at the position of the first non-import statement; imports must
    // come first in CSS, so the imported files precede the file's own rules.
    for (const m of imports) expand(resolve(dirname(file), m[1]));
    files.push(file);
  };
  expand(entry);
  return files;
}

/** A folder, or a git ref whose `apps/academorix/landing/src/styles` is extracted to a temporary folder. */
export function resolveSource(arg, cleanup) {
  if (existsSync(arg) && statSync(arg).isDirectory()) return resolve(arg);
  const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const tmp = mkdtempSync(join(tmpdir(), "css-proof-"));
  cleanup.push(tmp);
  // No shell: the ref is an argument of `git` (never text inside a command line), and a ref that
  // starts with "-" is refused so it cannot be read as an option.
  if (arg.startsWith("-")) throw new Error(`not a folder or a git ref: ${arg}`);
  const archive = execFileSync(
    "git",
    ["-C", top, "archive", arg, "apps/academorix/landing/src/styles"],
    {
      stdio: ["ignore", "pipe", "inherit"],
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  execFileSync("tar", ["-x", "-C", tmp], { input: archive, stdio: ["pipe", "ignore", "inherit"] });
  return join(tmp, "apps/academorix/landing/src/styles");
}

/* ------------------------------------------------------------------------------- the proof */

const where = (e) => `${e.rule.file}:${e.rule.line}`;

/**
 * Compares two read stylesheet sets. Returns `{ altered, unproven, edited, notes }`; each finding
 * names the moved rule and what it now passes.
 */
export function proveCascade(before, after) {
  const notes = [];
  const edited = [];
  if (before.layerOrder.join("|") !== after.layerOrder.join("|")) {
    notes.push(
      `cascade layer order changed: [${before.layerOrder.join(", ")}] -> [${after.layerOrder.join(", ")}]`,
    );
  }
  const countMap = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const sb = countMap(before.skipped);
  const sa = countMap(after.skipped);
  for (const k of new Set([...sb.keys(), ...sa.keys()])) {
    if (sb.get(k) !== sa.get(k)) notes.push(`skipped at-rule content differs: ${k.slice(0, 120)}`);
  }

  // Match entries by key, k-th occurrence with k-th occurrence.
  const bucket = new Map();
  for (const e of before.entries)
    (bucket.get(e.key) ?? bucket.set(e.key, { b: [], a: [] }).get(e.key)).b.push(e);
  for (const e of after.entries)
    (bucket.get(e.key) ?? bucket.set(e.key, { b: [], a: [] }).get(e.key)).a.push(e);
  const pairs = [];
  for (const { b, a } of bucket.values()) {
    const n = Math.min(b.length, a.length);
    for (let i = 0; i < n; i++) pairs.push({ b: b[i], a: a[i] });
    for (const e of b.slice(n))
      edited.push(`only before: ${e.sel} { ${e.prop}: ${e.value} } at ${where(e)}`);
    for (const e of a.slice(n))
      edited.push(`only after: ${e.sel} { ${e.prop}: ${e.value} } at ${where(e)}`);
  }

  // Inversions inside one family: same layer, same importance.
  const byFamily = new Map();
  for (const p of pairs) {
    const k = `${p.b.family}\u0001${p.b.rule.layer}\u0001${p.b.important}`;
    (byFamily.get(k) ?? byFamily.set(k, []).get(k)).push(p);
  }
  const findings = [];
  for (const list of byFamily.values()) {
    list.sort((x, y) => x.b.pos - y.b.pos);
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const y = list[j];
        if (x.a.pos < y.a.pos) continue; // same order after
        if (x.b.prop === y.b.prop && x.b.value === y.b.value) continue;
        if (cmp(x.b.spec, y.b.spec) !== 0) continue;
        if (disjoint(x.b.subject, y.b.subject)) continue;
        findings.push({ level: overlapLevel(x.b.subject, y.b.subject), x, y });
      }
    }
  }
  // Group by the rule that moved most (rule index shift).
  const groups = new Map();
  for (const f of findings) {
    const shift = (p) => Math.abs(p.a.rule.idx - p.b.rule.idx);
    const mover = shift(f.x) >= shift(f.y) ? f.x : f.y;
    const other = mover === f.x ? f.y : f.x;
    const k = `${mover.b.rule.idx}\u0001${mover.b.sel}`;
    const g = groups.get(k) ?? groups.set(k, { mover, level: "unproven", passes: [] }).get(k);
    if (f.level === "altered") g.level = "altered";
    g.passes.push({ level: f.level, other, mover });
  }
  const list = [...groups.values()];
  return {
    altered: list.filter((g) => g.level === "altered"),
    unproven: list.filter((g) => g.level === "unproven"),
    edited,
    notes,
  };
}

function describeGroup(g) {
  const m = g.mover;
  const lines = [
    `  ${g.level.toUpperCase()}  ${m.b.sel}  (${where(m.b)} -> ${where(m.a)}) passes ${g.passes.length} rule(s) that set the same property at equal specificity:`,
  ];
  for (const p of g.passes.slice(0, 5)) {
    const o = p.other;
    lines.push(
      `      [${p.level}] ${m.b.prop}: ${m.b.value}  vs  ${o.b.sel} { ${o.b.prop}: ${o.b.value} } at ${where(o.b)} -> ${where(o.a)}`,
    );
  }
  if (g.passes.length > 5) lines.push(`      ... and ${g.passes.length - 5} more`);
  return lines.join("\n");
}

/* ------------------------------------------------------------------------- merge candidates */

/**
 * The sweep plan's first scan, kept as a sanity check: members whose worst specificity is equal and
 * no rule between the first and last member, in the same layer and conditions, sets one of the same
 * property names on a selector that shares a class or attribute token (or is a bare element).
 */
function legacyHeuristic(rules, members, inGroup) {
  const worst = (r) => maxSpec(r.selectors.map(specificity)).join(",");
  if (new Set(members.map(worst)).size > 1) return false;
  const props = new Set(members[0].decls.map((d) => d.prop));
  const tokens = new Set(
    members.flatMap((r) => r.selectors.flatMap((s) => s.match(/\.[\w-]+|\[[^\]]+\]/g) ?? [])),
  );
  const lo = members[0].idx;
  const hi = members[members.length - 1].idx;
  for (let i = lo + 1; i < hi; i++) {
    const r = rules[i];
    if (inGroup.has(i) || r.layer !== members[0].layer || r.cond !== members[0].cond) continue;
    if (!r.decls.some((d) => props.has(d.prop))) continue;
    for (const s of r.selectors) {
      if ((s.match(/\.[\w-]+|\[[^\]]+\]/g) ?? []).some((t) => tokens.has(t)) || !/[.[]/.test(s))
        return false;
    }
  }
  return true;
}

/**
 * Groups of rules with identical declaration lists and, for each, whether moving the later members
 * up to the first member's position keeps the cascade. Returns the groups with a `status`.
 */
export function mergeCandidates(sheet, { minDecls = 3, includeGenerated = false } = {}) {
  const { rules } = sheet;
  const key = (r) =>
    [
      r.layer,
      r.cond,
      r.decls.map((d) => `${d.prop}: ${d.value}${d.important ? " !important" : ""}`).join("; "),
    ].join("\u0001");
  const byKey = new Map();
  for (const r of rules) {
    if (r.decls.length < minDecls) continue;
    if (!includeGenerated && basename(r.file) === "live-shots.css") continue;
    (byKey.get(key(r)) ?? byKey.set(key(r), []).get(key(r))).push(r);
  }
  const prepared = new Map();
  const prep = (r) => {
    let p = prepared.get(r);
    if (!p) {
      p = {
        sels: r.selectors.map((s) => ({ s, spec: specificity(s), subject: subjectOf(s) })),
        fam: r.decls.map((d) => ({ ...d, family: familyOf(d.prop) })),
      };
      prepared.set(r, p);
    }
    return p;
  };
  const groups = [];
  for (const members of byKey.values()) {
    if (members.length < 2) continue;
    const first = members[0];
    const inGroup = new Set(members.map((m) => m.idx));
    let worst = "safe";
    const clashes = [];
    const maybes = [];
    for (const m of members.slice(1)) {
      const pm = prep(m);
      for (let i = first.idx + 1; i < m.idx; i++) {
        if (inGroup.has(i)) continue;
        const r = rules[i];
        if (r.layer !== first.layer) continue;
        const pr = prep(r);
        for (const d of pm.fam) {
          for (const e of pr.fam) {
            if (e.family !== d.family || e.important !== d.important) continue;
            if (e.prop === d.prop && e.value === d.value) continue;
            for (const a of pm.sels) {
              for (const b of pr.sels) {
                if (cmp(a.spec, b.spec) !== 0) continue;
                if (disjoint(a.subject, b.subject)) continue;
                const level = overlapLevel(a.subject, b.subject);
                if (level === "altered") worst = "clash";
                else if (worst === "safe") worst = "unproven";
                const text = `${level}: ${d.prop} on ${a.s} (${m.file}:${m.line}) vs ${b.s} (${r.file}:${r.line})`;
                const list = level === "altered" ? clashes : maybes;
                if (list.length < 3) list.push(text);
              }
            }
          }
        }
      }
    }
    groups.push({
      members,
      decls: first.decls.length,
      saved: (members.length - 1) * first.decls.length,
      status: worst,
      heuristic: legacyHeuristic(rules, members, inGroup),
      clashes: [...clashes, ...maybes].slice(0, 3),
      files: new Set(members.map((m) => basename(m.file))).size,
    });
  }
  groups.sort((a, b) => b.saved - a.saved);
  return groups;
}

/* ------------------------------------------------------------------------------------ CLI */

function main() {
  const argv = process.argv.slice(2);
  const o = { rest: [], entry: "globals.css", minDecls: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--merge-candidates") o.merge = true;
    else if (a === "--list") o.list = true;
    else if (a === "--json") o.json = true;
    else if (a === "--entry") o.entry = argv[++i];
    else if (a === "--min-decls") o.minDecls = Number(argv[++i]);
    else o.rest.push(a);
  }
  const cleanup = [];
  try {
    if (o.merge) {
      const dir = resolveSource(o.rest[0] ?? "src/styles", cleanup);
      const sheet = readSheets(cascadeFiles(dir, o.entry), dir);
      const groups = mergeCandidates(sheet, { minDecls: o.minDecls });
      const by = (s) => groups.filter((g) => g.status === s);
      const sum = (gs) => gs.reduce((n, g) => n + g.saved, 0);
      const plan = groups.filter((g) => g.heuristic);
      console.log(
        `${groups.length} groups of identical rules (${sum(groups)} declaration lines if all merged).\n` +
          `  safe      ${by("safe").length} groups, ${sum(by("safe"))} lines (no rule in the way can change a winning value)\n` +
          `  unproven  ${by("unproven").length} groups, ${sum(by("unproven"))} lines (only different-class pairs in the way)\n` +
          `  clash     ${by("clash").length} groups, ${sum(by("clash"))} lines\n` +
          `  plan heuristic (members of equal specificity, no shared-token clash): ${plan.length} groups, ${sum(plan)} lines`,
      );
      const shown = o.list ? groups : groups.filter((g) => g.status === "safe").slice(0, 15);
      for (const g of shown) {
        console.log(
          `\n[${g.status}] ${g.members.length} x ${g.decls} = ${g.saved} lines, ${g.files} file(s): ${g.members[0].decls
            .map((d) => `${d.prop}:${d.value}`)
            .join("; ")
            .slice(0, 110)}\n  ${g.members
            .slice(0, 5)
            .map((m) => `${m.file}:${m.line} ${m.selectors[0].slice(0, 30)}`)
            .join(" | ")}`,
        );
        for (const c of g.clashes) console.log(`    ${c}`);
      }
      return 0;
    }
    if (o.rest.length !== 2) {
      console.error(
        "usage: css-cascade-proof.mjs <before> <after> [--entry globals.css]\n       css-cascade-proof.mjs --merge-candidates [<dir-or-ref>] [--list]",
      );
      return 64;
    }
    const [da, db] = o.rest.map((r) => resolveSource(r, cleanup));
    const before = readSheets(cascadeFiles(da, o.entry), da);
    const after = readSheets(cascadeFiles(db, o.entry), db);
    const r = proveCascade(before, after);
    console.log(
      `${before.entries.length} entries before, ${after.entries.length} after; ${r.altered.length} altered, ${r.unproven.length} unproven, ${r.edited.length} edited, ${r.notes.length} note(s).`,
    );
    for (const n of r.notes) console.log(`  NOTE  ${n}`);
    for (const e of r.edited.slice(0, 20)) console.log(`  EDITED  ${e}`);
    if (r.edited.length > 20) console.log(`  ... and ${r.edited.length - 20} more edited entries`);
    for (const g of r.altered.slice(0, 40)) console.log(describeGroup(g));
    for (const g of r.unproven.slice(0, 40)) console.log(describeGroup(g));
    if (r.altered.length + r.unproven.length > 80) console.log("  ... more groups not shown");
    if (r.altered.length || r.edited.length || r.notes.length) return 1;
    if (r.unproven.length) return 2;
    console.log("Cascade proof: the winning value of every property is unchanged.");
    return 0;
  } finally {
    for (const t of cleanup) rmSync(t, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(main());
  } catch (e) {
    console.error(e.message);
    process.exit(64);
  }
}
