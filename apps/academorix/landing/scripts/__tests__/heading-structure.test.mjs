/**
 * Guardrail: AGENTS.md rule 17 (accessibility), the parts that can be proven from the source.
 *
 *   1. Only page-opening sections render an `<h1>`: the registry's section components are followed
 *      (through the kit, through helpers, through relative and `@/` imports) and the ones that draw
 *      an h1 are named. A section that is not page-opening must not draw one.
 *   2. Every document of the English snapshot has exactly ONE h1-drawing section, and it is the
 *      first section that draws anything, so the rendered page has exactly one h1.
 *   3. Headings inside a section go down one level at a time (h2 for a title, h3 for a card, never
 *      h2 then h4), and no section component skips a level.
 *   4. The root shell has `<main id="main">` exactly once and a skip link to `#main` before it.
 *   5. Every `<img>`, `<Image>` and `<Photo>` has a name (`alt`); an empty one is decorative and
 *      says so (`aria-hidden`, `role="presentation"`, or an `aria-hidden` ancestor).
 *
 * Static only: the TypeScript parser reads the source (no component is imported, no network, no
 * browser). The kit's rule: `Title` and `Head` draw an `h2` unless `as` says otherwise; `size`
 * ("hero", "display", "h1") is only the look, never the tag.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import { registryTypes } from "../section-registry.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ts = createRequire(join(WEB, "package.json"))("typescript");
const rel = (f) => relative(WEB, f);

/* ------------------------------------------------------------------------------ allow lists */

/**
 * Section types that open their page but are not named "...Hero". Each one draws the page's h1
 * (checked: the test fails if one of them stops drawing it).
 */
const PAGE_OPENING_NOT_HERO = {
  downloadHub: "the download page opens with the platform chooser, its title is the page h1",
  libraryHubTop: "the resources hub opens with its search band, its title is the page h1",
  libraryChangelogTop: "the changelog opens with its intro band, its title is the page h1",
  demoBooking: "the demo page is one section, the booking form band carries the h1",
  statusBoard: "the status page is one section, the board carries the h1",
  certificateCheck: "the certificate check page is one section, the form carries the h1",
  siteSearch: "the website search page is one section, the search band carries the h1",
  appsStoreHome: "the Apps store home is one section, its title is the page h1 (ACA-2603)",
  appsLanding:
    "the landing's Apps page is one section, its intro's title is the page h1 (ACA-2608)",
  integrationsHub:
    "the integrations hub opens /integrations, its hero's title is the page h1 (ACA-2609)",
};

/**
 * Section types that draw nothing in the page (data only), so they may stand before the hero in a
 * document's `sections[]`.
 */
const RENDERS_NOTHING = {
  integrationsWords: "provider words for the integration pages: sections read it, it draws no DOM",
};

/** Documents without any section (rendered by a route that draws its own h1). */
const NO_SECTIONS_OK = {};

/**
 * Files that draw a purely decorative picture with an empty `alt` (the HTML way to say "skip this
 * one"): a face or logo beside the person's or provider's name, a cut-out, a picture inside a
 * stage that is `aria-hidden`, a menu thumbnail beside its link text. `n` is how many such pictures
 * the file may hold; a new one in a file, or one more than listed, fails the test, so each gets a look.
 * (`aria-hidden` on top of `alt=""` would add nothing for a screen reader.)
 */
const ALT_EMPTY = {
  "src/components/land/kit/family.tsx": {
    n: 1,
    why: "light and dark art of a family file: the caption beside it names it",
  },
  "src/components/land/kit/player-card.tsx": {
    n: 1,
    why: "the athlete cut-out; the card's spoken summary (srBack, srFront) names the athlete",
  },
  "src/components/land/sections/ai/scenes.tsx": {
    n: 3,
    why: "pictures inside an aria-hidden stage",
  },
  "src/components/land/sections/coach-studio/parts.tsx": {
    n: 1,
    why: "staff photo beside the staff name",
  },
  "src/components/land/sections/home/face.tsx": { n: 2, why: "a face beside the person's name" },
  "src/components/land/sections/integrations/hub.tsx": {
    n: 2,
    why: "the 3D A in the hub's disc (light and dark files) inside the drawing the directory spells out",
  },
  "src/components/land/sections/home/persona-cards.tsx": {
    n: 1,
    why: "portrait beside the lead text",
  },
  "src/components/land/sections/platform/parts.tsx": {
    n: 1,
    why: "face inside a role=img wrapper that carries the label",
  },
  "src/components/land/sections/tours-run/run.tsx": { n: 1, why: "avatars beside the row's names" },
  "src/components/land/shell/mega-panel.tsx": { n: 2, why: "menu thumbnails beside the link text" },
  "src/components/pay/pay-open.tsx": { n: 1, why: "the academy crest beside the academy name" },
};

