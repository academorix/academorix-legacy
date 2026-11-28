/*
 * The home's product pictures speak the visitor's language (ui.md 5e Frames, "Product pictures speak
 * the visitor's language", owner 28 Nov).
 *
 * 1. Every live screen on the home (`/shots/home/*` in the home document, drawn by `LiveShot` with the
 *    page's locale) has every word in every one of the 14 website dictionaries: nothing on a screen
 *    stays in English in another language, and a screen follows the language's direction.
 * 2. The guard: a coded mockup component holds no hard-coded English UI string. Its words come in as
 *    props (the translated content) or are English keys the dictionaries translate. It reads the
 *    component's TypeScript syntax tree:
 *      - JSX text with words is refused (it is drawn as written, in every language);
 *      - a string literal in a text attribute (`aria-label`, `title`, `alt`, `placeholder`, `label`,
 *        `aria-description`, `aria-roledescription`) or as a JSX child is refused;
 *      - in a data module, a string property that the content translator treats as text
 *        (`translate.ts` `isTechnical` says it is not a technical field) and that is words must be an
 *        English key of every dictionary, so the walker translates it.
 *    Not words, and so never refused: text without letters (numbers, times and amounts, which the
 *    page formats through `Intl` / `formatMoney`), codes in capitals and digits ("U12", "AED"), and
 *    the brand name (`SITE_NAME`, written the same in every language the site uses it).
 *    The must-fail case below proves the guard refuses each kind.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");

const { localizeShotHtml, shotContext, isScreenWords } =
  await import("../components/land/kit/live-shot-words.ts");
const { LIVE_SHOTS } = await import("../lib/marketing/live-shots/index.ts");
const { LOCALES, LOCALE_META } = await import("../lib/i18n/locale.ts");
const { isTechnical } = await import("../lib/marketing/content/translate.ts");
const { SITE_NAME } = await import("../lib/marketing/site.ts");
const { AR } = await import("../lib/marketing/content/ar/index.ts");
const { RU } = await import("../lib/marketing/content/ru/index.ts");

/** Every language but English, with its dictionary's strings. */
const DICTS = Object.fromEntries(
  LOCALES.filter((l) => l !== "en").map((l) => [
    l,
    l === "ar"
      ? AR.strings
      : l === "ru"
        ? RU.strings
        : JSON.parse(read(`public/i18n/${l}.json`)).strings,
  ]),
);

/** The captured hero screen the working board draws instead (`hero-board.tsx`, its own words). */
const BOARD_SHOT = /HERO_BOARD_SHOT = "([^"]+)"/.exec(
  read("components/land/sections/home/hero-board.tsx"),
)?.[1];

/** The live screens the home document shows (`shot("<name>", …)` in its content). */
const HOME_SHOTS = [
  ...new Set(
    [...read("lib/marketing/content/docs/land/home.ts").matchAll(/shot\(\s*"([a-z0-9-]+)"/g)].map(
      (m) => `home/${m[1]}`,
    ),
  ),
].filter((name) => Object.hasOwn(LIVE_SHOTS, name) && name !== BOARD_SHOT);

describe("the home's live screens in every language", () => {
  it("finds the home's screens", () => {
    assert.equal(BOARD_SHOT, "home/hero-today");
    assert.ok(HOME_SHOTS.length >= 20, HOME_SHOTS.join(", "));
    assert.ok(HOME_SHOTS.includes("home/day-schedule"));
    assert.ok(HOME_SHOTS.includes("home/day-pickup-code"));
  });

  for (const [locale, strings] of Object.entries(DICTS)) {
    it(`${locale}: every word on every screen is translated`, async () => {
      const missing = [];
      for (const name of HOME_SHOTS) {
        const shot = (await LIVE_SHOTS[name]()).default;
        if (shot.lang !== "en") continue;
        const out = localizeShotHtml(shot.html, strings, shotContext(name));
        for (const t of out.missing) missing.push(`${name}: "${t}"`);
      }
      assert.deepEqual(missing, []);
    });
  }

  it("translates text nodes and text attributes, keeps markup, spacing, numbers and codes", () => {
    const html =
      '<div class="Today"><b> Today </b><span aria-label="Present · 16:31">16:31</span>AED 1,050.00<i>U14</i><style>.x{content:"Today"}</style></div>';
    const out = localizeShotHtml(html, { Today: "Heute", "Present · 16:31": "Anwesend · 16:31" });
    assert.equal(
      out.html,
      '<div class="Today"><b> Heute </b><span aria-label="Anwesend · 16:31">16:31</span>AED 1,050.00<i>U14</i><style>.x{content:"Today"}</style></div>',
    );
    assert.deepEqual(out.missing, []);
    assert.deepEqual(localizeShotHtml("<b>Squad swim</b>", {}).missing, ["Squad swim"]);
    // a word with two senses reads the screen's own first ("Collected" on a money screen)
    const money = localizeShotHtml(
      "<b>Collected</b>",
      {
        Collected: "Abgeholt",
        "Collected (money)": "Eingenommen",
      },
      "money",
    );
    assert.equal(money.html, "<b>Eingenommen</b>");
    assert.equal(shotContext("home/academy-charts"), "money");
    // entities are read and written back escaped
    const amp = localizeShotHtml("<b>Kit &amp; ball</b>", { "Kit & ball": "Kit & Ball <1>" });
    assert.equal(amp.html, "<b>Kit &amp; Ball &lt;1&gt;</b>");
  });

  it("a screen that follows the language takes its direction and lang (mirrored in ar, fa, ur)", () => {
    const src = read("components/land/kit/live-shot.tsx");
    assert.match(
      src,
      /const follow = locale !== undefined && locale !== "en" && shot\.lang === "en";/,
    );
    assert.match(src, /dir = LOCALE_META\[locale\]\.dir;/);
    assert.match(src, /lang = LOCALE_META\[locale\]\.htmlLang;/);
    assert.match(src, /dir=\{dir\}/);
    assert.match(src, /lang=\{lang\}/);
    assert.deepEqual(LOCALES.filter((l) => LOCALE_META[l].dir === "rtl").sort(), [
      "ar",
      "fa",
      "ur",
    ]);
  });

  it("the home's sections hand the page's locale to every screen they draw", () => {
    for (const file of ["day", "platform", "apps", "hero"]) {
      const src = read(`components/land/sections/home/${file}.tsx`);
      const shots = [...src.matchAll(/<ShotScreen\b[^>]*>/gs)].map((m) => m[0]);
      assert.ok(shots.length > 0, file);
      for (const s of shots) assert.match(s, /locale=\{site\.locale\}/, `${file}: ${s}`);
    }
    const bands = read("components/land/sections/home/bands.tsx");
    const fn = (name) => {
      const at = bands.indexOf(`export function ${name}`);
      const end = bands.indexOf("\nexport function", at + 1);
      return bands.slice(at, end < 0 ? undefined : end);
    };
    const safety = fn("HomeSafety");
    for (const s of [...safety.matchAll(/<ShotScreen\b[^>]*>/gs)].map((m) => m[0]))
      assert.match(s, /locale=\{site\.locale\}/, s);
    assert.match(fn("AcademyCharts"), /<Shot\s+locale=\{site\.locale\}/);
  });
});

/* ------------------------------------------------------------------ the guard */

/** The attributes whose value is shown or read aloud. */
const TEXT_ATTRS = new Set([
  "aria-label",
  "aria-description",
  "aria-roledescription",
  "title",
  "alt",
  "placeholder",
  "label",
]);

/** Words, not numbers, codes or the brand name (see the header). */
const isUiWords = (text) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t !== "" && t !== SITE_NAME && isScreenWords(t);
};

