/**
 * Content control (owner, 15 Nov 2026): every word a visitor reads comes from the backend. The site
 * reads the platform's word catalogue from the site data; its seed (services/academorix/marketing/seed)
 * is the first content. These tests pin that the catalogue and the app agree (every phrase the code
 * reads exists, in all three languages, with the same placeholders), that a plain phrase never
 * states a claim about an academy's business, the offers' sentences, the announcement's link, the
 * visitor's light / dark choice, and the no-visible-literal guard.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { Script, createContext } from "node:vm";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import {
  announcementLink,
  dayText,
  discountText,
  offerAnchor,
  offerHasEnded,
  offerLine,
  percentText,
  splitOffers,
  vatLine,
} from "../../src/functions/offers.function.ts";
import { WORD_LOCALES, fill, plural, wordsFor } from "../../src/functions/words.function.ts";
import { violations } from "../check-no-copy.mjs";
import { DATA, SEED_ENTRIES, W, payload } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

// --- the catalogue and the code agree --------------------------------------------------------------

/** The domain's key rule (SITE_WORD_KEY, packages/academorix/domain/src/core/site/site-words.ts). */
const KEY = /^[a-z][a-z0-9]*(\.[A-Za-z0-9_]+){1,5}$/;
const AREAS = [
  "frame",
  "labels",
  "v2",
  "live",
  "content",
  "booking",
  "forms",
  "widgets",
  "news",
  "results",
  "sections",
  "kinds",
  "org",
  "email",
];
const PLURAL = /\.(zero|one|two|few|many|other)$/;
const plain = SEED_ENTRIES.filter((e) => !e.key.endsWith(".free"));

test("the seed's 'used in' names files the sites app still has, never a retired view", () => {
  // `where` feeds Ops' "Used in" (wordPlacesOf): a file that is gone (the retired v2 view, ACA-1122)
  // would show a phrase in a place no page draws any more. A name is a path under src/, under
  // src/components/, src/components/site/ or src/assets/ (the loader keeps `.src.js`), or a folder
  // holding its namesake (components/sections); `lib/<name>` is now src/functions/<name>.function.
  const found = (p) => {
    const last = p.split("/").at(-1);
    const bases = [
      ...(p.startsWith("lib/") ? [`src/functions/${p.slice(4)}`] : []),
      ...["src/", "src/components/", "src/components/site/", "src/assets/"].map((d) => d + p),
      `src/${p}/${last}`,
    ];
    return bases.some((b) =>
      [".ts", ".tsx", ".mjs", ".js", ".src.js", ".function.ts", ".function.mjs"].some((ext) =>
        existsSync(join(SITES, b + ext)),
      ),
    );
  };
  const missing = new Set();
  for (const e of SEED_ENTRIES) {
    assert.ok(e.where === undefined || Array.isArray(e.where), e.key);
    for (const p of e.where ?? []) if (!found(p)) missing.add(p);
  }
  assert.deepEqual([...missing].sort(), []);
});

test("the seed: valid, unique keys of the catalogue's areas, each with its text in every language", () => {
  const seen = new Set();
  for (const e of SEED_ENTRIES) {
    assert.match(e.key, KEY, e.key);
    assert.ok(e.key.length <= 80, e.key);
    assert.equal(seen.has(e.key), false, `${e.key} twice`);
    seen.add(e.key);
    assert.ok(AREAS.includes(e.key.split(".")[0]), e.key);
  }
  for (const e of plain)
    for (const l of WORD_LOCALES) {
      // A plural form a language never picks is left out of it (Intl.PluralRules).
      const form =
        PLURAL.exec(e.key)?.[1] ??
        /^live\.groups(Zero|One|Two|Few|Many|Other)$/.exec(e.key)?.[1]?.toLowerCase();
      const needed =
        !form || new Intl.PluralRules(l).resolvedOptions().pluralCategories.includes(form);
      if (needed) assert.ok(typeof e[l] === "string" && e[l].trim(), `${e.key} in ${l}`);
    }
  // A `.free` form has a plain phrase it replaces, and says something different.
  for (const e of SEED_ENTRIES.filter((x) => x.key.endsWith(".free"))) {
    const base = plain.find((x) => `${x.key}.free` === e.key);
    assert.ok(base, `${e.key} has no plain form`);
    assert.notEqual(e.en, base.en, `${e.key} en`);
  }
});

