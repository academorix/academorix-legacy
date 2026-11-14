import assert from "node:assert/strict";
import { test } from "node:test";

import { homeFor, locate, NAV_ITEMS, visibleNav } from "./nav.ts";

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
