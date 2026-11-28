/*
 * The landing round 5 of 28 Nov (CTO rulings on the owner's review, ACA-2527). No browser: the
 * stylesheets are read with PostCSS and the content documents and dictionaries are imported.
 *
 * 1. Names (ruling 4): every language writes the demo cast's names in its own script. Arabic,
 *    Persian, Urdu, Russian, Simplified Chinese, Hindi, Bengali and Malayalam take the name in that
 *    script from the demo catalogue (`lib/marketing/demo-names.ts`); German, French, Spanish,
 *    Brazilian Portuguese, Turkish and Filipino keep the original. The Arabic page is Arabic
 *    throughout: no cast name stays in Latin letters, and no name inside a sentence either (staff,
 *    guardians and the athletes of the pictures, `DEMO_NAME_WORDS`), in any of the eight.
 * 2. Floating tier (ruling 7): `--overlay-shadow` stays only on a piece that floats above its frame.
 *    The Assistant's draft in Coach Studio stands flat in its column (a surface with one edge); the
 *    About page's sample screen is lifted alone above its stage and keeps it.
 * 3. Meta reads Coming (ruling 3) because the catalogue row is right against production: an academy
 *    cannot connect its own Meta account (no connector in code, no `INTEGRATIONS` entry); production
 *    sends only Academorix's own sign-up conversions to Meta (`MetaConversionsApiToken`).
 * 4. Holo card (ruling 2): one component, composition and face, in `@academorix/web-ui`, drawn by the
 *    console's preview and the website's cards; no sheen, glare or white glow on any tier, anywhere a
 *    player card is drawn (website, console, phone), the flat landing card included. Round 6 (CTO
 *    ruling B2): the generated live shots too. No sheen layer in their markup or their stylesheet
 *    (`scripts/land-live.mjs` leaves them out) and no shine loop in their live moments
 *    (`styles/land/tours-run.css`), so no live shot's card paints a band of light, moving or still.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "postcss";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");

const { DEMO_NAMES, DEMO_NAME_WORDS, NAME_SCRIPT, ORIGINAL_NAME_LOCALES } =
  await import("../lib/marketing/demo-names.ts");
const { CAST } = await import("../lib/marketing/content/docs/land/home.ts");
const { LOCALES } = await import("../lib/i18n/locale.ts");
const { translate } = await import("../lib/marketing/content/translate.ts");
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

const CAST_NAMES = Object.values(CAST).map((c) => c.name);
const LATIN = /\p{Script=Latin}/u;

/** A demo name (cast or sentence) written in Latin letters; a place named after one is a place. */
const NAME_WORDS = [...CAST_NAMES, ...Object.keys(DEMO_NAME_WORDS)].sort(
  (a, b) => b.length - a.length,
);
const LATIN_NAME = new RegExp(
  `(?<!\\p{L})(?:${NAME_WORDS.join("|")})(?!\\p{Ll})(?! (?:Lagoon|Island))`,
  "u",
);
const latinName = (text) => LATIN_NAME.test(text);