test("the seed: the same placeholders in every language, no English left in Arabic or Russian", () => {
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  // Names that are not translated: the product, the app stores, the map providers.
  const NAMES =
    /Academorix|App Store|Google Play|Cloudflare|iPhone|Android|SMS|Google Maps|Apple Maps|Instagram|Facebook|TikTok|WhatsApp|YouTube|Google|Apple|AED|VAT|QR|PDF|WPS|PIN|OK/g;
  for (const e of SEED_ENTRIES) {
    for (const l of ["ar", "ru"]) {
      if (typeof e[l] !== "string") continue;
      if (typeof e.en === "string" && !PLURAL.test(e.key) && !e.key.startsWith("live.groups"))
        assert.equal(holes(e[l]), holes(e.en), `${e.key} placeholders in ${l}`);
      const words = e[l]
        .replace(/\{\w+\}/g, "")
        .replace(/\S+@\S+/g, "")
        .replace(NAMES, "");
      assert.equal(/[A-Za-z]{3,}/.test(words), false, `${e.key} (${l}) still has English: ${e[l]}`);
    }
    for (const l of WORD_LOCALES)
      if (typeof e[l] === "string") {
        assert.equal(/—|!/.test(e[l]), false, `${e.key} ${l}: no em dash or exclamation mark`);
        assert.equal(
          /\p{Extended_Pictographic}/u.test(e[l].replace(/[©®™]/g, "")),
          false,
          `${e.key} ${l}: no emoji`,
        );
      }
  }
});

/** The leaf keys a words type declares (`src/types/words-types.type.ts`), as dotted paths; lists are `[]`. */
function typedKeys() {
  const sf = ts.createSourceFile(
    "words-types.ts",
    read("src", "types", "words-types.type.ts"),
    ts.ScriptTarget.Latest,
    true,
  );
  const decls = new Map();
  sf.forEachChild((n) => {
    if (ts.isInterfaceDeclaration(n)) decls.set(n.name.text, n);
  });
  const areas = {
    frame: "FrameStrings",
    labels: "FrameLabels",
    v2: "V2Labels",
    content: "ContentStrings",
    kinds: "KindsStrings",
    forms: "FormsStrings",
    sections: "SectionStrings",
    news: "NewsStrings",
    org: "OrgStrings",
    results: "ResultsStrings",
    live: "LiveStrings",
    widgets: "WidgetStrings",
    booking: "BookingStrings",
  };
  const out = [];
  const leaves = (type, at) => {
    if (!type) return;
    if (ts.isTypeLiteralNode(type)) {
      for (const m of type.members)
        if (ts.isPropertySignature(m)) leaves(m.type, `${at}.${m.name.getText(sf)}`);
    } else if (ts.isTypeOperatorNode(type)) leaves(type.type, at);
    else if (ts.isIntersectionTypeNode(type)) out.push(`${at}.other`);
    else if (ts.isTypeReferenceNode(type)) {
      const name = type.typeName.getText(sf);
      if (name === "Plural") out.push(`${at}.other`);
      else if (name === "Record") out.push(`${at}.*`);
      else if (decls.has(name))
        for (const m of decls.get(name).members) leaves(m.type, `${at}.${m.name.getText(sf)}`);
    } else if (ts.isArrayTypeNode(type) || ts.isTupleTypeNode(type)) out.push(`${at}.[]`);
    else out.push(at);
  };
  for (const [area, name] of Object.entries(areas))
    for (const m of decls.get(name).members) leaves(m.type, `${area}.${m.name.getText(sf)}`);
  return out;
}

