// The surface ladder in the landing's frames (docs/standards/ui.md "Surfaces", owner 19 Nov 2026;
// ACA-1635), on today's frame grounds (ACA-2304, owner 26 Nov: "all screens should have white
// background like the others"): no grey bar band, the frame and the stage on the Surface with one edge.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../styles/land.css", import.meta.url), "utf8");
const rule = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at > -1, `a rule for ${selector}`);
  return css.slice(at, css.indexOf("}", at));
};

test("a browser or window frame is a white surface with one ring and soft shadows", () => {
  const frame = rule(".ld-browser");
  assert.match(frame, /background: var\(--surface\)/);
  assert.match(frame, /box-shadow: var\(--fr-ring\), var\(--fr-shadow\)/);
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
const STAFF_CSS = readFileSync(new URL("../styles/land/staff-frames.css", import.meta.url), "utf8");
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
    new URL(`../lib/marketing/live-shots/generated/modules/${name}.ts`, import.meta.url),
    "utf8",
  );
const STAFF_PAGE = (() => {
  const all = readFileSync(
    new URL("../lib/marketing/content/docs/land/modules.ts", import.meta.url),
    "utf8",
  );
  const start = all.indexOf("const STAFF: PageDoc = {");
  assert.ok(start > -1, "the Staff page is in modules.ts");
  return all.slice(start, all.indexOf("\n};\n", start));
})();

test("Staff: staff-frames.css loads after the frame edge, so its rules come last", () => {
  const globals = readFileSync(new URL("../styles/globals.css", import.meta.url), "utf8");
  const edge = globals.indexOf('@import "./land/frame-edge.css";');
  const staff = globals.indexOf('@import "./land/staff-frames.css";');
  assert.ok(edge > -1, "globals.css imports frame-edge.css");
  assert.ok(staff > edge, "globals.css imports staff-frames.css after frame-edge.css");
});

test("Staff: every screen staff-frames.css names is a live shot of the Staff page, once per selector", () => {
  const index = readFileSync(
    new URL("../lib/marketing/live-shots/index.ts", import.meta.url),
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
  // the screen's stage draws no second hairline and starts the list at the case's inset
  const stage = staffRule(staffShot("staff-case"), ".ms-case-p");
  assert.match(stage, /border-inline-start: 0/);
  assert.match(stage, /padding-block-start: 40px !important/);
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
  const crop = 40 + Number(win[1]) + 40;
  assert.ok(crop < viewH, "the crop only removes stage under the window");
  const frame = STAFF_RULES.find(
    (r) => r.selector === `.mod-case-s [data-ld-frame]${staffShot("staff-case")}`,
  );
  assert.ok(frame, "a rule for the case's frame box");
  assert.match(frame.body, new RegExp(`aspect-ratio: ${viewW} / ${crop} !important`));
  // the frame box scales the screen by its width only (`fit={{ w }}`), so a crop changes no scale
  const live = readFileSync(
    new URL("../components/land/kit/live-shot.tsx", import.meta.url),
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
    new URL("../styles/land/frame-content.css", import.meta.url),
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
    new URL("../components/land/sections/modules/body.tsx", import.meta.url),
    "utf8",
  );
  const start = body.indexOf("export function ModuleCase(");
  assert.ok(start > -1, "ModuleCase is in body.tsx");
  const caseFn = body.slice(start, body.indexOf("\n}\n", start));
  const tails = [...caseFn.matchAll(/bg="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(tails.length, 2, "the case's two screens (wide and phone)");
  for (const t of tails) assert.equal(t, "var(--mod-case-pane, var(--surface-secondary))");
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
