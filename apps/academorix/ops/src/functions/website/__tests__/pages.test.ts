import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cursorOffset,
  EMPTY_PAGE_FILTERS,
  hasPageFilters,
  pageHref,
  pagesQuery,
  parsePageParam,
  rangeOf,
} from "../pages.function.ts";

test("the list query sends only what is set; the all tab sends no status", () => {
  assert.deepEqual(pagesQuery(EMPTY_PAGE_FILTERS), { limit: 25 });
  assert.deepEqual(
    pagesQuery({ ...EMPTY_PAGE_FILTERS, tab: "scheduled", language: "ru", q: " pad " }, "25"),
    { q: "pad", language: "ru", status: "scheduled", limit: 25, cursor: "25" },
  );
  assert.equal(hasPageFilters(EMPTY_PAGE_FILTERS), false);
  assert.equal(hasPageFilters({ ...EMPTY_PAGE_FILTERS, type: "sport" }), true);
});

test("a page's address in Ops round-trips", () => {
  const href = pageHref({ docType: "sport", slug: "football" });
  assert.equal(href, "/website/pages/sport/football");
  assert.deepEqual(parsePageParam("sport/football"), { docType: "sport", slug: "football" });
  assert.equal(parsePageParam("nope/football"), null);
  assert.equal(parsePageParam("page"), null);
  assert.equal(parsePageParam("page/a/b"), null);
  assert.equal(parsePageParam(undefined), null);
});

test("cursor and range", () => {
  assert.equal(cursorOffset(null), 0);
  assert.equal(cursorOffset("25"), 25);
  assert.equal(cursorOffset("-3"), 0);
  assert.deepEqual(rangeOf(25, 13, 38), { from: 26, to: 38, total: 38 });
  assert.deepEqual(rangeOf(0, 0, 0), { from: 0, to: 0, total: 0 });
});