test("every phrase the code's word types declare is in the catalogue, and nothing else is", () => {
  const want = typedKeys();
  const norm = (k) => k.replace(/\.\d+(?=\.|$)/g, ".[]").replace(/(\.\[\])+/g, ".[]");
  const have = plain.map((e) => e.key);
  const record = want.filter((w) => w.endsWith(".*")).map((w) => w.slice(0, -2));
  for (const w of want.filter((x) => !x.endsWith(".*") && !x.endsWith(".[]")))
    assert.ok(
      have.some((h) => h === w || norm(h) === w),
      `${w} is typed but not in the catalogue`,
    );
  for (const w of want.filter((x) => x.endsWith(".[]")))
    assert.ok(
      have.some((h) => norm(h).startsWith(w.slice(0, -3) + ".[]")),
      `${w}`,
    );
  for (const h of have) {
    const n = norm(h);
    const ok =
      want.includes(n) ||
      want.includes(h.replace(PLURAL, ".other")) ||
      record.some((r) => h.startsWith(`${r}.`)) ||
      want.some((w) => w.endsWith(".[]") && n.startsWith(w.slice(0, -3) + ".[]")) ||
      /^widgets\.(title|seeAll|loader\.open|loader\.title)\.openDay$/.test(h);
    assert.ok(ok, `${h} is in the catalogue but no word type declares it`);
  }
});

test("the dev stand-in serves the whole seed in every language, so no page reads a phrase it lacks", async () => {
  // A stand-in that kept an older catalogue made `fill(undefined)` answer HTTP 500 on every page of
  // the priced-trial academy (the sticky bar's price phrase): it must serve every phrase the seed
  // has, for a free trial and for any other.
  const { wordsFor: standIn } = await import("../dev-api.mjs");
  for (const free of [false, true]) {
    const served = standIn({ free }).words;
    const want = payload({ free }).words;
    for (const l of WORD_LOCALES) {
      assert.deepEqual(Object.keys(served[l]).sort(), Object.keys(want[l]).sort());
      assert.deepEqual(served[l], want[l]);
    }
    for (const l of WORD_LOCALES) {
      const w = wordsFor({ version: "t", words: served }, l);
      assert.equal(typeof w.frame.stickyPrice, "string");
      assert.match(fill(w.frame.stickyPrice, { price: "AED 50" }), /50/);
    }
  }
});

test("the words of a site: grouped as the components read them, English where a language lacks one", () => {
  const w = W.en;
  assert.equal(w.labels.skip, "Skip to content");
  assert.equal(w.frame.homeOf, "{name}, home");
  assert.equal(fill(w.frame.copyright, { year: 2026, name: "Elite" }), "© 2026 Elite");
  // Lists and counted words come back as lists and objects.
  assert.ok(Array.isArray(w.org.numberWords) && w.org.numberWords.length > 3);
  assert.equal(plural("en", w.org.branches, 3), "3 branches");
  assert.equal(plural("ru", W.ru.org.branches, 2), "2 филиала");
  // The widget the code spells `open-day` is a hyphen-free key in the catalogue.
  assert.equal(w.widgets.title["open-day"], w.widgets.title.openDay);
  assert.ok(W.ar.widgets.loader.open["open-day"]);
  // A phrase missing in a language falls back to English; the data itself is never changed.
  const partial = { version: "t", words: { en: { "labels.skip": "Skip" }, ar: {}, ru: {} } };
  assert.equal(wordsFor(partial, "ar").labels.skip, "Skip");
  assert.equal(wordsFor(partial, "ar"), wordsFor(partial, "ar"), "built once per language");
  // A key can not climb into the prototype.
  const evil = {
    version: "t",
    words: { en: { "labels.__proto__.x": "no", "labels.a": "yes" }, ar: {}, ru: {} },
  };
  assert.equal({}.x, undefined);
  assert.equal(wordsFor(evil, "en").labels.a, "yes");
});