/* --------------------------------------------------------------------------------- the reader */

const parsedFiles = new Map();
function parseFile(file) {
  let p = parsedFiles.get(file);
  if (p) return p;
  const text = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const decls = new Map();
  const imports = new Map();
  const reexports = [];
  for (const n of sf.statements) {
    if (ts.isFunctionDeclaration(n) && n.name) decls.set(n.name.text, n);
    else if (ts.isVariableStatement(n)) {
      for (const d of n.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer) decls.set(d.name.text, d.initializer);
    } else if (ts.isImportDeclaration(n) && n.importClause) {
      const spec = n.moduleSpecifier.text;
      const c = n.importClause;
      if (c.name) imports.set(c.name.text, { spec, name: "default" });
      if (c.namedBindings && ts.isNamedImports(c.namedBindings))
        for (const e of c.namedBindings.elements)
          imports.set(e.name.text, { spec, name: (e.propertyName ?? e.name).text });
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
      const spec = n.moduleSpecifier.text;
      if (!n.exportClause) reexports.push({ spec, all: true });
      else if (ts.isNamedExports(n.exportClause))
        for (const e of n.exportClause.elements)
          reexports.push({ spec, name: e.name.text, from: (e.propertyName ?? e.name).text });
    }
  }
  p = { sf, decls, imports, reexports };
  parsedFiles.set(file, p);
  return p;
}

/** A module specifier of the app (`./x`, `@/components/...`) → a file, or null (a package). */
function resolveSpec(from, spec) {
  let base;
  if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else if (spec.startsWith("@/")) base = join(WEB, spec.slice(2));
  else return null;
  for (const c of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    join(base, "index.tsx"),
    join(base, "index.ts"),
  ]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

/** `name` as seen from `file` → { file, name } of the declaration, through imports and re-exports. */
function resolveName(file, name, seen = new Set()) {
  const id = `${file}#${name}`;
  if (seen.has(id)) return null;
  seen.add(id);
  const { decls, imports, reexports } = parseFile(file);
  if (decls.has(name)) return { file, name };
  const imp = imports.get(name);
  if (imp) {
    const target = resolveSpec(file, imp.spec);
    return target ? resolveName(target, imp.name, seen) : null;
  }
  for (const r of reexports) {
    if (r.name && r.name !== name) continue;
    const target = resolveSpec(file, r.spec);
    const hit = target ? resolveName(target, r.from ?? name, seen) : null;
    if (hit) return hit;
  }
  return null;
}

const unwrap = (e) => {
  while (
    e &&
    (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e))
  )
    e = e.expression;
  return e;
};

