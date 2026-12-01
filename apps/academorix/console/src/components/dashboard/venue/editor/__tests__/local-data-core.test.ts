import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clearVenueLocalData,
  clearVenueUnderlays,
  purgeOthersLocalData,
} from "../local-data-core.ts";

/** A localStorage stand-in on the global `window`, the way the browser offers it (there is no IndexedDB in Node). */
function withStorage(entries: Record<string, string>, run: () => Promise<void>) {
  const data = new Map(Object.entries(entries));
  const g = globalThis as unknown as { window?: unknown };
  const before = g.window;
  g.window = {
    localStorage: {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  };
  return run()
    .finally(() => {
      g.window = before;
    })
    .then(() => [...data.keys()].sort());
}

test("the session ending removes every mirrored draft and leaves everything else", async () => {
  const left = await withStorage(
    {
      "academorix.venue-draft.ten_1.usr_2.res_1": "{}",
      "academorix.venue-draft.ten_2.usr_9.res_4": "{}",
      "academorix.venue.view.ten_1.usr_2": "plan",
    },
    () => clearVenueLocalData(),
  );
  assert.deepEqual(left, ["academorix.venue.view.ten_1.usr_2"]);
});

test("opening the editor removes another person's drafts and keeps this person's, in any academy", async () => {
  const left = await withStorage(
    {
      "academorix.venue-draft.ten_1.usr_2.res_1": "{}",
      "academorix.venue-draft.ten_2.usr_2.res_4": "{}",
      "academorix.venue-draft.ten_1.usr_9.res_1": "{}",
      "academorix.venue-draft.ten_2.usr_9.res_4": "{}",
      "academorix.venue.view.ten_1.usr_2": "plan",
    },
    () => purgeOthersLocalData("usr_2"),
  );
  assert.deepEqual(left, [
    "academorix.venue-draft.ten_1.usr_2.res_1",
    "academorix.venue-draft.ten_2.usr_2.res_4",
    "academorix.venue.view.ten_1.usr_2",
  ]);
});

test("a draft with no person in its key is deleted when the editor opens", async () => {
  const left = await withStorage(
    {
      "academorix.venue-draft.ten_1.res_1": "{}",
      "academorix.venue-draft.ten_1.usr_2.res_1": "{}",
    },
    () => purgeOthersLocalData("usr_2"),
  );
  assert.deepEqual(left, ["academorix.venue-draft.ten_1.usr_2.res_1"]);
});

test("with nobody signed in, every mirrored draft goes", async () => {
  const left = await withStorage({ "academorix.venue-draft.ten_1.usr_2.res_1": "{}" }, () =>
    purgeOthersLocalData(null),
  );
  assert.deepEqual(left, []);
});

test("without a browser store or IndexedDB nothing throws", async () => {
  await assert.doesNotReject(() => clearVenueLocalData());
});

test("a session expiring removes the tracing pictures and leaves every unsaved draft (V4c)", async () => {
  const left = await withStorage(
    {
      "academorix.venue-draft.ten_1.usr_2.res_1": "{}",
      "academorix.venue-draft.ten_2.usr_9.res_4": "{}",
      "academorix.venue.view.ten_1.usr_2": "plan",
    },
    () => clearVenueUnderlays(),
  );
  // no drafts or settings are touched (the pictures live in IndexedDB, which Node does not have: no store, no error)
  assert.deepEqual(left, [
    "academorix.venue-draft.ten_1.usr_2.res_1",
    "academorix.venue-draft.ten_2.usr_9.res_4",
    "academorix.venue.view.ten_1.usr_2",
  ]);
});