// --- no claim about an academy's business in a plain phrase ------------------------------------------

test("a claim comes only from the academy's own setting: plain phrases never say free, the .free form does", () => {
  // Phrases where "free" is not a promise about price: a place that is vacant, the price zero read
  // from a record, the app (the platform's, free for families), a verb.
  const ALLOWED = new Set([
    "content.fullNote",
    "content.fullWaitNote",
    "forms.bookedBring",
    "forms.freeTrial",
    "labels.eventFree",
    "live.priceFree",
    "kinds.bannerOwn",
    "kinds.faq.0.a",
    "kinds.freeForFamilies",
    "kinds.leadOwn",
    "kinds.ownAppOf",
  ]);
  for (const e of plain)
    for (const l of ["en"])
      if (/\bfree\b/i.test(e[l])) assert.ok(ALLOWED.has(e.key), `${e.key} says free: ${e[l]}`);
  // The academy whose trial is free is served the .free form in place of the plain one.
  const free = payload({ free: true });
  assert.equal(DATA.words.en["content.bookTrial"], "Book a trial");
  assert.equal(free.words.en["content.bookTrial"], "Book a free trial");
  assert.equal(DATA.words.en["frame.stickyTitle"], "Try a session");
  assert.equal(free.words.en["frame.stickyTitle"], "First session free");
  assert.equal(
    Object.keys(free.words.en).some((k) => k.endsWith(".free")),
    false,
  );
  for (const l of WORD_LOCALES)
    assert.notEqual(free.words[l]["forms.trialLead"], DATA.words[l]["forms.trialLead"]);
  // No price, rate or refund term is written in a phrase (numbers come from records).
  for (const e of plain)
    if (!PLURAL.test(e.key) && !e.key.startsWith("live.vat"))
      assert.equal(/\bAED\b|\d+\s?%/.test(e.en), false, `${e.key}: ${e.en}`);
  // The booking summary's price row is the academy's trial setting, never a phrase.
  const trial = read("src", "components", "site", "booking-forms", "trial.tsx");
  assert.match(trial, /ctx\.terms\.trial\.kind === "free"/);
  assert.match(trial, /ctx\.terms\.trial\.priceMinor/);
  // The VAT note is the academy's tax setting.
  assert.equal(
    vatLine({ note: "included", rateBps: 500 }, W.en.live, "en"),
    "Prices include VAT at 5%.",
  );
  assert.equal(vatLine({ note: "none" }, W.en.live, "en"), "This academy does not charge VAT.");
  assert.equal(vatLine(null, W.en.live, "en"), "");
});

// --- offers (boards SiteOffersP1 / P2) ----------------------------------------------------------------

const sp = (s) => s.replace(/\u00a0/g, " ");
const offer = (o) => ({
  state: "live",
  startsOn: null,
  endsOn: null,
  appliesTo: { scope: "all", programmes: [], camps: [] },
  ...o,
});