describe("1 · Names in the page's own script, in all 15 languages", () => {
  it("splits the 15 languages into the eight that write their script and the seven that keep the name", () => {
    assert.deepEqual(
      [...Object.keys(NAME_SCRIPT), ...ORIGINAL_NAME_LOCALES].sort(),
      [...LOCALES].sort(),
    );
  });

  it("holds every cast name in the demo catalogue, each in its language's script", () => {
    assert.deepEqual(Object.keys(DEMO_NAMES).sort(), [...CAST_NAMES].sort());
    for (const [name, by] of Object.entries(DEMO_NAMES))
      for (const [locale, script] of Object.entries(NAME_SCRIPT)) {
        const written = by[locale];
        assert.match(written, new RegExp(`\\p{Script=${script}}`, "u"), `${locale} ${name}`);
        assert.doesNotMatch(written, LATIN, `${locale} ${name}: no Latin letter`);
      }
  });

  for (const [locale, script] of Object.entries(NAME_SCRIPT)) {
    it(`${locale}: the dictionary writes every cast name as the catalogue does (${script})`, () => {
      for (const name of CAST_NAMES)
        assert.equal(DICTS[locale][name], DEMO_NAMES[name][locale], `${locale} ${name}`);
      const cards = translate(CAST, { strings: DICTS[locale], marks: {} }).value;
      for (const card of Object.values(cards)) {
        assert.match(card.name, new RegExp(`^[\\p{Script=${script}}\\p{M}\\s]+$`, "u"), card.key);
      }
    });
  }

  for (const locale of ORIGINAL_NAME_LOCALES.filter((l) => l !== "en")) {
    it(`${locale}: keeps every cast name as written (no translation)`, () => {
      for (const name of CAST_NAMES)
        assert.ok(
          DICTS[locale][name] === undefined || DICTS[locale][name] === name,
          `${locale} ${name}: ${DICTS[locale][name]}`,
        );
      const cards = translate(CAST, { strings: DICTS[locale], marks: {} }).value;
      assert.deepEqual(
        Object.values(cards).map((c) => c.name),
        CAST_NAMES,
      );
    });
  }

  it("ar: the Arabic page writes no cast name in Latin letters (Arabic throughout)", () => {
    const cards = translate(CAST, { strings: DICTS.ar, marks: {} }).value;
    for (const card of Object.values(cards)) assert.doesNotMatch(card.name, LATIN, card.key);
  });

  it("fails a dictionary that leaves a name in Latin letters (must-fail fixture)", () => {
    const strings = { ...DICTS.hi, Layla: "Layla" };
    const cards = translate(CAST, { strings, marks: {} }).value;
    assert.notEqual(strings.Layla, DEMO_NAMES.Layla.hi);
    assert.doesNotMatch(cards.layla.name, /^[\p{Script=Devanagari}\p{M}\s]+$/u);
  });

  it("holds every other name word of the demo sentences, each in its language's script", () => {
    for (const name of Object.keys(DEMO_NAME_WORDS))
      assert.equal(DEMO_NAMES[name], undefined, `${name} is a cast name already`);
    for (const [name, by] of Object.entries(DEMO_NAME_WORDS))
      for (const [locale, script] of Object.entries(NAME_SCRIPT)) {
        const written = by[locale];
        assert.match(written, new RegExp(`\\p{Script=${script}}`, "u"), `${locale} ${name}`);
        assert.doesNotMatch(written, LATIN, `${locale} ${name}: no Latin letter`);
      }
  });

  for (const locale of Object.keys(NAME_SCRIPT)) {
    it(`${locale}: no sentence keeps a demo name in Latin letters`, () => {
      const kept = Object.entries(DICTS[locale])
        .filter(([, v]) => latinName(v))
        .map(([k, v]) => `${k} => ${v}`);
      assert.deepEqual(kept, [], `${locale}: names in the page's script throughout`);
    });
  }

  it("writes the names of a sentence in the page's script (Arabic and Russian samples, one name in all eight)", () => {
    assert.equal(DICTS.ar["On duty: Mariam Saleh"], "المناوب: مريم صالح");
    assert.equal(
      DICTS.ar["Zayd's kit, ready before his first session"],
      "زي زيد جاهز قبل جلسته الأولى",
    );
    assert.equal(
      DICTS.ru["Zayd's kit, ready before his first session"],
      "Форма для Зайда готова до его первого занятия",
    );
    for (const locale of Object.keys(NAME_SCRIPT))
      assert.ok(
        DICTS[locale]["Fatima Al Zaabi"].startsWith(DEMO_NAME_WORDS.Fatima[locale]),
        `${locale}: ${DICTS[locale]["Fatima Al Zaabi"]}`,
      );
  });

  it("finds a name left in Latin letters inside a sentence (must-fail fixture)", () => {
    assert.ok(latinName("المناوب: Mariam Saleh"));
    assert.ok(latinName("فهرست حضور ساعت 17:02 ثبت شد: Omar Haddad"));
    assert.ok(latinName("Dr Leila Farouk-ന്റെ"));
    assert.ok(!latinName("Khalid Lagoon Club"), "a place named after a person is a place");
    assert.ok(!latinName("Reem Island Studio"), "a place named after a person is a place");
    assert.ok(!latinName("المناوب: مريم صالح"));
  });
});

