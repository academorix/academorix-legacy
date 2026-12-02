// The surface ladder in the landing's frames (apps/academorix/docs/src/internal/standards/ui.md "Surfaces", owner 19 Nov 2026;
// ACA-1635), on today's frame grounds (ACA-2304, owner 26 Nov: "all screens should have white
// background like the others"): no grey bar band, the frame and the stage on the Surface with one edge.
// The mockup system (ACA-2527, owner 28 Nov; ui.md "Surfaces" item 5): a product frame is one ring
// and no shadow; the floating tier carries the one shadow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../../src/styles/land.css", import.meta.url), "utf8");
const rule = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at > -1, `a rule for ${selector}`);
  return css.slice(at, css.indexOf("}", at));
};

test("a browser or window frame is a white surface with one ring and no shadow", () => {
  const frame = rule(".ld-browser");
  assert.match(frame, /background: var\(--surface\)/);
  assert.match(frame, /box-shadow: var\(--fr-ring\);/);
  assert.doesNotMatch(frame, /--fr-shadow/);
});

test("the address bar is on the surface, not a grey band", () => {
  const bar = rule(".ld-bbar");
  assert.match(bar, /background: var\(--surface\)/);
  assert.doesNotMatch(bar, /surface-secondary/);
});

test("the stage is the frame ground, the Surface, with one fine edge and no grey", () => {
  const stage = rule(".ld-stage");
  assert.match(stage, /background: var\(--ld-frame-ground\)/);
  assert.match(stage, /inset 0 0 0 1px var\(--separator\)/);
  assert.doesNotMatch(stage, /surface-secondary/);
  // the frame ground is the Surface in light and in dark, never the grey Surface secondary
  const grounds = [...css.matchAll(/--ld-frame-ground:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(grounds.length >= 2, "a frame ground for light and for dark");
  for (const g of grounds) assert.equal(g, "var(--surface)");
});

// The Staff and workforce page's frames (ACA-2595, the Staff rows of ACA-2530; board "Section A",
// A1 338 / 339, A2 337 / 340, A3): styles/land/staff-frames.css, read as text, no browser.
const STAFF_CSS = readFileSync(
  new URL("../../src/styles/land/staff-frames.css", import.meta.url),
  "utf8",
);
const STAFF_CODE = STAFF_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
const STAFF_RULES = [...STAFF_CODE.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selector: m[1]
    .replace(/\s+/g, " ")
    .replace(/^@media[^{]*/, "")
    .trim(),
  body: m[2],
}));
/** Every rule of staff-frames.css whose selector names all of `parts`, bodies joined. */
const staffRule = (...parts) => {
  const found = STAFF_RULES.filter((r) => parts.every((p) => r.selector.includes(p)));
  assert.ok(found.length > 0, `a rule in staff-frames.css naming ${parts.join(" + ")}`);
  return found.map((r) => r.body).join("\n");
};
const staffShot = (name) => `[data-shot="modules/${name}"]`;
const STAFF_FIGURES = ["staff-credentials-1", "staff-credentials-2"];
const STAFF_SPLIT = ["staff-expiry", "staff-expiry-phone"];
const STAFF_CASE = ["staff-case", "staff-case-phone"];
const STAFF_HERO = ["staff-hero", "staff-hero-phone"];
/** A generated live shot's file, as text. */
const staffGenerated = (name) =>
  readFileSync(
    new URL(
      `../../src/constants/marketing/live-shots/generated/modules/${name}.constant.ts`,
      import.meta.url,
    ),
    "utf8",
  );
const STAFF_PAGE = (() => {
  const all = readFileSync(
    new URL("../../src/constants/marketing/content/docs/land/modules.constant.ts", import.meta.url),
    "utf8",
  );
  const start = all.indexOf("const STAFF: PageDoc = {");
  assert.ok(start > -1, "the Staff page is in modules.ts");
  return all.slice(start, all.indexOf("\n};\n", start));
})();

// ── what a shot writes inline, and what a rule can still reach ────────────────────────────────────
// A shot writes its grab's sizes and offsets as inline styles, many with `!important`. An inline
// `!important` wins over every rule, and a plain inline value over every rule without one, so a
// rule here that sets the same property is dead (round 1 of 340: `padding-block-start: 40px
// !important` under the shot's inline `padding: 209px 41px 0px 40px !important`).

/** A list of selectors split on its top-level commas. */
const splitList = (selector) => {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      out.push(selector.slice(from, i));
      from = i + 1;
    }
  }
  out.push(selector.slice(from));
  return out.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
};
/** The last compound of a complex selector (what it styles), ignoring combinators inside `( )`. */
const lastCompound = (part) => {
  const s = part.trim();
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(c)) cut = i + 1;
  }
  return s.slice(cut);
};
/** `s` without its `:name(…)` functional pseudo-classes, for each name given. */
const dropFunctions = (s, names) => {
  let out = s;
  for (;;) {
    const m = new RegExp(`:(?:${names.join("|")})\\(`).exec(out);
    if (!m) return out;
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < out.length && depth > 0; i++) {
      if (out[i] === "(") depth++;
      else if (out[i] === ")") depth--;
    }
    out = out.slice(0, m.index) + out.slice(i);
  }
};
/** The elements a compound can style, as classes (and `[style*="…"]` texts) they must all carry;
 *  none for a pseudo-element, which no inline style reaches. */