test("offers: the board's sentences from the served terms, in each language", () => {
  const w = W.en.live;
  const sibling = offer({
    type: "sibling",
    siblings: { secondChildBps: 1000, thirdPlusBps: 1000 },
  });
  assert.equal(
    sp(offerLine(sibling, w, "en", { ended: false, names: [] })),
    "10% off the second child, and every child after.",
  );
  const tiers = offer({ type: "sibling", siblings: { secondChildBps: 1000, thirdPlusBps: 1500 } });
  assert.equal(
    sp(offerLine(tiers, w, "en", { ended: false, names: [] })),
    "10% off the second child and 15% off every child after.",
  );
  const second = offer({ type: "sibling", siblings: { secondChildBps: 750, thirdPlusBps: 0 } });
  assert.equal(
    sp(offerLine(second, w, "en", { ended: false, names: [] })),
    "7.5% off the second child.",
  );
  const promo = offer({
    type: "promotion",
    discount: { kind: "fixed", value: 10000, currency: "AED" },
    appliesTo: { scope: "programmes", programmes: ["a"], camps: [] },
  });
  assert.equal(
    sp(offerLine(promo, w, "en", { ended: false, names: ["Learn to swim", "Boys football, U10"] })),
    "Save AED 100.00 on Learn to swim and Boys football, U10.",
  );
  assert.equal(sp(offerLine(promo, w, "en", { ended: false, names: [] })), "Save AED 100.00.");
  const camp = { key: "k", listMinor: 60000, afterMinor: 54000, currency: "AED" };
  const early = offer({
    type: "early_bird",
    endsOn: "2026-11-30",
    discount: { kind: "fixed", value: 6000, currency: "AED" },
    appliesTo: { scope: "camps", programmes: [], camps: [camp] },
  });
  assert.equal(
    sp(offerLine(early, w, "en", { ended: false, names: [] })),
    "Register by 30 November and pay AED 540.00 instead of AED 600.00.",
  );
  const gone = { ...early, endsOn: "2026-10-31" };
  assert.equal(
    sp(offerLine(gone, w, "en", { ended: true, names: [] })),
    "Registered by 31 October and paid AED 540.00 instead of AED 600.00.",
  );
  assert.equal(
    sp(offerLine({ ...early, endsOn: null }, w, "en", { ended: false, names: [] })),
    "Pay AED 540.00 instead of AED 600.00.",
  );
  // A share or an amount, as the language writes it; money is the Latin code in every language.
  assert.equal(percentText(1000, "en"), "10%");
  assert.match(discountText(promo, "ar"), /AED/);
  assert.match(sp(offerLine(early, W.ar.live, "ar", { ended: false, names: [] })), /AED 540\.00/);
  assert.match(sp(offerLine(early, W.ru.live, "ru", { ended: false, names: [] })), /AED 540\.00/);
  assert.equal(dayText("2026-11-30", "en"), "30 November");
  assert.equal(
    sp(offerLine(offer({ type: "promotion" }), w, "en", { ended: false, names: [] })),
    "",
  );
});

test("offers: the ones on now, the recently ended ones, never an upcoming one; anchors the announcement can open", () => {
  const item = (key, o) => ({
    key,
    label: { en: key },
    description: null,
    place: null,
    address: null,
    offer: offer(o),
  });
  const items = [
    item("a", { type: "sibling", siblings: { secondChildBps: 1000, thirdPlusBps: 1000 } }),
    item("b", { type: "early_bird", endsOn: "2026-11-30" }),
    item("c", { type: "early_bird", endsOn: "2026-10-31" }),
    item("d", { type: "promotion", state: "upcoming", startsOn: "2026-12-01" }),
    { key: "e", label: { en: "e" }, description: null, place: null, address: null },
  ];
  const { live, ended } = splitOffers(items, "2026-11-15");
  assert.deepEqual(
    live.map((i) => i.key),
    ["a", "b"],
  );
  assert.deepEqual(
    ended.map((i) => i.key),
    ["c"],
  );
  assert.equal(
    offerHasEnded({ endsOn: "2026-11-15" }, "2026-11-15"),
    false,
    "the last day is still on",
  );
  assert.equal(offerHasEnded({ endsOn: null }, "2026-11-15"), false);
  assert.equal(offerAnchor("dsc_Ab3x9Q"), "offer-dsc-ab3x9q");
  // The announcement's link opens the offer's card while the API names it (a page of this site only).
  const link = { label: { en: "See the offer" }, href: "/fees" };
  assert.equal(announcementLink(link, "o3").href, "/fees#offer-o3");
  assert.equal(announcementLink(link, undefined).href, "/fees");
  assert.equal(
    announcementLink({ ...link, href: "https://x.example/" }, "o3").href,
    "https://x.example/",
  );
  assert.equal(announcementLink({ ...link, href: "/fees#plans" }, "o3").href, "/fees#plans");
  assert.equal(announcementLink(null, "o3"), null);
  // The card the link opens carries the same id (a prefixed anchor, like every section anchor).
  const card = read("src", "components", "site", "sections", "fees-offers.tsx");
  assert.match(card, /id=\{anchorId\(offerAnchor\(item\.key\)\)\}/);
  assert.match(card, /ended \? "sx-ended" : null/);
  // The announcement honours its own dates on every request.
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(frame, /announcementState\(a, ctx\.now\) !== "live"/);
});

