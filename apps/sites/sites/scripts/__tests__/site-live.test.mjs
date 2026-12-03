/**
 * The "From your academy" sections and the generated branch and programme pages (sites revamp,
 * 14 Nov 2026): the pure helpers (src/components/site/live/model.ts, src/functions/generated-pages.function.ts), the
 * words in three languages, and source guards: server components only, filters as plain links,
 * a map with no outside tile or script, typed outbound links marked, sitemap entries only where
 * the site is indexable.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AGE_BANDS,
  ageChoices,
  dayRows,
  inBand,
  mapPins,
  sportChoices,
  splitting,
  upcomingTrials,
  wallNow,
  weekAround,
  weekOrder,
  bandParam,
  filterHref,
  isFiltered,
  listView,
  matches,
  pageOf,
  readFilter,
} from "../../src/components/site/live/model.ts";
import {
  generatedAlternates,
  generatedItem,
  generatedItems,
  generatedKey,
  generatedLocales,
  generatedPaths,
  generatedSitemapEntries,
  hasGeneratedSource,
} from "../../src/functions/generated-pages.function.ts";
import { pageUrl } from "../../src/functions/seo.function.ts";
import { W } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

const CONTENT = { en: W.en.content, ar: W.ar.content, ru: W.ru.content };
const LIVE = { en: W.en.live, ar: W.ar.live, ru: W.ru.live };

const item = (key, extra = {}) => ({
  key,
  label: { en: key },
  description: null,
  place: null,
  address: null,
  ...extra,
});

const doc = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  seo: {},
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [
        { id: "hp", kind: "programmes" },
        { id: "hb", kind: "branches" },
      ],
    },
    {
      id: "progs",
      path: "/programmes",
      title: { en: "Programmes" },
      sections: [{ id: "pp", kind: "programmes" }],
    },
  ],
};
const live = {
  timeZone: "Asia/Dubai",
  sections: [
    { sectionId: "hp", kind: "programmes", items: [item("Ab3_x-9"), item("p2")] },
    { sectionId: "pp", kind: "programmes", items: [item("Ab3_x-9"), item("p3")] },
    { sectionId: "hb", kind: "branches", items: [item("b1"), item("bad key")] },
  ],
};

// --- generated pages ------------------------------------------------------------------------

test("a generated path names a key in the API's alphabet, case kept, nothing else", () => {
  assert.equal(generatedKey("/branches/Ab3_x-9", "branch"), "Ab3_x-9");
  assert.equal(generatedKey("/programmes/p1", "programme"), "p1");
  assert.equal(generatedKey("/programmes/p1", "branch"), null);
  assert.equal(generatedKey("/branches/", "branch"), null);
  assert.equal(generatedKey("/branches/a/b", "branch"), null);
  assert.equal(generatedKey("/branches/a.b", "branch"), null);
  assert.equal(generatedKey("/branchesx/a", "branch"), null);
  assert.equal(generatedKey(`/branches/${"a".repeat(65)}`, "branch"), null);
  assert.equal(hasGeneratedSource(doc, "branch"), true);
  assert.equal(hasGeneratedSource({ ...doc, pages: [doc.pages[1]] }, "branch"), false);
});

test("generated items: once per key, the full list's page wins over the home preview", () => {
  const progs = generatedItems(doc, live, "programme");
  assert.deepEqual(
    progs.map((g) => [g.key, g.page.path, g.section.id]),
    [
      ["Ab3_x-9", "/programmes", "pp"],
      ["p2", "/", "hp"],
      ["p3", "/programmes", "pp"],
    ],
  );
  // A key outside the alphabet never becomes a page; no live data, no pages.
  assert.deepEqual(
    generatedItems(doc, live, "branch").map((g) => g.key),
    ["b1"],
  );
  assert.deepEqual(generatedItems(doc, null, "branch"), []);
  assert.equal(generatedItem(doc, live, "branch", "zz"), null);
  assert.equal(generatedItem(doc, live, "branch", "b1").key, "b1");
  assert.deepEqual(generatedPaths(doc, live), [
    "/branches/b1",
    "/programmes/Ab3_x-9",
    "/programmes/p2",
    "/programmes/p3",
  ]);
});

test("generated pages exist in every published language, default first, with x-default", () => {
  assert.deepEqual(generatedLocales({ ...doc, defaultLocale: "ar", locales: ["en", "ar"] }), [
    "ar",
    "en",
  ]);
  const origin = "https://elite.sites.academorix.com";
  assert.deepEqual(generatedAlternates(origin, doc, "/branches/b1"), {
    en: `${origin}/branches/b1`,
    ar: `${origin}/ar/branches/b1`,
    "x-default": `${origin}/branches/b1`,
  });
  // The same URL rule as every written page (src/functions/seo.function.ts).
  assert.equal(generatedAlternates(origin, doc, "/x").ar, pageUrl(origin, "/x", "ar", "en"));
});

test("sitemap: generated pages only on an indexable site, every language, primary host", () => {
  const o = {
    doc,
    live,
    primaryHost: "elite.sites.academorix.com",
    publishedAt: "2026-11-10T09:00:00.000Z",
    indexable: true,
  };
  const entries = generatedSitemapEntries(o);
  assert.equal(entries.length, 4 * 2);
  assert.deepEqual(entries[0], {
    url: "https://elite.sites.academorix.com/branches/b1",
    lastModified: "2026-11-10T09:00:00.000Z",
    alternates: {
      languages: {
        en: "https://elite.sites.academorix.com/branches/b1",
        ar: "https://elite.sites.academorix.com/ar/branches/b1",
        "x-default": "https://elite.sites.academorix.com/branches/b1",
      },
    },
  });
  assert.equal(entries[1].url, "https://elite.sites.academorix.com/ar/branches/b1");
  assert.deepEqual(generatedSitemapEntries({ ...o, indexable: false }), []);
  assert.deepEqual(generatedSitemapEntries({ ...o, doc: { ...doc, seo: { noIndex: true } } }), []);
  assert.deepEqual(generatedSitemapEntries({ ...o, live: null }), []);
  assert.equal("lastModified" in generatedSitemapEntries({ ...o, publishedAt: "x" })[0], false);
  // The route asks for live data by the primary host, never builds a URL from the request host.
  const route = code(read("src", "app", "sitemap.ts"));
  assert.match(route, /generatedSitemapEntries\(/);
  assert.match(route, /getLiveData\(found\.primaryHost\)/);
  assert.match(route, /!indexable \|\| doc\.seo\.noIndex\) return pages/);
});

test("generated branch and programme pages: live data, 404 for an unknown key or language", () => {
  for (const [file, kind] of [
    ["branch", "branch"],
    ["programme", "programme"],
  ]) {
    const src = code(read("src", "components", "site", "generated", `${file}.tsx`));
    assert.match(src, new RegExp(`kind: "${kind}"`));
    assert.match(src, /needsLive: true/);
    assert.match(src, new RegExp(`resolveLive\\(input, "${kind}"\\)`));
  }
  assert.match(
    code(read("src", "components", "site", "generated", "branch.tsx")),
    /if \(!hit\) return null;/,
  );
  // A programme the live data no longer holds keeps its address and says so (canvas SiteGenStates
  // "A group taken off the website") with a 404 status, never indexed; an unknown language,
  // programme pages switched off or no live data stay the plain 404.
  const prog = code(read("src", "components", "site", "generated", "programme.tsx"));
  assert.match(prog, /if \(!hit\) return null;/);
  assert.match(
    prog,
    /gone: \(input\) => \{\s+if \(resolveLive\(input, "programme"\) \|\| !takenOff\(input\)\) return null;/,
  );
  assert.match(prog, /body: <TakenOffPage input=\{input\} \/>/);
  // The route answers it as a 404; the Worker fills the answer from the not-found view, which
  // draws that body for `?from=<path>` (src/functions/edge-request.function.ts notFoundViewRequest).
  const route = code(read("src", "app", "[locale]", "[[...path]]", "page.tsx"));
  assert.match(route, /if \(view\?\.gone\) return view\.gone\.body;/);
  assert.match(route, /const from = typeof raw === "string" \? raw : null;/);
  assert.match(route, /if \(view\?\.gone\) return view\.gone\.metadata;/);
  assert.match(
    prog,
    /doc\.locales\.includes\(input\.locale\) &&\s+generatedOn\(doc, "programme"\) &&\s+input\.live !== null/,
  );
  assert.match(prog, /robots: \{ index: false, follow: false \}/);
  const shared = code(read("src", "components", "site", "live", "generated.tsx"));
  assert.match(shared, /!doc\.locales\.includes\(input\.locale\)\) return null/);
  assert.match(shared, /doc\.seo\.noIndex \|\| !siteIndexable\(\)/);
  assert.match(shared, /breadcrumbLd\(/);
  // JSON-LD from the shared complete-only builders.
  assert.match(read("src", "components", "site", "generated", "branch.tsx"), /placesLd\(/);
  assert.match(read("src", "components", "site", "generated", "programme.tsx"), /coursesLd\(/);
});

// --- filters, week, trials, map -------------------------------------------------------------

test("filters are offered only when they split the list", () => {
  assert.deepEqual(
    splitting([1, 2, 3], 4, (v) => [4, 2, 0][v - 1]),
    [1, 2],
  );
  // Everything in every choice, or a single choice: no filter row.
  assert.deepEqual(
    splitting([1, 2], 3, () => 3),
    [],
  );
  assert.deepEqual(
    splitting([1, 2], 3, (v) => (v === 1 ? 2 : 0)),
    [],
  );
  const groups = [
    item("a", { minAge: 4, maxAge: 6 }),
    item("b", { minAge: 8, maxAge: 10 }),
    item("c", { minAge: 10, maxAge: 14 }),
  ];
  assert.deepEqual(ageChoices(groups), AGE_BANDS.slice(0, 3));
  assert.deepEqual(ageChoices([groups[0]]), []);
  // A group with no ages is for every age.
  assert.equal(inBand(item("x"), AGE_BANDS[3]), true);
  assert.equal(inBand(item("y", { minAge: 5, maxAge: 7 }), AGE_BANDS[1]), false);
  const known = (k) => k !== "curling";
  assert.deepEqual(
    sportChoices(
      [item("1", { sports: ["football", "curling"] }), item("2", { sports: ["swimming"] })],
      known,
    ),
    ["football", "swimming"],
  );
  // One place offering two sports, or two places with the same sport: nothing to filter.
  assert.deepEqual(sportChoices([item("1", { sports: ["swimming", "tennis"] })], known), []);
  assert.deepEqual(
    sportChoices([item("1", { sports: ["tennis"] }), item("2", { sports: ["tennis"] })], known),
    [],
  );
});

test("filters come from the address's query, every value checked, as shareable links", () => {
  const offer = { sports: new Set(["football", "tennis"]), branches: new Set(["b1", "b2"]) };
  assert.deepEqual(readFilter({ sport: "tennis", branch: "b2", age: "8-11" }, offer), {
    sport: "tennis",
    branch: "b2",
    age: 1,
  });
  // A sport the page does not offer, a branch of another site, a made-up band: read as "all".
  assert.deepEqual(readFilter({ sport: "rugby", branch: "b9", age: "5-6" }, offer), {
    sport: null,
    branch: null,
    age: null,
  });
  assert.deepEqual(readFilter(undefined, offer), { sport: null, branch: null, age: null });
  assert.equal(readFilter({ age: "17+" }, offer).age, 3);
  assert.equal(bandParam(0), "0-7");
  // An item without the value never matches a chosen one.
  const f = { sport: "tennis", branch: "b2", age: null };
  assert.equal(matches(item("1", { sports: ["tennis"], branch: "b2" }), f), true);
  assert.equal(matches(item("2", { sports: ["tennis"], branch: "b1" }), f), false);
  assert.equal(matches(item("3", { sports: ["football"], branch: "b2" }), f), false);
  assert.equal(matches(item("4", {}), f), false);
  assert.equal(isFiltered({ sport: null, branch: null, age: null }), false);
  // One parameter changed, the others kept, in a fixed order; null clears; the anchor returns.
  assert.equal(
    filterHref("/timetable", { branch: "b1", photos: "2" }, { sport: "tennis" }, "f-s1"),
    "/timetable?sport=tennis&branch=b1#f-s1",
  );
  assert.equal(filterHref("/ar/timetable", { sport: "tennis" }, { sport: null }), "/ar/timetable");
  // The desktop's "Show as a list" (ACA-3884): `?view=list`, kept by every filter link, and the
  // switch back clears it with the filters kept.
  assert.equal(listView({ view: "list" }), true);
  assert.equal(listView({ view: "grid" }), false);
  assert.equal(listView(undefined), false);
  assert.equal(
    filterHref("/timetable", { view: "list" }, { sport: "tennis" }),
    "/timetable?sport=tennis&view=list",
  );
  assert.equal(
    filterHref("/timetable", { sport: "tennis", view: "list" }, { view: null }),
    "/timetable?sport=tennis",
  );
  // The gallery's page: 1 when absent or out of range.
  assert.equal(pageOf({ photos: "2" }, 2), 2);
  assert.equal(pageOf({ photos: "3" }, 2), 1);
  assert.equal(pageOf({ photos: "1.5" }, 2), 1);
  assert.equal(pageOf(undefined, 2), 1);
});

test("the old fragment filters are gone from the stylesheet", () => {
  const built = read("public", "v3", "site.css");
  assert.equal(built.includes(".st-fl"), false);
  assert.equal(built.includes(":target) .st-fi"), false);
});

test("the academy's week around today, in its zone and its order", () => {
  // 20:30 UTC on Friday 13 Nov is 00:30 on Saturday 14 Nov in Dubai.
  const now = new Date("2026-11-13T20:30:00Z");
  assert.deepEqual(wallNow(now, "Asia/Dubai"), {
    date: "2026-11-14",
    weekday: 6,
    wall: "2026-11-14T00:30",
  });
  assert.equal(wallNow(now, "Not/AZone").date, "2026-11-13");
  assert.deepEqual(weekOrder("sat"), [6, 0, 1, 2, 3, 4, 5]);
  const sat = weekAround({ date: "2026-11-14", weekday: 6 }, "sat");
  assert.deepEqual(sat[0], { weekday: 6, date: "2026-11-14" });
  assert.deepEqual(sat[6], { weekday: 5, date: "2026-11-20" });
  const mon = weekAround({ date: "2026-11-14", weekday: 6 }, "mon");
  assert.deepEqual(
    mon.map((d) => d.date),
    [
      "2026-11-09",
      "2026-11-10",
      "2026-11-11",
      "2026-11-12",
      "2026-11-13",
      "2026-11-14",
      "2026-11-15",
    ],
  );
  // Two groups at one time stand one under the other, by name.
  const slot = (weekday, start, end) => ({ weekday, start, end });
  const rows = dayRows(
    [
      item("b", { label: { en: "Beta" }, slots: [slot(1, "16:30", "17:30")] }),
      item("a", {
        label: { en: "Alpha" },
        slots: [slot(1, "16:30", "17:30"), slot(1, "09:00", "10:00")],
      }),
      item("c", { label: { en: "Gamma" }, slots: [slot(2, "08:00", "09:00")] }),
    ],
    1,
    (i) => i.label.en,
  );
  assert.deepEqual(
    rows.map((r) => `${r.start} ${r.item.key}`),
    ["09:00 a", "16:30 a", "16:30 b"],
  );
});

test("trials that ended leave the list; the rest come soonest first", () => {
  const trials = [
    item("late", { startsAt: "2026-11-20T10:00", endsAt: "2026-11-20T11:00" }),
    item("gone", { startsAt: "2026-11-14T08:00", endsAt: "2026-11-14T09:00" }),
    item("now", { startsAt: "2026-11-14T09:30", endsAt: "2026-11-14T10:30" }),
  ];
  assert.deepEqual(
    upcomingTrials(trials, "2026-11-14T10:00").map((i) => i.key),
    ["now", "late"],
  );
});

test("map pins: placed inside the bounds, north up, a place without a location has none", () => {
  const pins = mapPins([
    item("w", { location: { lat: 25.1, lng: 55.1 } }),
    item("none", { location: null }),
    item("e", { location: { lat: 25.3, lng: 55.5 } }),
  ]);
  assert.deepEqual(pins[1], { key: "none", n: 2, x: null, y: null });
  assert.deepEqual(pins[0], { key: "w", n: 1, x: 14, y: 84 });
  assert.deepEqual(pins[2], { key: "e", n: 3, x: 86, y: 26 });
  // One place stands in the middle.
  assert.deepEqual(mapPins([item("one", { location: { lat: 1, lng: 2 } })])[0], {
    key: "one",
    n: 1,
    x: 50,
    y: 55,
  });
  assert.deepEqual(mapPins([item("x")]), [{ key: "x", n: 1, x: null, y: null }]);
});

// --- words and guards -----------------------------------------------------------------------

test("live words: the same keys in English, Arabic and Russian, written in each", () => {
  const keys = Object.keys(LIVE.en).sort();
  for (const l of ["ar", "ru"]) assert.deepEqual(Object.keys(LIVE[l]).sort(), keys, l);
  for (const [l, words] of Object.entries(LIVE))
    for (const [k, v] of Object.entries(words)) {
      assert.ok(v.trim(), `${l}.${k}`);
      assert.equal(/[—!]/.test(v), false, `${l}.${k}: no em dash or exclamation mark`);
      const bare = v.replace(/\{\w+\}/g, "");
      if (l === "ar") assert.match(bare, /[؀-ۿ]/, `${l}.${k} is Arabic`);
      if (l === "ru") assert.match(bare, /[Ѐ-ӿ]/, `${l}.${k} is Russian`);
    }
});

const liveSources = () => [
  ...["programmes", "schedule", "trials", "fees", "branches"].map((k) =>
    join("src", "components", "site", "sections", `${k}.tsx`),
  ),
  ...readdirSync(join(SITES, "src", "components", "site", "live")).map((f) =>
    join("src", "components", "site", "live", f),
  ),
  join("src", "components", "site", "generated", "branch.tsx"),
  join("src", "components", "site", "generated", "programme.tsx"),
];

test("live parts: server only, text only, no request, cookie or outside map", () => {
  for (const f of liveSources()) {
    const src = read(f);
    const body = code(src);
    assert.equal(/^["']use client["']/m.test(src), false, f);
    assert.equal(/dangerouslySetInnerHTML|<script|<iframe/.test(body), false, f);
    assert.equal(/\bfetch\(|cookies\(|document\.cookie|localStorage|useState/.test(body), false, f);
    // Sport-agnostic: never a branch on a sport's key.
    assert.equal(/=== "(football|swimming|tennis|basketball|karate)"/.test(body), false, f);
    // The map draws itself: no tile server, map script or provider image.
    assert.equal(/openstreetmap|tile\.|mapbox|maps\.googleapis|leaflet/i.test(body), false, f);
    // Only icons.tsx and media.tsx draw an <svg> (the illustration allowlist).
    assert.equal(/<svg/.test(body), false, f);
    // Every link that opens a new tab carries the outbound rel.
    for (const m of body.matchAll(/<a\b[^>]*target=(?:"_blank"|\{[^}]*"_blank"[^}]*\})[^>]*>/g))
      assert.match(m[0], /rel=\{/, f);
  }
  // A place's pin sits by its coordinates; the only inline style, marked physical on purpose.
  const map = read("src", "components", "site", "live", "map.tsx");
  assert.match(map, /rtl-physical: a map never mirrors/);
  assert.match(map, /role="img"/);
  // Availability stays a chip with an icon and a word; the missing live data keeps its one line.
  for (const k of ["programmes", "schedule", "trials", "fees", "branches"])
    assert.match(
      read("src", "components", "site", "sections", `${k}.tsx`),
      /<Unavailable ctx=\{ctx\} \/>/,
    );
  assert.match(read("src", "components", "site", "live", "programme-card.tsx"), /<Availability /);
});

test("the sample API stays fictional: placeholder numbers, .example addresses", () => {
  const api = read("scripts", "dev-api.mjs");
  assert.equal(/@(?!(?:[a-z0-9-]+\.)*example\b)[a-z0-9-]+\.[a-z]{2,}/i.test(api), false);
  assert.match(api, /DUNES_DATA/);
  assert.match(api, /showFee: false/);
});

// --- the site's content (w2-content-site) ---------------------------------------------------

test("content words: the same keys in English, Arabic and Russian, written in each", () => {
  const flat = (o, pre = "") =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === "string" ? [[pre + k, v]] : flat(v, `${pre}${k}.`),
    );
  const keys = flat(CONTENT.en)
    .map(([k]) => k)
    .sort();
  for (const l of ["ar", "ru"])
    assert.deepEqual(
      flat(CONTENT[l])
        .map(([k]) => k)
        .sort(),
      keys,
      l,
    );
  for (const [l, set] of Object.entries(CONTENT))
    for (const [k, v] of flat(set)) {
      assert.ok(v.trim(), `${l}.${k}`);
      assert.equal(/[—!]/.test(v), false, `${l}.${k}: no em dash or exclamation mark`);
      const bare = v.replace(/\{\w+\}/g, "");
      // A line of placeholders only ("{sports}.") has no words to translate.
      const words = /[A-Za-z]{2}/.test(String(CONTENT.en[k] ?? "x").replace(/\{\w+\}/g, ""));
      if (l === "ar" && words && /\p{L}/u.test(bare))
        assert.match(bare, /[\u0600-\u06ff]/, `${l}.${k} is Arabic`);
      // Never English left in; a line that only joins placeholders ("{from} – {to}") is fine.
      assert.equal(/[A-Za-z]/.test(bare) && l !== "en", false, `${l}.${k}: no English`);
      if (l === "ru" && words && /\p{L}/u.test(bare))
        assert.match(bare, /[\u0400-\u04ff]/, `${l}.${k} is Russian`);
    }
});

test("pictures: through /~img with their size, lazy below the fold, a no-script lightbox", () => {
  const media = code(read("src", "components", "site", "media.tsx"));
  assert.match(media, /height=\{img\.height\}/);
  assert.match(media, /width=\{img\.width\}/);
  assert.match(media, /siteImageSrcSet\(img\.key, img\.width\)/);
  assert.match(media, /avatar \? siteAvatarSrcSet\(img\.key\)/);
  assert.match(media, /loading=\{priority \? "eager" : "lazy"\}/);
  const gallery = code(read("src", "components", "site", "sections", "gallery.tsx"));
  // Each picture is a :target overlay; Close and the scrim link back to its tile.
  assert.match(gallery, /className="w9-lbw" id=\{photoId\(s, n\)\}/);
  assert.match(gallery, /className="w9-scrim" href=\{back\}/);
  assert.match(read("src", "styles", "v3", "56-content.css"), /\.w9-lbw:target \{/);
  // The enhancement only adds Escape, focus and the scroll lock: no request, nothing stored.
  const lb = code(read("src", "components", "site", "lightbox-enhance.tsx"));
  assert.match(lb, /e\.key === "Escape"/);
  assert.equal(/fetch\(|localStorage|document\.cookie|sendBeacon/.test(lb), false);
});

test("coaches and reviews: an official photo or the drawn character, never a name of a family", () => {
  const coaches = code(read("src", "components", "site", "sections", "coaches.tsx"));
  assert.match(coaches, /item\.photo \?/);
  assert.match(coaches, /<StaffCharacter/);
  assert.equal(/Photo needed|grey|gray/i.test(coaches), false);
  // The verified mark on the photo and the chip are the server's (live.marks), never worked out here.
  assert.match(coaches, /isVerifiedCoach\(ctx, item\.key\)/);
  assert.match(coaches, /<PhotoMark \/>/);
  assert.equal(/w4-ver/.test(coaches), false);
  // Reviews draw the words and the role only (the public view has no permission or name).
  const quotes = code(read("src", "components", "site", "sections", "quotes.tsx"));
  assert.match(quotes, /it\.role/);
  assert.equal(/permission\b|\.name\b/.test(quotes.replace(/reviewsNote/g, "")), false);
});

test("filter chips are words only, the chosen one with a tick", () => {
  const filters = code(read("src", "components", "site", "live", "filters.tsx"));
  assert.equal(/SportGlyph/.test(filters), false);
  assert.match(filters, /on \? <Ic name="check" size=\{14\} \/>/);
});

test("the generated branch page is built from the items that run at the branch", () => {
  const src = code(read("src", "components", "site", "generated", "branch.tsx"));
  for (const want of [
    /item\.branch === key/,
    /i\.branch === key/,
    /c\.branchGroups/,
    /c\.weeklyTimes/,
    /c\.trialsHere/,
    /c\.visitOrCall/,
    /\?branch=\$\{encodeURIComponent\(it\.key\)\}/,
  ])
    assert.match(src, want);
});

test("feature pictograms: the site's list is the brand set without the mark, drawn as st-pict", () => {
  const brand = read(
    "..",
    "..",
    "..",
    "packages",
    "academorix",
    "brand",
    "src",
    "core",
    "pictograms.ts",
  );
  const block = brand.slice(brand.indexOf("export const PICTOGRAMS = {"));
  const body = block.slice(0, block.search(/\n}/));
  // Top-level keys only (two spaces in, then the name and an opening bracket).
  const names = [...body.matchAll(/^ {2}"?([a-z][a-z-]*)"?: \[/gm)].map((m) => m[1]);
  assert.ok(names.includes("symbol") && names.length > 20, String(names.length));
  const site = read(
    "..",
    "..",
    "..",
    "packages",
    "academorix",
    "domain",
    "src",
    "core",
    "site",
    "site.ts",
  );
  const list = /export const SITE_PICTOGRAMS = \[([\s\S]*?)\] as const/.exec(site)[1];
  const allowed = [...list.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    allowed,
    names.filter((n) => n !== "symbol"),
  );
  const features = code(read("src", "components", "site", "sections", "features.tsx"));
  assert.match(features, /<span className="st-pict">\s*<Pictogram name=\{it\.icon\} \/>/);
});

test("a page with a results section reads the live data (fixtures and results come with it)", () => {
  const route = code(read("src", "app", "[locale]", "[[...path]]", "page.tsx"));
  assert.match(
    route,
    /\[\s*"programmes",\s*"schedule",\s*"trials",\s*"fees",\s*"branches",\s*"coaches",\s*"results",[^\]]*"form",?\s*\]\.includes\(/,
  );
});
