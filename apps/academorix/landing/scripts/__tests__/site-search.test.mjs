/**
 * The website's search (ACA-2482): `src/functions/marketing/search.function.ts` builds the index from the documents
 * the pages are drawn from and answers `/search?q=` (components/land/routes/search-route.tsx).
 * Pure: the index rules on small documents, then the whole English snapshot. No network.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { SEARCH_PATH, buildSearchIndex, searchWebsite } =
  await import("../../src/functions/marketing/search.function.ts");
const { LOCAL_DOCS } = await import("../../src/constants/marketing/content/local.constant.ts");
const { SITE_SEARCH_LIMITS } = await import("@academorix/domain");

const doc = (path, title, sections = [], extra = {}) => ({
  path,
  title,
  description: "",
  sections,
  ...extra,
});

test("a page holding every word answers, a word in the title counts most", () => {
  const index = buildSearchIndex([
    doc("/a", "Attendance", [{ _type: "text", body: "Coaches mark the register." }]),
    doc("/b", "Billing", [{ _type: "text", title: "Attendance and invoices", body: "Fees." }]),
    doc("/c", "Calendar", [{ _type: "text", body: "Training times." }]),
  ]);
  const r = searchWebsite(index, "attendance");
  assert.deepEqual(
    r.hits.map((h) => h.path),
    ["/a", "/b"],
  );
  assert.equal(r.total, 2);
  // Every word must be on the page.
  assert.deepEqual(
    searchWebsite(index, "attendance invoices").hits.map((h) => h.path),
    ["/b"],
  );
  assert.equal(searchWebsite(index, "attendance swimming").total, 0);
});

test("case, accents, Arabic letter forms and vowel marks are ignored", () => {
  const index = buildSearchIndex([
    doc("/ar", "أكاديمية السباحة", [{ _type: "text", body: "مَدرسة كرة القدم" }]),
    doc("/fr", "Café Équipe"),
  ]);
  assert.equal(searchWebsite(index, "اكاديمية").hits[0]?.path, "/ar");
  assert.equal(searchWebsite(index, "مدرسة").hits[0]?.path, "/ar");
  assert.equal(searchWebsite(index, "CAFE equipe").hits[0]?.path, "/fr");
});

test("links, ids, keys, pictures and settings are never searched", () => {
  const index = buildSearchIndex([
    doc("/p", "Page", [
      {
        _type: "hero",
        _key: "zebrakey",
        anchor: "zebraanchor",
        href: "/zebra-link",
        image: { alt: "zebra picture", src: "/zebra.png" },
        ctas: [{ label: "Start", href: "https://zebra.example" }],
        icon: "zebraicon",
      },
    ]),
  ]);
  for (const q of ["zebrakey", "zebraanchor", "zebra-link", "zebra picture", "zebraicon"])
    assert.equal(searchWebsite(index, q).total, 0, q);
  assert.equal(searchWebsite(index, "start").total, 1);
});

test("a page closed to search engines is not in the index, and a path is listed once", () => {
  const index = buildSearchIndex([
    doc("/closed", "Hidden harbour", [], { noIndex: true }),
    doc("/open", "Open harbour"),
    doc("/open", "Open harbour again"),
  ]);
  assert.deepEqual(
    searchWebsite(index, "harbour").hits.map((h) => h.path),
    ["/open"],
  );
});

test("one letter answers nothing; the query is cut to the limit; the results are capped", () => {
  const many = Array.from({ length: SITE_SEARCH_LIMITS.results + 5 }, (_, i) =>
    doc(`/p${i}`, `Football page ${i}`),
  );
  const index = buildSearchIndex(many);
  assert.deepEqual(searchWebsite(index, "f"), { query: "f", hits: [], total: 0 });
  assert.deepEqual(searchWebsite(index, "  "), { query: "", hits: [], total: 0 });
  const r = searchWebsite(index, "football");
  assert.equal(r.hits.length, SITE_SEARCH_LIMITS.results);
  assert.equal(r.total, many.length);
  const long = searchWebsite(index, `football ${"x".repeat(300)}`);
  assert.ok([...long.query].length <= SITE_SEARCH_LIMITS.query);
});

test("a hit is a path, a title and an extract of the page's own words", () => {
  const body = `${"Lorem ipsum dolor sit amet. ".repeat(20)}The squad trains on Tuesdays. ${"More words. ".repeat(20)}`;
  const [hit] = searchWebsite(
    buildSearchIndex([doc("/x", "Teams", [{ _type: "text", body }])]),
    "tuesdays",
  ).hits;
  assert.deepEqual(Object.keys(hit).sort(), ["path", "snippet", "title"]);
  assert.match(hit.snippet, /Tuesdays/);
  assert.ok([...hit.snippet].length <= SITE_SEARCH_LIMITS.snippet + 2);
});

// --- the English snapshot ---------------------------------------------------------------------------

/** Where each collection is served (`pathOf`, lib/marketing/content). */
const BASE = { sport: "/sports", solution: "/solutions", resource: "/resources", legal: "/legal" };