/** The rules of a stylesheet: selector and declarations. */
const rulesOf = (css) => {
  const out = [];
  parse(css).walkRules((r) =>
    out.push({
      selector: r.selector.replace(/\s+/g, " ").trim(),
      decls: Object.fromEntries(
        r.nodes.filter((n) => n.type === "decl").map((d) => [d.prop, d.value]),
      ),
    }),
  );
  return out;
};

describe("2 · The floating tier only on a piece that floats", () => {
  it("draws the Assistant's draft flat in its column: a surface, one edge, no floating shadow", () => {
    const draft = rulesOf(read("styles/land/coach-studio.css")).filter(
      (r) => r.selector === ".csl-draft",
    );
    assert.ok(draft.length >= 1);
    for (const r of draft) assert.notEqual(r.decls["box-shadow"], "var(--overlay-shadow)");
    const own = draft.find((r) => r.decls.background);
    assert.equal(own.decls.background, "var(--surface)");
    assert.equal(own.decls["box-shadow"], "var(--surface-shadow)");
    const parts = read("components/land/sections/coach-studio/parts.tsx");
    assert.match(parts, /block\.kind === "draft" \? "csl-draft" : "csl-card"/, "beside its cards");
  });

  it("keeps the one soft shadow on the About sample screen, lifted alone above its stage", () => {
    const rules = rulesOf(read("styles/land/company.css"));
    const screen = rules.find((r) => r.selector === ".co-ab-screen" && r.decls["box-shadow"]);
    assert.equal(screen.decls["box-shadow"], "var(--overlay-shadow)");
    const play = rules.find((r) => r.selector === ".co-ab-play");
    assert.equal(play.decls["place-items"], "center", "alone in the middle of its stage");
  });
});

describe("3 · Meta is Coming because the catalogue row is right", () => {
  it("reads Coming from the code, with the reason, for an academy's own Meta account", async () => {
    const { INTEGRATION_DIRECTORY } =
      await import("../components/land/sections/integrations/catalogue.ts");
    const meta = INTEGRATION_DIRECTORY.find((e) => e.slug === "meta");
    assert.ok(meta, "the Meta entry");
    assert.equal(meta.status, "coming");
    assert.equal(meta.ownAccount, true, "an academy's own account");
    const src = read("components/land/sections/integrations/catalogue.ts");
    assert.match(src, /no academy Meta connector in code/);
  });

  it("matches the product: no Meta integration, and production's Meta pipe is Academorix's own", async () => {
    const { INTEGRATIONS } = await import("@academorix/domain");
    assert.equal(
      INTEGRATIONS.some((i) => /meta|facebook|instagram/i.test(`${i.id} ${i.name ?? ""}`)),
      false,
      "the product's integrations catalogue holds no Meta connector",
    );
    const conversions = read("../../services/comms/marketing/ad-conversions.ts");
    assert.match(conversions, /Academorix's own sign-ups, relayed to Meta Conversions/);
    assert.match(conversions, /secret\("MetaConversionsApiToken"\)/);
    const providers = read("../../services/platform/website/provider-catalogue.ts");
    assert.match(
      providers,
      /\{ key: "meta", name: "Meta", group: "automation", status: "coming" \}/,
    );
    assert.doesNotMatch(providers, /launchState "after_launch"/, "the stale comment is gone");
  });
});

/** A sheen class: the holo cards' band of light (`.mc-hcsh`, `.ma-hcsh`), a `.shine`, `.sheen` or `.glare`. */
const SHEEN_CLASS = /\.(?:m[ac]-hcsh|shine|sheen|glare)(?![\w-])/;
/** A keyframes name that moves a light across a card. */
const SHEEN_KEYFRAMES = /shine|sheen|glare|glint/i;
/** A band of white light laid across a face: a white stop between two transparent ones. */
const WHITE_BAND =
  /transparent[^,]*,\s*color-mix\(in \w+, var\(--white\) \d+%, transparent\)[^,]*,\s*transparent/;

/** What in a live shot's stylesheet paints or moves a sheen: rules, keyframes, loops and bands. */
function sheenIn(css) {
  const found = [];
  const root = parse(css);
  root.walkAtRules(/keyframes$/i, (a) => {
    if (SHEEN_KEYFRAMES.test(a.params)) found.push(`@keyframes ${a.params}`);
  });
  root.walkRules((r) => {
    if (r.parent?.type === "atrule" && /keyframes$/i.test(r.parent.name)) return;
    const selector = r.selector.replace(/\s+/g, " ").trim();
    // a sheen named only inside :not() is not painted by this rule
    if (SHEEN_CLASS.test(selector.replace(/:not\([^()]*\)/g, ""))) found.push(selector);
    r.walkDecls((d) => {
      const value = d.value.replace(/\s+/g, " ");
      if (/^(-webkit-)?animation(-name)?$/.test(d.prop) && SHEEN_KEYFRAMES.test(value))
        found.push(`${selector} { ${d.prop}: ${value} }`);
      if (d.prop.startsWith("background") && WHITE_BAND.test(value))
        found.push(`${selector} { ${d.prop} }`);
    });
  });
  return found;
}

/** The sheen layers a live shot's markup carries (its quotes escaped or not). */
const sheenMarkup = (html) =>
  [...html.matchAll(/class=\\?"([^"\\]*)\\?"/g)]
    .map((m) => m[1])
    .filter((c) => c.split(/\s+/).some((name) => SHEEN_CLASS.test(`.${name}`)));

const GENERATED = resolve(web, "lib/marketing/live-shots/generated");
const generatedShots = (dir = GENERATED) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? generatedShots(p) : p.endsWith(".ts") ? [p] : [];
  });