/** The registry maps (`RENDERERS` and what it spreads) → section `_type` → { file, name }. */
function registryComponents() {
  const out = new Map();
  const walkRegistry = (file, name, seen = new Set()) => {
    const hit = resolveName(file, name);
    assert.ok(hit, `registry: cannot resolve ${name} from ${rel(file)}`);
    const id = `${hit.file}#${hit.name}`;
    if (seen.has(id)) return;
    seen.add(id);
    const obj = unwrap(parseFile(hit.file).decls.get(hit.name));
    if (obj && ts.isIdentifier(obj)) return walkRegistry(hit.file, obj.text, seen);
    assert.ok(obj && ts.isObjectLiteralExpression(obj), `registry: ${name} is not an object`);
    for (const p of obj.properties) {
      if (ts.isSpreadAssignment(p)) {
        const t = unwrap(p.expression);
        assert.ok(ts.isIdentifier(t), `registry: spread in ${rel(hit.file)}: ${p.getText()}`);
        walkRegistry(hit.file, t.text, seen);
      } else if (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) {
        const key = p.name.text;
        let v = ts.isShorthandPropertyAssignment(p) ? p.name : unwrap(p.initializer);
        // `renderer(Component)` (the apps area's typed cast helper) is the component itself
        if (
          ts.isCallExpression(v) &&
          ts.isIdentifier(v.expression) &&
          v.expression.text === "renderer" &&
          v.arguments.length === 1 &&
          ts.isIdentifier(v.arguments[0])
        )
          v = v.arguments[0];
        if (ts.isIdentifier(v)) {
          const c = resolveName(hit.file, v.text);
          assert.ok(c, `registry: ${key} → ${v.text} not found from ${rel(hit.file)}`);
          out.set(key, c);
        } else {
          // an inline component: analysed in place
          out.set(key, { file: hit.file, name: key, node: v });
        }
      }
    }
  };
  walkRegistry(join(WEB, "src", "components", "land", "sections", "registry.tsx"), "RENDERERS");
  return out;
}

/* ------------------------------------------------------------------------------ the headings */

const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
const KIT_HEADINGS = new Set(["Title", "Head", "MarkedHeading"]);
const HEADING_TAG = /^h([1-6])$/;

function tagOf(node) {
  const el = ts.isJsxElement(node) ? node.openingElement : node;
  return { el, name: el.tagName.getText() };
}
const isElement = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);

function attrOf(el, name) {
  for (const a of el.attributes.properties)
    if (ts.isJsxAttribute(a) && a.name.text === name) return a;
  return null;
}
/** string literal value of an attribute: "x", {"x"}, or null when absent / not a literal. */
function literalAttr(el, name) {
  const a = attrOf(el, name);
  if (!a) return { present: false };
  const init = a.initializer;
  if (!init) return { present: true, value: true };
  if (ts.isStringLiteral(init)) return { present: true, value: init.text };
  if (ts.isJsxExpression(init) && init.expression) {
    const e = unwrap(init.expression);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))
      return { present: true, value: e.text };
    if (e.kind === ts.SyntaxKind.TrueKeyword) return { present: true, value: true };
    if (e.kind === ts.SyntaxKind.FalseKeyword) return { present: true, value: false };
    return { present: true, dynamic: e.getText() };
  }
  return { present: true, dynamic: "?" };
}

/**
 * Headings drawn by a declaration: its own JSX (`direct`) and, following capitalised tags to their
 * declarations in the app, everything it draws (`all`). A heading is { level | "dynamic", file, line }.
 */
