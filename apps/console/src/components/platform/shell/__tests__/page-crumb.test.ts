import assert from "node:assert/strict";
import { test } from "node:test";

import { createCrumbStore, crumbLabel } from "../page-crumb.ts";

test("a crumb is the trimmed label, or null when there is nothing to show", () => {
  assert.equal(crumbLabel("  Sam Khan "), "Sam Khan");
  assert.equal(crumbLabel(""), null);
  assert.equal(crumbLabel("   "), null);
  assert.equal(crumbLabel(null), null);
  assert.equal(crumbLabel(undefined), null);
});

test("the store holds one crumb and tells listeners only on a real change", () => {
  const store = createCrumbStore();
  let calls = 0;
  const stop = store.subscribe(() => calls++);
  assert.equal(store.get(), null);
  store.set("Main pitch");
  assert.equal(store.get(), "Main pitch");
  store.set("Main pitch");
  assert.equal(calls, 1);
  store.set(null);
  assert.equal(store.get(), null);
  assert.equal(calls, 2);
  stop();
  store.set("Court 2");
  assert.equal(calls, 2);
});
