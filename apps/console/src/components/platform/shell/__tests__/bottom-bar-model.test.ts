import assert from "node:assert/strict";
import { test } from "node:test";

import { bottomBarSections, moreHolds, moreSections } from "../bottom-bar-model.ts";
import type { RailSection } from "../rail/rail-model.ts";

const section = (id: string): RailSection => ({
  id,
  pictogram: "ui-home" as RailSection["pictogram"],
  pages: [],
  count: null,
  single: true,
  href: `/${id}`,
});

const all = ["schedule", "home", "people", "finance", "reports", "marketing"].map(section);

test("Home first, then the person's sections in rail order, four slots", () => {
  assert.deepEqual(
    bottomBarSections(all).map((s) => s.id),
    ["home", "schedule", "people", "finance"],
  );
});

test("a person without Home gets the first four sections", () => {
  assert.deepEqual(
    bottomBarSections(all.filter((s) => s.id !== "home")).map((s) => s.id),
    ["schedule", "people", "finance", "reports"],
  );
});

test("More holds what the bar leaves out, and is marked for those pages", () => {
  assert.deepEqual(
    moreSections(all).map((s) => s.id),
    ["reports", "marketing"],
  );
  assert.equal(moreHolds(all, "reports"), true);
  assert.equal(moreHolds(all, "finance"), false);
  assert.equal(moreHolds(all, null), false);
});

test("fewer sections than slots leaves More empty", () => {
  assert.deepEqual(moreSections(all.slice(0, 3)), []);
});