const summaryCache = new Map();
function headingsOf(file, name, nodeOverride) {
  const key = `${file}#${name}`;
  if (summaryCache.has(key)) return summaryCache.get(key);
  const result = { direct: [], all: [] };
  summaryCache.set(key, result); // cycles read the partial result
  const { sf, decls } = parseFile(file);
  const root = nodeOverride ?? decls.get(name);
  if (!root) return result;
  const visit = (n) => {
    if (isElement(n)) {
      const { el, name: tag } = tagOf(n);
      const at = { file, line: lineOf(sf, el), tag };
      const m = HEADING_TAG.exec(tag);
      if (m) result.direct.push({ ...at, level: Number(m[1]) });
      else if (KIT_HEADINGS.has(tag)) {
        const as = literalAttr(el, "as");
        if (!as.present) result.direct.push({ ...at, level: 2 });
        else if (as.dynamic) result.direct.push({ ...at, level: "dynamic", expr: as.dynamic });
        else if (as.value === "p") result.direct.push({ ...at, level: "p" });
        else result.direct.push({ ...at, level: Number(HEADING_TAG.exec(as.value)?.[1]) });
      } else if (/^[A-Z]/.test(tag) && !tag.includes(".")) {
        const hit = resolveName(file, tag);
        if (hit && rel(hit.file).startsWith("src/components/")) {
          const sub = headingsOf(hit.file, hit.name);
          result.all.push(...sub.all, ...sub.direct);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(root);
  result.all = [...new Set([...result.direct, ...result.all])];
  return result;
}
const everyHeading = (h) => [...new Set([...h.direct, ...h.all])];
const levelsOf = (list) =>
  [...new Set(list.map((h) => h.level).filter((l) => typeof l === "number"))].sort();

const COMPONENTS = registryComponents();
const TYPES = registryTypes();
const typeHeadings = new Map(
  [...COMPONENTS].map(([type, c]) => [type, everyHeading(headingsOf(c.file, c.name, c.node))]),
);
const rendersH1 = (type) => (typeHeadings.get(type) ?? []).some((h) => h.level === 1);
const isHeroType = (type) => /hero/i.test(type) || type in PAGE_OPENING_NOT_HERO;
const where = (h) => `${rel(h.file)}:${h.line} <${h.tag}>`;

test("the registry's components were all found and read", () => {
  assert.ok(TYPES.length > 200, `registry types: ${TYPES.length}`);
  assert.deepEqual(
    TYPES.filter((t) => !COMPONENTS.has(t)),
    [],
    "section types without a component the test can read",
  );
  const withHeadings = [...typeHeadings.values()].filter((h) => h.length > 0).length;
  assert.ok(withHeadings > 100, `components that draw a heading: ${withHeadings}`);
  assert.ok([...TYPES].some(rendersH1), "no section draws an h1 (the reader is blind)");
});

test("1. only page-opening sections draw an h1", () => {
  const h1Types = TYPES.filter(rendersH1);
  assert.ok(h1Types.length > 30, `h1-drawing section types: ${h1Types.length}`);
  const strays = h1Types.filter((t) => !isHeroType(t));
  assert.deepEqual(
    strays.map(
      (t) =>
        `${t}: ${typeHeadings
          .get(t)
          .filter((h) => h.level === 1)
          .map(where)}`,
    ),
    [],
    "a non-hero section draws an h1: make it an h2 (or list it as page-opening, with a reason)",
  );
  // the allow list is not stale: each listed type exists and still draws the h1
  for (const t of Object.keys(PAGE_OPENING_NOT_HERO)) {
    assert.ok(TYPES.includes(t), `${t} is not a section type any more`);
    assert.ok(rendersH1(t), `${t} no longer draws the h1: drop it from PAGE_OPENING_NOT_HERO`);
  }
  // and the reverse: a "...Hero" type that draws no h1 would leave its page without one
  const silent = TYPES.filter((t) => /hero/i.test(t) && !rendersH1(t));
  assert.deepEqual(silent, [], "hero sections that draw no h1");
});

test("1b. no heading is drawn with a computed level", () => {
  let seen = 0;
  const dynamic = [];
  for (const hs of typeHeadings.values())
    for (const h of hs) {
      seen++;
      if (h.level === "dynamic") dynamic.push(`${where(h)} as={${h.expr}}`);
    }
  assert.ok(seen > 300, `headings read: ${seen}`);
  // `roles/jobs.tsx` passes its typed `heading: "h2" | "h3"` prop through; any other computed
  // level (one that depends on data) is not allowed
  assert.deepEqual(
    [...new Set(dynamic)].filter((d) => !/as=\{heading\}/.test(d)),
    [],
  );
});

/* ------------------------------------------------------------------------------- documents */

const { LOCAL_DOCS } = await import("../../src/constants/marketing/content/local.constant.ts");

test("2. every document has exactly one h1, drawn by its first section", () => {
  let checked = 0;
  const problems = [];
  for (const [kind, docs] of Object.entries(LOCAL_DOCS)) {
    for (const doc of docs) {
      const id = `${kind}/${doc.slug}`;
      const sections = doc.sections ?? [];
      if (sections.length === 0) {
        if (!(id in NO_SECTIONS_OK)) problems.push(`${id}: no sections and not in NO_SECTIONS_OK`);
        continue;
      }
      checked++;
      const drawing = sections.filter((s) => !(s._type in RENDERS_NOTHING));
      const h1s = drawing.filter((s) => rendersH1(s._type));
      if (h1s.length !== 1)
        problems.push(
          `${id}: ${h1s.length} h1-drawing sections (${h1s.map((s) => s._type).join(", ")})`,
        );
      else if (drawing[0] !== h1s[0])
        problems.push(
          `${id}: the h1 is drawn by ${h1s[0]._type}, not the first section (${drawing[0]._type})`,
        );
      else if (!isHeroType(h1s[0]._type))
        problems.push(`${id}: the h1 section ${h1s[0]._type} is not hero-type`);
      for (const s of sections)
        if (!TYPES.includes(s._type)) problems.push(`${id}: unknown section type ${s._type}`);
    }
  }
  assert.ok(checked > 100, `documents checked: ${checked}`);
  assert.deepEqual(problems, []);
  for (const t of Object.keys(RENDERS_NOTHING))
    assert.ok(
      typeHeadings.get(t)?.length === 0,
      `${t} draws a heading: drop it from RENDERS_NOTHING`,
    );
});

/* ------------------------------------------------------------------------- level discipline */

test("3. headings go down one level at a time", () => {
  let checked = 0;
  const problems = [];
  for (const type of TYPES) {
    const levels = levelsOf(typeHeadings.get(type));
    if (levels.length === 0) continue;
    checked++;
    // `Section` / `Head` supply the title (h2) of a section; a family that draws h3 or lower
    // may rely on it, but may never skip a level below that: h3 → h5 or h2 → h4 without an h3
    const present = new Set(levels);
    for (const l of levels)
      if (l >= 4 && !present.has(l - 1))
        problems.push(
          `${type}: draws h${l} without an h${l - 1} (${typeHeadings
            .get(type)
            .filter((h) => h.level === l)
            .map(where)
            .join(", ")})`,
        );
    if (present.has(1) && present.has(3) && !present.has(2) && !/hero/i.test(type))
      problems.push(`${type}: h1 then h3 without an h2`);
    if (present.has(1) && !isHeroType(type)) continue; // reported by test 1
  }
  assert.ok(checked > 100, `section types with headings: ${checked}`);
  assert.deepEqual(problems, []);
});

test("3b. no file draws an h3 under an h1 or an h4 under an h2 in the same component", () => {
  // direct JSX only: inside one component function the tags in source order must not jump down
  // two levels (h2 straight to h4, h1 straight to h3 without the title between them)
  const problems = [];
  let components = 0;
  const files = walk(join(WEB, "src", "components", "land")).filter((f) => f.endsWith(".tsx"));
  assert.ok(files.length > 100, `land components: ${files.length}`);
  for (const file of files) {
    const { decls } = parseFile(file);
    for (const [name] of decls) {
      const hs = headingsOf(file, name).direct.filter((h) => typeof h.level === "number");
      if (hs.length < 2) continue;
      components++;
      for (let i = 1; i < hs.length; i++)
        if (hs[i].level - hs[i - 1].level > 1)
          problems.push(
            `${rel(file)}:${hs[i].line} ${name}: h${hs[i - 1].level} then h${hs[i].level}`,
          );
    }
  }
  assert.ok(components > 20, `components with two or more headings: ${components}`);
  assert.deepEqual(problems, []);
});

/* ------------------------------------------------------------------------------- the shell */

test('4. the root shell has one <main id="main"> and a skip link to it', () => {
  const file = join(WEB, "src", "components", "land", "shell", "root-shell.tsx");
  const { sf } = parseFile(file);
  const mains = [];
  const skips = [];
  const visit = (n) => {
    if (isElement(n)) {
      const { el, name } = tagOf(n);
      if (name === "main") mains.push({ pos: el.getStart(), id: literalAttr(el, "id").value });
      if (name === "a" && literalAttr(el, "href").value === "#main") skips.push(el.getStart());
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  assert.equal(mains.length, 1, "<main> elements in the root shell");
  assert.equal(mains[0].id, "main");
  assert.ok(skips.length >= 1, "no skip link to #main in the root shell");
  assert.ok(skips[0] < mains[0].pos, "the skip link comes before <main>");
  // no other <main> in the routes or the components (the last-resort screen replaces the whole
  // page when the root layout itself failed, so it is the one allowed second)
  const others = [];
  for (const f of [...walk(join(WEB, "src", "app")), ...walk(join(WEB, "src", "components"))])
    if (f.endsWith(".tsx") && f !== file) {
      const { sf: s } = parseFile(f);
      const v = (n) => {
        if (isElement(n) && tagOf(n).name === "main") others.push(rel(f));
        ts.forEachChild(n, v);
      };
      v(s);
    }
  assert.deepEqual(others, ["src/components/land/states/last-resort.tsx"]);
  // and the one `id="main"` is the shell's: nothing else claims the id
  const ids = [];
  for (const f of walk(join(WEB, "src", "components")).filter((p) => p.endsWith(".tsx"))) {
    if (f === file) continue;
    const v = (n) => {
      if (isElement(n) && literalAttr(tagOf(n).el, "id").value === "main") ids.push(rel(f));
      ts.forEachChild(n, v);
    };
    v(parseFile(f).sf);
  }
  assert.deepEqual(ids, []);
});

/* --------------------------------------------------------------------------------- images */

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      out.push(...walk(p));
    } else out.push(p);
  }
  return out;
}

const IMG_TAGS = new Set(["img", "Image", "Photo"]);

test("5. every image has a name, or says it is decoration", () => {
  const files = [...walk(join(WEB, "src", "components")), ...walk(join(WEB, "src", "app"))].filter(
    (f) => f.endsWith(".tsx") && !f.includes(".test."),
  );
  let images = 0;
  const problems = [];
  const empties = new Map();
  for (const file of files) {
    const { sf } = parseFile(file);
    const visit = (n, ancestors) => {
      if (isElement(n)) {
        const { el, name } = tagOf(n);
        if (IMG_TAGS.has(name)) {
          images++;
          const key = `${rel(file)}:${lineOf(sf, el)}`;
          const alt = literalAttr(el, "alt");
          const spread = el.attributes.properties.some(ts.isJsxSpreadAttribute);
          const hidden = (e) => ["true", true].includes(literalAttr(e, "aria-hidden").value);
          const decorative =
            hidden(el) ||
            ["presentation", "none"].includes(literalAttr(el, "role").value) ||
            ancestors.some(hidden);
          if (!alt.present) {
            // <Photo> without alt takes the library's text for the photo; <img>/<Image> need one
            if (name !== "Photo" && !spread) problems.push(`${key} <${name}> has no alt`);
            else if (name === "Photo" && !attrOf(el, "id") && !attrOf(el, "photo") && !spread)
              problems.push(`${key} <Photo> has neither id nor photo`);
          } else if (alt.value === "" && !decorative) {
            // an empty alt is the decorative marker; each file that holds one is listed (ALT_EMPTY)
            empties.set(rel(file), (empties.get(rel(file)) ?? 0) + 1);
          }
        }
        ancestors = [...ancestors, el];
      }
      ts.forEachChild(n, (c) => visit(c, ancestors));
    };
    visit(sf, []);
  }
  assert.ok(images > 30, `images read: ${images}`);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    Object.fromEntries(empties),
    Object.fromEntries(Object.entries(ALT_EMPTY).map(([f, v]) => [f, v.n])),
    "empty-alt pictures differ from ALT_EMPTY: a new decorative picture needs a reason listed there",
  );
  for (const [f, v] of Object.entries(ALT_EMPTY)) assert.ok(v.why.length > 10, `${f}: no reason`);
});

test("5b. Photo's library alt exists for every photo id used", async () => {
  const { PHOTOS } = await import("../../src/functions/marketing/photos.function.ts");
  const missing = Object.entries(PHOTOS)
    .filter(([, p]) => !p.alt?.en || typeof p.alt.en !== "string" || p.alt.en.trim() === "")
    .map(([id]) => id);
  assert.ok(Object.keys(PHOTOS).length > 10, "photo library read");
  assert.deepEqual(missing, [], "photos without English alt text");
});