/** Every document the route reads, as it reads them (`sourceOf` in search-route.tsx). */
function snapshotSources() {
  const out = [];
  for (const type of ["page", "solution", "sport", "resource", "legal"])
    for (const d of LOCAL_DOCS[type]) {
      out.push({
        path: type === "page" ? d.path : `${BASE[type]}/${d.slug}`,
        title: d.seo.title || d.title,
        description: d.seo.description ?? "",
        sections: d.sections,
        noIndex: Boolean(d.seo.noIndex),
      });
    }
  return out.filter((s) => s.path !== SEARCH_PATH);
}

const INDEX = buildSearchIndex(snapshotSources());

test("the snapshot's search page exists, closed to search engines, with every word it draws", () => {
  const page = LOCAL_DOCS.page.find((d) => d.path === SEARCH_PATH);
  assert.ok(page, "a page document at /search");
  assert.equal(page.seo.noIndex, true);
  const [section] = page.sections;
  assert.equal(section._type, "siteSearch");
  for (const key of ["results", "count", "short"]) assert.ok(section[key], key);
  assert.ok(section.form.label && section.form.placeholder && section.form.button);
  assert.ok(section.none.title.includes("{query}"));
  assert.ok(section.count.includes("{query}") && section.count.includes("{count}"));
  assert.equal(section.home.href, "/");
});

test("the English snapshot answers real questions with the right pages first", () => {
  const first = (q) => searchWebsite(INDEX, q).hits[0]?.path;
  assert.equal(first("pricing"), "/pricing");
  assert.ok(searchWebsite(INDEX, "swimming").hits.some((h) => h.path === "/sports/swimming"));
  // Closed pages (the certificate check, the search page) never answer.
  for (const q of ["certificate number", "search the website"])
    for (const h of searchWebsite(INDEX, q).hits) {
      assert.notEqual(h.path, "/check", q);
      assert.notEqual(h.path, SEARCH_PATH, q);
    }
  for (const h of searchWebsite(INDEX, "attendance").hits) {
    assert.ok(h.path.startsWith("/"), h.path);
    assert.ok(h.title.trim(), h.path);
    assert.equal(/https?:|\{\{/.test(h.snippet), false, h.snippet);
  }
});

test("the route indexes every type, leaves out the search page and hidden pages, and reads ?q=", () => {
  const route = readFileSync(
    new URL("../../src/components/land/routes/search-route.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    route,
    /const TYPES: readonly DocType\[\] = \["page", "solution", "sport", "resource", "legal"\];/,
  );
  assert.match(route, /s\.path !== SEARCH_PATH && !isHiddenPath\(s\.path, hidden\)/);
  assert.match(route, /noIndex: Boolean\(clean\.seo\.noIndex\)/);
  assert.match(route, /cleanSearchQuery\(Array\.isArray\(raw\) \? raw\[0\] : raw\)/);
  const page = readFileSync(
    new URL("../../src/app/[locale]/search/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /export const dynamic = "force-dynamic";/);
});