// --- the visitor's light / dark choice (board SiteThemeSwitch) ----------------------------------------------

/** Runs the pre-paint script against a fake page and storage. */
function runThemeScript({ on = true, stored, throws = false, classes = ["ax", "st-auto"] }) {
  const src = /THEME_SCRIPT = `([^`]*)`/
    .exec(read("src", "functions", "site-theme.function.ts"))[1]
    .replace("${THEME_KEY}", "st-theme");
  const list = new Set(classes);
  const html = {
    getAttribute: (k) => (k === "data-theme-switch" && on ? "on" : null),
    classList: { add: (c) => list.add(c), remove: (...c) => c.forEach((x) => list.delete(x)) },
  };
  const ctx = createContext({
    document: { documentElement: html },
    localStorage: {
      getItem: (k) => {
        if (throws) throw new Error("blocked");
        return k === "st-theme" ? (stored ?? null) : null;
      },
    },
  });
  new Script(src).runInContext(ctx);
  return [...list].sort();
}

test("the visitor's choice: stored in the browser only, applied before first paint, only where the control is on", () => {
  assert.deepEqual(runThemeScript({ stored: "dark" }), ["ax", "dark"]);
  assert.deepEqual(runThemeScript({ stored: "light" }), ["ax"]);
  // System (nothing stored) and anything unknown leave the page following the device.
  assert.deepEqual(runThemeScript({}), ["ax", "st-auto"]);
  assert.deepEqual(runThemeScript({ stored: "blue" }), ["ax", "st-auto"]);
  // A fixed mode has no control and ignores a stored choice; blocked storage never breaks the page.
  assert.deepEqual(runThemeScript({ on: false, stored: "dark" }), ["ax", "st-auto"]);
  assert.deepEqual(runThemeScript({ stored: "dark", throws: true }), ["ax", "st-auto"]);
  const theme = read("src", "functions", "site-theme.function.ts");
  assert.match(
    theme,
    /\(design\.mode \?\? "system"\) === "system" &&\s+design\.preset !== "night"/,
  );
  assert.match(theme, /visitorThemeSwitchOn\(design\)/);
  // The script is in the head of a page whose control is on, and the page says so.
  const layout = read("src", "app", "[locale]", "layout.tsx");
  assert.match(layout, /data-theme-switch=\{switchOn \? "on" : undefined\}/);
  assert.match(layout, /\{switchOn \? \(\s*<head>[\s\S]*<script>\{THEME_SCRIPT\}<\/script>/);
  // The control keeps its choice in localStorage and nowhere else: no cookie, no request.
  const sw = read("src", "components", "site", "theme-switch.tsx");
  assert.match(sw, /window\.localStorage\.setItem\(KEY, next\)/);
  for (const word of ["document.cookie", "fetch(", "sendBeacon", "XMLHttpRequest"])
    assert.equal(sw.includes(word), false, word);
  assert.match(sw, /role="radiogroup"/);
  assert.match(sw, /role="radio"/);
  // Footer: beside the languages, the brand column widened; phone menu: its own full-width row.
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(frame, /st-foot dark st-foot-sw/);
  assert.match(frame, /className="st-mth"/);
  assert.match(
    read("src", "styles", "v3", "80-offers-theme.css"),
    /minmax\(0, 2\.6fr\) repeat\(3, minmax\(0, 1fr\)\)/,
  );
  for (const l of ["en", "ar", "ru"])
    for (const k of ["themeAppearance", "themeSystem", "themeLight", "themeDark"])
      assert.ok(W[l].frame[k], `${l} ${k}`);
});

// --- no visible literal in the app (scripts/check-no-copy.mjs) ----------------------------------------

test("check-no-copy: finds a word in JSX text and in alt, aria-label, title and placeholder, nothing else", () => {
  const found = (src) => violations("t.tsx", src).map((v) => v.kind);
  assert.deepEqual(found("const A = () => <p>Book a trial</p>;"), ["text"]);
  assert.deepEqual(found('const A = () => <img alt="A child" />;'), ["alt"]);
  assert.deepEqual(found('const A = () => <a aria-label="Close" title={"Menu"} />;'), [
    "aria-label",
    "title",
  ]);
  assert.deepEqual(found('const A = () => <input placeholder="Name" />;'), ["placeholder"]);
  assert.deepEqual(found("const A = () => <p>{w.close}</p>;"), []);
  assert.deepEqual(found("const A = () => <p>{`${a} ${b}`}</p>;"), []);
  // Not words: no letters, the product's own name, an empty alt (decorative).
  assert.deepEqual(found('const A = () => <p>12 · 3 <b>Academorix</b> <img alt="" /></p>;'), []);
  assert.deepEqual(found("// no-copy: a proper name\nconst A = () => <p>Dubai</p>;"), []);
});

test("check-no-copy: the app and its components carry no visible literal, and it runs with the lint", () => {
  for (const folder of ["src/app", "src/components"]) {
    const walk = (dir) =>
      readdirSync(join(SITES, dir)).flatMap((f) => {
        const rel = join(dir, f);
        return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
      });
    for (const f of walk(folder).filter((x) => x.endsWith(".tsx")))
      assert.deepEqual(violations(f, read(f)), [], f);
  }
  assert.match(JSON.parse(read("package.json")).scripts.lint, /node scripts\/check-no-copy\.mjs/);
  // The words files are gone: nothing writes a phrase any more.
  for (const f of [
    "src/functions/labels.function.ts",
    "src/functions/v2-labels.ts",
    "src/functions/strings",
  ])
    assert.equal(existsSync(join(SITES, f)), false, f);
  // The loader and the Worker entry carry none either (the loader asks the site for its words).
  const loaderCode = read("src", "assets", "embed", "loader.src.js").replace(
    /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
    "",
  );
  assert.equal(/Book a trial|Training times|Close"/.test(loaderCode), false);
  assert.equal(existsSync(join(SITES, "public", "embed", "v1", "loader.js")), true);
});

test("the stylesheet build leaves out the brand-kit rules no page draws, whatever else the word means", () => {
  const css = read("public", "v3", "site.css");
  for (const name of ["crest", "who", "stripe", "tick", "scrim", "sheet"])
    assert.equal(new RegExp(`\\.ax \\.${name}[ ,.{:]`).test(css), false, name);
  // A page must not write one of them as a class (then it comes off the build's list).
  const NOT_DRAWN = /export const NOT_DRAWN = new Set\(\[([^\]]*)\]/
    .exec(read("scripts", "build-css.mjs"))[1]
    .match(/"([^"]+)"/g)
    .map((s) => s.slice(1, -1));
  const src = ["src/app", "src/components"]
    .flatMap(function walk(d) {
      return readdirSync(join(SITES, d)).flatMap((f) => {
        const rel = join(d, f);
        return statSync(join(SITES, rel)).isDirectory()
          ? walk(rel)
          : f.endsWith(".tsx")
            ? [read(rel)]
            : [];
      });
    })
    .join("\n");
  for (const name of NOT_DRAWN) {
    const word = `(?<![\\w-])${name}(?![\\w-])`;
    const drawn = new RegExp(`className=(?:"[^"]*${word}[^"]*"|\\{[^}"]*"[^"]*${word}[^"]*")`);
    assert.equal(drawn.test(src), false, `${name} is drawn`);
  }
});
