/**
 * The booking and registration hand-off pages (`/trial`, `/register`; sites revamp, canvas
 * SiteTrialBook / SiteRegister): the pure model (src/components/site/booking/model.ts), the strings in
 * three languages, and source guards: these pages never collect a detail, never post, never run a
 * client script, and `/app` links the stores only by the app's own ids.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  bookingLocales,
  bookingMatches,
  bookingView,
  contactWays,
  firstHandOff,
  groupPicks,
  handOff,
  placeChoices,
  placeKey,
  REGISTER_BASE,
  telHref,
  TRIAL_BASE,
  trialPicks,
  viewPath,
  wallNow,
} from "../../src/components/site/booking/model.ts";
import { W } from "../fixtures/words.mjs";
import { tx } from "../../src/functions/v2-view.function.ts";

const BOOKING = { en: W.en.booking, ar: W.ar.booking, ru: W.ru.booking };
const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

const t = (en, ar) => (ar ? { en, ar } : { en });
const link = (href, label = "Book a place") => ({ label: t(label), href });

const doc = (pages, extra = {}) => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages,
  seo: {},
  ...extra,
});
const page = (path, sections) => ({
  id: path.replace(/\W/g, "") || "home",
  path,
  title: t("P"),
  sections,
});

const trial = (key, startsAt, endsAt, place, bookable = true) => ({
  key,
  label: t(`Trial ${key}`),
  description: null,
  place: place ? t(place, `${place} ar`) : null,
  address: null,
  startsAt,
  endsAt,
  bookable,
});

const NOW = new Date("2026-11-14T08:00:00Z"); // 12:00 in Dubai

test("paths: the list, a place, a picked date or group; anything else is not ours", () => {
  assert.deepEqual(bookingView("/trial", TRIAL_BASE), { view: "list" });
  assert.deepEqual(bookingView("/trial/", TRIAL_BASE), { view: "list" });
  assert.deepEqual(bookingView("/trial/at/1wbki9v", TRIAL_BASE), { view: "at", key: "1wbki9v" });
  assert.deepEqual(bookingView("/trial/date/AbC_-9", TRIAL_BASE), { view: "pick", key: "AbC_-9" });
  assert.deepEqual(bookingView("/register/group/p1", REGISTER_BASE), { view: "pick", key: "p1" });
  for (const p of [
    "/trial/date",
    "/trial/date/a.b",
    "/trial/date/a/b",
    "/trial/group/x",
    "/trial/other",
    "/trials",
    "/register/at/x",
    "/register/date/x",
    "/",
  ])
    assert.equal(bookingView(p, p.startsWith("/register") ? REGISTER_BASE : TRIAL_BASE), null, p);
  for (const v of [{ view: "list" }, { view: "at", key: "k1" }, { view: "pick", key: "k2" }])
    assert.deepEqual(bookingView(viewPath(TRIAL_BASE, v), TRIAL_BASE), v);
  assert.equal(viewPath(REGISTER_BASE, { view: "pick", key: "g" }), "/register/group/g");
});

test("a generated page answers only with a source section and no page of the academy's own", () => {
  const withTrials = doc([page("/", [{ id: "tr", kind: "trials" }])]);
  assert.equal(bookingMatches("/trial", withTrials, TRIAL_BASE, "trials"), true);
  assert.equal(bookingMatches("/trial/date/x1", withTrials, TRIAL_BASE, "trials"), true);
  assert.equal(bookingMatches("/register", withTrials, REGISTER_BASE, "programmes"), false);
  const own = doc([page("/", [{ id: "tr", kind: "trials" }]), page("/trial", [])]);
  assert.equal(bookingMatches("/trial", own, TRIAL_BASE, "trials"), false);
  assert.equal(bookingMatches("/trial/date/x1", own, TRIAL_BASE, "trials"), false);
  assert.equal(bookingMatches("/trial", doc([page("/", [])]), TRIAL_BASE, "trials"), false);
});

test("a link back to the generated page is no hand-off", () => {
  for (const href of [
    "/trial",
    "/trial/",
    "/TRIAL",
    "/trial?x=1",
    "/trial#top",
    "/ar/trial",
    "/trial/date/a",
  ])
    assert.equal(handOff(link(href), TRIAL_BASE), null, href);
  for (const href of [
    "https://book.elite.example/trial",
    "/book",
    "/#trials",
    "mailto:hi@elite.example",
    "/trials",
  ])
    assert.deepEqual(handOff(link(href), TRIAL_BASE), link(href), href);
  assert.equal(handOff(null, TRIAL_BASE), null);
  assert.equal(handOff(link("  "), TRIAL_BASE), null);
  assert.equal(handOff(link("/register"), REGISTER_BASE), null);
});

test("the wall clock is the academy's zone; an unknown zone falls back to UTC", () => {
  assert.equal(wallNow(NOW, "Asia/Dubai"), "2026-11-14T12:00");
  assert.equal(wallNow(NOW, "UTC"), "2026-11-14T08:00");
  assert.equal(wallNow(NOW, "Nowhere/Else"), "2026-11-14T08:00");
});

test("trial dates: upcoming only (a running session kept), each once, soonest first", () => {
  const d = doc([
    page("/", [{ id: "a", kind: "trials", booking: link("/trial") }]),
    page("/trials-page", [{ id: "b", kind: "trials", booking: link("https://book.example/x") }]),
  ]);
  const live = {
    timeZone: "Asia/Dubai",
    sections: [
      {
        sectionId: "a",
        kind: "trials",
        items: [
          trial("late", "2026-11-20T17:00", "2026-11-20T18:00", "Pitch"),
          trial("past", "2026-11-13T17:00", "2026-11-13T18:00", "Pitch"),
          trial("running", "2026-11-14T11:30", "2026-11-14T12:30", "Pool"),
          { ...trial("nostart", "", "", "Pool"), startsAt: undefined },
        ],
      },
      {
        sectionId: "b",
        kind: "trials",
        items: [
          trial("late", "2026-11-20T17:00", "2026-11-20T18:00", "Pitch"),
          trial("soon", "2026-11-15T09:00", "2026-11-15T10:00", "Pitch"),
        ],
      },
    ],
  };
  const picks = trialPicks(d, live, { now: NOW, tx, fallback: "en" });
  assert.deepEqual(
    picks.map((p) => p.item.key),
    ["running", "soon", "late"],
  );
  // The first section listing "late" links back to /trial: the later section's link fills it.
  assert.equal(picks.find((p) => p.item.key === "late").booking.href, "https://book.example/x");
  assert.equal(picks.find((p) => p.item.key === "running").booking, null);
  assert.equal(firstHandOff(d, "trials").href, "https://book.example/x");
  assert.equal(trialPicks(d, null, { now: NOW, tx, fallback: "en" }), null);
});

test("places: keys from the default language's words, stable and opaque; the soonest date each", () => {
  assert.equal(placeKey("Al Barsha pitch"), placeKey("  al barsha   PITCH "));
  assert.notEqual(placeKey("Al Barsha pitch"), placeKey("Jumeirah pool"));
  assert.match(placeKey("ملعب البرشاء"), /^[a-z0-9]+$/);
  assert.equal(placeKey("   "), null);
  const d = doc([page("/", [{ id: "a", kind: "trials" }])]);
  const live = {
    timeZone: "UTC",
    sections: [
      {
        sectionId: "a",
        kind: "trials",
        items: [
          trial("1", "2026-11-16T10:00", "2026-11-16T11:00", "Pitch"),
          trial("2", "2026-11-15T10:00", "2026-11-15T11:00", "Pool"),
          trial("3", "2026-11-17T10:00", "2026-11-17T11:00", "Pitch"),
          trial("4", "2026-11-18T10:00", "2026-11-18T11:00", null),
        ],
      },
    ],
  };
  const picks = trialPicks(d, live, { now: NOW, tx, fallback: "en" });
  // The key is the same in every visited language: it hashes the default language's words.
  assert.equal(picks[0].place, placeKey("Pool"));
  const places = placeChoices(picks);
  assert.deepEqual(
    places.map((p) => [p.key, p.next]),
    [
      [placeKey("Pool"), "2026-11-15T10:00"],
      [placeKey("Pitch"), "2026-11-16T10:00"],
    ],
  );
});

test("groups: every programmes section's groups once, with the first real registration link", () => {
  const d = doc([
    page("/", [{ id: "home", kind: "programmes", showFee: false, register: link("/register") }]),
    page("/programmes", [
      { id: "all", kind: "programmes", showFee: true, register: link("/apply", "Apply") },
    ]),
  ]);
  const item = (key) => ({
    key,
    label: t(key),
    description: null,
    place: null,
    address: null,
    minAge: 6,
    maxAge: 9,
  });
  const live = {
    timeZone: "UTC",
    sections: [
      { sectionId: "home", kind: "programmes", items: [item("g1")] },
      { sectionId: "all", kind: "programmes", items: [item("g1"), item("g2")] },
    ],
  };
  const picks = groupPicks(d, live);
  assert.deepEqual(
    picks.map((p) => [p.item.key, p.register?.href ?? null, p.showFee]),
    [
      ["g1", "/apply", false],
      ["g2", "/apply", true],
    ],
  );
  assert.equal(groupPicks(d, null), null);
  assert.equal(firstHandOff(d, "programmes").href, "/apply");
  assert.equal(
    firstHandOff(
      doc([page("/", [{ id: "x", kind: "programmes", register: link("/register") }])]),
      "programmes",
    ),
    null,
  );
});

test("contact ways: only what the academy published, the first of each; none without any", () => {
  const d = doc([
    page("/", [{ id: "c0", kind: "contact", title: t("Hi") }]),
    page("/contact", [
      {
        id: "c1",
        kind: "contact",
        phone: "+971 4 555 0100",
        address: t("Street 12"),
        city: t("Dubai"),
      },
      { id: "c2", kind: "contact", phone: "+971 4 555 0199", email: "hello@elite.example" },
    ]),
  ]);
  assert.deepEqual(contactWays(d), {
    phone: "+971 4 555 0100",
    email: "hello@elite.example",
    address: [t("Street 12"), t("Dubai")],
    page: "/contact",
  });
  assert.equal(contactWays(doc([page("/", [{ id: "c0", kind: "contact" }])])), null);
  assert.equal(telHref("+971 4 555 0100"), "tel:+97145550100");
});

test("a generated page exists in the languages the site publishes, the default first", () => {
  assert.deepEqual(bookingLocales(doc([], { defaultLocale: "ar", locales: ["ar", "en"] })), [
    "en",
    "ar",
  ]);
  assert.deepEqual(bookingLocales(doc([], { defaultLocale: "ru", locales: [] })), ["ru"]);
});

test("strings: the same keys in English, Arabic and Russian, no English left in the drafts", () => {
  const keys = Object.keys(BOOKING.en).sort();
  for (const l of ["ar", "ru"]) {
    assert.deepEqual(Object.keys(BOOKING[l]).sort(), keys, l);
    for (const k of keys) {
      const v = BOOKING[l][k];
      assert.ok(v.trim(), `${l}.${k} is empty`);
      // Placeholders kept; the words themselves are not English.
      assert.deepEqual(
        v.match(/\{\w+\}/g)?.sort() ?? [],
        BOOKING.en[k].match(/\{\w+\}/g)?.sort() ?? [],
        `${l}.${k}`,
      );
      assert.equal(/[A-Za-z]{3,}/.test(v.replace(/\{\w+\}/g, "")), false, `${l}.${k}: ${v}`);
    }
  }
  for (const [k, v] of Object.entries(BOOKING.en)) {
    assert.equal(/—|!/.test(v), false, `en.${k}: no em dash or exclamation mark`);
  }
});

test("the hand-off pages never collect a detail, post, run a client script or set a cookie", () => {
  const dir = join(SITES, "src", "components", "site", "booking");
  const files = [
    ...readdirSync(dir).map((f) => join("src", "components", "site", "booking", f)),
    ...["trial", "register", "app"].map((k) =>
      join("src", "components", "site", "generated", `${k}.tsx`),
    ),
  ];
  for (const f of files) {
    // The code, not its comments (which say what the pages don't do).
    const src = read(f)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.equal(/<form|<input|<textarea|<select|method=/.test(src), false, `${f}: no form`);
    assert.equal(
      /"use client"|useState|useEffect|onClick|fetch\(/.test(src),
      false,
      `${f}: server only`,
    );
    assert.equal(/cookie|localStorage|sessionStorage/i.test(src), false, `${f}: no storage`);
    assert.equal(/<svg/.test(src), false, `${f}: icons come from icons.tsx`);
  }
});

test("/app follows the document's app; store addresses only from the app's own ids (never guessed)", () => {
  // Wave 3f: the service sends the app the site promotes (`sitePromotedApp`: the academy's own app
  // once live, else the Academorix app with its listed ids), and the page is on unless switched off.
  const app = read("src", "components", "site", "generated", "app.tsx");
  assert.match(app, /matches: \(path, doc\) => path === PATH && on\(doc\)/);
  assert.match(app, /!!doc\.app && doc\.app\.page !== false/);
  assert.equal(/apps\.apple\.com|play\.google\.com/.test(app), false);
  const links = read("src", "functions", "app-links.function.ts");
  assert.match(links, /`https:\/\/apps\.apple\.com\/app\/id\$\{id\}`/);
  assert.match(links, /\/\^\\d\{6,12\}\$\/\.test\(id\)/);
});

test("the booking part of the stylesheet uses logical properties only", () => {
  const css = read("src", "styles", "v3", "52-booking.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(
    /(?:margin|padding|border)-(?:left|right)\b|\b(?:left|right)\s*:|text-align:\s*(?:left|right)/.test(
      css,
    ),
    false,
  );
  assert.match(read("public", "v3", "site.css"), /\.ax \.bk-legend\{/);
});