const compoundTargets = (compound) => {
  if (compound.includes("::")) return [];
  const bare = dropFunctions(compound, ["has", "not", "where"]);
  const is = /:is\(([^()]*)\)/.exec(bare);
  const heads = is ? splitList(is[1]).map((alt) => bare.replace(is[0], alt)) : [bare];
  return heads.map((h) => ({
    classes: [...h.matchAll(/\.([\w-]+)/g)].map((m) => m[1]),
    styleHas: [...h.matchAll(/\[style\*="([^"]*)"\]/g)].map((m) => m[1]),
  }));
};
/** A selector's specificity as [ids, classes, types]: `:where()` adds nothing; `:is()`, `:has()`
 *  and `:not()` add their most specific argument. */
const compareSpecificity = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const specificity = (selector) => {
  const spec = [0, 0, 0];
  let s = selector;
  for (;;) {
    const m = /:(where|is|has|not)\(/.exec(s);
    if (!m) break;
    const open = m.index + m[0].length;
    let depth = 1;
    let i = open;
    for (; i < s.length && depth > 0; i++) {
      if (s[i] === "(") depth++;
      else if (s[i] === ")") depth--;
    }
    if (m[1] !== "where") {
      const best = splitList(s.slice(open, i - 1))
        .map((p) => specificity(p.replace(/^[>+~]\s*/, "")))
        .sort(compareSpecificity)
        .pop();
      if (best) best.forEach((v, k) => (spec[k] += v));
    }
    s = `${s.slice(0, m.index)} ${s.slice(i)}`;
  }
  const count = (re, k) => {
    s = s.replace(re, (whole, lead = "") => {
      spec[k]++;
      return typeof lead === "string" && /^[\s>+~]$/.test(lead) ? lead : " ";
    });
  };
  count(/\[[^\]]*\]/g, 1);
  count(/::[\w-]+/g, 2);
  count(/#[\w-]+/g, 0);
  count(/\.[\w-]+/g, 1);
  count(/:[\w-]+/g, 1);
  count(/(^|[\s>+~])[a-z][\w-]*/gi, 2);
  return spec;
};
/** The rules of a stylesheet's text (comments out; a rule inside @media keeps its own selector). */
const cssRules = (text) =>
  [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].replace(/\s+/g, " ").trim(),
    body: m[2],
  }));
/** A declaration block as [{prop, value, important}]. */
const declarationsOf = (body) =>
  body
    .split(/;(?![^(]*\))/)
    .map((decl) => {
      const i = decl.indexOf(":");
      if (i < 0) return null;
      const raw = decl.slice(i + 1).trim();
      return {
        prop: decl.slice(0, i).trim().toLowerCase(),
        value: raw.replace(/\s*!\s*important$/i, ""),
        important: /!\s*important$/i.test(raw),
      };
    })
    .filter((d) => d !== null && d.prop !== "");
/** An element's inline style as a map of property to {value, important}. */
const inlineOf = (el) => {
  assert.ok(el, "the element is in the shot");
  return new Map(declarationsOf(el.style).map((d) => [d.prop, d]));
};
/** "40px 41px 0px 40px" (one to four values) as [top, right, bottom, left] in px. */
const boxSides = (value) => {
  const [t, r = t, b = t, l = r] = value.trim().split(/\s+/).map(Number.parseFloat);
  return [t, r, b, l];
};
/** The physical longhands a property sets in a screen of direction `dir` (for overlap only:
 *  every background longhand is "background", every corner "border-radius"). */
