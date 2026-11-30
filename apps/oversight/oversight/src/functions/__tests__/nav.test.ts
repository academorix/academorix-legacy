import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { homeFor, locate, NAV, NAV_ITEMS, visibleNav } from "../nav.function.ts";

test("the rail shows only the sections the server granted", () => {
  const groups = visibleNav(["overview"]);
  assert.deepEqual(
    groups.flatMap((g) => g.items.map((i) => i.section)),
    ["overview"],
  );
  assert.deepEqual(visibleNav([]), []);
});

test("an official lands on the first section they may open", () => {
  assert.equal(homeFor(["wall", "overview"]), "/");
  assert.equal(homeFor(["overview"]), "/overview");
  // The Assistant is a panel beside a page, never the page an official lands on.
  assert.equal(homeFor(["assistant", "overview"]), "/overview");
  assert.equal(homeFor(["assistant"]), "/");
});

test("a path belongs to the item with the longest matching address", () => {
  assert.equal(locate("/")?.section, "wall");
  assert.equal(locate("/overview")?.section, "overview");
  assert.equal(locate("/overview/anything")?.section, "overview");
  assert.equal(locate("/nowhere"), null);
});

test("every item has its own address and section", () => {
  assert.equal(new Set(NAV_ITEMS.map((i) => i.to)).size, NAV_ITEMS.length);
  assert.equal(new Set(NAV_ITEMS.map((i) => i.section)).size, NAV_ITEMS.length);
});

test("the rail lists the groups of board CcRail in its order, nothing twice", () => {
  assert.deepEqual(
    NAV.map((g) => g.id),
    ["main", "work", "insight"],
  );
  assert.equal(NAV[0]!.labelKey, null);
  const listed = NAV.flatMap((g) => g.items.map((i) => i.section));
  assert.equal(new Set(listed).size, listed.length);
  // The board's items, in its order (the roles' own start pages come before them).
  const board = ["wall", "overview", "academies", "map", "alerts", "standards", "evidence"];
  assert.deepEqual(
    listed.filter((s) => board.includes(s)),
    board,
  );
  assert.ok(
    listed.indexOf("inspections") > listed.indexOf("evidence") &&
      listed.indexOf("cases") > listed.indexOf("inspections") &&
      listed.indexOf("requests") > listed.indexOf("cases") &&
      listed.indexOf("safeguarding") > listed.indexOf("requests") &&
      listed.indexOf("participation") > listed.indexOf("safeguarding") &&
      listed.indexOf("reports") > listed.indexOf("participation"),
  );
  // The Assistant opens from the top bar: it is no item of the rail.
  assert.ok(!listed.includes("assistant"));
});

test("every listed item leads to a route the app declares", () => {
  const app = readFileSync(new URL("../../app.tsx", import.meta.url), "utf8");
  const paths = new Set([...app.matchAll(/path: "([^"]+)"/g)].map((m) => m[1]));
  for (const item of NAV_ITEMS.filter((i) => !i.panel))
    assert.ok(item.to === "/" || paths.has(item.to), `${item.to} has a route`);
  // No address is declared twice (a nested route is relative to its parent: only whole ones count).
  const all = [...app.matchAll(/path: "(\/[^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(all).size, all.length);
});
