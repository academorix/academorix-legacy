import assert from "node:assert/strict";
import { test } from "node:test";

import { groupMenuItems } from "../responsive-menu-model.ts";

test("safe items first, danger items after, order kept", () => {
  const g = groupMenuItems([{ id: "a" }, { id: "b", tone: "danger" as const }, { id: "c" }]);
  assert.deepEqual(
    g.safe.map((i) => i.id),
    ["a", "c"],
  );
  assert.deepEqual(
    g.danger.map((i) => i.id),
    ["b"],
  );
});
