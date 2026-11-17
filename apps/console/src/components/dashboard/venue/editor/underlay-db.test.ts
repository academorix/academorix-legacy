import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clearAllUnderlays,
  deleteUnderlay,
  listUnderlayKeys,
  loadUnderlay,
  saveUnderlay,
} from "./underlay-db.ts";

// Node has no IndexedDB, as a browser with the store blocked has none: every call answers quietly and safely, so the
// editor keeps working with the picture in memory only.

test("with no store, reading gives nothing and writing says it was not kept", async () => {
  assert.equal(await loadUnderlay("ten_1:usr_2:res_3"), null);
  assert.equal(await saveUnderlay("ten_1:usr_2:res_3", { v: 1 }), false);
  assert.deepEqual(await listUnderlayKeys(), []);
});

test("with no store, deleting and clearing never throw", async () => {
  await assert.doesNotReject(() => deleteUnderlay("ten_1:usr_2:res_3"));
  await assert.doesNotReject(() => clearAllUnderlays());
});