/** A key every dictionary translates. */
const inEveryDictionary = (text) => Object.values(DICTS).every((d) => Object.hasOwn(d, text));

/**
 * The hard-coded English UI strings of one mockup component's source: `[{ line, text, why }]`.
 * `data` marks a data module (string properties are text unless technical, see the header).
 */
export function hardCodedWords(fileName, source, { data = false } = {}) {
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out = [];
  const add = (node, text, why) =>
    out.push({ line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text, why });
  const literal = (n) =>
    n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null;
  const visit = (n) => {
    if (ts.isJsxText(n) && isUiWords(n.text)) add(n, n.text.trim(), "JSX text");
    if (ts.isJsxAttribute(n) && TEXT_ATTRS.has(n.name.getText(sf)) && n.initializer) {
      const init = n.initializer;
      const text = literal(init) ?? (ts.isJsxExpression(init) ? literal(init.expression) : null);
      if (text !== null && isUiWords(text)) add(n, text, `${n.name.getText(sf)} literal`);
    }
    if (ts.isJsxExpression(n) && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      const text = literal(n.expression);
      if (text !== null && isUiWords(text)) add(n, text, "JSX child literal");
    }
    if (data && ts.isPropertyAssignment(n)) {
      const text = literal(n.initializer);
      const key = ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) ? n.name.text : undefined;
      if (text !== null && !isTechnical(key, text) && isUiWords(text) && !inEveryDictionary(text))
        add(n, text, `data "${key}" not in every dictionary`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** The home's coded mockups that follow the visitor's language (ui.md 5e Frames). */
const MOCKUPS = [
  "components/land/sections/home/day-scene.tsx",
  "components/land/sections/home/day.tsx",
  "components/land/sections/home/thread-client.tsx",
  "components/land/sections/home/thread.tsx",
  "components/land/sections/home/shot-parts.tsx",
  "components/land/kit/live-shot.tsx",
];

describe("the guard: no hard-coded English in a mockup component", () => {
  it("refuses JSX text, text-attribute literals, child literals and untranslated data words (must fail)", () => {
    const tsx = [
      "export function Card({ n }: { n: number }) {",
      "  return (",
      '    <div className="hd-con" data-step="kiosk" aria-label="Today\'s schedule">',
      "      Welcome back",
      '      <b title="U14">{n}</b>',
      '      <i>{"Squad swim"}</i>',
      '      <img alt={`Pickup code`} src="/a.webp" />',
      "      <span>17:02</span>",
      "      <span>Academorix</span>",
      "    </div>",
      "  );",
      "}",
    ].join("\n");
    assert.deepEqual(
      hardCodedWords("fixture.tsx", tsx).map((v) => [v.line, v.text, v.why]),
      [
        [3, "Today's schedule", "aria-label literal"],
        [4, "Welcome back", "JSX text"],
        [6, "Squad swim", "JSX child literal"],
        [7, "Pickup code", "alt literal"],
      ],
    );
    const data = [
      "export const ROWS = [",
      '  { id: "s1", kind: "session", tone: "aquatic", name: "Squad swim", place: "Zz untranslated place" },',
      "];",
    ].join("\n");
    assert.deepEqual(
      hardCodedWords("fixture-data.ts", data, { data: true }).map((v) => v.text),
      ["Zz untranslated place"],
      "a data word every dictionary translates passes; one they do not is refused",
    );
  });

  for (const file of MOCKUPS) {
    it(`${file} holds no hard-coded English UI string`, () => {
      const found = hardCodedWords(file, read(file), { data: file.endsWith(".ts") });
      assert.deepEqual(
        found.map((v) => `${file}:${v.line} ${v.why}: "${v.text}"`),
        [],
      );
    });
  }
});
