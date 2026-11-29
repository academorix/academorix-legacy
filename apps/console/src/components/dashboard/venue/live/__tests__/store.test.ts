import assert from "node:assert/strict";
import { test } from "node:test";

import { scopedKey } from "../store.ts";

test("the key carries the academy and the person", () => {
  assert.equal(
    scopedKey("academorix.venue.view", "ten_1", "usr_9"),
    "academorix.venue.view.ten_1.usr_9",
  );
});

test("two people on one browser get two keys", () => {
  assert.notEqual(
    scopedKey("academorix.venue.view", "ten_1", "usr_9"),
    scopedKey("academorix.venue.view", "ten_1", "usr_8"),
  );
  assert.notEqual(
    scopedKey("academorix.venue.view", "ten_1", "usr_9"),
    scopedKey("academorix.venue.view", "ten_2", "usr_9"),
  );
});

test("with nobody known the plain key is used", () => {
  assert.equal(scopedKey("academorix.venue.view", null, null), "academorix.venue.view");
  assert.equal(scopedKey("academorix.venue.view", "ten_1", undefined), "academorix.venue.view");
});