const longhands = (prop, dir) => {
  const start = dir === "rtl" ? "right" : "left";
  const end = dir === "rtl" ? "left" : "right";
  const sides = {
    top: ["top"],
    right: ["right"],
    bottom: ["bottom"],
    left: ["left"],
    block: ["top", "bottom"],
    inline: [start, end],
    "block-start": ["top"],
    "block-end": ["bottom"],
    "inline-start": [start],
    "inline-end": [end],
  };
  const all = ["top", "right", "bottom", "left"];
  if (/^border(?:-[a-z]+)*-radius$/.test(prop)) return ["border-radius"];
  if (prop === "background" || prop.startsWith("background-")) return ["background"];
  const box = /^(margin|padding|scroll-margin|scroll-padding)(?:-([a-z-]+))?$/.exec(prop);
  if (box) {
    const [, kind, side] = box;
    return (side ? (sides[side] ?? [side]) : all).map((s) => `${kind}-${s}`);
  }
  const edge =
    /^border(?:-(top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end))?(?:-(width|style|color))?$/.exec(
      prop,
    );
  if (edge) {
    const [, side, part] = edge;
    const parts = part ? [part] : ["width", "style", "color"];
    return (side ? sides[side] : all).flatMap((s) => parts.map((p) => `border-${s}-${p}`));
  }
  const inset = /^inset(?:-(block|inline|block-start|block-end|inline-start|inline-end))?$/.exec(
    prop,
  );
  if (inset) return inset[1] ? sides[inset[1]] : all;
  return [prop];
};
/** The declarations of a rule that an element's inline style beats, as readable lines. */
const inlineConflicts = (decls, inline, dir) => {
  const out = [];
  for (const d of decls) {
    const ours = new Set(longhands(d.prop, dir));
    for (const [prop, v] of inline) {
      if (!longhands(prop, dir).some((l) => ours.has(l))) continue;
      if (v.important || !d.important)
        out.push(
          `"${d.prop}: ${d.value}${d.important ? " !important" : ""}" loses to the inline "${prop}: ${v.value}${v.important ? " !important" : ""}"`,
        );
    }
  }
  return out;
};
/** A generated shot's markup, its direction, and its elements as {classes, style}. */
const staffHtml = (name) => {
  const m = /"html": ("(?:[^"\\]|\\.)*")/.exec(staffGenerated(name));
  assert.ok(m, `${name} has markup`);
  return String(JSON.parse(m[1]));
};
const staffDir = (name) => /"dir": "(ltr|rtl)"/.exec(staffGenerated(name))?.[1] ?? "ltr";
const staffElements = (name, classes, styleHas = []) =>
  [...staffHtml(name).matchAll(/<[a-z][a-z0-9-]*\b([^>]*)>/g)]
    .map((m) => ({
      classes: (/\sclass="([^"]*)"/.exec(m[1])?.[1] ?? "").split(/\s+/).filter(Boolean),
      style: /\sstyle="([^"]*)"/.exec(m[1])?.[1] ?? "",
    }))
    .filter(
      (el) =>
        classes.every((c) => el.classes.includes(c)) && styleHas.every((t) => el.style.includes(t)),
    );

test("the inline check: an inline !important beats a rule's !important, a plain inline value a plain rule", () => {
  const el = (style) => inlineOf({ classes: [], style });
  // round 1 of 340: the rule's top padding under the shot's inline padding shorthand
  assert.equal(
    inlineConflicts(
      declarationsOf("border-inline-start: 0; padding-block-start: 40px !important;"),
      el("margin: 0px !important; padding: 209px 41px 0px 40px !important;"),
      "ltr",
    ).length,
    1,
  );
  // a rule's !important beats a plain inline value; a plain rule does not
  assert.deepEqual(
    inlineConflicts(
      declarationsOf("background: var(--surface) !important"),
      el("background:var(--background)"),
      "ltr",
    ),
    [],
  );
  assert.equal(
    inlineConflicts(
      declarationsOf("background-color: var(--surface)"),
      el("background:var(--background)"),
      "ltr",
    ).length,
    1,
  );
  // other properties never collide
  assert.deepEqual(
    inlineConflicts(
      declarationsOf("border-inline-start: 0"),
      el("padding: 20px !important"),
      "ltr",
    ),
    [],
  );
  // logical sides follow the screen's direction
  const startMargin = declarationsOf("margin-inline-start: 4px !important");
  assert.equal(inlineConflicts(startMargin, el("margin-right: 0px !important"), "rtl").length, 1);
  assert.deepEqual(inlineConflicts(startMargin, el("margin-right: 0px !important"), "ltr"), []);
});

