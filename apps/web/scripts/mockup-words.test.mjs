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
 *    Not words either: in a data module, a lowercase identifier the module itself declares as a
 *    member of a string-literal type (`type Team = "home" | "away"`, then `team: "home"`): it is a
 *    value of that type (a state, a kind), never shown. A word in such a type is still refused, and
    so is such a value printed straight into visible text (a JSX child, a text attribute or a
    template in one): it would show the identifier, untranslated (CTO ruling 6, round 5).
 * 3. The hero's working board (`hero-board*.tsx`, its data and words) is read through every
 *    dictionary with no word left in English, its short words in their console sense (the
 *    `context` rule of `translate.ts`), names in the dictionary's script, and it takes the page's
 *    direction; the day rail's "Register" reads the attendance register, not the sign-up verb.
 * 4. The Academorix AI sidekick (`sections/home/ai-sidekick/*`, its copy in
 *    `lib/marketing/content/ai-sidekick-*.ts`): every word of its shell, its four demos and their
 *    invented data is in every dictionary (a template keeps its placeholders; a counted phrase takes
 *    the language's own forms), and every demo takes the page's direction from `LOCALE_META`, so it
 *    mirrors in ar, fa and ur (never `locale === "ar"`).
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");

// The app's `@/` path alias (tsconfig `paths`), for the board's data module.
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier.startsWith("@/")) {
      const base = resolve(web, specifier.slice(2));
      for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`])
        if (existsSync(cand) && statSync(cand).isFile()) return next(pathToFileURL(cand).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const { localizeShotHtml, shotContext, isScreenWords } =
  await import("../components/land/kit/live-shot-words.ts");
const { LIVE_SHOTS } = await import("../lib/marketing/live-shots/index.ts");
const { LOCALES, LOCALE_META } = await import("../lib/i18n/locale.ts");
const { isTechnical, translate } = await import("../lib/marketing/content/translate.ts");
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

/** A lowercase identifier ("home", "matchPrep"), the only kind of value a literal type excuses. */
const IDENTIFIER = /^[a-z][a-zA-Z0-9]*$/;

const literalOf = (n) =>
  n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null;
/** The module's own string-literal type members (`type Team = "home" | "away"`): identifiers. */
function declaredLiterals(sf) {
  const declared = new Set();
  const collect = (n) => {
    if (ts.isLiteralTypeNode(n) && ts.isStringLiteral(n.literal) && IDENTIFIER.test(n.literal.text))
      declared.add(n.literal.text);
    ts.forEachChild(n, collect);
  };
  collect(sf);
  return declared;
}

/**
 * A program that type-checks `files` (path → source; a path not listed is read from disk), so the
 * guard can ask the type of what a part prints. The web app's compiler options (its `@/` alias).
 */
export function mockupProgram(files) {
  const config = ts.getParsedCommandLineOfConfigFile(
    resolve(web, "tsconfig.json"),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
  );
  const options = { ...config?.options, noEmit: true, incremental: false, skipLibCheck: true };
  const host = ts.createCompilerHost(options, true);
  const own = new Map([...files].map(([f, text]) => [resolve(web, f), text]));
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, lang, ...rest) =>
    own.has(name)
      ? ts.createSourceFile(name, own.get(name), lang, true)
      : getSourceFile(name, lang, ...rest);
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (name) => own.has(name) || fileExists(name);
  const readFile = host.readFile.bind(host);
  host.readFile = (name) => own.get(name) ?? readFile(name);
  return ts.createProgram([...own.keys()], options, host);
}

/**
 * The hard-coded English UI strings of one mockup component's source: `[{ line, text, why }]`.
 * `data` marks a data module (string properties are text unless technical, see the header).
 * `program` type-checks the file (`mockupProgram`): a value of a string-literal type is an identifier,
 * so one printed straight into visible text (a JSX child, a text attribute) is refused.
 */
export function hardCodedWords(fileName, source, { data = false, program } = {}) {
  const typed = program ?? mockupProgram(new Map([[fileName, source]]));
  const sf = typed.getSourceFile(resolve(web, fileName));
  const checker = typed.getTypeChecker();
  const out = [];
  const add = (node, text, why) =>
    out.push({ line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text, why });
  const literal = literalOf;
  const declared = declaredLiterals(sf);
  /** Whether an expression's type is a string-literal type of identifiers (`"home" | "away"`). */
  const literalTyped = (e) => {
    const type = checker.getTypeAtLocation(e);
    const parts = type.isUnion() ? type.types : [type];
    return parts.every((t) => t.isStringLiteral() && IDENTIFIER.test(t.value));
  };
  /** A literal-type value printed as it is, or inside a template: the printed expression. */
  const printsIdentifier = (e) => {
    if (!e || literal(e) !== null) return null;
    if (ts.isTemplateExpression(e)) {
      for (const span of e.templateSpans) {
        const hit = printsIdentifier(span.expression);
        if (hit) return hit;
      }
      return null;
    }
    return literalTyped(e) ? e.getText(sf) : null;
  };
  const visit = (n) => {
    if (ts.isJsxText(n) && isUiWords(n.text)) add(n, n.text.trim(), "JSX text");
    if (ts.isJsxAttribute(n) && TEXT_ATTRS.has(n.name.getText(sf)) && n.initializer) {
      const init = n.initializer;
      const text = literal(init) ?? (ts.isJsxExpression(init) ? literal(init.expression) : null);
      if (text !== null && isUiWords(text)) add(n, text, `${n.name.getText(sf)} literal`);
      const shown = ts.isJsxExpression(init) ? printsIdentifier(init.expression) : null;
      if (shown) add(n, shown, `${n.name.getText(sf)} prints a literal-type value`);
    }
    if (ts.isJsxExpression(n) && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      const text = literal(n.expression);
      if (text !== null && isUiWords(text)) add(n, text, "JSX child literal");
      const shown = printsIdentifier(n.expression);
      if (shown) add(n, shown, "JSX child prints a literal-type value");
    }
    if (data && ts.isPropertyAssignment(n)) {
      const text = literal(n.initializer);
      const key = ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) ? n.name.text : undefined;
      if (
        text !== null &&
        !declared.has(text) &&
        !isTechnical(key, text) &&
        isUiWords(text) &&
        !inEveryDictionary(text)
      )
        add(n, text, `data "${key}" not in every dictionary`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** The Academorix AI sidekick section: every file of its folder, and its copy modules. */
const SIDEKICK_DIR = "components/land/sections/home/ai-sidekick";
const SIDEKICK_FILES = readdirSync(resolve(web, SIDEKICK_DIR))
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => `${SIDEKICK_DIR}/${f}`);
const SIDEKICK_COPY_FILES = readdirSync(resolve(web, "lib/marketing/content"))
  .filter((f) => /^ai-sidekick-.*\.ts$/.test(f))
  .map((f) => `lib/marketing/content/${f}`);

/** The home's coded mockups that follow the visitor's language (ui.md 5e Frames). */
const MOCKUPS = [
  "components/land/sections/home/day-scene.tsx",
  "components/land/sections/home/day.tsx",
  "components/land/sections/home/thread-client.tsx",
  "components/land/sections/home/thread.tsx",
  "components/land/sections/home/shot-parts.tsx",
  "components/land/kit/live-shot.tsx",
  "components/land/sections/home/hero-board.tsx",
  "components/land/sections/home/hero-board-client.tsx",
  "components/land/sections/home/hero-board-data.ts",
  "lib/marketing/hero-board-words.ts",
  "components/land/sections/home/sport-cards.tsx",
  "components/land/sections/home/sport-cards-client.tsx",
  "components/land/kit/player-card.tsx",
  "components/land/kit/player-card-client.tsx",
  "components/land/sections/home/websites.tsx",
  "components/land/sections/home/websites-client.tsx",
  "components/land/sections/home/languages.tsx",
  "components/land/sections/home/languages-client.tsx",
  ...SIDEKICK_FILES,
  ...SIDEKICK_COPY_FILES,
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
    const typed = [
      'type Team = "zzhome" | "Zz Away side";',
      "type Note = `zzlate`;",
      'export const ROWS = [{ team: "zzhome" }, { team: "Zz Away side" }, { note: "zzlate" }];',
    ].join("\n");
    assert.deepEqual(
      hardCodedWords("fixture-typed.ts", typed, { data: true }).map((v) => v.text),
      ["Zz Away side", "zzlate"],
      "a lowercase member of the module's own literal type is an identifier; words in one are refused",
    );
  });

  it("refuses a literal-type value printed straight into visible text (must fail)", () => {
    const tsx = [
      'type Team = "zzhome" | "zzaway";',
      'const ROWS: { team: Team; label: string }[] = [{ team: "zzhome", label: "x" }];',
      "export function Board() {",
      "  return (",
      "    <ul>",
      "      {ROWS.map((r) => (",
      "        <li key={r.team} data-team={r.team} title={r.team}>",
      "          {r.team}",
      "          {`${r.label} · ${r.team}`}",
      "          {r.label}",
      "        </li>",
      "      ))}",
      "    </ul>",
      "  );",
      "}",
    ].join("\n");
    assert.deepEqual(
      hardCodedWords("fixture-typed.tsx", tsx).map((v) => [v.line, v.text, v.why]),
      [
        [7, "r.team", "title prints a literal-type value"],
        [8, "r.team", "JSX child prints a literal-type value"],
        [9, "r.team", "JSX child prints a literal-type value"],
      ],
      "a key or data attribute may carry it; visible text and a title may not",
    );
    const program = mockupProgram(
      new Map([
        [
          "scripts/fixture-data.ts",
          'export type Team = "zzhome" | "zzaway";\nexport const ROWS: { team: Team; note: string }[] = [{ team: "zzhome", note: "n" }];',
        ],
        [
          "scripts/fixture-part.tsx",
          'import { ROWS } from "./fixture-data";\nexport const Chip = () => <b>{ROWS[0].team}{ROWS[0].note}</b>;',
        ],
      ]),
    );
    assert.deepEqual(
      hardCodedWords("scripts/fixture-part.tsx", "", { program }).map((v) => v.text),
      ["ROWS[0].team"],
      "a literal type from another module counts too; a string does not",
    );
  });

  it("covers the whole sidekick section: every file of its folder and its copy modules", () => {
    for (const f of [
      "copy.ts",
      "demo-coach.tsx",
      "demo-family.tsx",
      "demo-owner.tsx",
      "demo-vision.tsx",
      "fixtures-family.ts",
      "index.tsx",
      "sidekick-client.tsx",
    ])
      assert.ok(MOCKUPS.includes(`${SIDEKICK_DIR}/${f}`), f);
    assert.deepEqual(SIDEKICK_COPY_FILES.sort(), [
      "lib/marketing/content/ai-sidekick-coach.ts",
      "lib/marketing/content/ai-sidekick-family.ts",
      "lib/marketing/content/ai-sidekick-owner.ts",
      "lib/marketing/content/ai-sidekick-shell.ts",
      "lib/marketing/content/ai-sidekick-vision.ts",
    ]);
  });

  // one program for every mockup, so a part's printed values are read with their types
  const program = mockupProgram(new Map(MOCKUPS.map((f) => [f, read(f)])));
  for (const file of MOCKUPS) {
    it(`${file} holds no hard-coded English UI string`, () => {
      const found = hardCodedWords(file, read(file), { data: file.endsWith(".ts"), program });
      assert.deepEqual(
        found.map((v) => `${file}:${v.line} ${v.why}: "${v.text}"`),
        [],
      );
    });
  }
});

/* ------------------------------------------------------------ the hero's working board */

const board = await import("../components/land/sections/home/hero-board-data.ts");
const { DOCS: HOME_DOCS } = await import("../lib/marketing/content/docs/land/home.ts");

/** A dictionary of `strings` only, as `translate` reads it. */
const asDictionary = (strings) => ({ strings, marks: {} });

describe("the hero's working board in every language", () => {
  for (const [locale, strings] of Object.entries(DICTS)) {
    it(`${locale}: every word of the board is translated, short words in their console sense`, () => {
      const { value, missing } = translate(board.BOARD_COPY, asDictionary(strings));
      assert.deepEqual(missing, []);
      // "Live" on the board is the live status, read as "Live (console)" first
      for (const w of ["Live", "Today", "Paid"])
        assert.ok(Object.hasOwn(strings, `${w} (console)`), w);
      assert.equal(value.screen.live, strings["Live (console)"]);
      assert.equal(value.screen.paid, strings["Paid (console)"]);
      assert.equal(value.words.item, strings["For (console)"]);
      // ids, kinds, tones and pictures are never words
      assert.equal(value.venues[0].id, "all");
      assert.equal(value.venues[0].collecting[0].src, "/cast/char-hana.webp");
      assert.equal(value.venues[0].sessions[0].tone, "aquatic");
      // a template keeps every placeholder the board fills
      const holes = (t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      for (const [k, en] of Object.entries(board.SCREEN))
        assert.deepEqual(holes(value.screen[k]), holes(en), `${locale} ${k}`);
    });
  }

  it("names are written in the dictionary's script (Arabic and Cyrillic in ar and ru)", () => {
    const ar = translate(board.BOARD_COPY, asDictionary(DICTS.ar)).value;
    const ru = translate(board.BOARD_COPY, asDictionary(DICTS.ru)).value;
    assert.match(ar.venues[0].collecting[0].collector, /\p{Script=Arabic}/u);
    assert.match(ru.venues[0].collecting[0].collector, /\p{Script=Cyrillic}/u);
    assert.match(ar.venues[0].money[1].surname, /\p{Script=Arabic}/u);
  });

  it("a household's initials come from its surname in the page's script", () => {
    assert.equal(board.initialsOf("Al Zaabi", "en"), "AZ");
    assert.equal(board.initialsOf("Rahman", "en"), "R");
    assert.equal(board.initialsOf("\u0627\u0644\u0632\u0639\u0627\u0628\u064a", "ar"), "\u0632");
    assert.equal(
      board.initialsOf("\u0410\u043b\u044c \u0417\u0430\u0431\u0438", "ru"),
      "\u0410\u0417",
    );
  });

  it("the board takes the page's language and direction (mirrored in ar, fa, ur)", () => {
    const hero = read("components/land/sections/home/hero.tsx");
    assert.match(hero, /<HeroBoardShot locale=\{site\.locale\}/);
    const server = read("components/land/sections/home/hero-board.tsx");
    assert.match(server, /dir=\{meta\.dir\}/);
    assert.match(server, /lang=\{meta\.htmlLang\}/);
    assert.match(server, /copy=\{await boardCopy\(locale\)\}/);
    const client = read("components/land/sections/home/hero-board-client.tsx");
    assert.match(client, /dir=\{dir\}/);
    assert.match(client, /<I18nProvider locale=\{lang\}>/);
    assert.match(client, /transformOrigin: dir === "rtl" \? "100% 0" : "0 0"/);
    assert.doesNotMatch(client, /dir="ltr"|locale="en-US"/);
  });
});

describe("a word with two senses reads its own (translate.ts `context`)", () => {
  const dict = asDictionary({ Register: "Sign up", "Register (attendance)": "Attendance list" });

  it("an object's context is read first, then the word itself; the context is never translated", () => {
    assert.deepEqual(translate({ context: "attendance", label: "Register" }, dict).value, {
      context: "attendance",
      label: "Attendance list",
    });
    assert.deepEqual(translate({ label: "Register" }, dict).value, { label: "Sign up" });
    assert.deepEqual(translate({ context: "money", label: "Register" }, dict).value, {
      context: "money",
      label: "Sign up",
    });
    // it reaches nested objects and arrays
    assert.deepEqual(
      translate({ context: "attendance", rows: [{ label: "Register" }] }, dict).value.rows,
      [{ label: "Attendance list" }],
    );
  });

  it("the day rail's Register is the attendance register in every language, never the sign-up verb", () => {
    const day = HOME_DOCS[0].sections.find((s) => s._type === "homeDay");
    assert.equal(day.scene.console.chip.context, "attendance");
    for (const [locale, strings] of Object.entries(DICTS)) {
      const chip = translate(day.scene.console.chip, asDictionary(strings)).value;
      assert.equal(chip.label, strings["Register (attendance)"], locale);
    }
    assert.notEqual(DICTS.ar["Register (attendance)"], DICTS.ar.Register);
    assert.notEqual(DICTS.ru["Register (attendance)"], DICTS.ru.Register);
  });
});

/* ------------------------------------------------------------ the Academorix AI sidekick */

const sk = await import("../components/land/sections/home/ai-sidekick/copy.ts");
const { counting } = await import("../components/land/sections/home/ai-sidekick/words.ts");
const SK_COPY = {
  shell: (await import("../lib/marketing/content/ai-sidekick-shell.ts")).AI_SIDEKICK_SHELL,
  owner: (await import("../lib/marketing/content/ai-sidekick-owner.ts")).OWNER_COPY,
  coach: (await import("../lib/marketing/content/ai-sidekick-coach.ts")).AI_SIDEKICK_COACH,
  family: (await import("../lib/marketing/content/ai-sidekick-family.ts")).AI_SIDEKICK_FAMILY,
  vision: (await import("../lib/marketing/content/ai-sidekick-vision.ts")).AI_SIDEKICK_VISION,
};
const SK_WORDS = [
  ...(await import("../components/land/sections/home/ai-sidekick/fixtures-owner.ts")).OWNER_WORDS,
  ...(await import("../components/land/sections/home/ai-sidekick/fixtures-coach.ts")).COACH_WORDS,
  ...(await import("../components/land/sections/home/ai-sidekick/fixtures-family.ts")).FAMILY_WORDS,
];
const PLURAL_FORMS = new Set(["zero", "one", "two", "few", "many", "other"]);
const isPluralObject = (v) =>
  v !== null &&
  typeof v === "object" &&
  typeof v.other === "string" &&
  Object.keys(v).every((k) => PLURAL_FORMS.has(k));

/** Every English string of the copies, with whether it is a plural form (which may drop `{n}`). */
function sidekickStrings(v, form = false, out = new Map()) {
  if (typeof v === "string") {
    if (/\p{L}/u.test(v)) out.set(v, out.get(v) || form);
  } else if (Array.isArray(v)) v.forEach((x) => sidekickStrings(x, form, out));
  else if (v && typeof v === "object") {
    const plural = isPluralObject(v);
    for (const [k, c] of Object.entries(v)) {
      if (isTechnical(k, typeof c === "string" ? c : "") || k === "context") continue;
      sidekickStrings(c, plural, out);
    }
  }
  return out;
}
const holes = (t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("the Academorix AI sidekick in every language", () => {
  for (const [locale, strings] of Object.entries(DICTS)) {
    it(`${locale}: every word of the shell, the four demos and their data is translated`, () => {
      const dict = asDictionary(strings);
      for (const [part, value] of Object.entries(SK_COPY))
        assert.deepEqual(translate(value, dict).missing, [], part);
      assert.deepEqual(
        SK_WORDS.filter((w) => !Object.hasOwn(strings, w)),
        [],
        "names, places, titles and dates",
      );
      // a template keeps every placeholder the demo fills (a plural form may say its number in words)
      for (const [en, form] of sidekickStrings(SK_COPY)) {
        const tr = strings[en];
        if (tr === undefined) continue;
        if (form)
          assert.ok(
            holes(tr).every((h) => holes(en).includes(h)),
            `${locale} "${en}"`,
          );
        else assert.deepEqual(holes(tr), holes(en), `${locale} "${en}"`);
      }
      // the coach's sport words come in the page's language too
      // (ar and ru have their own in sport-terms.ts, the same words as their dictionaries')
      assert.deepEqual(sk.coachTerms(locale, dict), { venue: strings.Pitch, event: strings.Match });
      assert.ok(Object.hasOwn(strings, "Pitch") && Object.hasOwn(strings, "Match"));
      // the title keeps its lime word
      assert.ok(translate(SK_COPY.shell, dict).value.titleMark, "titleMark");
    });
  }

  it("a counted phrase takes the language's own forms (Arabic dual, Russian few and many)", () => {
    const ar = sk.localize(SK_COPY.coach.counts, asDictionary(DICTS.ar));
    const ru = sk.localize(SK_COPY.coach.counts, asDictionary(DICTS.ru));
    const arCount = counting("ar").count;
    const ruCount = counting("ru").count;
    assert.equal(arCount(ar.athletes, 2), DICTS.ar["{n} athletes (two)"]);
    assert.equal(arCount(ar.athletes, 18), "18 لاعباً");
    assert.equal(arCount(ar.weeks, 6), "6 أسابيع");
    assert.equal(ruCount(ru.athletes, 18), "18 спортсменов");
    assert.equal(ruCount(ru.athletes, 2), "2 спортсмена");
    assert.equal(ruCount(ru.weeks, 6), "6 недель");
    assert.equal(counting("en").count(SK_COPY.coach.counts.athletes, 1), "1 athlete");
    assert.equal(counting("de").count(SK_COPY.coach.counts.athletes, 18), "18 athletes");
  });

  it("the family's phone answers in the page's language and Arabic, or English on a right-to-left page", () => {
    assert.equal(sk.secondLanguage("en"), "ar");
    assert.equal(sk.secondLanguage("fr"), "ar");
    for (const rtl of ["ar", "fa", "ur"]) assert.equal(sk.secondLanguage(rtl), "en");
  });

  it('every demo takes the page\'s direction from LOCALE_META (never locale === "ar")', () => {
    for (const f of SIDEKICK_FILES.filter((x) => x.endsWith(".tsx"))) {
      const src = read(f);
      assert.doesNotMatch(src, /locale === "ar"|=== "ar" \?|lang === "ar"|\? "rtl" : "ltr"/, f);
    }
    for (const demo of ["owner", "coach", "vision"]) {
      const src = read(`${SIDEKICK_DIR}/demo-${demo}.tsx`);
      assert.match(src, /const meta = LOCALE_META\[locale\];/, demo);
      assert.match(src, /dir=\{meta\.dir\}/, demo);
      assert.match(src, /lang=\{meta\.htmlLang\}/, demo);
    }
    const family = read(`${SIDEKICK_DIR}/demo-family.tsx`);
    assert.match(family, /const screen = LOCALE_META\[phones\[lang\]\.locale\];/);
    assert.match(family, /dir=\{screen\.dir\} lang=\{screen\.htmlLang\}/);
    assert.match(family, /dir=\{spoken\.dir\}/);
    const index = read(`${SIDEKICK_DIR}/index.tsx`);
    assert.match(index, /const words = await sidekickCopy\(site\.locale\);/);
    assert.match(index, /<SidekickStage copy=\{words\} locale=\{site\.locale\} \/>/);
  });
});
