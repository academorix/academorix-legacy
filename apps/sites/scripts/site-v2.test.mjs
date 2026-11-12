/**
 * The redesigned academy site (plan sites-builder-2026-11-12, Stage 1): the pure view helpers
 * (lib/v2-view.ts) and source guards on the v2 components — server components only, content as
 * text, academy-typed outbound links marked, live data never cached, the classic path untouched.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  agesLine,
  anchorHref,
  anchorId,
  classicShell,
  coursesLd,
  dateBlock,
  daysLine,
  directionsUrl,
  faqLd,
  liveItems,
  OUTBOUND_REL,
  placesLd,
  scheduleTable,
  tx,
  weekOrder,
  whenLine,
} from "../lib/v2-view.ts";
import { normalizeDocument } from "./classic-snapshot.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

test("text falls back to the default language, then any", () => {
  assert.equal(tx({ en: "Hi", ar: "مرحبا" }, "ar", "en"), "مرحبا");
  assert.equal(tx({ en: "Hi" }, "ru", "en"), "Hi");
  assert.equal(tx({ ar: "مرحبا" }, "ru", "en"), "مرحبا");
  assert.equal(tx(undefined, "en", "en"), "");
});

test("anchors are prefixed so content never names a frame element", () => {
  assert.equal(anchorId("trials"), "s-trials");
  assert.equal(anchorId("Bad Id"), undefined);
  assert.equal(anchorId(null), undefined);
  assert.equal(anchorHref("/#trials"), "/#s-trials");
  assert.equal(anchorHref("/ar/#trials"), "/ar/#s-trials");
  assert.equal(anchorHref("https://x.example/#a"), "https://x.example/#a");
});

test("ages, days and the week order", () => {
  const words = { ages: "Ages {min} to {max}", agesTo: "", agesUpTo: "Up to age {max}" };
  assert.equal(agesLine(8, 10, words), "Ages 8 to 10");
  assert.equal(agesLine(null, 10, words), "Up to age 10");
  assert.equal(agesLine(null, null, words), "");
  assert.deepEqual(weekOrder("sat"), [6, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(weekOrder(undefined), [0, 1, 2, 3, 4, 5, 6]);
  assert.match(
    daysLine(
      [
        { weekday: 0, start: "16:00", end: "17:00" },
        { weekday: 2, start: "16:00", end: "17:00" },
      ],
      "en",
    ),
    /Sun.*Tue.*4:00/,
  );
});

test("the schedule table: only days with training, rest elsewhere, the academy's order", () => {
  const items = [
    { key: "a", label: { en: "Minis" }, slots: [{ weekday: 0, start: "16:00", end: "17:00" }] },
    { key: "b", label: { en: "Juniors" }, slots: [{ weekday: 6, start: "09:00", end: "10:30" }] },
  ];
  const t = scheduleTable(items, "en", "en", "sat");
  assert.deepEqual(t.days, [6, 0]);
  assert.equal(t.rows[0].label, "Minis");
  assert.equal(t.rows[0].cells[0], null);
  assert.match(t.rows[0].cells[1][0], /4:00/);
});

test("the schedule table leaves out groups with no weekly time; none left means no rows", () => {
  const items = [
    { key: "a", label: { en: "Minis" }, slots: [{ weekday: 0, start: "16:00", end: "17:00" }] },
    { key: "b", label: { en: "Juniors" }, slots: [] },
  ];
  assert.deepEqual(
    scheduleTable(items, "en", "en", "sun").rows.map((r) => r.label),
    ["Minis"],
  );
  assert.deepEqual(scheduleTable([items[1]], "en", "en", "sun"), { days: [], rows: [] });
});

test("trial dates read the wall time as written, in every language", () => {
  assert.deepEqual(dateBlock("2026-11-21T09:00", "en"), { month: "Nov", day: "21" });
  assert.match(whenLine("2026-11-21T09:00", "2026-11-21T10:00", "en"), /^Saturday, 9:00/);
  assert.ok(dateBlock("2026-11-21T09:00", "ar").day.length > 0);
});

test("live items: null when the data didn't come, empty when the section has none", () => {
  assert.equal(liveItems(null, "x"), null);
  assert.deepEqual(liveItems({ sections: [] }, "x"), []);
});

test("JSON-LD only from complete data", () => {
  assert.equal(faqLd([{ question: "Q", answer: "" }]).length, 0);
  assert.equal(faqLd([{ question: "Q", answer: "A" }])[0]["@type"], "FAQPage");
  const provider = { name: "Falcons", id: "https://x/#organization", url: "https://x/" };
  assert.equal(coursesLd([{ name: "Minis", description: "" }], provider).length, 0);
  assert.equal(
    coursesLd([{ name: "Minis", description: "Ball mastery" }], provider)[0]["@type"],
    "Course",
  );
  assert.equal(placesLd([{ name: "Barsha", address: "", location: null }], { id: "o" }).length, 0);
  const place = placesLd(
    [{ name: "Barsha", address: "Street 12", location: { lat: 25.1, lng: 55.2 } }],
    { id: "o" },
  )[0];
  assert.equal(place.geo.latitude, 25.1);
});

test("directions are a plain https link, never a script", () => {
  assert.match(
    directionsUrl({ address: "Street 12, Dubai" }),
    /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Street%2012/,
  );
  assert.equal(directionsUrl({}), null);
});

test("the classic shell keeps page titles, SEO and the v1 kinds the shared helpers read", () => {
  const shell = classicShell({
    schema: 2,
    defaultLocale: "en",
    locales: ["en"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [{ label: { en: "A" }, href: "/a" }], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "home",
        path: "/",
        title: { en: "Home" },
        sections: [
          { id: "h", kind: "hero", title: { en: "Hi" } },
          { id: "p", kind: "programmes" },
          { id: "c", kind: "contact", email: "a@b.example" },
        ],
      },
    ],
    seo: { title: { en: "Falcons" } },
  });
  assert.deepEqual(shell.menus.header, [{ label: { en: "A" }, href: "/a" }]);
  assert.deepEqual(
    shell.pages[0].sections.map((s) => s.kind),
    ["hero", "contact"],
  );
});

test("v2 components: server only, text only, outbound academy links marked", () => {
  const files = ["components/v2/site.tsx", "components/v2/page.tsx"].map((f) => read(f));
  for (const src of files) {
    assert.equal(/dangerouslySetInnerHTML/.test(src), false);
    assert.equal(/^["']use client["']/m.test(src), false);
    assert.equal(/style=\{/.test(src), false, "no inline style from content");
  }
  assert.equal(OUTBOUND_REL, "nofollow ugc noopener noreferrer");
  const site = files[0];
  // Every target=_blank anchor carries the outbound rel.
  for (const m of site.matchAll(/<a[^>]*target="_blank"[^>]*>/g)) assert.match(m[0], /rel=\{/);
});

test("live data is never cached by the Worker, and asked for by host only", () => {
  const live = read("lib", "live.ts");
  assert.match(live, /cache: "no-store"/);
  assert.match(live, /\/sites\/data\?host=\$\{encodeURIComponent\(host\)\}/);
  assert.equal(/tenant/i.test(live.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), false);
});

test("the Worker says it can render v2, and the classic path is chosen otherwise", () => {
  const lib = read("lib", "site.ts");
  assert.match(lib, /&accept=v2/);
  assert.match(lib, /renderer === "v2"/);
});

test("the classic snapshot normaliser keeps markup and JSON-LD, drops build noise", () => {
  const a = normalizeDocument(
    '<link href="/_next/static/css/abc.css"/><script>self.__next_f.push(1)</script><script type="application/ld+json">{"a":1}</script>',
  );
  assert.equal(
    a,
    '<link href="/_next/static/~"/><script type="application/ld+json">{"a":1}</script>',
  );
});