test("Staff: no rule of staff-frames.css sets a property the shot writes inline over it", () => {
  const conflicts = [];
  let reached = 0;
  for (const { selector, body } of STAFF_RULES) {
    const decls = declarationsOf(body);
    for (const part of splitList(selector)) {
      // the frame box is React's (live-shot.tsx), not the shot's markup
      if (!part.includes(".axl")) continue;
      const shots = [...part.matchAll(/\[data-shot="modules\/([^"]+)"\]/g)].map((m) => m[1]);
      for (const target of compoundTargets(lastCompound(part))) {
        if (!target.classes.length) continue;
        for (const n of shots)
          for (const found of staffElements(n, target.classes, target.styleHas)) {
            reached++;
            for (const line of inlineConflicts(decls, inlineOf(found), staffDir(n)))
              conflicts.push(`${n} ${lastCompound(part)}: ${line}`);
          }
      }
    }
  }
  assert.ok(reached > 20, "the rules reach the shots' elements");
  assert.deepEqual(conflicts, []);
});

test("Staff: staff-frames.css loads after the frame edge, so its rules come last", () => {
  const globals = readFileSync(new URL("../../src/styles/globals.css", import.meta.url), "utf8");
  const edge = globals.indexOf('@import "./land/frame-edge.css";');
  const staff = globals.indexOf('@import "./land/staff-frames.css";');
  assert.ok(edge > -1, "globals.css imports frame-edge.css");
  assert.ok(staff > edge, "globals.css imports staff-frames.css after frame-edge.css");
});

test("Staff: every screen staff-frames.css names is a live shot of the Staff page, once per selector", () => {
  const index = readFileSync(
    new URL("../../src/constants/marketing/live-shots/index.ts", import.meta.url),
    "utf8",
  );
  const shots = new Set([...index.matchAll(/^\s*"([^"]+)":\s*\(\)\s*=>/gm)].map((m) => m[1]));
  const named = new Set();
  for (const { selector } of STAFF_RULES) {
    for (const part of selector.split(/,(?![^(]*\))/)) {
      const inList = [...part.matchAll(/\[data-shot="([^"]+)"\]/g)].map((m) => m[1]);
      assert.equal(new Set(inList).size, inList.length, `a shot listed twice in: ${part}`);
      for (const n of inList) named.add(n);
    }
  }
  const expected = [...STAFF_FIGURES, ...STAFF_SPLIT, ...STAFF_CASE, ...STAFF_HERO].map(
    (n) => `modules/${n}`,
  );
  assert.deepEqual([...named].sort(), expected.sort());
  for (const n of named) {
    assert.ok(shots.has(n), `${n} is a generated live shot`);
    assert.match(STAFF_PAGE, new RegExp(`"${n.split("/")[1]}"`), `${n} is a screen of the page`);
  }
});

test("Staff: each screen sits where the rules look for it on the page", () => {
  const section = (key) => {
    const at = STAFF_PAGE.indexOf(`_key: "${key}"`);
    assert.ok(at > -1, `the Staff page has a ${key} section`);
    const open = STAFF_PAGE.lastIndexOf("{", at);
    const next = STAFF_PAGE.indexOf("\n    {\n      _type:", at);
    return STAFF_PAGE.slice(open, next > -1 ? next : undefined);
  };
  // the two credentials figures are an overview's figures (`.mod-figure`, each in a tray)
  const credentials = section("credentials");
  assert.match(credentials, /_type: "moduleOverview"/);
  for (const n of STAFF_FIGURES) assert.match(credentials, new RegExp(`"${n}"`));
  // the expiry card is a split in a tray (`.mod-split-s.is-tray`)
  const expiry = section("expiry");
  assert.match(expiry, /_type: "moduleSplit"/);
  assert.match(expiry, /scene: "tray"/);
  for (const n of STAFF_SPLIT) assert.match(expiry, new RegExp(`"${n}"`));
  // the coach picker is the sample case's screen (`.mod-case-s`)
  const caseAt = STAFF_PAGE.indexOf('_type: "moduleCase"');
  assert.ok(caseAt > -1, "the Staff page has a sample case");
  for (const n of STAFF_CASE)
    assert.ok(STAFF_PAGE.indexOf(`"${n}"`) > caseAt, `${n} is the case's`);
  // the hero is the page's moduleHero
  const hero = section("hero");
  assert.match(hero, /_type: "moduleHero"/);
  for (const n of STAFF_HERO) assert.match(hero, new RegExp(`"${n}"`));
});

test("Staff A3: every frame is its column's width, on the caption's edge, never centred in a wider slot", () => {
  const fill = [
    ...STAFF_FIGURES.map((n) => [".mod-figure", staffShot(n)]),
    ...STAFF_SPLIT.map((n) => [".mod-split-s", staffShot(n)]),
    ...STAFF_CASE.map((n) => [".mod-case-s", staffShot(n)]),
  ];
  for (const [where, shot] of fill) {
    const found = STAFF_RULES.filter(
      (r) =>
        r.selector.includes(where) && r.selector.includes(shot) && !r.selector.includes(".axl"),
    );
    assert.ok(found.length > 0, `a fill rule for ${shot} in ${where}`);
    const body = found.map((r) => r.body).join("\n");
    assert.match(body, /max-inline-size: none/);
    assert.match(body, /margin-inline: 0/);
  }
});

test("Staff A1 (338, 339): one ring, the tray's: the window draws no shadow and is the surface", () => {
  for (const n of [...STAFF_FIGURES, ...STAFF_SPLIT, ...STAFF_CASE]) {
    // the screens really are a window (ms-fr) on a stage, inside the frame
    assert.match(staffGenerated(n), /class=\\"ms-fr fr-window fr-tray/, `${n} draws a window`);
    const win = staffRule(staffShot(n), "> .axl .ms-fr");
    assert.match(win, /box-shadow: none !important/);
    assert.match(win, /background: var\(--surface\)/);
    assert.match(
      staffRule(staffShot(n), "> .axl :is(.ms-cv, .ms-sh)"),
      /background: var\(--surface\) !important/,
    );
  }
  // the photo queue's sheet is not a card inside the tray
  assert.match(staffRule(staffShot("staff-credentials-2"), ".ms-sh.sheet"), /box-shadow: none/);
  assert.match(staffGenerated("staff-credentials-2"), /class=\\"ms-sh sheet\\"/);
});

test("Staff A2 (340): the story card is one surface, one hairline from the words, the list flat on it", () => {
  const pane = staffRule(
    ".mod-case-s:has(",
    staffShot("staff-case"),
    staffShot("staff-case-phone"),
  );
  assert.match(pane, /--mod-case-pane: var\(--surface\)/);
  assert.match(pane, /background: var\(--mod-case-pane\)/);
  assert.match(pane, /border-inline-start: 1px solid var\(--separator\)/);
  // stacked on a phone, the one hairline moves above the pane
  assert.match(
    STAFF_CODE,
    /@media \(max-width: 767px\) \{\s*\.mod-case-s:has\(\[data-shot="modules\/staff-case"\], \[data-shot="modules\/staff-case-phone"\]\) \{\s*border-inline-start: 0;\s*border-block-start: 1px solid var\(--separator\);/,
  );
  // the screen's stage draws no second hairline
  const stage = staffRule(staffShot("staff-case"), ".ms-case-p");
  assert.match(stage, /border-inline-start: 0/);
  assert.doesNotMatch(stage, /padding/, "the stage's padding is the shot's own, written inline");
  // the list starts at the case's inset: the shot's own padding (the grab's `set`), 40 px on top as
  // at the start side, never the 209 px the capture centred it at (the console screen is left to right)
  assert.equal(staffDir("staff-case"), "ltr");
  const pad = inlineOf(staffElements("staff-case", ["ms-case-p"])[0]).get("padding");
  assert.ok(pad, "the case's stage writes its padding inline");
  assert.equal(pad.important, true);
  const [top, , , start] = boxSides(pad.value);
  assert.equal(top, 40, "the list starts 40 px down the stage");
  assert.equal(start, 40, "the same inset as at the start side");
});

test("Staff A2 (340): the grab's set and the generated case shots agree, so a re-grab keeps the inset", () => {
  const manifest = readFileSync(
    new URL("../land-shots-src/manifest-box.jsonl", import.meta.url),
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  for (const n of STAFF_CASE) {
    const entry = manifest.find((m) => m.target === `modules/${n}`);
    assert.ok(entry, `manifest-box.jsonl records ${n}`);
    const block = [...String(entry.set).matchAll(/([^{}]+)\{([^}]*)\}/g)].find((m) =>
      m[1].trim().endsWith(" .ms-case-p"),
    );
    assert.ok(block, `${n}'s grab sets the case stage`);
    const inline = inlineOf(staffElements(n, ["ms-case-p"])[0]);
    for (const decl of block[2].split(";").filter((d) => d.includes(":"))) {
      const i = decl.indexOf(":");
      const prop = decl.slice(0, i).trim();
      const want = decl
        .slice(i + 1)
        .trim()
        .replace(/(^|\s)0(?=\s|$)/g, "$10px");
      assert.equal(inline.get(prop)?.value, want, `${n}: ${prop} is the grab's value`);
      assert.equal(inline.get(prop)?.important, true, `${n}: ${prop} is written !important`);
    }
  }
});

test("Staff A2 (340): the case's stage is the pane's surface, over every generated ground", () => {
  // the rule that paints the stage, for the wide and the phone shot
  const paint = STAFF_RULES.filter(
    (r) =>
      r.selector.endsWith(" .ms-case-p") &&
      STAFF_CASE.every((n) => r.selector.includes(staffShot(n))) &&
      /background: var\(--surface\)/.test(r.body),
  );
  assert.equal(paint.length, 1, "one rule paints the case's stage with the surface");
  assert.doesNotMatch(paint[0].body, /surface-secondary/);
  const ours = specificity(paint[0].selector);
  // every generated rule that grounds the stage loses to it (staff-frames.css loads after them all)
  const rivals = ["live-shots.css", "live-shots-box.css", "frame-grounds.css"].flatMap((file) =>
    cssRules(
      readFileSync(new URL(`../../src/styles/land/${file}`, import.meta.url), "utf8"),
    ).flatMap((r) => {
      const ground = declarationsOf(r.body).filter(
        (d) => longhands(d.prop, "ltr")[0] === "background",
      );
      if (!ground.length) return [];
      return splitList(r.selector)
        .filter((part) =>
          compoundTargets(lastCompound(part)).some((t) => t.classes.includes("ms-case-p")),
        )
        .map((part) => ({ file, part, important: ground.some((d) => d.important) }));
    }),
  );
  assert.ok(
    rivals.some((r) => r.part === ".axl.axb .ms-case-p"),
    "the grey generated ground is among them",
  );
  for (const { file, part, important } of rivals) {
    assert.equal(important, false, `${part} (${file}) grounds the stage without !important`);
    assert.ok(
      compareSpecificity(ours, specificity(part)) > 0,
      `${paint[0].selector} beats ${part} (${file})`,
    );
  }
});

test("Staff A2 (340): the frame ends under the list: its ratio is the stage's width over inset, window, inset", () => {
  const shot = staffGenerated("staff-case");
  const viewW = Number(/"viewW": (\d+)/.exec(shot)?.[1]);
  const viewH = Number(/"viewH": (\d+)/.exec(shot)?.[1]);
  const win =
    /class=\\"ms-fr fr-window fr-tray lk-flush-b\\" style=\\"width: \d+px; height: (\d+)px !important/.exec(
      shot,
    );
  assert.ok(win, "the case's window writes its height inline");
  // the window starts at the stage's own top padding (inline, the one that wins); the frame ends
  // the same inset under it, so the whole window, its last row and its notice, is inside the crop
  const pad = inlineOf(staffElements("staff-case", ["ms-case-p"])[0]).get("padding");
  assert.ok(pad, "the case's stage writes its padding inline");
  const [top, , , start] = boxSides(pad.value);
  const crop = top + Number(win[1]) + start;
  assert.ok(crop < viewH, "the crop only removes stage under the window");
  const frame = STAFF_RULES.find(
    (r) => r.selector === `.mod-case-s [data-ld-frame]${staffShot("staff-case")}`,
  );
  assert.ok(frame, "a rule for the case's frame box");
  assert.match(frame.body, new RegExp(`aspect-ratio: ${viewW} / ${crop} !important`));
  // the frame box scales the screen by its width only (`fit={{ w }}`), so a crop changes no scale
  const live = readFileSync(
    new URL("../../src/components/land/kit/live-shot.tsx", import.meta.url),
    "utf8",
  );
  assert.match(live, /fit=\{\{ w: boxW \}\}/);
});

test("Staff A2 (340): the case's one feedback piece is a notice in the Feedback recipe; nothing floats", () => {
  for (const n of STAFF_CASE) {
    const shot = staffGenerated(n);
    assert.equal([...shot.matchAll(/class=\\"notice /g)].length, 1, `${n} has one notice`);
    assert.doesNotMatch(shot, /class=\\"[^"\\]*\btoast\b/, `${n} carries no toast`);
  }
  const content = readFileSync(
    new URL("../../src/styles/land/frame-content.css", import.meta.url),
    "utf8",
  );
  const at = content.indexOf(".axl .notice {");
  assert.ok(at > -1, "frame-content.css draws the notice recipe");
  const notice = content.slice(at, content.indexOf("}", at));
  assert.match(notice, /box-shadow: inset 0 0 0 1px var\(--fb-edge\)/);
  assert.doesNotMatch(STAFF_CODE, /\.notice/, "staff-frames.css leaves the recipe as it is");
});

test("Staff A2 (340): the case screen's entrance wipe trails in the pane's own colour", () => {
  const body = readFileSync(
    new URL("../../src/components/land/sections/modules/body.tsx", import.meta.url),
    "utf8",
  );
  const start = body.indexOf("export function ModuleCase(");
  assert.ok(start > -1, "ModuleCase is in body.tsx");
  const caseFn = body.slice(start, body.indexOf("\n}\n", start));
  const tails = [...caseFn.matchAll(/bg="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(tails.length, 2, "the case's two screens (wide and phone)");
  // The fallback is the case's one surface (frame-family.test.mjs: no `--surface-secondary` in
  // ModuleCase); staff-frames.css sets `--mod-case-pane` for the staff case shots.
  for (const t of tails) assert.equal(t, "var(--mod-case-pane, var(--surface))");
});

test("Staff A2 (337): the hero has no slab; the window is the base, one ring and no shadow", () => {
  for (const n of STAFF_HERO) {
    assert.match(staffRule(staffShot(n), "> .axl .hx-stage"), /background: none/);
    assert.match(staffRule(staffShot(n), "> .axl .hx-hero::before"), /content: none/);
  }
  const hero = staffGenerated("staff-hero");
  assert.match(hero, /class=\\"hx-it\\"[^>]*><div class=\\"fr-browser /, "the window is an hx-it");
  assert.match(
    staffRule(staffShot("staff-hero"), ".hx-it:has(> .fr-browser)"),
    /box-shadow: 0 0 0 1px var\(--border\)/,
  );
  assert.match(
    staffRule(staffShot("staff-hero"), "> .axl .fr-browser"),
    /box-shadow: none !important/,
  );
});

test("Staff A2 (337): only what floats casts a shadow, the one overlay shadow; no card in a card", () => {
  const hero = staffGenerated("staff-hero");
  assert.equal([...hero.matchAll(/class=\\"hx-it hx-card\\"/g)].length, 2, "two floating cards");
  assert.match(hero, /class=\\"hx-it hx-chip/, "a floating chip");
  assert.match(staffGenerated("staff-hero-phone"), /class=\\"hx-it hx-card\\"/);
  for (const n of STAFF_HERO) {
    const float = staffRule(staffShot(n), "> .axl :is(.hx-card, .hx-chip)");
    assert.match(float, /^\s*box-shadow: var\(--overlay-shadow\);\s*$/);
    assert.match(staffRule(staffShot(n), ".hx-card .sheet"), /box-shadow: none/);
    assert.match(
      staffRule(staffShot(n), '.hx-card .hx-row[style*="surface-secondary"]'),
      /background: none !important/,
    );
  }
  // the grey foot row the rule clears is in the shot
  assert.match(hero, /class=\\"hx-row\\" style=\\"background:var\(--surface-secondary\)\\"/);
});

test("Staff: staff-frames.css uses theme tokens and logical sides only, never the grey Surface secondary", () => {
  for (const { body } of STAFF_RULES) {
    assert.doesNotMatch(body, /surface-secondary/);
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i, "no literal colours");
    assert.doesNotMatch(
      body,
      /(?:^|[\s;{])(?:left|right|top|bottom|margin-left|margin-right|padding-left|padding-right|padding-top|border-left|border-right)\s*:/m,
    );
  }
});