describe("4 · One holo card, shared in full, with no sheen on any tier", () => {
  it("lives once in @academorix/web-ui and both apps draw it", () => {
    const index = read("../../packages/academorix/web-ui/src/index.ts");
    assert.match(index, /HoloPlayerCard,/);
    assert.match(index, /from "\.\/holo-player-card";/);
    const pkg = JSON.parse(read("package.json"));
    assert.equal(pkg.dependencies["@academorix/web-ui"], "workspace:^");
    assert.match(
      read("styles/globals.css"),
      /@source "\.\.\/\.\.\/\.\.\/packages\/academorix\/web-ui\/src";/,
    );
    assert.match(
      read("../console/src/styles.css"),
      /@source "\.\.\/\.\.\/\.\.\/packages\/academorix\/web-ui\/src";/,
    );
    for (const f of [
      "components/land/kit/holo-card-client.tsx",
      "../console/src/components/dashboard/player-card/player-card-preview.tsx",
    ])
      assert.match(read(f), /from "@academorix\/web-ui";/, f);
  });

  it("draws no sheen, glare or foil on any tier, on the website, the console or the phone", () => {
    const files = [
      "../../packages/academorix/web-ui/src/holo-player-card.tsx",
      "components/land/kit/holo-card-client.tsx",
      "components/land/kit/holo-player-card.tsx",
      "../console/src/components/dashboard/player-card/player-card-preview.tsx",
      "../console/src/components/dashboard/player-card/card-tier-ladder.tsx",
      "../mobile/components/player-card/player-card.tsx",
    ];
    for (const f of files)
      assert.doesNotMatch(read(f), /HoloCard\.Shine|tierHasSheen\(|EliteSheen|shineOpacity/, f);
    const pc = read("styles/land/player-card.css");
    assert.doesNotMatch(pc, /holo-card__shine/);
  });

  it("gives the flat landing card no sheen, glare or foil band on any tier either", () => {
    // the flat card is drawn by the home "Every sport, one card" section and the About page
    const card = read("components/land/kit/player-card.tsx");
    assert.doesNotMatch(card, /pc-sheen|pc-foil/, "no glare or foil layer on the card's face");
    const css = read("styles/land/player-card.css");
    const painted = [];
    parse(css).walkRules((r) => {
      if (/pc-sheen|pc-foil/.test(r.selector)) painted.push(r.selector);
      r.walkDecls((d) => {
        // the light may tilt and shift the drawing, never paint a moving band on the face
        if (/^(background|mask|-webkit-mask)/.test(d.prop) && /var\(--(mx|my|bx)\)/.test(d.value))
          painted.push(`${r.selector} { ${d.prop} }`);
        if (d.prop === "mix-blend-mode" && /soft-light|overlay|screen|color-dodge/.test(d.value))
          painted.push(`${r.selector} { ${d.prop}: ${d.value} }`);
      });
    });
    assert.deepEqual(painted, [], "no moving glare in player-card.css");
    for (const f of [
      "../../packages/academorix/domain/src/card-config.ts",
      "../../packages/academorix/brand/card-frames.ts",
    ])
      assert.doesNotMatch(read(f), /tierHasSheen/, f);
  });

  it("paints no sheen on a live shot's card, moving or still, at any motion setting", () => {
    // the generated live shots' stylesheets (land-live.mjs) and the live moments that play on them
    for (const f of [
      "styles/land/live-shots.css",
      "styles/land/live-shots-box.css",
      "styles/land/tours-run.css",
    ])
      assert.deepEqual(sheenIn(read(f)), [], `${f}: no band of light on a card`);
    const layers = generatedShots().flatMap((p) =>
      sheenMarkup(readFileSync(p, "utf8")).map((c) => `${p.slice(web.length + 1)}: ${c}`),
    );
    assert.ok(generatedShots().length > 100, "the generated shots are read");
    assert.deepEqual(layers, [], "no sheen layer in a live shot's markup");
    const tool = read("scripts/land-live.mjs");
    assert.match(tool, /const SHEEN_LAYERS = "\.mc-hcsh,\.ma-hcsh,\.hhb-card \.shine";/);
    assert.match(
      tool,
      /hideDisplay: \[HIDE_DISPLAY, SHEEN_LAYERS, /,
      "the next build leaves the layers out of the markup",
    );
    assert.match(
      tool,
      /if \(s\.interaction \|\| SHEEN_SUBJECT\.test\(s\.raw\)\) continue;/,
      "and their rules out of the stylesheet",
    );
  });

  it("finds a sheen left in a live shot (must-fail fixture: the round-5 live-shot rules)", () => {
    const css = `
      .axl .mc-hcf > *:not(.mc-hcp):not(.mc-hci):not(.mc-hcsh):not(.mc-hcfoil) { position: relative; }
      .axl .mc-hcsh { position: absolute; inset: 0; background: linear-gradient(115deg, transparent 30%,
        color-mix(in oklab, var(--white) 24%, transparent) 47%, transparent 62%); }
      .axl .hhb-card .face { background: linear-gradient(115deg, transparent 32%,
        color-mix(in oklab, var(--white) 16%, transparent) 48%, transparent 62%); }
      @media (prefers-reduced-motion: no-preference) {
        @keyframes run-shine { 0% { translate: -70% 0; } 14%, 100% { translate: 0 0; } }
        [data-live] .axl .hx-card { animation: run-shine var(--live-dur, 5s) var(--ease-sweep) infinite; }
      }`;
    assert.deepEqual(sheenIn(css), [
      "@keyframes run-shine",
      ".axl .mc-hcsh",
      ".axl .mc-hcsh { background }",
      ".axl .hhb-card .face { background }",
      "[data-live] .axl .hx-card { animation: run-shine var(--live-dur, 5s) var(--ease-sweep) infinite }",
    ]);
    assert.deepEqual(
      sheenMarkup('<span class="mc-hcsh"></span><span class="shine" aria-hidden="true"></span>'),
      ["mc-hcsh", "shine"],
    );
    assert.deepEqual(sheenMarkup('<span class="mc-hcp"></span><span class="run-shiner">'), []);
  });
});
