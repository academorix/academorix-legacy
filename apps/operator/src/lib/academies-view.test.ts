import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ACADEMIES_CSV_HEAD,
  academiesCsv,
  academyFigures,
  clampPage,
  pageCount,
  pageRange,
  pageSlice,
  pageWindow,
  quickViewFilter,
  selectedQuickView,
  toggleQuickView,
  type AcademyRow,
} from "./academies-view.ts";

const row = (over: Partial<AcademyRow> & { id: string }): AcademyRow => ({
  name: `Academy ${over.id}`,
  slug: over.id,
  status: "active",
  live: true,
  plan: "pro",
  planStatus: "active",
  dataRegion: "uae",
  country: "AE",
  createdAt: "2026-11-01T00:00:00.000Z",
  usage: { athletes: 10, staffLogins: 2 },
  limits: { athletes: 100, staffLogins: 5 },
  ...over,
});

const noSubs = new Map<string, { billingStatus: string | null; cancelAtPeriodEnd: boolean }>();

test("the header figures count live, trial, past due, athletes and the regions with a live academy", () => {
  const rows = [
    row({ id: "a" }),
    row({ id: "b", planStatus: "trialing", dataRegion: "ksa" }),
    row({ id: "c", live: false, status: "setup", dataRegion: "demo" }),
    row({ id: "d", usage: { athletes: null, staffLogins: null } }),
  ];
  const subs = new Map([["a", { billingStatus: "past_due", cancelAtPeriodEnd: false }]]);
  assert.deepEqual(academyFigures(rows, subs), {
    total: 4,
    live: 3,
    trial: 1,
    pastDue: 1,
    athletes: 30,
    liveRegions: 2,
  });
});

test("no athlete count read at all is unknown, not zero", () => {
  const rows = [row({ id: "a", usage: { athletes: null, staffLogins: null } })];
  assert.equal(academyFigures(rows, noSubs).athletes, null);
  assert.equal(academyFigures([], noSubs).athletes, null);
});

test("each figure tile sets its filter; pressing it again shows every academy", () => {
  assert.deepEqual(quickViewFilter("live"), { lifecycle: "live", billing: "all" });
  assert.deepEqual(quickViewFilter("trial"), { lifecycle: "all", billing: "trial" });
  const all = { lifecycle: "all" as const, billing: "all" as const };
  const on = toggleQuickView(all, "pastDue");
  assert.deepEqual(on, { lifecycle: "all", billing: "pastDue" });
  assert.equal(selectedQuickView(on), "pastDue");
  assert.deepEqual(toggleQuickView(on, "pastDue"), all);
  assert.deepEqual(toggleQuickView(on, "live"), { lifecycle: "live", billing: "all" });
});

test("a tile reads as pressed only when the filters are exactly its own", () => {
  assert.equal(selectedQuickView({ lifecycle: "all", billing: "all" }), null);
  assert.equal(selectedQuickView({ lifecycle: "live", billing: "trial" }), null);
  assert.equal(selectedQuickView({ lifecycle: "live", billing: "all" }), "live");
});

test("pages: count, clamp, slice and the shown range", () => {
  assert.equal(pageCount(0, 25), 1);
  assert.equal(pageCount(51, 25), 3);
  assert.equal(clampPage(9, 51, 25), 3);
  assert.equal(clampPage(0, 51, 25), 1);
  assert.equal(clampPage(Number.NaN, 51, 25), 1);
  const rows = Array.from({ length: 51 }, (_, i) => i);
  assert.deepEqual(pageSlice(rows, 3, 25), [50]);
  assert.deepEqual(pageSlice(rows, 9, 25), [50]);
  assert.deepEqual(pageRange(2, 51, 25), { from: 26, to: 50, total: 51 });
  assert.deepEqual(pageRange(1, 0, 25), { from: 0, to: 0, total: 0 });
});

test("page buttons show every page up to seven, then gaps around the current one", () => {
  assert.deepEqual(pageWindow(1, 3), [1, 2, 3]);
  assert.deepEqual(pageWindow(5, 10), [1, "gap", 4, 5, 6, "gap", 10]);
  assert.deepEqual(pageWindow(1, 10), [1, 2, "gap", 10]);
  assert.deepEqual(pageWindow(10, 10), [1, "gap", 9, 10]);
});

test("the export has the stable head, one row per academy, and neutralises formulas", () => {
  const csv = academiesCsv(
    [row({ id: "a", name: "=HYPERLINK(1)" }), row({ id: "b", name: "Ace, Club", plan: null })],
    new Map([["b", { billingStatus: "unpaid", cancelAtPeriodEnd: false }]]),
  );
  const lines = csv.trimEnd().split("\n");
  assert.equal(lines[0], ACADEMIES_CSV_HEAD.join(","));
  assert.equal(lines.length, 3);
  assert.ok(lines[1]?.startsWith("'=HYPERLINK(1),a,live,active,pro,10,100,2,5,AE,uae,"));
  assert.ok(lines[2]?.startsWith('"Ace, Club",b,live,pastDue,,10,100,2,5,AE,uae,'));
});
