/**
 * The generated-pages switches (Website settings, "Generated pages"; open decision G): the
 * document's `generated` block turns a kind off, and an off kind matches nothing: no page at its
 * paths (the route answers 404), no item, no sitemap entry. Absent means on, as for every site
 * published before the switch existed.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  generatedItems,
  generatedOn,
  generatedPaths,
  generatedSitemapEntries,
  hasGeneratedSource,
} from "../../src/functions/generated-pages.function.ts";

const item = (key) => ({ key, label: { en: key }, description: null, place: null, address: null });

const base = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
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
  ],
};
const live = {
  timeZone: "Asia/Dubai",
  sections: [
    { sectionId: "hp", kind: "programmes", items: [item("p1"), item("p2")] },
    { sectionId: "hb", kind: "branches", items: [item("b1")] },
  ],
};
const sitemap = (doc) =>
  generatedSitemapEntries({
    doc,
    live,
    primaryHost: "falcons.sites.academorix.com",
    publishedAt: null,
    indexable: true,
  }).map((e) => e.url);

test("absent block: both kinds on, as before", () => {
  assert.equal(generatedOn(base, "branch"), true);
  assert.equal(generatedOn(base, "programme"), true);
  assert.deepEqual(generatedPaths(base, live), [
    "/branches/b1",
    "/programmes/p1",
    "/programmes/p2",
  ]);
  assert.equal(sitemap(base).length, 3);
});

test("an off kind matches nothing and leaves the sitemap; the other kind stays", () => {
  const doc = { ...base, generated: { branch: false } };
  assert.equal(hasGeneratedSource(doc, "branch"), false);
  assert.deepEqual(generatedItems(doc, live, "branch"), []);
  assert.equal(hasGeneratedSource(doc, "programme"), true);
  assert.deepEqual(generatedPaths(doc, live), ["/programmes/p1", "/programmes/p2"]);
  assert.deepEqual(sitemap(doc), [
    "https://falcons.sites.academorix.com/programmes/p1",
    "https://falcons.sites.academorix.com/programmes/p2",
  ]);
});

test("both off: no generated page and no sitemap entry", () => {
  const doc = { ...base, generated: { branch: false, programme: false } };
  assert.deepEqual(generatedPaths(doc, live), []);
  assert.deepEqual(sitemap(doc), []);
});

test("an explicit true is the same as absent", () => {
  const doc = { ...base, generated: { branch: true, programme: true } };
  assert.deepEqual(generatedPaths(doc, live), generatedPaths(base, live));
});
